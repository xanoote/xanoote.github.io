/*
 * RUST TO GLORY - racelight.js
 * Light and shadow for the race view (part 6 of the graphics team, contract v28). WebGL2, no libraries, works from file://.
 *
 * ONE VIEW, ONE FRAME (split screen runs this twice)
 *   L.begin(view)                         binds and clears the G-buffer; draw ground, props and cars now
 *   L.shade(view, lights, casters, sky)   shadows and light, result in a linear HDR picture
 *   L.fx(view)                            binds the HDR picture and returns { light, dir }; draw effects now
 *   L.finish(view)                        bloom, film look, edge smoothing and enlargement, written to the canvas at view.out
 *   Every call leaves BLEND, DEPTH_TEST, CULL_FACE and SCISSOR_TEST off, no VAO, texture unit 0 active.
 *
 * SPACE    world px, x right, y down, z up. clip.x = (x-view.x)/view.w*2-1, clip.y = 1-(y-view.y)/view.h*2.
 *          Things at height z are drawn at p + (p - middle of the view) * z / view.camH; this file undoes that before it lights them.
 *          view.px, py count canvas pixels from the top left. pw, ph: size of the drawn scene. view.out { x, y, w, h }: where finish() puts it.
 * G-BUFFER (all RGBA8, alpha is data: cut out, never blend)
 *   A  albedo as an ordinary sRGB picture, a = wetness
 *   B  normal x, y as n*0.5+0.5, b = height / 96, a = roughness
 *   C  emissive (squared, times 4), a = focus: how much the player must see it.
 *      Player's car 1, rivals and pickups 0.7, hazards 0.6, road edge 0.3, the rest 0.
 * LIGHT    { x, y, z, r, g, b, radius, angle, cone, shadow, size, prio, fog }
 *          cone = half angle in radians, 0 = all directions. shadow = may cast shadows. size = radius of the source (soft edges).
 *          r, g, b = 1 is a strong lamp close by; explosions may go to 10. fog = strength of the visible beam (default 1).
 * CASTER   { x, y, angle, hw, hh, z, z0 } (box, hw along the angle) or { x, y, radius, z, z0 }. z0 = underside, default 0.
 *          view.tube 0..1: worn tube screen (scan lines, colour fringe), 0 = off.
 *          A light throws no shadow from a caster that it stands inside, so lamps may sit in their own car.
 * SKY      see skyOf() below. L.sky(track) gives the preset for the theme, time and weather of a track.
 *          track.time (RTG.dayPlan in tracks.js) names a daylight of TIMES, null = night. sky.day 0..1: how much of a day it is; 0 leaves every shader as it is at night.
 *          sky.lamp: strength of all lamps against the daylight. sky.beams: strength of the headlights, 0 = switched off. sky.lift: brighter middle tones by day.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const MAX_LIGHTS = 64;
    const TILE = 48; // px, for sorting lights into screen tiles
    const CAM_H = 420;
    const GAIN = .29; // all lamps together, against sky and sun
    // div: shadows are 1/div of full size. lamps: the same for the lamp pass, 
    // panels: shadow textures with four lights each, the first channel belongs to the sun. tex: tile texels, four lights each.
    const QUALITY = [
        { div: 4, lamps: 4, panels: 1, tex: 3, march: 0, ao: 4, bloom0: 4, levels: 4, aa: 1, reflect: 1, streak: 30 },
        { div: 3, lamps: 4, panels: 2, tex: 4, march: 5, ao: 5, bloom0: 4, levels: 5, aa: 1, reflect: 2, streak: 56 },
        { div: 2, lamps: 4, panels: 3, tex: 4, march: 10, ao: 8, bloom0: 2, levels: 6, aa: 1, reflect: 3, streak: 60 }
    ];

    // ------------------------------------------------------------------ shaders

    const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp usampler2D;\n';

    const VS_FULL = HEAD + `
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`;

    // From a pixel to its true place in the world, with the lean of its height undone. uCam = 1 / camera height.
    const PLACE = `
uniform vec4 uView;uniform vec2 uRes;uniform float uCam;
vec2 place(vec2 uv,float h){vec2 m=uView.xy+uView.zw*.5;return m+(vec2(uv.x,1.-uv.y)-.5)*uView.zw/(1.+h*uCam);}
vec2 toUv(vec2 P,float h){vec2 q=(P-uView.xy-uView.zw*.5)*(1.+h*uCam)/uView.zw+.5;return vec2(q.x,1.-q.y);}
`;

    // One instance is one caster in front of one light: a quad over all the ground that the caster can darken.
    const VS_SHADOW = HEAD + PLACE + `
layout(location=0) in vec4 i0; // caster x, y, cos, sin
layout(location=1) in vec4 i1; // hw, hh (<0: round), top, underside
layout(location=2) in vec4 i2; // light x, y, z, size, or the sun: direction x, y, slope, spread
layout(location=3) in vec4 i3; // radius (<0: sun), channel, strength
flat out vec4 f0,f1,f2,f3;
void main(){
  f0=i0;f1=i1;f2=i2;f3=i3;
  vec2 k=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)*2.-1.),w;
  float R=(i1.y<0.?i1.x:length(i1.xy))+3.+.05*length(i0.xy-uView.xy-uView.zw*.5);
  if(i3.x<0.){
    vec2 d=-i2.xy,n=vec2(-d.y,d.x);
    float len=min((i1.z+2.)/i2.z,170.);
    w=i0.xy+d*mix(-R,R+len,k.x)+n*k.y*(R+k.x*len*i2.w);
  }else{
    vec2 v=i0.xy-i2.xy;float D=length(v),e=R+i2.w;
    if(D<e*1.25){w=i2.xy+vec2(k.x*2.-1.,k.y)*i3.x*1.05;}
    else{
      vec2 d=v/D,n=vec2(-d.y,d.x);
      float far=i3.x*1.05;
      if(i1.z<i2.z-.5)far=min(far,(D+R)*i2.z/(i2.z-i1.z)+4.);
      float t=e/sqrt(D*D-e*e),x=mix(max(D-e,0.),max(far,D),k.x);
      w=i2.xy+d*x+n*k.y*x*t;
    }
  }
  gl_Position=vec4(toUv(w,0.)*2.-1.,0.,1.);
}`;

    const FS_SHADOW = HEAD + PLACE + `
flat in vec4 f0,f1,f2,f3;
uniform float uDiv,uDay;uniform sampler2D uB;
out vec4 o;
void main(){
  float h=texelFetch(uB,ivec2(gl_FragCoord.xy*uDiv),0).b*96.;
  vec2 P=place(gl_FragCoord.xy/uRes,h);
  bool sun=f3.x<0.;
  vec2 d;float T,s;
  if(sun){d=f2.xy;T=1e4;s=f2.z;}
  else{d=f2.xy-P;T=length(d);if(T>f3.x)discard;d/=max(T,.01);s=(f2.z-h)/max(T,.01);}
  vec2 C=f0.xy-P;
  float mid=dot(C,d),off=abs(d.x*C.y-d.y*C.x),sup,te,tx;
  if(f1.y<0.){
    sup=f1.x;float hc=sqrt(max(sup*sup-off*off,sup*sup*.06));te=mid-hc;tx=mid+hc;
  }else{
    vec2 ax=f0.zw,ay=vec2(-ax.y,ax.x);
    vec2 dl=vec2(dot(d,ax),dot(d,ay)),cl=vec2(dot(C,ax),dot(C,ay));
    sup=(abs(dl.y)*f1.x+abs(dl.x)*f1.y)*.95;
    vec2 g=(vec2(1.)-2.*vec2(lessThan(dl,vec2(0.))))/max(abs(dl),vec2(1e-3));
    vec2 a=(cl-f1.xy)*g,b=(cl+f1.xy)*g;
    vec2 lo=min(a,b),hi=max(a,b);
    te=max(lo.x,lo.y);tx=min(hi.x,hi.y);
    if(tx<te){float m=(te+tx)*.5;te=m;tx=m+.5;} // just beside the box: the soft edge still needs a place
  }
  if(tx<=0.||te>=T)discard;
  if(te<0.&&off<sup&&h>f1.w+2.)discard; // the caster's own body is shaded by its normals, the ground below it is dark
  te=max(te,0.);tx=min(tx,T);
  float w=sun?.5+te*f2.w:min(.5+f2.w*te/max(T-te,1.),14.);
  float ha=h+s*te,hb=h+s*tx,wz=.6+w*.35;
  float v=smoothstep(-wz,wz,f1.z-min(ha,hb));
  if(f1.w>0.)v*=smoothstep(-wz,wz,max(ha,hb)-f1.w);
  float q=smoothstep(-w,w,sup-off)*v*smoothstep(0.,1.5,tx)*f3.z;
  if(uDay>0.&&sun&&f1.y<0.&&f1.x>6.&&f1.z>20.){ // by day a crown throws a ragged shadow with holes, not a disc
    vec2 r=d*((f1.w+f1.z)*.5-h)/s-C; // where the ray to the sun passes the crown
    float a=atan(r.y,r.x),k=f0.x*.37+f0.y*.11,l=length(r)/f1.x;
    float edge=.95+.13*sin(a*7.+k)+.09*sin(a*13.-k*2.)+.05*sin(a*23.+k*3.);
    float hole=smoothstep(.72,1.,sin(r.x*.83+k)*sin(r.y*.91-k)+.35*sin(r.x*.37-r.y*.41+k))*.5;
    q=mix(q,q*(1.-hole)*smoothstep(edge+.1,edge-.1,l),uDay);
  }
  o=vec4(equal(ivec4(int(f3.y)),ivec4(0,1,2,3)))*q;
}`;

    // Half size: crevices and contact from the height picture, and the exact outline of near things in the sun.
    const FS_GEO = HEAD + PLACE + `
uniform sampler2D uB;uniform vec4 uSun;uniform float uDiv;
out vec4 o;
float H(vec2 uv){return textureLod(uB,uv,0.).b*96.;}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  float h=texelFetch(uB,ivec2(gl_FragCoord.xy*uDiv),0).b*96.;
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float a=0.,q=j*6.2832;
  for(int i=0;i<AO;i++){
    float r=1.2+8.*float(i)/float(AO)+j;
    q+=2.39996;
    float dh=H(uv+vec2(cos(q),sin(q))*r/uView.zw)-h;
    a+=clamp((dh-.4)/r,0.,1.)*(1.-smoothstep(30.,60.,dh)*.5);
  }
  float ao=1.-clamp(a/float(AO)*1.9,0.,.92);
  float s=0.;
#if MARCH>0
  vec2 P=place(uv,h);
  for(int i=0;i<MARCH;i++){
    float t=(float(i)+.4+j)*(26./float(MARCH)),y=h+uSun.z*t;
    s=max(s,smoothstep(.3,2.2,H(toUv(P+uSun.xy*t,y))-y));
  }
#endif
  o=vec4(1.-s,ao,h/96.,1.);
}`;

    const FS_GEOBLUR = HEAD + `
uniform sampler2D uT,uS0;out vec4 o; // r = sun, from outline and casters together; g = crevices
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(uT,0)-1;
  vec4 c=texelFetch(uT,p,0);vec3 s=vec3(c.rg,1.);
  for(int i=0;i<8;i++){
    ivec2 k=ivec2(((i*5+2)%4)*2-3,(i>>1)*2-3);
    vec4 t=texelFetch(uT,clamp(p+k,ivec2(0),m),0);
    float w=exp(-abs(t.b-c.b)*60.);s+=vec3(t.rg,1.)*w;
  }
  o=vec4(s.r/s.b*(1.-texelFetch(uS0,p,0).r),s.g/s.b,c.b,1.);
}`;

    // Shared by the full light pass and the small light picture for smoke.
    const LIGHTS = PLACE + `
layout(std140) uniform Lights{vec4 uL[${MAX_LIGHTS * 4}];};
uniform highp usampler2D uTiles;uniform float uTile;
uniform sampler2D uS0;
#if PANELS>1
uniform sampler2D uS1;
#endif
#if PANELS>2
uniform sampler2D uS2;
#endif
vec4 sh[PANELS];
void readShadows(vec2 uv){
  sh[0]=textureLod(uS0,uv,0.);
#if PANELS>1
  sh[1]=textureLod(uS1,uv,0.);
#endif
#if PANELS>2
  sh[2]=textureLod(uS2,uv,0.);
#endif
}
// Strength at a place, without the surface: distance, cone and shadow.
float reach(int k,vec2 P,out vec2 v,out float d){
  vec4 a=uL[k],c=uL[k+2];v=a.xy-P;d=length(v);
  float q=d/a.w;if(q>=1.)return 0.;
  float f=1.-q*q;f=f*f/(1.+q*q*9.);
  if(c.z>-1.5)f*=smoothstep(c.z,c.w,dot(-v,c.xy)/max(d,.01));
  float n=uL[k+3].x;
  if(n>=0.){int i=int(n);f*=1.-sh[i>>2][i&3];}
  return f;
}`;

    // Walks through the lamps of this screen tile. In the body: k = place in uL, v and d = way to the lamp, f = its strength here.
    const lamps = body => `
  ivec2 t=ivec2(gl_FragCoord.xy/uTile);t.x*=TEX;
  bool go=true;
  for(int i=0;i<TEX&&go;i++){
    uvec4 id=texelFetch(uTiles,ivec2(t.x+i,t.y),0);
    for(int j=0;j<4;j++){
      uint n=id[j];if(n==255u){go=false;break;}
      int k=int(n)*4;vec2 v;float d;
      float f=reach(k,P,v,d);
      if(f<=.0004)continue;
      ${body}
    }
  }`;

    // What lies at pixel p: used by the full pass and by the half size lamp pass.
    const SURFACE = `
  vec4 A=texelFetch(uA,p,0),B=texelFetch(uB,p,0),E=texelFetch(uC,p,0);
  float h=B.b*96.,wet=A.a*(E.a>.65?.4:1.); // cars get wet paint, but they are no puddles that mirror the sky
  vec2 P=place(uv,h);
  float gloss=smoothstep(.17,.66,wet); // damp land stays below this and never shines
  vec3 N;N.xy=(B.xy*255.-128.)/127.;
  float pool=smoothstep(.5,.85,wet)*step(h,30.); // the film of rain on a road stays below .5
  vec2 rip=vec2(0.);
#if WAVES
  if(pool>0.){ // slow, broad ripples, in standing water only: a wet road is smooth
    rip=(texture(uNoise,P*.015+uMisc.z*vec2(.05,.04)).ba+texture(uNoise,P*.018-uMisc.z*vec2(.04,.05)).ba-1.)*(.05+.07*uMisc.y)*pool;
  }
  N.xy=mix(N.xy*(1.-.45*wet),rip,pool*.85);
#else
  N.xy*=(1.-.45*wet)*(1.-.85*pool);
#endif
  N.z=sqrt(max(.05,1.-dot(N.xy,N.xy)));
  N=normalize(N);
  float rough=clamp(mix(B.a,.13,gloss*.92),.1,1.);
  // The eye looks down from the south, a little tilted, so that lights draw streaks in wet ground as in a street at night.
  vec3 V=normalize(vec3((.5-uv.x)*.5,.55+(uv.y-.5)*.25,1.));
  float a2=rough*rough;a2*=a2;
  float vis=1./(4.*(rough+.5)),F0=mix(.05*smoothstep(.9,.4,B.a),.15,gloss); // dry rough ground has no shine at all
  vec3 streak=vec3(1.,mix(1.,.22,gloss),1.);
  float ao=geo.g;`;
    const LAMP = `
      vec4 col=uL[k+1];float lz=uL[k].z-h;
      float haze=uL[k+3].y;
      f*=smoothstep(-12.-34.*smoothstep(.75,.35,N.z),-2.,lz)*mix(ao,1.,.3); // upright trunks and walls catch lamps far below their top
      vec3 L=normalize(vec3(v,max(lz,1.)+d*.42));
      vec3 H=normalize((normalize(vec3(v,max(lz,3.)))+V)*streak);
      // Close to a lamp its mirror image spreads to a soft wet shine; a small sharp one would only be loose dots in this small picture.
      float near=smoothstep(30.,8.,d),wide=mix(max(a2,.004),.2,near);
      float nh=max(dot(N,H),0.),q=nh*nh*(wide-1.)+1.;
      vec3 shine=col.rgb*f*min(wide/(q*q)*vis,mix(1.1,.14,near))*F0;
      if(uL[k+2].z>-1.5)shine*=1.-.45*smoothstep(.3,.6,gloss); // the mirror light of a beam goes forwards, away from the eye
      // On a smooth film of water every lamp draws a long soft streak towards the viewer, down the screen.
      if(gloss>.3&&v.y<0.){
        float s=-v.y,x=v.x/(1.3+s*.055);
        shine+=col.rgb*f*(gloss-.3)*exp(-x*x-s*.035)*smoothstep(0.,5.,s)*(uL[k+2].z>-1.5?.12:1.1*smoothstep(56.,80.,uL[k].w)); // headlights shine forwards; small lamps are mirrored below
      }`;

    // Half size: the sum of all lamps, their common direction (so the full pass can still use its fine normals), and their shine.
    const FS_LAMPS = HEAD + '#define WAVES 1\n' + LIGHTS + `
uniform sampler2D uA,uB,uC,uGeo,uNoise,uPrev;uniform vec4 uMisc,uPrevView,uWind; // uMisc: fog, rain, time, fill
uniform vec3 uAmb,uSunRgb;uniform float uDiv;
layout(location=0) out vec4 o;layout(location=1) out vec4 oDir;layout(location=2) out vec4 oSpec;layout(location=3) out vec4 oHigh;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy*uDiv);
  vec2 uv=(vec2(p)+.5)/uRes;
  vec4 geo=textureLod(uGeo,uv,0.);
  readShadows(uv);
  ${SURFACE}
  vec3 sum=vec3(0.),dir=vec3(0.),spec=vec3(0.);float w=.0001,mist=0.;
  ${lamps(LAMP + `
      vec3 c=col.rgb*f;float y=dot(c,vec3(.35,.45,.2));
      sum+=c;dir+=L*y;w+=y;spec+=shine;mist+=y*haze;`)}
  float film=smoothstep(.3,.6,gloss)*step(h,3.)*(1.-pool);vec3 glow=vec3(0.);
  spec/=1.+(1.1+10.*smoothstep(.3,.6,gloss)*step(h,3.))*dot(spec,vec3(.3,.59,.11)); // headlights that overlap must leave the asphalt dark
  // Everything small that glows draws a long narrow streak down a wet road: walk up the screen and collect it.
  if(gloss>.3&&h<3.){
    vec3 g=vec3(0.);float up=44./float(STREAK)/uView.w,side=.3/uView.z;
    for(int i=1;i<=STREAK;i++){
      float s=float(i)/float(STREAK);vec2 u=uv+vec2((float(i&1)*2.-1.)*side*(1.+3.*s),up*float(i));if(u.y>1.)break;
      vec3 e=textureLod(uC,u,0.).rgb;g+=e*e*exp(-s*2.2)*(1.-s*s);
    }
    glow=g*(44./float(STREAK))*smoothstep(.3,.6,gloss)*mix(.27,.07,pool)*mix(.2,1.,uMisc.y)*(.25+1.5*texture(uNoise,P*vec2(.013,.06)).r);
  }
  spec+=glow;
  vec4 n1=texture(uNoise,P*.021+uWind.xy),n2=texture(uNoise,P*.0047+uWind.zw);
  // Wet ground mirrors the pale sky between the clouds, and what stands behind it, taken from the soft picture of the last frame.
  if(wet>.25){
    vec3 m=vec3(0.);
    vec2 g=(vec2(uv.x,1.-uv.y)-.5)*1.1+vec2(0.,-.8);
    for(int i=0;i<REFLECT;i++){
      vec2 w=P+g*(6.+14.*float(i))+rip*22.;
      vec2 u=(w-uPrevView.xy)/uPrevView.zw;u.y=1.-u.y;
      m+=textureLod(uPrev,clamp(u,.004,.996),0.).rgb;
    }
    m/=float(REFLECT);float bright=max(m.r,max(m.g,m.b)); // lamps and fire, not the dull ground around them
    spec+=m*gloss*(.035+.06*pool)*bright/(bright+1.2);
    spec+=uAmb*gloss*(1.-pool)*ao*.05*(.4+n1.b);
    spec+=uAmb*pool*ao*(.02+.26*smoothstep(.55,.9,n2.r*.7+n1.r*.35+rip.x*.4));
  }

  // Drifting fog, with the beams of the lamps in it. It stays away from everything the player must see.
  float fogN=n1.r*.55+n2.r*.9;
  float fog=clamp(uMisc.x*exp(-h*.022)*(.45+fogN*fogN*.9),0.,.8);
  fog*=1.-.92*smoothstep(.2,.7,E.a);
  spec+=(sum*mist/w/(1.+(.35+.6*film)*mist)+uSunRgb*geo.r*.25)*fog*(.016+.06*fogN*fogN);
  o=vec4(sum,1.);oDir=vec4(dir/w*.5+.5,fog*.16);oSpec=vec4(clamp(spec,0.,60.),1.);oHigh=vec4(B.b);
}`;

    // The lamp pass is a quarter of the size. Where the four lamp pixels around lie at very different heights (car against road),
    // only the one at the right height is used, so that light does not leak over edges.
    const FS_SHADE = HEAD + '#define WAVES 0\n' + PLACE + `
uniform sampler2D uA,uB,uC,uGeo,uSum,uDir,uShine,uHigh,uNoise;
vec2 edgeAware(vec2 uv,float h){
  if(abs(textureLod(uHigh,uv,0.).r*96.-h)<1.6)return uv; // flat around here: nearly every pixel
  ivec2 m=textureSize(uHigh,0);vec2 q=uv*vec2(m)-.5;ivec2 b=ivec2(floor(q));
  float best=1e3;vec2 at=vec2(0.);
  for(int i=0;i<4;i++){
    ivec2 k=clamp(b+ivec2(i&1,i>>1),ivec2(0),m-1);
    vec2 r=vec2(k)-q;float e=abs(texelFetch(uHigh,k,0).r*96.-h)+dot(r,r)*.5;
    if(e<best){best=e;at=vec2(k)+.5;}
  }
  return at/vec2(m);
}
uniform vec4 uSun,uFocus;
uniform vec3 uAmb,uSunRgb,uFogRgb;uniform vec4 uMisc; // w = weak light around the player's car
uniform float uDay;
out vec4 o;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec2 uv=gl_FragCoord.xy/uRes;
  vec4 geo=textureLod(uGeo,uv,0.);
  ${SURFACE}
  float focus=E.a;
  vec3 alb=A.rgb*A.rgb*mix(mix(1.,.62,wet)*(1.-.35*smoothstep(.3,.6,gloss)),.4,pool);

  vec3 dif=uAmb*(.55+.45*N.z)*ao,spec=vec3(0.);
  vec2 lv=edgeAware(uv,h);
  vec3 shine=textureLod(uShine,lv,0.).rgb,lamp=textureLod(uSum,lv,0.).rgb;lamp/=1.+.7*smoothstep(.3,.6,gloss)*dot(lamp,vec3(.3,.59,.11));vec4 D=textureLod(uDir,lv,0.);
  float fill=uMisc.w*exp(-dot(P-uFocus.xy,P-uFocus.xy)*uFocus.z);
  dif+=fill*uFocus.w*ao;

  {vec3 L=normalize(vec3(uSun.xy,uSun.z));
   float s=geo.r;
   vec3 c=uSunRgb*s;
   dif+=c*max(dot(N,L),0.);
   if(F0>.001){vec3 H=normalize(L+V);float nh=max(dot(N,H),0.),q=nh*nh*(a2-1.)+1.;
   spec+=c*min(a2/(q*q)*vis,3.)*F0*.5;}}
  dif+=lamp*max(dot(N,D.rgb*2.-1.)*.88+.12,0.);
  vec3 c=alb*dif+spec;

#if REFLECT>1
  // Wet grit: tiny grains catch the lamps and wink as the eye moves.
  if(gloss>.02&&h<3.){
    float grain=texture(uNoise,P*.019,-1.).g*texture(uNoise,P*.0253+uv*.35,-1.).g;
    c+=lamp*gloss*(1.-pool)*smoothstep(.42,.75,grain)*.27;
    // Standing water: broad, soft changes in the shine.
    shine*=1.-pool*.6*(1.-1.4*smoothstep(.3,.8,texture(uNoise,P*.012+uv*.05).r));
  }
#endif

  // What the player must see never drowns: a low cold light on it, and a rim where the surface turns away.
  float side=dot(N,normalize(vec3(uSun.xy,.35))),rim=smoothstep(.25,.75,1.-N.z)*max(dot(normalize(N.xy+1e-4),uSun.xy)*.75+.25,0.);
  c=mix(c,c*clamp(.35+1.1*side,.3,1.3),focus*.7*step(4.,h)*(1.-.6*uDay));
  c+=(1.-.75*uDay)*focus*uFocus.w*((alb*.6+.008)*mix(.9,.34,smoothstep(.3,.6,focus))*max(side+.15,.12)+vec3(.62,.78,1.)*rim*.15*focus);

  c+=E.rgb*E.rgb*4.;

  c=mix(c,uFogRgb*(.35+.65*ao),D.a)+shine;
  o=vec4(clamp(c,0.,200.),1.);
}`;

    const FS_SMOKE = HEAD + LIGHTS + `
uniform vec3 uAmb,uSunRgb;uniform vec4 uSun;uniform float uDay;
layout(location=0) out vec4 o;layout(location=1) out vec4 oDir;
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  readShadows(uv);
  vec2 P=place(uv,8.);
  vec3 c=uAmb*1.2;vec2 dir=vec2(0.);float sum=dot(c,vec3(.3,.5,.2));
  {float s=1.-sh[0].r*.7;vec3 l=uSunRgb*s*.7;float y=dot(l,vec3(.3,.5,.2));c+=l;dir+=uSun.xy*y*.8;sum+=y;}
  c*=1.-.7*uDay; // the effects add sky and sun themselves
  ${lamps(`
      vec3 l=uL[k+1].rgb*f;
      float y=dot(l,vec3(.3,.5,.2));
      c+=l*.8;dir+=v/(d+8.)*y;sum+=y;`)}
  o=vec4(min(c,vec3(60.)),1.);oDir=vec4(dir/max(sum,.001)*.5+.5,0.,1.);
}`;

    const FS_DOWN = HEAD + `
uniform sampler2D uT;uniform vec2 uRes,uStep;uniform float uFirst;out vec4 o;
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;vec3 s=vec3(0.);float w=0.;
  for(int i=0;i<5;i++){
    vec2 k=i==4?vec2(0.):vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.);
    vec3 c=textureLod(uT,uv+k*uStep,0.).rgb;
    float q=(i==4?2.:1.)/(1.+uFirst*max(c.r,max(c.g,c.b)));s+=c*q;w+=q;
  }
  o=vec4(clamp(s/w,0.,60.),1.);
}`;

    const FS_UP = HEAD + `
uniform sampler2D uT;uniform vec2 uRes,uStep;uniform float uGain;out vec4 o;
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;vec3 s=vec3(0.);
  for(int i=0;i<4;i++)s+=textureLod(uT,uv+(vec2(float(i&1),float(i>>1))*2.-1.)*uStep,0.).rgb;
  o=vec4(s*.25*uGain,1.);
}`;

    const FS_FINISH = HEAD + `
uniform sampler2D uT,uBloom,uNoise,uC;uniform vec2 uRes,uOrg,uInner;uniform float uSharp; // uRes: on the canvas, uInner: size of the drawn scene
uniform vec4 uFilm; // exposure, bloom, contrast, saturation
uniform vec3 uShadowTint,uLightTint;uniform vec4 uMore; // vignette, grain, seed x, seed y
uniform vec4 uHaze[8];uniform int uHazes;uniform float uTime;
uniform vec4 uView;uniform vec3 uInk,uPaint;uniform float uTube,uLift; // two colours of the place; strength of the tube screen
out vec4 o;
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
void main(){
  vec2 f=gl_FragCoord.xy-uOrg,uv=f/uRes,e=1./uInner,v0=uv-.5;
  for(int i=0;i<uHazes;i++){ // hot air: x, y, radius in screen heights, strength
    vec2 k=uv-uHaze[i].xy;k.x*=uRes.x/uRes.y;
    float q=1.-dot(k,k)/(uHaze[i].z*uHaze[i].z);
    if(q>0.)uv+=(texture(uNoise,k*3.+vec2(0.,-uTime*.55)).ba-.5)*q*uHaze[i].w*.012;
  }
  vec3 c=textureLod(uT,uv,0.).rgb;
  float car=smoothstep(.55,.7,textureLod(uC,uv,0.).a); // cars and pickups: crisper, and less glow over them
#if AA
  vec3 cn=textureLod(uT,uv+vec2(0.,e.y),0.).rgb,cs=textureLod(uT,uv-vec2(0.,e.y),0.).rgb;
  vec3 ce=textureLod(uT,uv+vec2(e.x,0.),0.).rgb,cw=textureLod(uT,uv-vec2(e.x,0.),0.).rgb;
  vec4 q4=vec4(lum(cn),lum(cs),lum(ce),lum(cw))*uFilm.x;q4/=1.+q4;
  float n=q4.x,s=q4.y,r=q4.z,l=q4.w,m=lum(c)*uFilm.x;m/=1.+m;
  float hi=max(m,max(max(n,s),max(r,l))),lo=min(m,min(min(n,s),min(r,l)));
  vec3 k0=min(c,min(min(cn,cs),min(ce,cw))),k1=max(c,max(max(cn,cs),max(ce,cw))),soft=(cn+cs+ce+cw)*.25;
  bool edge=hi-lo>max(.035,hi*.22);
  if(edge){ // steps are smoothed along the edge, then the edge is made crisp across
    vec2 g=vec2(n-s,l-r);
    float q=length(g);
    if(q>.004){g*=e/q;c=mix(c,(textureLod(uT,uv+g,0.).rgb+textureLod(uT,uv-g,0.).rgb)*.5,.6-.25*car);}
  }
  c+=(c-soft)*uSharp*(4.+4.*car);
  c=edge?clamp(c,k0*.92,k1*1.04):clamp(c,k0*.8,k1*1.15);
  { // worn tube: colours part a little towards the corners
    float k=v0.x*dot(v0,v0)*uTube*7.;
    c.r=mix(c.r,k>0.?ce.r:cw.r,min(abs(k),1.)*.8);c.b=mix(c.b,k>0.?cw.b:ce.b,min(abs(k),1.)*.8);
  }
#endif
  vec3 b=textureLod(uBloom,uv,0.).rgb;
  c+=max(b-.02/uFilm.x,0.)*uFilm.y*(1.-.6*car);
  vec2 v=f/uRes-.5;v.x*=min(uRes.x/uRes.y,1.8)*.72;
  c*=uFilm.x*(1.-uMore.x*smoothstep(.12,.75,dot(v,v)*1.9));
  {float l=lum(c);c*=(l+.001)/(l+.0055);} // blacks stay black under the raised exposure
  // Film curve: soft toe, long shoulder, bright light turns pale.
  float mx=max(c.r,max(c.g,c.b));
  c=mix(c,vec3(mx),clamp((mx-1.5)*.05,0.,.45));
  c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
  float y=lum(c);
  c=mix(vec3(y),c,uFilm.w);
  c*=mix(uShadowTint,uLightTint,smoothstep(0.,.45,y));
  // Few, strong colours per place: grey and dirty tones lean to the two paints of the place, neon and fire keep their own.
  float grey=1.-smoothstep(.15,.6,(max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)))/max(max(c.r,max(c.g,c.b)),.02));
  c=mix(c,y*mix(uInk,uPaint,smoothstep(.01,.30,y)),.12+.38*grey);
  c=pow(clamp(c,0.,1.),vec3(1./2.2));
  c=mix(c,c*c*(3.-2.*c),uFilm.z);
  // For a dim screen: the dark middle tones come up, the deepest blacks stay, the brightest hold back a little.
  // How much is judged mostly from the light around (the bloom picture), so that paint and texture keep their contrast.
  {float l=lum(c),x=lum(b)*uFilm.x*.3,g=mix(l,sqrt(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14)),.7);
   c*=1.+.55*exp(-g*g*30.)*smoothstep(.01,.11,l)-.15*smoothstep(.2,.6,l)*(1.-.6*smoothstep(.75,1.,l));}
  if(uLift>0.){float l=lum(c);c=mix(c,c*(2.-l),uLift);c=max(mix(vec3(lum(c)),c,1.+.35*uLift),0.);} // sunny day: the middle tones come up, black and white stay
  // Painted: tones in soft steps with a brushed edge, lying still on the ground.
  vec2 w=uView.xy+vec2(uv.x,1.-uv.y)*uView.zw;
  vec4 stroke=texture(uNoise,w*vec2(.045,.075));float brush=stroke.r*.7+stroke.b*.3-.5;
  float l1=lum(c)+1e-4,l2=l1*13.+brush*1.1,step1=(floor(l2)+smoothstep(.25,.75,fract(l2))-brush*.7)/13.;
  c*=mix(1.,clamp(step1/l1,.7,1.35),.55);
  if(uTube>0.){ // scan structure, weaker in bright light so that nothing gets lost
    float s=.5+.5*cos(f.y*6.2832/max(3.,floor(uRes.y/300.)));
    c*=1.+uTube*(.10-.26*s)*(1.-.6*lum(c));
  }
  float g=texture(uNoise,f/256.+uMore.zw).g-.5;
  c+=g*uMore.y*(1.-.6*c);
  o=vec4(c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1.);
}`;

    // ------------------------------------------------------------------ sky presets

    // amb: light from the whole sky. sun: sun or moon. slope: its height (low = long shadows). exp: exposure.
    const TIMES = {
        // Prototype only: the daylight presets of the light job take its place.
        raceday: { day: 1, amb: [.42, .45, .48], sun: [3.35, 2.95, 2.30], slope: .85, fog: .06, haze: [.48, .48, .46], exp: 1.04, warm: 1, lamp: .5, beams: 0 }, // the same as `day` of the day plan
        dusk: { amb: [.044, .058, .098], sun: [.36, .20, .14], slope: .34, fog: .36, haze: [.058, .062, .084], exp: 1.5, warm: 0 },
        lowsun: { amb: [.046, .056, .088], sun: [.66, .33, .14], slope: .30, fog: .28, haze: [.092, .070, .060], exp: 1.35, warm: 1 },
        moon: { amb: [.049, .063, .100], sun: [.17, .24, .40], slope: .62, fog: .42, haze: [.040, .055, .085], exp: 1.75, warm: 0 },
        // Rain at night: dark, but the road, its edges and the other cars must be seen. The lamps do most of it.
        storm: { amb: [.125, .148, .185], sun: [.17, .21, .27], slope: .80, fog: .34, haze: [.058, .070, .086], exp: 1.8, warm: 0, lamp: 1.2, beams: 1.4 },
        blizzard: { amb: [.056, .070, .098], sun: [.13, .17, .25], slope: .75, fog: .60, haze: [.090, .108, .140], exp: 1.3, warm: 0 },
        dust: { amb: [.066, .056, .050], sun: [.66, .34, .13], slope: .36, fog: .70, haze: [.150, .092, .048], exp: 1.3, warm: 1 },
        night: { amb: [.043, .055, .092], sun: [.12, .17, .31], slope: .60, fog: .40, haze: [.030, .042, .072], exp: 1.85, warm: 0 },
        nightsnow: { amb: [.038, .052, .088], sun: [.10, .15, .27], slope: .70, fog: .56, haze: [.055, .074, .115], exp: 1.5, warm: 0 },
        nightrain: { amb: [.100, .122, .165], sun: [.14, .18, .26], slope: .70, fog: .36, haze: [.036, .048, .070], exp: 1.95, warm: 0, lamp: 1.2, beams: 1.4 },
        // By day the sun is a hundred times a lamp in truth; here about ten times, so that fire and neon still show.
        day: { day: 1, lift: 0.42, amb: [.42, .45, .48], sun: [3.35, 2.95, 2.30], slope: .85, fog: .06, haze: [.48, .48, .46], exp: 1.04, warm: 1, lamp: .5, beams: 0 },
        highsun: { day: 1, lift: 0.36, amb: [.40, .44, .50], sun: [3.10, 2.84, 2.36], slope: 1.35, fog: .03, haze: [.50, .53, .54], exp: 1.06, warm: 1, lamp: .5, beams: 0 }, // go-karts: noon in summer, short shadows
        longday: { day: 1, lift: 0.42, amb: [.38, .40, .44], sun: [3.60, 2.88, 1.95], slope: .52, fog: .07, haze: [.52, .48, .40], exp: 1.04, warm: 1, lamp: .5, beams: 0 },
        overcast: { day: 1, lift: 0.32, amb: [.90, .95, 1.0], sun: [1.00, 1.00, .98], slope: 1.0, fog: .17, haze: [.54, .56, .58], exp: 1.02, warm: 0, lamp: .6, beams: 0 },
        rainday: { day: .9, lift: 0.14, amb: [.56, .63, .72], sun: [.70, .74, .78], slope: .9, fog: .18, haze: [.36, .40, .44], exp: 1.06, warm: 0, lamp: .9, beams: .35 },
        gold: { day: .9, lift: 0.46, amb: [.32, .32, .36], sun: [3.95, 2.45, 1.20], slope: .40, fog: .10, haze: [.54, .41, .27], exp: 1.10, warm: 1, lamp: .6, beams: 0 },
        snowday: { day: 1, lift: 0.3, amb: [.58, .64, .73], sun: [1.95, 1.85, 1.65], slope: .75, fog: .15, haze: [.58, .61, .66], exp: 1.02, warm: 0, lamp: .6, beams: .2 },
        dustday: { day: 1, lift: 0.4, amb: [.42, .39, .35], sun: [2.65, 2.05, 1.30], slope: .60, fog: .30, haze: [.62, .49, .34], exp: 1.02, warm: 1, lamp: .6, beams: 0 }
    };
    // ink, paint: the colours that dark and lit grey things lean to. tint: the air of the place. gain: bright ground (snow, sand) needs less light. ang: where the sun stands (radians, y down).
    // times: the three races of the class, when the track data does not say night, rain, snow or dust.
    const PLACES = {
        forest: { ink: [0.8, 0.98, 1.22], paint: [1.1, 1.0, 0.86], tint: [.98, .99, 1.03], gain: 1.05, fog: 1.25, ang: -2.35, times: ['dusk', 'moon', 'lowsun'] },
        farm: { ink: [0.92, 0.94, 1.16], paint: [1.18, 0.99, 0.74], tint: [1.06, .98, .92], gain: 1, fog: 1, ang: -2.75, times: ['lowsun', 'moon', 'dusk'] },
        field: { ink: [0.78, 0.98, 1.24], paint: [1.08, 1.02, 0.84], tint: [1.00, 1.00, .98], gain: 1, fog: .9, ang: -.55, times: ['moon', 'dusk', 'lowsun'] },
        circuit: { ink: [0.92, 0.98, 1.12], paint: [1.08, 1.0, 0.88], tint: [1.02, 1.0, .97], gain: 1, fog: .6, ang: -2.3, times: ['moon', 'dusk', 'moon'] },
        club: { ink: [0.96, 0.9, 1.24], paint: [1.12, 0.98, 0.9], tint: [1.00, .96, 1.06], gain: 1, fog: .95, ang: -2.2, times: ['dusk', 'moon', 'dusk'] },
        quarry: { ink: [0.98, 0.96, 1.06], paint: [1.18, 0.98, 0.76], tint: [1.05, .98, .90], gain: .92, fog: 1.1, ang: -2.6, times: ['lowsun', 'dusk', 'moon'] },
        stadium: { ink: [0.98, 0.86, 1.34], paint: [1.1, 0.96, 1.0], tint: [1.04, .94, 1.12], gain: 1, fog: 1.1, ang: -2.0, times: ['dusk', 'moon', 'night'] },
        mountain: { ink: [0.8, 1.0, 1.18], paint: [1.02, 1.0, 0.96], tint: [.92, 1.00, 1.10], gain: 1, fog: 1.2, ang: -.8, times: ['dusk', 'storm', 'moon'] },
        winter: { ink: [0.74, 0.96, 1.34], paint: [0.98, 1.0, 1.03], tint: [.90, 1.00, 1.14], gain: .74, fog: .9, ang: -2.5, times: ['moon', 'dusk', 'moon'] },
        alpine: { ink: [0.8, 0.9, 1.42], paint: [1.04, 0.99, 0.98], tint: [.88, .98, 1.18], gain: .76, fog: .9, ang: -2.2, times: ['night', 'night', 'night'] },
        desert: { ink: [1.1, 0.88, 1.02], paint: [1.24, 0.97, 0.66], tint: [1.10, .96, .84], gain: .84, fog: .85, ang: -2.8, times: ['lowsun', 'dusk', 'lowsun'] }
    };

    // The sky of a place. sunDir points from the ground to the sun or moon; its z is the slope: shadow length = height / z.
    function skyOf(theme, time, weather) {
        const p = PLACES[theme] || PLACES.forest, t = TIMES[time] || TIMES.dusk, g = p.gain, day = t.day || 0;
        const grey = a => { const m = (a[0] + a[1] + a[2]) / 3; return a.map(v => m + (v - m) * .3); }; // only a hint of colour in the air
        const soot = a => [a[0] * 1.03, a[1] * .98, a[2]];
        const mul = (a, k) => [a[0] * p.tint[0] * k, a[1] * p.tint[1] * k, a[2] * p.tint[2] * k];
        const wet = weather === 'rain';
        const plain = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k * day); // by day things keep more of their own colours
        return {
            theme, time, weather: weather || null, day, lamp: t.lamp === undefined ? 1 : t.lamp, beams: t.beams === undefined ? 1 : t.beams,
            ambient: soot(mul(grey(t.amb), g * 1.05)), sunDir: [Math.cos(p.ang), Math.sin(p.ang), t.slope], sunRgb: mul(t.warm ? t.sun : grey(t.sun), g),
            fogRgb: mul(grey(t.haze), 1), fog: Math.min(1, t.fog * p.fog), exposure: t.exp * 1.55,
            lift: (t.lift || 0) * (g < .9 ? .45 : theme === 'mountain' ? .6 : 1), // snow, sand and pale asphalt are bright already
            bloom: (wet ? .115 : .095) * (1 - .6 * day), contrast: .42, saturation: (t.warm ? .94 : .90) + .07 * day,
            shadowTint: t.warm ? [.98, .98, 1.05] : [.97, .98, 1.06], lightTint: t.warm ? [1.05, 1.0, .93] : [1.02, 1.0, .98],
            vignette: .55 - .43 * day, grain: .028, fill: .10 * (1 - .8 * day), storm: wet, ink: plain(p.ink, [1, .99, .97], .8), paint: plain(p.paint, [1.02, 1, .95], .6)
        };
    }
    function skyFor(track) {
        if (track.theme === 'circuit' && track.time === undefined && !track.night) return skyOf(track.theme, 'raceday', track.weather); // until a day plan sets track.time
        const p = PLACES[track.theme] || PLACES.forest, w = track.weather;
        const time = TIMES[track.time] ? track.time : track.darkNight ? (w === 'snow' ? 'nightsnow' : w === 'rain' ? 'nightrain' : 'night')
            : w === 'rain' ? 'storm' : w === 'snow' ? 'blizzard' : w === 'dust' ? 'dust' : p.times[(track.index || 0) % 3];
        return skyOf(track.theme, time, w);
    }

    // ------------------------------------------------------------------ the renderer

    let gl = null, quality = 2, Q = QUALITY[2];
    let prog = null, noise = null, vao = null, shadowVao = null, shadowBuf = null, ubo = null, tileTex = null, black = null;
    let T = null; // targets of the present size
    const slots = [];
    const shadowData = new Float32Array(16 * 1400);
    const lightData = new Float32Array(MAX_LIGHTS * 16);
    const hazeData = new Float32Array(32);
    let tileData = new Uint8Array(0), tileFill = new Uint8Array(0), tileW = 0, tileH = 0;
    const picked = [];
    const stats = { lights: 0, shadowLights: 0, casters: 0, shadowQuads: 0, dropped: 0 };
    let error = '';

    // Shaders are compiled by the browser in the background: start() hands them over, use() asks for the result at first use.
    function start(vs, fs, defines) {
        const p = gl.createProgram(), shaders = [];
        for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs.replace('es\n', 'es\n' + (defines || ''))]]) {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            gl.attachShader(p, s);
            shaders.push(s);
        }
        gl.linkProgram(p);
        return { p, u: null, shaders };
    }
    function complete(x) {
        if (x.u) return x;
        const p = x.p, u = {};
        if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
            throw new Error(x.shaders.map(s => gl.getShaderInfoLog(s)).join(' ') + gl.getProgramInfoLog(p));
        }
        x.shaders.forEach(s => gl.deleteShader(s));
        const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < n; i++) {
            const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
            u[name] = gl.getUniformLocation(p, name);
        }
        const block = gl.getUniformBlockIndex(p, 'Lights');
        if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
        x.u = u;
        return x;
    }

    let common = null, sets = [], parallel = null, wanted = 2;
    function startSet(n) {
        if (sets[n]) return;
        const q = QUALITY[n];
        const d = `#define PANELS ${q.panels}\n#define TEX ${q.tex}\n#define AO ${q.ao}\n#define MARCH ${q.march}\n#define AA ${q.aa}\n#define REFLECT ${q.reflect}\n#define STREAK ${q.streak}\n`;
        sets[n] = {
            geo: start(VS_FULL, FS_GEO, d), lamps: start(VS_FULL, FS_LAMPS, d), shade: start(VS_FULL, FS_SHADE, d),
            smoke: start(VS_FULL, FS_SMOKE, d), finish: start(VS_FULL, FS_FINISH, d)
        };
    }
    const isReady = n => !!sets[n] && (!parallel || Object.values(sets[n]).every(x => x.u || gl.getProgramParameter(x.p, parallel.COMPLETION_STATUS_KHR)));
    function takeSet(n) {
        prog = { ...common, ...sets[n] };
        for (const k in prog) complete(prog[k]);
        quality = n;
        Q = QUALITY[n];
    }

    function texture(internal, w, h, format, type, filter, wrap, data) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
        return t;
    }

    function target(w, h, kinds, depth) {
        const f = gl.createFramebuffer(), tex = [];
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        kinds.forEach((k, i) => {
            const t = k === 'hdr' ? texture(gl.R11F_G11F_B10F, w, h, gl.RGB, gl.HALF_FLOAT, gl.LINEAR)
                : texture(gl.RGBA8, w, h, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
            tex.push(t);
        });
        let rb = null;
        if (depth) {
            rb = gl.createRenderbuffer();
            gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
            gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
        }
        gl.drawBuffers(kinds.map((k, i) => gl.COLOR_ATTACHMENT0 + i));
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('Frame buffer not complete');
        return { f, tex, rb, w, h };
    }
    function drop(t) {
        t.tex.forEach(x => gl.deleteTexture(x));
        if (t.rb) gl.deleteRenderbuffer(t.rb);
        gl.deleteFramebuffer(t.f);
    }
    function dropTargets() {
        if (T) [T.g, T.hdr, T.geo, T.geo2, T.smoke, T.lamps, ...T.shadow].forEach(drop);
        T = null;
        slots.forEach(s => s && s.chain.forEach(drop));
        slots.length = 0;
    }

    function setSize(w, h) {
        if (T && Math.abs(T.w - w) < 3 && Math.abs(T.h - h) < 3 && T.q === quality) return; // two halves may differ by a pixel
        dropTargets();
        const hw = Math.max(1, Math.ceil(w / Q.div)), hh = Math.max(1, Math.ceil(h / Q.div));
        T = {
            w, h, q: quality, g: target(w, h, ['c', 'c', 'c'], true), hdr: target(w, h, ['hdr']),
            geo: target(hw, hh, ['c']), geo2: target(hw, hh, ['c']), shadow: [],
            smoke: target(Math.max(1, w >> 3), Math.max(1, h >> 3), ['hdr', 'c'])
        };
        T.lamps = target(Math.ceil(w / Q.lamps), Math.ceil(h / Q.lamps), ['hdr', 'c', 'hdr', 'c']);
        for (let i = 0; i < Q.panels; i++) T.shadow.push(target(hw, hh, ['c']));
        tileW = Math.ceil(w / TILE);
        tileH = Math.ceil(h / TILE);
        tileData = new Uint8Array(tileW * tileH * Q.tex * 4);
        tileFill = new Uint8Array(tileW * tileH);
        if (tileTex) gl.deleteTexture(tileTex);
        tileTex = texture(gl.RGBA8UI, tileW * Q.tex, tileH, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, gl.NEAREST);
    }
    // The bloom chain belongs to one player, because wet ground mirrors that player's last frame.
    function slotOf(view) {
        const i = view.slot | 0;
        if (!slots[i]) {
            const chain = [];
            for (let k = 0, d = Q.bloom0; k < Q.levels; k++, d *= 2) chain.push(target(Math.max(2, Math.round(T.w / d)), Math.max(2, Math.round(T.h / d)), ['hdr']));
            slots[i] = { chain, seen: null, now: [0, 0, 1, 1], sky: null };
        }
        return slots[i];
    }

    // Tiling cloud noise: r soft clouds, g fine grain, b and a the slope of small waves.
    function makeNoise() {
        const n = 256, a = new Uint8Array(n * n * 4);
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const layer = cells => {
            const g = new Float32Array(cells * cells).map(rnd), f = new Float32Array(n * n);
            for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
                const u = x / n * cells, v = y / n * cells, i = u | 0, j = v | 0;
                let s = u - i, t = v - j;
                s = s * s * (3 - 2 * s);
                t = t * t * (3 - 2 * t);
                const i1 = (i + 1) % cells, j1 = (j + 1) % cells;
                f[y * n + x] = (g[j * cells + i] * (1 - s) + g[j * cells + i1] * s) * (1 - t) + (g[j1 * cells + i] * (1 - s) + g[j1 * cells + i1] * s) * t;
            }
            return f;
        };
        const l = [4, 8, 16, 32, 64].map(layer), wave = layer(20), wave2 = layer(44);
        const hAt = (x, y) => { const i = (y & 255) * n + (x & 255); return wave[i] + wave2[i] * .5; };
        const byte = v => Math.max(0, Math.min(255, v));
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const i = y * n + x;
            const c = l[0][i] * .42 + l[1][i] * .27 + l[2][i] * .16 + l[3][i] * .1 + l[4][i] * .05;
            a[i * 4] = byte(((c - .5) * 1.9 + .5) * 255);
            a[i * 4 + 1] = rnd() * 255;
            a[i * 4 + 2] = byte(127.5 + (hAt(x + 1, y) - hAt(x - 1, y)) * 520);
            a[i * 4 + 3] = byte(127.5 + (hAt(x, y + 1) - hAt(x, y - 1)) * 520);
        }
        const t = texture(gl.RGBA8, n, n, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT, a);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        return t;
    }

    // Optional: starts the shaders early, so that the browser compiles while other files load. init() then waits only for the rest.
    function prepare(core) {
        if (gl) dispose();
        gl = core.gl || core;
        parallel = gl.getExtension('KHR_parallel_shader_compile');
        common = { shadow: start(VS_SHADOW, FS_SHADOW), blur: start(VS_FULL, FS_GEOBLUR), down: start(VS_FULL, FS_DOWN), up: start(VS_FULL, FS_UP) };
        startSet(wanted);
    }
    function init(core) {
        try {
            error = '';
            if (!gl || gl !== (core.gl || core) || vao) prepare(core);
            if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('No float colour buffers');
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            noise = makeNoise();
            black = texture(gl.RGBA8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, 0, new Uint8Array(4));
            vao = gl.createVertexArray();
            shadowVao = gl.createVertexArray();
            shadowBuf = gl.createBuffer();
            gl.bindVertexArray(shadowVao);
            for (let i = 0; i < 4; i++) {
                gl.enableVertexAttribArray(i);
                gl.vertexAttribDivisor(i, 1);
            }
            ubo = gl.createBuffer();
            gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
            gl.bufferData(gl.UNIFORM_BUFFER, lightData.byteLength, gl.DYNAMIC_DRAW);
            clean();
            startSet(wanted);
            takeSet(wanted);
            for (let n = 0; n < 3; n++) startSet(n);
            return true;
        } catch (e) {
            error = String(e.message || e);
            if (root.console) root.console.warn('raceLight: ' + error);
            gl = null;
            return false;
        }
    }
    function dispose() {
        if (!gl) return;
        dropTargets();
        [common, ...sets].forEach(set => { for (const k in set) gl.deleteProgram(set[k].p); });
        prog = common = null;
        sets = [];
        [noise, black, tileTex].forEach(t => t && gl.deleteTexture(t));
        noise = black = tileTex = null;
        gl.deleteVertexArray(vao);
        gl.deleteVertexArray(shadowVao);
        gl.deleteBuffer(shadowBuf);
        gl.deleteBuffer(ubo);
        vao = shadowVao = shadowBuf = ubo = null;
        gl = null;
    }
    // 0 low, 1 medium, 2 high. Free to call at any time: the change happens at the next begin() for which the shaders are ready.
    function setQuality(n) {
        wanted = Math.max(0, Math.min(2, n | 0));
        if (gl && common) startSet(wanted);
        else if (!gl) quality = wanted;
    }

    function clean() {
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.SCISSOR_TEST);
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.bindVertexArray(null);
        gl.activeTexture(gl.TEXTURE0);
    }
    function use(p) {
        gl.useProgram(p.p);
        return p.u;
    }
    function bind(unit, tex, loc) {
        if (!loc) return; // this quality level does not use it
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(loc, unit);
    }
    function to(t) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.f);
        gl.viewport(0, 0, t.w, t.h);
    }
    function full() {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function viewUniforms(u, view, w, h) {
        gl.uniform4f(u.uView, view.x, view.y, view.w, view.h);
        gl.uniform2f(u.uRes, w, h);
        gl.uniform1f(u.uCam, 1 / (view.camH || CAM_H));
    }

    const ZERO = new Float32Array(4), LEVEL = new Float32Array([.502, .502, 0, .9]);
    function begin(view) {
        if (wanted !== quality && !(view.slot | 0) && isReady(wanted)) takeSet(wanted);
        setSize(Math.max(8, view.pw | 0), Math.max(8, view.ph | 0));
        slotOf(view);
        clean();
        to(T.g);
        gl.clearBufferfv(gl.COLOR, 0, ZERO);
        gl.clearBufferfv(gl.COLOR, 1, LEVEL);
        gl.clearBufferfv(gl.COLOR, 2, ZERO);
        gl.clearBufferfv(gl.DEPTH, 0, [1]);
    }

    // ------------------------------------------------------------------ lights and shadows on the processor side

    function chooseLights(view, lights) {
        picked.length = 0;
        const mx = view.x + view.w / 2, my = view.y + view.h / 2, far = (view.w + view.h) / 2;
        for (const l of lights) {
            const R = l.radius, bright = Math.max(l.r, l.g, l.b);
            if (!(R > 0) || !(bright > .004)) continue;
            if (l.x + R < view.x || l.y + R < view.y || l.x - R > view.x + view.w || l.y - R > view.y + view.h) continue;
            l._score = Math.min(bright, 4) * R / (1 + Math.hypot(l.x - mx, l.y - my) / far) * (1 + (l.prio || 0));
            l._channel = -1;
            l._shade = 1;
            picked.push(l);
        }
        picked.sort((a, b) => b._score - a._score);
        stats.dropped = Math.max(0, picked.length - MAX_LIGHTS);
        if (picked.length > MAX_LIGHTS) picked.length = MAX_LIGHTS;
        let n = 1;
        for (const l of picked) {
            if (!l.shadow) continue;
            if (n < Q.panels * 4) l._channel = n++;
            else { // the best light that got no shadow sets the level where shadows fade, so none pops in or out
                const cut = l._score * 1.02;
                for (const k of picked) if (k._channel > 0) k._shade = Math.min(1, Math.max(0, (k._score / cut - 1) * 5));
                break;
            }
        }
        stats.lights = picked.length;
        stats.shadowLights = n - 1;
    }

    function fillLights(view, power) {
        const d = lightData, G = GAIN * power;
        picked.forEach((l, i) => {
            const o = i * 16, cone = l.cone || 0;
            d[o] = l.x; d[o + 1] = l.y; d[o + 2] = l.z === undefined ? 10 : l.z; d[o + 3] = l.radius;
            d[o + 4] = l.r * G; d[o + 5] = l.g * G; d[o + 6] = l.b * G; d[o + 7] = 0;
            d[o + 8] = Math.cos(l.angle || 0); d[o + 9] = Math.sin(l.angle || 0);
            d[o + 10] = cone > 0 ? Math.cos(Math.min(cone, 3.1)) : -2; d[o + 11] = Math.cos(cone * .35);
            d[o + 12] = l._channel; d[o + 13] = l.fog === undefined ? 1 : l.fog; d[o + 14] = 0; d[o + 15] = 0;
        });
        gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
        gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);

        // Tiles. Row 0 is the lowest on screen, as in gl_FragCoord.
        const per = Q.tex * 4, sx = T.w / view.w, sy = T.h / view.h;
        tileData.fill(255);
        tileFill.fill(0);
        const tw = TILE / sx, th = TILE / sy, tr = Math.hypot(tw, th) / 2 + 5; // 5: tall things lean out of their place
        picked.forEach((l, i) => {
            const far = l.radius + 5, bottom = view.y + view.h;
            const x0 = Math.max(0, Math.floor((l.x - far - view.x) / tw)), x1 = Math.min(tileW - 1, Math.floor((l.x + far - view.x) / tw));
            const y0 = Math.max(0, Math.floor((bottom - l.y - far) / th)), y1 = Math.min(tileH - 1, Math.floor((bottom - l.y + far) / th));
            const cone = l.cone || 0, ca = Math.cos(l.angle || 0), sa = Math.sin(l.angle || 0), cc = Math.cos(cone), cs = Math.sin(cone);
            const reach = (l.radius + tr) * (l.radius + tr);
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
                const dx = view.x + (x + .5) * tw - l.x, dy = bottom - (y + .5) * th - l.y;
                if (dx * dx + dy * dy > reach) continue;
                if (cone > 0 && cone < 1.5) { // distance from the middle of the tile to the cone
                    const along = dx * ca + dy * sa, side = Math.abs(dy * ca - dx * sa);
                    if (side * cc - along * cs > tr || along < -tr) continue;
                }
                const t = y * tileW + x;
                if (tileFill[t] < per) tileData[t * per + tileFill[t]++] = i;
            }
        });
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tileTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tileW * Q.tex, tileH, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, tileData);
    }

    function inside(l, c, margin) {
        const dx = l.x - c.x, dy = l.y - c.y;
        if (c.radius) return dx * dx + dy * dy < (c.radius + margin) * (c.radius + margin);
        const a = Math.cos(c.angle || 0), b = Math.sin(c.angle || 0);
        return Math.abs(dx * a + dy * b) < c.hw + margin && Math.abs(dy * a - dx * b) < c.hh + margin;
    }

    const ranges = [];
    function drawShadows(view, casters, sky, slope, sx, sy) {
        const max = shadowData.length / 16, d = shadowData;
        ranges.length = 0;
        let n = 0;
        const put = (c, a, b, z, s, radius, channel, strength) => {
            if (n >= max) return;
            const o = n++ * 16;
            d[o] = c.x; d[o + 1] = c.y; d[o + 2] = Math.cos(c.angle || 0); d[o + 3] = Math.sin(c.angle || 0);
            d[o + 4] = c.radius || c.hw; d[o + 5] = c.radius ? -1 : c.hh; d[o + 6] = c.z; d[o + 7] = c.z0 || 0;
            d[o + 8] = a; d[o + 9] = b; d[o + 10] = z; d[o + 11] = s;
            d[o + 12] = radius; d[o + 13] = channel; d[o + 14] = strength; d[o + 15] = 0;
        };
        const sunny = Math.max(sky.sunRgb[0], sky.sunRgb[1], sky.sunRgb[2]) > .01;
        stats.casters = casters.length;
        for (let p = 0; p < Q.panels; p++) {
            const from = n;
            if (!p && sunny) for (const c of casters) {
                const R = (c.radius || Math.hypot(c.hw, c.hh)) + 4, len = Math.min(c.z / slope, 170), ex = -sx * len, ey = -sy * len;
                if (Math.max(c.x, c.x + ex) + R < view.x || Math.min(c.x, c.x + ex) - R > view.x + view.w ||
                    Math.max(c.y, c.y + ey) + R < view.y || Math.min(c.y, c.y + ey) - R > view.y + view.h) continue;
                put(c, sx, sy, slope, .07 - .045 * (sky.day || 0), -1, 0, 1);
            }
            for (const l of picked) {
                if (l._channel < 1 || l._channel >> 2 !== p || l._shade <= 0) continue;
                const cone = l.cone || 0, ca = Math.cos(l.angle || 0), sa = Math.sin(l.angle || 0), cc = Math.cos(cone), cs = Math.sin(cone);
                const lz = l.z === undefined ? 10 : l.z;
                for (const c of casters) {
                    const R = c.radius || Math.hypot(c.hw, c.hh), dx = c.x - l.x, dy = c.y - l.y;
                    if (Math.hypot(dx, dy) - R > l.radius || c.z < 1.5) continue;
                    if ((c.z0 || 0) > lz + 30 || c.z < lz - 60) continue; // far above or far below the lamp
                    if (cone > 0 && cone < 1.5) {
                        const along = dx * ca + dy * sa, side = Math.abs(dy * ca - dx * sa);
                        if (side * cc - along * cs > R || along < -R) continue;
                    }
                    if (inside(l, c, 1.2)) continue;
                    put(c, l.x, l.y, lz, l.size === undefined ? 2 : l.size, l.radius, l._channel & 3, l._shade);
                }
            }
            ranges.push(from, n - from);
        }
        stats.shadowQuads = n;
        gl.bindVertexArray(shadowVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
        gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, Math.max(1, n) * 16), gl.DYNAMIC_DRAW);
        const u = use(prog.shadow);
        viewUniforms(u, view, T.w / Q.div, T.h / Q.div);
        gl.uniform1f(u.uDiv, Q.div);
        gl.uniform1f(u.uDay, sky.day || 0);
        bind(0, T.g.tex[1], u.uB);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.blendEquation(gl.MAX);
        for (let p = 0; p < Q.panels; p++) {
            to(T.shadow[p]);
            gl.clearBufferfv(gl.COLOR, 0, ZERO);
            if (!ranges[p * 2 + 1]) continue;
            for (let i = 0; i < 4; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, ranges[p * 2] * 64 + i * 16);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ranges[p * 2 + 1]);
        }
        gl.blendEquation(gl.FUNC_ADD);
        gl.disable(gl.BLEND);
        gl.bindVertexArray(vao);
    }

    // Lightning: one soft glow every 11 to 25 seconds, far below any flicker limit. None with view.reduced.
    function lightning(time, sky, view) {
        if (!sky.storm || view.reduced) return 0;
        const k = Math.floor(time / 18), r = Math.sin(k * 91.7 + 3) * .5 + .5, t = time - (k * 18 + 4 + r * 7);
        return t < 0 || t > 1.2 ? 0 : Math.min(1, t / .12) * Math.exp(-t * 3.2);
    }

    function lightUniforms(u, view, w, h, tile) {
        viewUniforms(u, view, w, h);
        gl.uniform1f(u.uTile, tile);
        bind(0, tileTex, u.uTiles);
        bind(1, T.shadow[0].tex[0], u.uS0);
        if (Q.panels > 1) bind(2, T.shadow[1].tex[0], u.uS1);
        if (Q.panels > 2) bind(3, T.shadow[2].tex[0], u.uS2);
    }

    const clock = view => view.time === undefined ? performance.now() / 1000 : view.time;
    function shade(view, lights, casters, sky) {
        const slot = slotOf(view), time = clock(view);
        slot.sky = sky = sky || skyOf('forest', 'dusk');
        const flat = Math.hypot(sky.sunDir[0], sky.sunDir[1]) || 1, sx = sky.sunDir[0] / flat, sy = sky.sunDir[1] / flat;
        const slope = Math.max(.12, sky.sunDir[2] / flat);
        clean();
        chooseLights(view, lights || []);
        fillLights(view, sky.lamp === undefined ? 1 : sky.lamp);
        drawShadows(view, casters || [], sky, slope, sx, sy);

        to(T.geo);
        let u = use(prog.geo);
        bind(0, T.g.tex[1], u.uB);
        viewUniforms(u, view, T.w / Q.div, T.h / Q.div);
        gl.uniform1f(u.uDiv, Q.div);
        if (u.uSun) gl.uniform4f(u.uSun, sx, sy, slope, 0);
        full();
        to(T.geo2);
        u = use(prog.blur);
        bind(0, T.geo.tex[0], u.uT);
        bind(1, T.shadow[0].tex[0], u.uS0);
        full();

        const bolt = lightning(time, sky, view);
        const A = sky.ambient, S = sky.sunRgb;
        const amb = [A[0] + bolt * .22, A[1] + bolt * .27, A[2] + bolt * .36], sun = [S[0] + bolt * .5, S[1] + bolt * .6, S[2] + bolt * .8];
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
        const misc = [sky.fog, view.rain || sky.storm ? 1 : 0, time % 100, sky.fill === undefined ? .1 : sky.fill];
        {
            to(T.lamps);
            u = use(prog.lamps);
            lightUniforms(u, view, T.w, T.h, TILE / Q.lamps);
            gl.uniform1f(u.uDiv, Q.lamps);
            bind(4, T.g.tex[0], u.uA);
            bind(5, T.g.tex[1], u.uB);
            bind(6, T.g.tex[2], u.uC);
            bind(7, T.geo2.tex[0], u.uGeo);
            bind(8, slot.seen ? slot.chain[Q.bloom0 === 2 ? 1 : 0].tex[0] : black, u.uPrev);
            bind(9, noise, u.uNoise);
            gl.uniform4fv(u.uMisc, misc);
            const s = slot.seen || slot.now;
            gl.uniform4f(u.uPrevView, s[0], s[1], s[2], s[3]);
            gl.uniform4f(u.uWind, (time * .013) % 1, (time * .006) % 1, (time * -.0045) % 1, (time * .0032) % 1);
            gl.uniform3fv(u.uAmb, amb);
            gl.uniform3fv(u.uSunRgb, sun);
            full();
        }
        to(T.hdr);
        u = use(prog.shade);
        viewUniforms(u, view, T.w, T.h);
        bind(0, T.g.tex[0], u.uA);
        bind(1, T.g.tex[1], u.uB);
        bind(2, T.g.tex[2], u.uC);
        bind(3, T.geo2.tex[0], u.uGeo);
        bind(4, T.lamps.tex[0], u.uSum);
        bind(5, T.lamps.tex[1], u.uDir);
        bind(6, T.lamps.tex[2], u.uShine);
        bind(7, noise, u.uNoise);
        bind(8, T.lamps.tex[3], u.uHigh);
        const f = view.focus;
        gl.uniform4f(u.uSun, sx, sy, slope, 0);
        gl.uniform4f(u.uFocus, f ? f.x : view.x + view.w / 2, f ? f.y : view.y + view.h / 2, 1 / (105 * 105), 1.9 / sky.exposure);
        gl.uniform3fv(u.uAmb, amb);
        gl.uniform3fv(u.uSunRgb, sun);
        gl.uniform3fv(u.uFogRgb, sky.fogRgb);
        gl.uniform1f(u.uDay, sky.day || 0);
        gl.uniform4fv(u.uMisc, misc);
        full();

        to(T.smoke);
        u = use(prog.smoke);
        lightUniforms(u, view, T.smoke.w, T.smoke.h, TILE * T.smoke.w / T.w);
        gl.uniform3fv(u.uAmb, amb);
        gl.uniform3fv(u.uSunRgb, sun);
        gl.uniform4f(u.uSun, sx, sy, slope, 0);
        gl.uniform1f(u.uDay, sky.day || 0);
        full();
        slot.now = [view.x, view.y, view.w, view.h];
        clean();
    }

    function fx() {
        clean();
        to(T.hdr);
        return { light: T.smoke.tex[0], dir: T.smoke.tex[1] };
    }

    function finish(view) {
        const slot = slotOf(view), chain = slot.chain, sky = slot.sky || skyOf('forest', 'dusk'), time = clock(view);
        clean();
        gl.bindVertexArray(vao);
        let u = use(prog.down);
        for (let i = 0; i < chain.length; i++) {
            const from = i ? chain[i - 1] : T.hdr, k = i || Q.bloom0 === 2 ? .75 : 1.25;
            to(chain[i]);
            bind(0, from.tex[0], u.uT);
            gl.uniform2f(u.uRes, chain[i].w, chain[i].h);
            gl.uniform2f(u.uStep, k / from.w, k / from.h);
            gl.uniform1f(u.uFirst, i ? 0 : .5);
            full();
        }
        u = use(prog.up);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        for (let i = chain.length - 1; i > 0; i--) {
            to(chain[i - 1]);
            bind(0, chain[i].tex[0], u.uT);
            gl.uniform2f(u.uRes, chain[i - 1].w, chain[i - 1].h);
            gl.uniform2f(u.uStep, .6 / chain[i].w, .6 / chain[i].h);
            gl.uniform1f(u.uGain, .8);
            full();
        }
        gl.disable(gl.BLEND);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        // The scene may be drawn smaller than the screen: this one pass smooths, sharpens, enlarges and grades it.
        const out = view.out || { x: view.px, y: view.py, w: T.w, h: T.h };
        const ox = Math.round(out.x || 0), ow = Math.round(out.w), oh = Math.round(out.h), oy = gl.drawingBufferHeight - Math.round(out.y || 0) - oh;
        gl.viewport(ox, oy, ow, oh);
        u = use(prog.finish);
        bind(0, T.hdr.tex[0], u.uT);
        bind(1, chain[0].tex[0], u.uBloom);
        bind(2, noise, u.uNoise);
        bind(3, T.g.tex[2], u.uC);
        gl.uniform2f(u.uRes, ow, oh);
        gl.uniform2f(u.uOrg, ox, oy);
        gl.uniform2f(u.uInner, T.w, T.h);
        gl.uniform1f(u.uSharp, Math.min(.24, .10 + .3 * (oh / T.h - 1)));
        gl.uniform4f(u.uFilm, sky.exposure, sky.bloom, sky.contrast, sky.saturation);
        gl.uniform1f(u.uLift, sky.lift || 0);
        gl.uniform3fv(u.uShadowTint, sky.shadowTint);
        gl.uniform3fv(u.uLightTint, sky.lightTint);
        const j = Math.floor(time * 24);
        gl.uniform4f(u.uMore, sky.vignette, sky.grain, (j * .618) % 1, (j * .414) % 1);
        const haze = quality && !view.reduced && view.haze || [], n = Math.min(8, haze.length);
        for (let i = 0; i < n; i++) {
            hazeData[i * 4] = (haze[i].x - view.x) / view.w;
            hazeData[i * 4 + 1] = 1 - (haze[i].y - view.y) / view.h;
            hazeData[i * 4 + 2] = Math.max(.001, haze[i].radius / view.h);
            hazeData[i * 4 + 3] = haze[i].strength;
        }
        gl.uniform1i(u.uHazes, n);
        gl.uniform4fv(u.uHaze, hazeData);
        gl.uniform1f(u.uTime, time % 100);
        gl.uniform4f(u.uView, view.x, view.y, view.w, view.h);
        gl.uniform3fv(u.uInk, sky.ink);
        gl.uniform3fv(u.uPaint, sky.paint);
        gl.uniform1f(u.uTube, view.tube || 0);
        full();
        slot.seen = slot.now;
        clean();
    }

    RTG.raceLight = {
        init, prepare, begin, shade, fx, finish, dispose, setQuality, sky: skyFor, skyOf, stats, TIMES, PLACES,
        enlarges: true, // finish() enlarges from pw, ph to view.out
        get quality() { return quality; }, get error() { return error; }, get targets() { return T; }
    };
})(typeof window !== 'undefined' ? window : globalThis);
