/*
 * RUST TO GLORY - racefx.js
 * Everything in the race that moves like gas, fire, water or scrap: smoke, steam, dust, flames, explosions, sparks,
 * torn-off parts, rain, snow, fog. WebGL2, drawn after the light pass.
 *
 * HOW THE SMOKE GETS ITS VOLUME
 *   1. All puffs are drawn in one instanced call into a small buffer: colour, normal and heat, not yet lit.
 *   2. Clear zones are cut out of that buffer over cars, hazards and the road ahead of the player.
 *   3. One pass lights the whole cloud per pixel: moon or sun, the light texture, and shadow found by walking through
 *      the cloud towards the light. Fog and the cloud's shadow on the ground are added here.
 *   4. The result is laid over the picture. Sparks, flames, drops and scrap are drawn in full resolution.
 *   So cost follows the size of the small buffer, not the number of lights.
 *
 * INTERFACE (DESIGN.md v28, part 5)
 *   reset(core)          new race. core.gl is required. Optional: core.quality 0..2, core.reducedMotion, core.hdr (target is
 *                        linear light), core.lightTex, core.lightTopDown (row 0 is the top), core.lights, core.sky
 *   event(e)             one race event. update(race, dt) once per frame, after the events
 *   draw(core, view)     all levels in one go. What is under a bridge or a tunnel roof is hidden here
 *   lights(view)         Light objects from fire, flames, explosions and rockets. Car lamps are not included
 *   haze(view)           up to 8 { x, y, radius, strength }: hot air that may bend the finished picture
 *   prepare(core)        optional, long before the race: shaders and textures in small slices
 *   warm(core, view)     optional, once in a hidden picture where draw() would run: uses every shader once
 *   celebrate(x, y, angle, first)   the finish: flares, sparks and ash for the winner, a small puff for the others
 *   addSource({ kind, x, y, z, level, rate, scale }) -> source   a chimney, vent or fire that belongs to a prop. Remove with
 *                        source.off = true. kind: any name in SMOKE. Cleared by reset
 *   emit(list, dt)       emitters of the props for this frame: [{ type 'steam'|'fire'|'smoke', x, y, z, strength }]
 *   puff(kind, x, y, z, vx, vy, vz, scale, level)   one single puff
 *
 * HEIGHT is a perspective lean, as everywhere in the race: a point at height z is drawn at p + (p - middle) * z / view.camH.
 * So smoke that rises does not move up the screen; the wind carries it.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const TAU = Math.PI * 2;
    const LEVEL_Z = 24;                     // world units between the two road levels
    // Fixed budgets for quality 0, 1 and 2. scale = size of the smoke buffer compared with the screen.
    const BUDGET = [
        { smoke: 200, bits: 170, junk: 24, weather: 260, scale: 1 / 4, taps: 3 },
        { smoke: 380, bits: 300, junk: 48, weather: 520, scale: 1 / 3, taps: 4 },
        { smoke: 620, bits: 460, junk: 80, weather: 900, scale: 1 / 2, taps: 5 }
    ];
    const MAX_SMOKE = BUDGET[2].smoke;
    const MAX_BITS = BUDGET[2].bits;
    const MAX_JUNK = BUDGET[2].junk;
    const MAX_CLEAR = 48;
    const MAX_LIGHTS = 48;
    const FLOATS = 12;                      // per instance, in both instanced layouts

    // The kinds of smoke. Colours are display values 0..1, as they look in white light.
    //   life s, size from..to units, alpha, drag 1/s, lift units/s2, heat 0..1 and how fast it cools (1/s),
    //   wisp: how early the puff starts to fall apart (0 late, 1 early); above 0.5 it is also soft at the edge
    const SMOKE = {
        diesel: { life: [1.0, 2.0], size: [6.5, 26], alpha: 1, drag: 2.2, lift: 16, color: [0.15, 0.14, 0.145], wisp: 0.4 },
        idle: { life: [1.2, 2.2], size: [2.5, 14], alpha: 0.5, drag: 1.8, lift: 10, color: [0.3, 0.3, 0.32], wisp: 0.6 },
        steam: { life: [0.9, 1.8], size: [2.5, 18], alpha: 0.5, drag: 2.2, lift: 30, color: [0.52, 0.52, 0.52], wisp: 0.85 },
        engine: { life: [1.2, 2.4], size: [3.5, 23], alpha: 0.88, drag: 1.9, lift: 26, color: [0.18, 0.17, 0.18], wisp: 0.35 },
        dust: { life: [1.0, 2.1], size: [4, 24], alpha: 0.32, drag: 2.5, lift: 3, color: [0.5, 0.42, 0.34], wisp: 0.75 },
        tyre: { life: [1.0, 2.0], size: [3, 23], alpha: 0.5, drag: 2.3, lift: 7, color: [0.68, 0.69, 0.73], wisp: 0.6 },
        spray: { life: [0.35, 0.8], size: [3, 16], alpha: 0.3, drag: 3, lift: -6, color: [0.46, 0.49, 0.52], wisp: 0.9 },
        rocket: { life: [1.0, 2.0], size: [2.2, 12], alpha: 0.62, drag: 3, lift: 5, color: [0.55, 0.55, 0.58], wisp: 0.6 },
        fireball: { life: [1.0, 1.9], size: [8, 25], alpha: 1, drag: 4, lift: 34, color: [0.2, 0.17, 0.16], heat: 1, cool: 1.25, wisp: 0.25 },
        column: { life: [1.9, 3.4], size: [7, 34], alpha: 0.88, drag: 1, lift: 20, color: [0.16, 0.15, 0.155], heat: 0.5, cool: 1.3, wisp: 0.3 },
        blast: { life: [1.0, 2.4], size: [6, 26], alpha: 0.9, drag: 3.4, lift: 12, color: [0.17, 0.155, 0.145], heat: 0.3, cool: 1.1, wisp: 0.7 },
        burning: { life: [0.5, 1.1], size: [2, 9], alpha: 0.8, drag: 2.4, lift: 24, color: [0.18, 0.17, 0.17], heat: 0.7, cool: 2.2, wisp: 0.4 },
        fire: { life: [0.4, 0.8], size: [3.5, 8], alpha: 0.9, drag: 1.6, lift: 40, color: [0.18, 0.15, 0.13], heat: 0.85, cool: 1.1, wisp: 0.6 },
        flare: { life: [0.8, 1.9], size: [4, 19], alpha: 0.5, drag: 1.7, lift: 20, color: [0.36, 0.3, 0.29], wisp: 0.95 },
        smoulder: { life: [2.4, 4.4], size: [4, 26], alpha: 0.46, drag: 0.8, lift: 9, color: [0.33, 0.32, 0.33], wisp: 0.55 }
    };
    // Darker and dirtier than SURFACES.dust, because every colour here is lit again.
    const DUST = {
        asphalt: [0.55, 0.55, 0.58], gravel: [0.52, 0.47, 0.41], dirt: [0.46, 0.35, 0.25], mud: [0.27, 0.2, 0.14], sand: [0.68, 0.54, 0.37],
        snow: [0.56, 0.58, 0.61], ice: [0.52, 0.57, 0.61], rock: [0.52, 0.46, 0.41], grass: [0.34, 0.31, 0.22], water: [0.6, 0.72, 0.82]
    };
    const LOOSE = { gravel: 1, dirt: 1, mud: 0.65, sand: 1.35, snow: 1.3, ice: 0.3, rock: 0.4, grass: 0.55 };

    // Air of every theme: fog colour, how much of it, and what floats in it.
    const AIR = {
        forest: { fog: [0.40, 0.46, 0.50], amount: 0.30 },
        farm: { fog: [0.46, 0.46, 0.44], amount: 0.24 },
        field: { fog: [0.46, 0.44, 0.42], amount: 0.22 },
        club: { fog: [0.42, 0.42, 0.48], amount: 0.24 },
        circuit: { fog: [0.52, 0.54, 0.56], amount: 0.10 },
        quarry: { fog: [0.52, 0.45, 0.37], amount: 0.30 },
        stadium: { fog: [0.44, 0.42, 0.52], amount: 0.30 },
        mountain: { fog: [0.44, 0.48, 0.54], amount: 0.34 },
        winter: { fog: [0.56, 0.63, 0.72], amount: 0.28 },
        alpine: { fog: [0.52, 0.60, 0.72], amount: 0.30 },
        desert: { fog: [0.60, 0.46, 0.33], amount: 0.28 }
    };
    const WEATHER_KIND = { rain: 1, snow: 2, dust: 3 };

    // Bits: everything small and sharp. The numbers are used by the shader as well.
    const SPARK = 0, FLAME = 1, GLOW = 2, WAVE = 3, DROP = 4, RIPPLE = 5, CLOD = 6, SHADE = 7;
    const PANEL = 8, BUMPER = 9, RUBBER = 10, WHEEL = 11, BOLT = 12, EMBER = 13, ASH = 14;

    // ------------------------------------------------------------------ shaders

    const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n';

    const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tile(vec2 p, float n) {           // value noise that repeats every n cells
    vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
    float a = hash(mod(i, n)), b = hash(mod(i + vec2(1, 0), n)), c = hash(mod(i + vec2(0, 1), n)), d = hash(mod(i + vec2(1, 1), n));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`;

    const FULL_VS = HEAD + `
out vec2 vUv;
void main() { vUv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.); gl_Position = vec4(vUv * 2. - 1., 0, 1); }`;

    // Sixteen different puffs, made once: overlapping lumps with smaller lumps on them. rg normal, b density, a creases (1 = deep).
    const ATLAS_FS = HEAD + NOISE + `
out vec4 o;
float lumps(vec2 p) { return 1. - abs(tile(p, 64.) * 2. - 1.); }
float crease; float height(vec2 p, float id) {
    vec2 q = p + .16 * (vec2(tile(p * 2.6 + id * 7.1, 64.), tile(p * 2.6 + id * 3.7 + 20., 64.)) - .5);
    float h = 0.;
    for (int i = 0; i < 20; i++) {
        float s = id * 31. + float(i);
        float a = hash(vec2(s, 1.7)) * 6.2832, d = sqrt(hash(vec2(s, 5.3))) * .56, r = mix(.42, .2, d / .56) * (.75 + .5 * hash(vec2(s, 9.1)));
        vec2 c = q - vec2(cos(a), sin(a)) * d;
        float k = r * r - dot(c, c), v = k > 0. ? sqrt(k) + (.56 - d) * .5 : 0.;
        float m = clamp(.5 + .5 * (v - h) / .07, 0., 1.);
        h = mix(h, v, m) + .07 * m * (1. - m);
    }
    float b = lumps(q * 3.6 + id * 11.) * .62 + lumps(q * 8. + id * 5.) * .27 + lumps(q * 17. + id * 17.) * .11; crease = 1. - b;
    h *= .7 + .5 * b;
    return h * smoothstep(1., .72, length(p));
}
void main() {
    vec2 g = gl_FragCoord.xy / 256.; vec2 c = floor(g); float id = c.x + c.y * 4.;
    vec2 p = (fract(g) * 2. - 1.) * 1.04; float e = .018;
    float x = height(p + vec2(e, 0), id) - height(p - vec2(e, 0), id), y = height(p + vec2(0, e), id) - height(p - vec2(0, e), id), h = height(p, id);
    vec3 n = normalize(vec3(-x / (2. * e), -y / (2. * e), 1.35));
    o = vec4(n.xy * .5 + .5, smoothstep(0., .82, h), crease);
}`;

    // Fog, repeats without a seam.
    const FOG_FS = HEAD + NOISE + `
out vec4 o;
void main() {
    vec2 p = gl_FragCoord.xy / 256.; float s = 0., t = 0., a = .5, n = 4.;
    for (int i = 0; i < 6; i++) { s += a * tile(p * n, n); t += a * tile(p * n + 13.7 * n, n); a *= .5; n *= 2.; }
    o = vec4(s, t, hash(gl_FragCoord.xy), hash(gl_FragCoord.yx + 7.));
}`;

    const VIEW = `
uniform vec4 uView;                     // world x, y, w, h
vec4 toClip(vec2 w) { vec2 s = (w - uView.xy) / uView.zw; return vec4(s.x * 2. - 1., 1. - s.y * 2., 0, 1); }`;

    const PUFF_VS = HEAD + VIEW + `
layout(location=0) in vec4 aPos;        // x, y on the picture, half size, rotation
layout(location=1) in vec4 aColor;
layout(location=2) in vec4 aMore;       // picture number, erosion, heat, softness
out vec2 vUv; flat out vec2 vRot; flat out vec4 vColor; flat out vec3 vMore;
void main() {
    vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
    float c = cos(aPos.w), s = sin(aPos.w);
    vec2 cell = vec2(mod(aMore.x, 4.), floor(aMore.x / 4.));
    vUv = (cell + q * .49 + .5) / 4.; vRot = vec2(c, s); vColor = aColor; vMore = aMore.yzw;
    gl_Position = toClip(aPos.xy + mat2(c, s, -s, c) * q * aPos.z);
}`;
    const PUFF_FS = HEAD + `
uniform sampler2D uAtlas;
in vec2 vUv; flat in vec2 vRot; flat in vec4 vColor; flat in vec3 vMore;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main() {
    vec4 s = texture(uAtlas, vUv); s.rg = texture(uAtlas, vUv, 1.6).rg;
    float a = min(1., smoothstep(vMore.x, vMore.x + vMore.z, s.b) * (.85 + .55 * vMore.z)) * vColor.a;
    if (a < .004) discard;
    vec2 n = s.rg * 2. - 1.; n = mat2(vRot.x, vRot.y, -vRot.y, vRot.x) * n;
    // Fire shows through the cracks between the lumps, and longest in the thick middle
    float heat = clamp(vMore.y * 1.25 - .32 + (s.a - .42) * 1.5 * (1.15 - .75 * vMore.y) - (1. - s.b) * .35, 0., 1.) * smoothstep(0., .12, vMore.y);
    o0 = vec4(vColor.rgb * a, a); o1 = vec4((n * .5 + .5) * a, heat * a, a);
}`;

    // Cuts holes in the smoke. aPos: x, y, half length, half width. aColor.x: angle, aColor.y: how much is taken away.
    const CLEAR_VS = HEAD + VIEW + `
layout(location=0) in vec4 aPos; layout(location=1) in vec4 aColor;
out vec2 vQ; flat out float vA;
void main() {
    vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vA = aColor.y;
    float c = cos(aColor.x), s = sin(aColor.x);
    gl_Position = toClip(aPos.xy + mat2(c, s, -s, c) * (vQ * aPos.zw));
}`;
    const CLEAR_FS = HEAD + `
in vec2 vQ; flat in float vA; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main() { float a = vA * smoothstep(1., .55, length(vQ)); o0 = o1 = vec4(0, 0, 0, a); }`;

    // The stand-in light texture, only used when the light part gives none.
    const LAMP_VS = HEAD + VIEW + `
layout(location=0) in vec4 aPos;        // x, y, radius, angle
layout(location=1) in vec4 aColor; layout(location=2) in vec4 aMore;    // cone
out vec2 vQ; flat out vec4 vC; flat out vec2 vA;
void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vC = aColor; vA = vec2(aPos.w, aMore.x); gl_Position = toClip(aPos.xy + vQ * aPos.z); }`;
    const LAMP_FS = HEAD + `
in vec2 vQ; flat in vec4 vC; flat in vec2 vA; out vec4 o;
void main() {
    float d = length(vQ), f = max(0., 1. - d); f = f * f * (1. + 1.5 * f);
    if (vA.y > 0.) { float c = dot(vQ / max(d, .001), vec2(cos(vA.x), sin(vA.x))); f *= smoothstep(cos(vA.y), mix(cos(vA.y), 1., .6), c); }
    o = vec4(vC.rgb * f, f);
}`;

    const LIT = `
uniform sampler2D uLight; uniform float uLightTop; uniform float uLinear;
vec3 lightAt(vec2 uv) { return texture(uLight, vec2(uv.x, uLightTop > .5 ? 1. - uv.y : uv.y)).rgb; }
vec3 lin(vec3 c) { return c * c * (.7 * c + .3); }
vec3 show(vec3 c) { return uLinear > .5 ? c : pow(max(c, 0.), vec3(.4545)); }`;

    // Lights the cloud. Everything is worked out in linear light.
    const CLOUD_FS = HEAD + LIT + `
in vec2 vUv; out vec4 o;
uniform sampler2D uC, uM, uFog, uRoad;
uniform vec4 uView, uWorld;             // uWorld: 1 / track width, 1 / track height, time, amount of fog
uniform vec3 uAmb, uSun, uFogCol, uSunDir; uniform vec2 uCap; uniform vec4 uCars[10]; uniform int uCarCount; uniform vec4 uWind; uniform int uTaps; uniform float uShade;
float lum(vec3 c) { return dot(c, vec3(.35, .45, .2)); }
vec3 fire(float h) {                    // from dead ash to white hot
    return vec3(4.2, .95, .07) * pow(h, 1.8) + vec3(1.2, 2.2, .75) * pow(h, 5.);
}
float march(vec2 dir, float jitter) {   // how much cloud lies between here and the light
    float s = 0.; for (int i = 0; i < uTaps; i++) s += texture(uC, vUv + dir * (float(i) + jitter)).a; return s / float(uTaps);
}
void main() {
    vec2 at = uView.xy + vec2(vUv.x, 1. - vUv.y) * uView.zw;
    vec4 c = texture(uC, vUv), m = texture(uM, vUv);
    float a = c.a, jit = texture(uFog, gl_FragCoord.xy / 256.).b * .8 + .3;
    vec2 px = 1. / uView.zw;            // one world unit in uv
    // Held back where it is strongest: lit smoke may glow, but never hide a car behind white
    vec3 L = lightAt(vUv); L /= 1. + .55 * lum(L);
    float road = texture(uRoad, at * uWorld.xy).r;

    // Where the light comes from: up the slope of the light texture
    vec2 g = vec2(lum(lightAt(vUv + vec2(px.x * 7., 0))) - lum(lightAt(vUv - vec2(px.x * 7., 0))), lum(lightAt(vUv + vec2(0, px.y * 7.))) - lum(lightAt(vUv - vec2(0, px.y * 7.))));
    float steep = length(g) / (lum(L) + .04); vec2 gd = g / max(length(g), 1e-4); steep = clamp(steep * 1.4, 0., 1.);

    vec3 col = vec3(0); float cover = 0.;
    vec2 sunUv = vec2(uSunDir.x, -uSunDir.y) * px * 4.5;
    if (a > .004) {
        vec3 albedo = c.rgb / a; albedo *= albedo; vec2 n = m.rg / a * 2. - 1.; float heat = m.b / a;
        n.y = -n.y;                     // from world (down) to texture (up)
        float thick = a * a;
        float sunShade = exp(-2.3 * march(sunUv, jit) * thick), lampShade = mix(1., exp(-1.7 * march(gd * px * 4., jit) * a), steep);
        float nz = sqrt(max(0., 1. - dot(n, n)));
        float sun = max(0., dot(vec3(n * 1.25, nz * .75), vec3(uSunDir.x, -uSunDir.y, uSunDir.z)));
        float lamp = mix(.62 + .25 * nz, max(0., .42 + 1.05 * dot(n, gd)), steep);
        float thin = 1. - a;            // light leaks through ragged edges
        // However dark the sky is, a cold rim keeps black smoke apart from the black ground
        vec3 rim = max(uSun, vec3(.2, .24, .32)), sky = max(uAmb, vec3(.075, .085, .11));
        vec3 lit = sky * (.45 + .9 * nz) * (1. - .35 * a * a) + rim * (pow(sun, 1.4) * sunShade * 2.6 + thin * .2) + L * (lamp * lampShade + thin * .5);
        // Even soot has a dull shine; without it black smoke is a flat hole
        col = (albedo + .014) * lit + fire(heat);
        // Many puffs on top of each other end in one smooth line; noise tears it where the cloud is thin
        float torn = texture(uFog, at / 42. + uWind.zw * 2.).r * .6 + texture(uFog, at / 17. - uWind.xy * 3.).g * .4;
        a *= smoothstep(0., .7, a * 1.7 + (torn - .5) * 1.4);
        cover = min(a, mix(uCap.x, uCap.y, road)); cover = mix(cover, a, smoothstep(.35, .7, heat));
    }
    // Two layers of fog, drifting apart. Thin on the road, bright where a lamp shines into it
    vec2 w1 = at / 340. + uWind.xy, w2 = at / 150. + uWind.zw;
    float f = texture(uFog, w1).r * .65 + texture(uFog, w2).g * .35; f = smoothstep(.36, .74, f);
    float beam = clamp(lum(L) * 1.3, 0., 1.);
    float fog = uWorld.w * (.08 + .82 * f) * mix(1., .55, road) * (.8 + .55 * beam);
    fog = min(fog, .5); vec3 shaft = uFogCol * L * uWorld.w * (.1 + .75 * f) * .55;
    // The fog lies behind the cars: it is taken away exactly where they are
    float bare = 1.;
    for (int i = 0; i < uCarCount; i++) {
        float half1 = length(uCars[i].zw); vec2 way = uCars[i].zw / half1, d = at - uCars[i].xy; d = vec2(dot(d, way), dot(d, vec2(-way.y, way.x)));
        d = max(abs(d) - vec2(half1, half1 * .5), 0.); bare = min(bare, smoothstep(.5, 6., length(d)));
    }
    fog *= bare; shaft *= bare; cover *= mix(.08, 1., bare);
    vec3 fogLit = uFogCol * (uAmb * 1.1 + uSun * .3 + L * .5);
    // Shadow of the cloud on the ground beside it
    float sh = texture(uC, vUv + sunUv * 2.4).a * .5 + texture(uC, vUv + sunUv * 3.6).a * .5;
    sh *= (1. - .7 * beam) * uShade * bare;
    vec3 rgb = fogLit * fog + shaft; float A = 1. - (1. - fog) * (1. - sh); rgb *= 1. - sh * .5;
    rgb = rgb * (1. - cover) + col * cover; A = 1. - (1. - A) * (1. - cover);
    // Stored as display values, so that eight bits are enough where there is no float buffer
    o = vec4(uLinear > .5 ? rgb : show(rgb / max(A, .02)) * A, A);
}`;
    const LAY_FS = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uC, uFog; uniform vec4 uView; uniform float uGrain;
void main() {
    vec4 c = texture(uC, vUv); float g = texture(uFog, gl_FragCoord.xy / 256.).b - .5;
    c.rgb *= 1. + g * uGrain; o = c + g / 255. * step(.002, c.a);
}`;

    const BIT_VS = HEAD + VIEW + `
layout(location=0) in vec4 aPos;        // middle x, y; half axis x, y
layout(location=1) in vec4 aColor;
layout(location=2) in vec4 aMore;       // half width, kind, seed or age, tilt
out vec2 vQ; out vec2 vUv; flat out vec4 vC; flat out vec4 vM; flat out vec2 vDir;
void main() {
    vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
    float len = max(length(aPos.zw), .001); vec2 d = aPos.zw / len, side = vec2(-d.y, d.x);
    vec2 w = aPos.xy + aPos.zw * vQ.x + side * vQ.y * aMore.x;
    gl_Position = toClip(w); vUv = gl_Position.xy * .5 + .5; vC = aColor; vM = vec4(len / aMore.x, aMore.yzw); vDir = d;
}`;
    const BIT_FS = HEAD + NOISE + LIT + `
in vec2 vQ; in vec2 vUv; flat in vec4 vC; flat in vec4 vM; flat in vec2 vDir; out vec4 o;
uniform vec3 uAmb, uSun, uSunDir;
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
void main() {
    int k = int(vM.y + .5); float r = length(vQ); vec3 e = vec3(0); float a = 0.;
    if (k == 0) {                       // spark: hot head, cooling tail
        float t = vQ.x * .5 + .5; a = exp(-vQ.y * vQ.y * 7.) * t * t * smoothstep(1., .8, vQ.x);
        e = lin(vC.rgb) * a * 5. + vec3(3.) * pow(a, 5.) * vC.a; e *= vC.a; a = 0.;
    } else if (k == 1) {                // flame: a ragged tongue along +x
        float t = vQ.x * .5 + .5, n = tile(vec2(t * 4. - vM.z * 9., vQ.y * 1.7 + vM.z * 3.), 64.), n2 = tile(vec2(t * 9. - vM.z * 17., vQ.y * 4. + 7.), 64.);
        float w = (.25 + .75 * sqrt(max(0., t))) * (1. - t * t * .85), y = abs(vQ.y + (n - .5) * .7 * t) / max(w, .02);
        float f = smoothstep(1., .1, y) * smoothstep(0., .06, t) * smoothstep(1., .45, t + (n2 - .5) * .5) * vC.a;
        e = lin(vC.rgb) * f * 3.2 + vec3(1.6, 1.5, 1.35) * pow(f, 3.) * pow(1. - t, 5.); a = f * .25;   // white only at the root
    } else if (k == 2) {                // glow; with a seed it is torn like smoke instead of a round disc
        float torn = vM.z > 0. ? tile(vQ * .9 + vM.z * 7., 64.) * .65 + tile(vQ * 2.3 - vM.z * 5., 64.) * .35 : .5;
        float f = max(0., 1. - r - (torn - .5) * .9 * step(.001, vM.z)); f = f * f * f * 1.6 + pow(max(0., 1. - r * 2.6), 2.); f *= smoothstep(1., .8, r); e = lin(vC.rgb) * f * vC.a * 1.5; }
    else if (k == 3) {                  // shock wave: a bent rim of pressed air
        float f = exp(-pow((r - .86) * 13., 2.)) + .16 * smoothstep(.3, .86, r) * step(r, .86);
        f *= .55 + .45 * tile(vec2(atan(vQ.y, vQ.x) * 5. + 20., r * 3.), 64.); a = f * vC.a * .22; e = lin(vC.rgb) * f * vC.a * .3;
    } else if (k == 4) {                // drop of water
        vec3 L = lightAt(vUv); L /= 1. + dot(L, vec3(.4));    // only a lamp makes it shine, and never white
        a = smoothstep(1., .2, r) * vC.a; e = lin(vC.rgb) * (uAmb + uSun * .5 + L * 1.6) * a;
    } else if (k == 5) { a = exp(-pow((r - .86) * 16., 2.)) * vC.a * (.35 + .65 * tile(vec2(atan(vQ.y, vQ.x) * 2. + 9., vM.x), 64.)); vec3 L = lightAt(vUv); L /= 1. + dot(L, vec3(.4)); e = lin(vC.rgb) * (uAmb + uSun * .5 + L * 1.2) * a; }
    else if (k == 13) { float f = smoothstep(1., .2, r + 1.1 * (tile(vQ * 2.3 + vM.z * 30., 64.) - .5)); e = lin(vC.rgb) * f * vC.a * 5.; }
    else if (k == 7) { a = pow(max(0., 1. - r), 1.3) * vC.a; }
    else {                              // solid things: mud, stones and pieces of cars
        vec2 p = vQ; float d; vec3 base = lin(vC.rgb); float metal = 0., s = vM.z;
        float n = tile(p * 3. + s * 13., 64.), n2 = tile(p * 9. + s * 5., 64.); vec2 b = p * .5;
        if (k == 6) { d = r - .62 - .5 * (n - .4); base *= .6 + .8 * n2; }
        else if (k == 8) {              // body panel, torn at one end
            d = max(box(p, vec2(.92, .84), .16), p.x - .55 - .55 * (n - .5) - .25 * (n2 - .5));
            float rust = smoothstep(.45, .62, n * .6 + n2 * .4 + smoothstep(.2, .8, p.x) * .22);
            base = mix(base, vec3(.11, .035, .012), rust); b += vec2(0, .8 * smoothstep(.12, .0, abs(p.y - .25 + .1 * n)) * sign(p.y - .25)); metal = 1. - rust;
            base *= .35 + .65 * smoothstep(-.02, -.2, d); 
        } else if (k == 9) { p.y += .5 * p.x * p.x - .22; d = box(p, vec2(.95, .34), .2); b = vec2(p.x * .2, p.y * 2.4); base = mix(vec3(.26, .27, .29), vec3(.1, .035, .014), smoothstep(.5, .7, n)); metal = 1.; }
        else if (k == 10) { p.y += .45 * sin(p.x * 2.4 + s * 9.); d = box(p, vec2(.95, .32), .1) + .12 * (n2 - .5); base = vec3(.012) + .012 * step(.5, fract(p.x * 5.)); b.y *= 2.; }
        else if (k == 11) {             // a wheel, lying down
            d = r - .92; float spoke = step(.35, abs(sin(atan(p.y, p.x) * 2.5 + s))); float rim = step(r, .56);
            base = rim > .5 ? mix(vec3(.02), vec3(.2, .19, .18), max(spoke * step(r, .5), step(.48, r))) : vec3(.014) + .01 * step(.5, fract(atan(p.y, p.x) * 4.5)) * step(.76, r);
            b = p * (rim > .5 ? .4 : 1.1 * (r - .74) * 4.); metal = rim;
        } else { d = min(box(p, vec2(.9, .22), .05), box(p - vec2(-.7, 0), vec2(.24, .5), .08)); base = vec3(.2, .19, .18); metal = 1.; }
        float fw = fwidth(d) + .001; a = smoothstep(fw, -fw, d) * vC.a;
        if (a < .01) discard;
        // Leaning while it tumbles: the whole piece turns towards or away from the light
        vec2 nn = b + vec2(0, vM.w); nn = mat2(vDir.x, vDir.y, -vDir.y, vDir.x) * nn; vec3 N = normalize(vec3(nn, .8));
        vec3 S = normalize(uSunDir + vec3(0, 0, .15)); float edge = smoothstep(-.3, -.02, d);
        vec3 L = lightAt(vUv);
        e = base * (uAmb * .9 + uSun * 1.5 * max(0., dot(N, S)) + L * (.45 + .5 * N.z)) + metal * (uSun * 2. + L * .5) * pow(max(0., dot(N, normalize(S + vec3(0, 0, 1)))), 24.) * .5;
        e = e * (1. - .45 * edge) * a;
    }
    // Light that only adds cannot be divided by its cover, so it is shown as it is
    o = vec4(uLinear > .5 ? e : (a > .01 ? show(e / a) * a : show(e) * smoothstep(0., .02, max(e.r, max(e.g, e.b)))), a);
}`;

    // Rain, snow and grit need no work per drop on the processor: a number and the time give every drop its place.
    const SKY_VS = HEAD + VIEW + `
uniform float uTime, uKind, uCalm, uCam; uniform vec2 uBlow; uniform vec4 uCars[10]; uniform int uCarCount;
out vec2 vQ; out vec2 vUv; flat out vec4 vP;
float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
    float i = float(gl_InstanceID); vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
    vec2 area = uView.zw + 60., half2; vec2 seed = vec2(h(i + 1.), h(i + 77.)); vec2 mid, dir; float a = 1., kind = 0.; float near = step(.8, h(i + 9.));
    if (uKind < 1.5) {
        float rate = mix(1.5, 2.3, h(i + 5.)), t = uTime * rate + h(i + 3.) * 9., turn = floor(t), f = fract(t);
        vec2 spot = vec2(h(i + turn * 1.37), h(i * 1.7 + turn * 2.11)) * area; spot = mod(spot - uView.xy, area) + uView.xy - 30.;
        if (f < .68) {                  // falling
            float z = (1. - f / .68) * 260., z2 = z + mix(26., 44., near); vec2 slant = vec2(-.16, -.3), c = uView.xy + uView.zw * .5;
            vec2 p = spot + slant * z, q = spot + slant * z2; p += (p - c) * z / uCam; q += (q - c) * z2 / uCam;
            mid = (p + q) * .5; dir = normalize(p - q); half2 = vec2(length(p - q) * .5, mix(.09, .15, near)); a = mix(.2, .32, near);
        } else {                        // a small crown on the ground
            float g = (f - .68) / .32; mid = spot; dir = vec2(1, 0); half2 = vec2(1., .72) * (.4 + 2.2 * g * mix(.6, 1.2, h(i + 21.))) * .8; a = (1. - g) * (1. - g) * .42; kind = 1.;
        }
    } else if (uKind < 2.5) {           // snow, the nearest flakes large and out of focus
        float deep = h(i + 5.), sway = sin(uTime * (.7 + deep) + i) * 7.; float par = 1. + deep * .5 + near * .5;
        mid = seed * area + vec2(18. + 26. * deep, -20. - 34. * deep) * par * uTime + vec2(sway, 0) - uView.xy * (par - 1.);
        mid = mod(mid - uView.xy, area) + uView.xy - 30.; dir = vec2(1, 0); half2 = vec2(near > .5 ? 1.9 + deep * 1.6 : .5 + .55 * deep); a = near > .5 ? .3 : .85; kind = 2.;
    } else if (uKind < 3.5) {           // sand driven along the ground
        float deep = h(i + 5.); mid = seed * area + uBlow * (130. + 190. * deep) * uTime + vec2(0, sin(uTime * 1.4 + i) * 7.);
        mid = mod(mid - uView.xy, area) + uView.xy - 30.; dir = normalize(uBlow + vec2(0, .001)); half2 = vec2(1.2 + 2.6 * deep, .16 + .16 * near); a = .24; kind = 3.;
    } else {                            // soot and dust motes, only seen where light falls on them
        float deep = h(i + 5.); mid = seed * area + (uBlow * (7. + 14. * deep) + vec2(sin(uTime * .5 + i), cos(uTime * .4 + i * 2.)) * 1.5) * uTime + vec2(sin(uTime + i), 0) * 3.;
        mid = mod(mid - uView.xy, area) + uView.xy - 30.; dir = vec2(1, 0); half2 = vec2(.28 + .4 * deep * deep); a = .8; kind = 4.;
    }
    if (uKind < 1.5) {                  // thinner around the cars, where the driver looks
        float free = 1.; for (int k = 0; k < uCarCount; k++) free = min(free, smoothstep(14., 62., distance(mid, uCars[k].xy)));
        a *= free;
    }
    if (kind == 0.) half2.x *= mix(1., .6, uCalm);
    vec2 w = mid + dir * vQ.x * half2.x + vec2(-dir.y, dir.x) * vQ.y * half2.y;
    gl_Position = toClip(w); vUv = gl_Position.xy * .5 + .5; vP = vec4(kind, a, near, h(i + 31.));
}`;
    const SKY_FS = HEAD + LIT + `
in vec2 vQ; in vec2 vUv; flat in vec4 vP; out vec4 o; uniform vec3 uAmb, uSun, uDustCol;
void main() {
    float r = length(vQ), a, own = 1.; vec3 c = vec3(.62, .72, .8), L = lightAt(vUv); float gain = 1.6;
    if (vP.x < .5) { a = (1. - vQ.y * vQ.y) * smoothstep(-1., .7, vQ.x) * smoothstep(1., .9, vQ.x); }
    else if (vP.x < 1.5) { float w = atan(vQ.y, vQ.x); a = exp(-pow((r - .72) * 5., 2.)) * smoothstep(-.5, .7, sin(w * 2. + vP.w * 40.) + .5 * sin(w * 5. + vP.w * 90.)); a += .7 * smoothstep(.22, .05, r);  }
    else if (vP.x < 2.5) { a = smoothstep(1., vP.z > .5 ? .0 : .3, r); c = vec3(.86, .9, .96); gain = 1.1; }
    else if (vP.x < 3.5) { a = (1. - vQ.y * vQ.y) * (1. - vQ.x * vQ.x); c = uDustCol; gain = 1.3; }
    else { a = smoothstep(1., .1, r); c = uDustCol; gain = 1.; own = clamp(dot(L, vec3(.6)) - .04, 0., 1.); }
    a *= vP.y * own;
    vec3 e = c * (uAmb * 1.6 + uSun * .8 + L * gain); o = vec4(show(e) * a, a);
}`;

    // ------------------------------------------------------------------ helpers

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function finite(v, other) {
        return typeof v === 'number' && isFinite(v) ? v : other;
    }

    let seed = 1;
    function rnd() {
        seed = seed + 0x6D2B79F5 | 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    }

    function spread(range) {
        return (rnd() - 0.5) * range;
    }

    function hexColor(hex) {
        const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex || '');
        if (!m) return [0.5, 0.12, 0.08];
        const s = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
        return [0, 2, 4].map(function (i) { return parseInt(s.substr(i, 2), 16) / 255; });
    }

    // Three numbers from any way of writing a colour: [r,g,b] or { r, g, b }
    function rgb(c, other) {
        if (!c) return other;
        return c.length >= 3 ? c : c.r !== undefined ? [c.r, c.g, c.b] : other;
    }

    // ------------------------------------------------------------------ state

    let core = null, gl = null, gpu = null;
    let race = null, track = null, air = AIR.forest;
    let time = 0, quality = 2, calm = false, slowFor = 0, ownLimit = 2;
    let budget = BUDGET[2];

    // One array of numbers per property keeps a full field cheap.
    function pool(size, names) {
        const p = { next: 0, size: size };
        names.forEach(function (n) { p[n] = new Float32Array(size); });
        return p;
    }
    const puffs = pool(MAX_SMOKE, ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'r', 'g', 'b', 'alpha', 'heat', 'cool', 'drag', 'lift', 'wisp', 'soft', 'rot', 'turn', 'pic', 'level']);
    const bits = pool(MAX_BITS, ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'kind', 'size', 'r', 'g', 'b', 'alpha', 'seed', 'level', 'ground']);
    const junk = pool(MAX_JUNK, ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'kind', 'size', 'r', 'g', 'b', 'a', 'spin', 'tumble', 'roll', 'seed', 'level', 'ground', 'burn', 'smoke']);

    const cars = [];                        // what we remember about every car
    let decks = [];                         // what covers the ground: bridges and tunnel roofs
    let blasts = [], sources = [], views = [], lastShots = [];
    const lightList = [], hazeList = [];
    const puffData = new Float32Array(MAX_SMOKE * FLOATS);
    // Every junk piece has a shadow, and rockets and glows need room too
    const bitData = new Float32Array((MAX_BITS + MAX_JUNK * 2 + 64) * FLOATS);
    const clearData = new Float32Array(MAX_CLEAR * FLOATS);
    const lampData = new Float32Array(MAX_LIGHTS * FLOATS);

    function groundOf(o) {
        return finite(o.height, o.level || 0) * LEVEL_Z;
    }

    function levelOf(o) {
        return o.height !== undefined ? (o.height >= 0.5 ? 1 : 0) : o.level || 0;
    }

    // Nothing is made where no player can see it. Before the first picture everything counts as seen.
    function seen(x, y) {
        if (!views.length) return true;
        for (const v of views) {
            if (x > v.x - 60 && y > v.y - 60 && x < v.x + v.w + 60 && y < v.y + v.h + 60) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ making things

    function smoke(kind, x, y, z, vx, vy, vz, scale, level, color, alpha) {
        const k = SMOKE[kind], p = puffs;
        const i = p.next = (p.next + 1) % budget.smoke;
        const mix = rnd(), tint = color || k.color, shade = 0.85 + rnd() * 0.3;
        p.x[i] = x; p.y[i] = y; p.z[i] = z;
        p.vx[i] = vx; p.vy[i] = vy; p.vz[i] = vz;
        p.age[i] = 0; p.life[i] = k.life[0] + (k.life[1] - k.life[0]) * mix;
        p.s0[i] = k.size[0] * scale; p.s1[i] = k.size[1] * scale * (0.75 + rnd() * 0.5);
        p.r[i] = tint[0] * shade; p.g[i] = tint[1] * shade; p.b[i] = tint[2] * shade;
        p.alpha[i] = k.alpha * (alpha === undefined ? 1 : alpha);
        p.heat[i] = k.heat || 0; p.cool[i] = (k.cool || 0) * (0.8 + rnd() * 0.5);
        p.drag[i] = k.drag; p.lift[i] = k.lift; p.wisp[i] = k.wisp; p.soft[i] = k.wisp > 0.5 ? 1.05 : 0.56;
        p.rot[i] = rnd() * TAU; p.turn[i] = spread(1.6);
        p.pic[i] = Math.floor(rnd() * 16); p.level[i] = level || 0;
        return i;
    }

    function bit(kind, x, y, z, vx, vy, vz, life, size, color, alpha, level, ground) {
        const b = bits, i = b.next = (b.next + 1) % budget.bits;
        b.kind[i] = kind; b.x[i] = x; b.y[i] = y; b.z[i] = z;
        b.vx[i] = vx; b.vy[i] = vy; b.vz[i] = vz;
        b.age[i] = 0; b.life[i] = life; b.size[i] = size;
        b.r[i] = color[0]; b.g[i] = color[1]; b.b[i] = color[2]; b.alpha[i] = alpha;
        b.seed[i] = rnd(); b.level[i] = level || 0; b.ground[i] = ground || 0;
        return i;
    }

    const HOT = [1, 0.62, 0.22];
    const WATER = [0.5, 0.45, 0.4];         // dirty road water, not clean rain

    function sparks(count, x, y, z, speed, lift, level, ground, dirX, dirY) {
        if (calm) count = Math.ceil(count * 0.4);
        for (let i = 0; i < count; i++) {
            const a = rnd() * TAU, v = speed * (0.25 + rnd() * rnd() * 1.1);
            bit(SPARK, x, y, z, Math.cos(a) * v + (dirX || 0), Math.sin(a) * v + (dirY || 0), lift * (0.2 + rnd()), 0.35 + rnd() * rnd() * 0.9, 0.26 + rnd() * rnd() * 0.5, HOT, 1, level, ground);
        }
    }

    function clods(count, x, y, z, speed, lift, color, level, ground, vx, vy, size) {
        for (let i = 0; i < count; i++) {
            const a = rnd() * TAU, v = speed * (0.3 + rnd() * 0.7), s = 0.55 + rnd() * 0.5;
            bit(CLOD, x + spread(4), y + spread(4), z, Math.cos(a) * v + (vx || 0), Math.sin(a) * v + (vy || 0), lift * (0.4 + rnd() * 0.7), 0.5 + rnd() * 0.45,
                (size || 1) * (0.35 + rnd() * rnd() * 0.9), [color[0] * s, color[1] * s, color[2] * s], 1, level, ground);
        }
    }

    function drops(count, x, y, speed, lift, level, ground, vx, vy) {
        for (let i = 0; i < count; i++) {
            const a = rnd() * TAU, v = speed * (0.35 + rnd() * 0.65);
            bit(DROP, x, y, 1, Math.cos(a) * v + (vx || 0), Math.sin(a) * v + (vy || 0), lift * (0.4 + rnd() * 0.6), 0.35 + rnd() * 0.4, 0.13 + rnd() * 0.17, WATER, 0.42, level, ground);
        }
    }

    // Parts lie there for the rest of the race. When the store is full, one that nobody sees goes first.
    function freeJunk() {
        const j = junk;
        for (let k = 1; k <= budget.junk; k++) {
            const i = (j.next + k) % budget.junk;
            if (j.age[i] <= 0 || !seen(j.x[i], j.y[i])) return j.next = i;
        }
        return j.next = (j.next + 1) % budget.junk;
    }

    // Pieces of a car. The player sees at once whose paint it is.
    function scrap(x, y, count, colorId, force, level, ground, burning) {
        const paint = RTG.COLORS && RTG.COLORS[colorId] ? hexColor(RTG.COLORS[colorId].main) : [0.5, 0.12, 0.08];
        for (let n = 0; n < count; n++) {
            const j = junk, i = freeJunk();
            const pick = rnd(), a = rnd() * TAU, v = force * (0.35 + rnd() * 0.75);
            const kind = pick < 0.42 ? PANEL : pick < 0.58 ? BUMPER : pick < 0.74 ? RUBBER : pick < 0.8 ? WHEEL : BOLT;
            j.kind[i] = kind;
            j.size[i] = kind === PANEL ? 2 + rnd() * 2.2 : kind === BUMPER ? 4 + rnd() * 2 : kind === RUBBER ? 2 + rnd() * 1.5 : kind === WHEEL ? 2.3 : 0.7 + rnd() * 0.6;
            j.x[i] = x + spread(6); j.y[i] = y + spread(6); j.z[i] = 3; j.vx[i] = Math.cos(a) * v; j.vy[i] = Math.sin(a) * v; j.vz[i] = 45 + rnd() * 75;
            j.r[i] = paint[0]; j.g[i] = paint[1]; j.b[i] = paint[2];
            j.a[i] = rnd() * TAU; j.spin[i] = spread(18); j.tumble[i] = rnd() * TAU; j.roll[i] = 6 + rnd() * 12;
            j.age[i] = 0.001; j.seed[i] = rnd(); j.level[i] = level || 0; j.ground[i] = ground || 0;
            j.burn[i] = burning && rnd() < 0.6 ? 0.8 + rnd() * 1.4 : 0; j.smoke[i] = 0;
        }
    }

    function explode(x, y) {
        // The event has no level, but the shot or mine was seen on its level a moment ago.
        let level = 0;
        for (const s of lastShots) {
            if (s.level && Math.hypot(s.x - x, s.y - y) < 26) level = 1;
        }
        const g = level * LEVEL_Z;
        if (blasts.length >= 6) blasts.shift();
        blasts.push({ x: x, y: y, age: 0, level: level, ground: g, soot: 0, seed: rnd() * 9 });
        if (RTG.raceGround && RTG.raceGround.stamp) RTG.raceGround.stamp('scorch', x, y, rnd() * TAU, 1, level);
        if (!seen(x, y)) return;
        const many = quality === 2 ? 1 : quality === 1 ? 0.75 : 0.5;
        // Fire in the middle, ground dust pushed outwards below it
        for (let i = 0; i < 16 * many; i++) {
            const a = rnd() * TAU, v = 20 + rnd() * 75;
            smoke('fireball', x + Math.cos(a) * 4, y + Math.sin(a) * 4, g + 3 + rnd() * 8, Math.cos(a) * v, Math.sin(a) * v * 0.8, 14 + rnd() * 40, 0.55 + rnd() * 0.55, level);
        }
        const dust = DUST[surfaceAt(x, y, level)] || DUST.dirt;
        for (let i = 0; i < 26 * many; i++) {
            const a = rnd() * TAU, v = 25 + rnd() * rnd() * 150, far = 6 + rnd() * 10;
            smoke('blast', x + Math.cos(a) * far, y + Math.sin(a) * far, g + 1 + rnd() * 6, Math.cos(a) * v, Math.sin(a) * v, 6 + rnd() * 14, 0.7 + rnd() * 0.6, level);
        }
        sparks(Math.round(46 * many), x, y, g + 4, 330, 110, level, g);
        sparks(Math.round(26 * many), x, y, g + 4, 130, 150, level, g);
        clods(Math.round(46 * many), x, y, g + 3, 190, 150, [dust[0] * 0.5, dust[1] * 0.5, dust[2] * 0.5], level, g, 0, 0, 1.7);
        scrap(x, y, Math.round(6 * many), -1, 120, level, g, true);
    }

    function surfaceAt(x, y, level) {
        try {
            return RTG.surfaceAt && track ? RTG.surfaceAt(track, x, y, level) : 'dirt';
        } catch (e) {
            return 'dirt';
        }
    }

    // ------------------------------------------------------------------ events of the race

    let flashes = [];                       // short light of a hit: { x, y, z, power, age }

    // A small hot core in torn smoke. The light on the ground and the cars does the rest.
    function strike(x, y, z, power, level, vx, vy) {
        if (flashes.length > 7) flashes.shift();
        flashes.push({ x: x, y: y, z: z, power: power, age: 0 });
        for (let i = 0; i < 3 + power * 4; i++) smoke('burning', x + spread(7), y + spread(7), z, vx + spread(70), vy + spread(70), 16, 0.6 + 0.5 * power, level);
        for (let i = 0; i < 2 + power * 4; i++) smoke('engine', x + spread(12), y + spread(12), z, vx + spread(60), vy + spread(60), 18, 0.5 + 0.4 * power, level, [0.24, 0.21, 0.2]);
    }

    const handlers = {
        bump: function (e, car) {
            const force = finite(e.force, 0.3), g = groundOf(car), level = levelOf(car), x = finite(e.x, car.x), y = finite(e.y, car.y);
            if (force > 0.12) sparks(Math.round(6 + force * 44), x, y, g + 4, 90 + force * 190, 40 + force * 70, level, g, car.vx * 0.45, car.vy * 0.45);
            if (force > 0.35) {
                clods(Math.round(force * 8), x, y, g + 3, 60, 60, DUST[car.surface] || DUST.dirt, level, g);
                smoke('dust', x, y, g + 2, spread(20), spread(20), 6, 0.9, level, DUST[car.surface], 0.9);
            }
            if (force > 0.55) strike(x, y, g + 4, (force - 0.3) * 0.7, level, car.vx * 0.5, car.vy * 0.5);
            if (force > 0.3) scrap(x, y, 1 + Math.round(force * 4), car.entry && car.entry.colorId, 50 + force * 80, level, g, false);
        },
        jump: function (e, car) {
            for (let i = 0; i < 5; i++) smoke('dust', car.x + spread(14), car.y + spread(14), groundOf(car) + 1, car.vx * 0.2, car.vy * 0.2, 6, 0.8, levelOf(car), DUST[car.surface]);
        },
        land: function (e, car) {
            const force = finite(e.force, 0.4), g = groundOf(car), level = levelOf(car), wet = car.surface === 'water' || track.weather === 'rain';
            const n = 6 + Math.round(force * 9);
            for (let i = 0; i < n; i++) {
                const a = (i + rnd()) / n * TAU;
                smoke(wet ? 'spray' : 'dust', car.x + Math.cos(a) * 9, car.y + Math.sin(a) * 9, g + 1, Math.cos(a) * 85 + car.vx * 0.3, Math.sin(a) * 85 + car.vy * 0.3, 4, 0.85, level, wet ? null : DUST[car.surface]);
            }
            clods(Math.round(force * 12), car.x, car.y, g + 1, 80, 70, DUST[car.surface] || DUST.dirt, level, g, car.vx * 0.4, car.vy * 0.4);
            if (force > 0.55) sparks(10, car.x, car.y, g + 1, 70, 40, level, g, car.vx * 0.6, car.vy * 0.6);
        },
        splash: function (e, car) {
            const g = groundOf(car), level = levelOf(car), x = finite(e.x, car.x), y = finite(e.y, car.y);
            // Out from under the wheels and to the back, not up over the roof
            const cos = Math.cos(car.a), sin = Math.sin(car.a);
            for (let i = 0; i < 26; i++) {
                const side = i % 2 ? 8 : -8, back = i % 4 < 3 ? -11 : 9;
                drops(1, x + cos * back - sin * side, y + sin * back + cos * side, 45, 55, level, g, car.vx * 0.3 - sin * side * 7, car.vy * 0.3 + cos * side * 7);
            }
            for (let i = 0; i < 9; i++) {
                const a = rnd() * TAU;
                smoke('spray', x + Math.cos(a) * 6, y + Math.sin(a) * 6, g + 2, Math.cos(a) * 70 + car.vx * 0.35, Math.sin(a) * 70 + car.vy * 0.35, 28, 1.15, level);
            }
            for (let i = 0; i < 2; i++) bit(RIPPLE, x - cos * 20 + spread(12), y - sin * 20 + spread(12), 0, 0, 0, 0, 0.4 + i * 0.15, 4 + i * 2, WATER, 0.1, level, g);
        },
        oil: function (e, car) {
            clods(12, car.x, car.y, groundOf(car) + 1, 70, 50, [0.035, 0.03, 0.045], levelOf(car), groundOf(car), car.vx * 0.4, car.vy * 0.4);
        },
        fire: function (e, car) {
            const g = groundOf(car), level = levelOf(car), x = finite(e.x, car.x), y = finite(e.y, car.y), cos = Math.cos(car.a), sin = Math.sin(car.a);
            // The blast goes out behind the launcher
            for (let i = 0; i < 9; i++) {
                const v = 40 + rnd() * 110;
                smoke('rocket', x - cos * 8, y - sin * 8, g + 6, car.vx * 0.5 - cos * v + spread(50), car.vy * 0.5 - sin * v + spread(50), 6, 1.2, level);
            }
            sparks(8, x, y, g + 6, 60, 30, level, g, car.vx - cos * 60, car.vy - sin * 60);
        },
        hit: function (e, car) {
            const g = groundOf(car), level = levelOf(car);
            if (e.weapon === 'oil') {
                handlers.oil(e, car);
                return;
            }
            strike(car.x, car.y, g + 5, e.weapon === 'spikes' ? 0.4 : 0.9, level, car.vx * 0.5, car.vy * 0.5);
            sparks(26, car.x, car.y, g + 5, 150, 80, level, g, car.vx * 0.4, car.vy * 0.4);
            if (e.weapon !== 'spikes') scrap(car.x, car.y, 5, car.entry && car.entry.colorId, 115, level, g, false);
        },
        flat: function (e, car) {
            clods(10, car.x, car.y, groundOf(car) + 2, 90, 80, [0.05, 0.05, 0.055], levelOf(car), groundOf(car), car.vx * 0.5, car.vy * 0.5, 1.4);
        },
        // The freight train: a car that leans on the wagons, or one that stood in its way
        train: function (e, car) {
            const g = groundOf(car), level = levelOf(car), hard = finite(e.force, 0.5);
            sparks(Math.round(10 + 34 * hard), e.x, e.y, g + 5, 120, 70, level, g, car.vx * 0.3, 90);
            if (e.what !== 'hit') return;
            for (let i = 0; i < 9; i++) smoke('dust', e.x + spread(16), e.y + spread(12), g + 2, car.vx * 0.4 + spread(60), 70 + spread(60), 8, 1.2, level, DUST[car.surface] || DUST.dirt, 0.9);
            for (let i = 0; i < 4; i++) smoke('steam', e.x + spread(10), e.y + spread(8), g + 6, spread(40), 60, 20, 1, level);
        },
        cash: function (e, car) {
            sparks(9, finite(e.x, car.x), finite(e.y, car.y), groundOf(car) + 4, 60, 70, levelOf(car), groundOf(car), car.vx * 0.3, car.vy * 0.3);
        },
        reset: function (e, car) {
            cars[e.car] = null;
            for (let i = 0; i < 7; i++) smoke('steam', car.x + spread(16), car.y + spread(12), groundOf(car) + 2, spread(30), spread(30), 8, 1, levelOf(car), null, 0.7);
        }
    };

    function event(e) {
        if (!core || !e) return;
        if (e.type === 'explode') {
            explode(e.x, e.y);
            return;
        }
        const handler = Object.prototype.hasOwnProperty.call(handlers, e.type) ? handlers[e.type] : null, car = race && race.cars[e.car];
        if (handler && car && (seen(car.x, car.y) || e.type === 'reset')) handler(e, car);
    }

    // ------------------------------------------------------------------ cars

    // Counts up and says how many whole things are due now
    function due(memo, name, amount) {
        memo[name] = Math.min(4, memo[name] + amount);
        const n = Math.floor(memo[name]);
        memo[name] -= n;
        return n;
    }

    const CAR_SCALE = 1.25;                 // core draws the cars this much longer than they collide
    const PIPES = {};

    // Where the exhausts of a class end, as shares of the length: [along, across, direction along, direction across]
    function pipesOf(car) {
        const id = car.entry ? car.entry.classId : 0;
        if (!PIPES[id]) {
            const top = RTG.art && RTG.art.carTop && RTG.art.carTop(id);
            if (!top || !top.points || !top.points.pipes) return [[-0.48, -0.14, -1, 0], [-0.48, 0.14, -1, 0]];
            PIPES[id] = top.points.pipes.map(function (p) {
                const long = Math.hypot(p[2], p[3]) || 1;
                return [(p[0] - top.size[0] / 2) / top.length * CAR_SCALE, (p[1] - top.size[1] / 2) / top.length * CAR_SCALE, p[2] / long, p[3] / long];
            });
        }
        return PIPES[id];
    }

    function followCar(i, dt) {
        const car = race.cars[i];
        const memo = cars[i] || (cars[i] = { speed: car.speed || 0, pull: 0, flash: 0, brake: 0, dust: 0, soot: 0, steam: 0, flame: 0, rim: 0, spray: 0, idle: rnd(), damage: car.damage || 0 });
        const v = Math.hypot(car.vx, car.vy), cos = Math.cos(car.a), sin = Math.sin(car.a);
        const gain = clamp((v - memo.speed) / dt, -400, 250);
        memo.speed = v;
        memo.pull += (Math.max(0, gain) - memo.pull) * Math.min(1, dt * 8);
        // Off the throttle: unburnt fuel goes off in the pipes
        if (memo.pull > 14) memo.loaded = 0.5;
        else memo.loaded = Math.max(0, (memo.loaded || 0) - dt);
        if (gain < -15 && memo.loaded > 0 && v > 55 && !RTG.isKart(car.entry.classId)) {
            memo.loaded = 0;
            memo.pops = 1 + Math.floor(rnd() * 3);
        }
        if (memo.pops > 0 && memo.flash <= 0 && rnd() < dt * 8) {
            memo.pops--;
            memo.flash = 0.13;
        }
        memo.brake = gain < -260 && v > 60 ? 0.12 : Math.max(0, memo.brake - dt);
        memo.flash = Math.max(0, memo.flash - dt);
        if (!seen(car.x, car.y)) return;

        const len = (car.stats && car.stats.len) || 24, wid = (car.stats && car.stats.wid) || 13;
        const level = levelOf(car), g = groundOf(car), z = g + Math.max(0, car.z || 0), grounded = !(car.z > 1);
        const slip = Math.abs(car.slip || 0), surface = car.surface || 'dirt', dust = DUST[surface] || DUST.dirt;
        const wet = track.weather === 'rain' && surface !== 'snow' && surface !== 'ice';
        const less = quality === 2 ? 1 : quality === 1 ? 0.7 : 0.45;
        const wheel = function (side, along) {
            const s = side * wid * 0.4;
            return { x: car.x + cos * len * along - sin * s, y: car.y + sin * len * along + cos * s };
        };

        // Tyres
        if (grounded && v > 22) {
            const loose = LOOSE[surface] || 0, hard = car.handbrake || car.whirl > 0 || memo.brake > 0;
            let rate = loose ? loose * (1 + v / 17 + slip / 3.5 + (hard ? 16 : 0)) : 0;
            if (wet) rate *= 0.4;                      // wet ground throws mud, not dust
            for (let n = due(memo, 'dust', rate * less * dt); n > 0; n--) {
                const w = wheel(rnd() < 0.5 ? -1 : 1, -0.36), big = clamp(0.62 + v / 420 + slip / 170, 0.6, 1.25);
                smoke('dust', w.x + spread(4), w.y + spread(4), g + 1, car.vx * 0.16 + spread(30), car.vy * 0.16 + spread(30), 4 + rnd() * 7, big, level, dust);
                if (rnd() < 0.55) clods(surface === 'mud' ? 3 : 1, w.x, w.y, g + 1, 30, 62, dust, level, g, -cos * 40 + car.vx * 0.25, -sin * 40 + car.vy * 0.25, surface === 'mud' ? 1.4 : 0.8);
            }
            if (!loose && surface !== 'water' && (slip > 55 || hard)) {
                for (let n = due(memo, 'dust', (slip / 5 + (hard ? 18 : 0)) * (wet ? 0.35 : 1) * less * dt); n > 0; n--) {
                    const w = wheel(rnd() < 0.5 ? -1 : 1, -0.36);
                    smoke('tyre', w.x, w.y, g + 1, car.vx * 0.18 + spread(18), car.vy * 0.18 + spread(18), 5, 0.95, level);
                }
            }
            if (wet || surface === 'water') {
                // A rooster tail of water: mist that hangs, and drops that fall
                for (let n = due(memo, 'spray', v / 7 * less * dt * (surface === 'water' ? 2 : 1)); n > 0; n--) {
                    const w = wheel(rnd() < 0.5 ? -1 : 1, -0.6);
                    smoke('spray', w.x, w.y, g + 2, car.vx * 0.42 + spread(24), car.vy * 0.42 + spread(24), 14 + rnd() * 18, 0.8 + v / 500, level);
                    if (rnd() < 0.8) drops(1, w.x, w.y, 26, 34, level, g, car.vx * 0.3, car.vy * 0.3);
                }
            }
        }

        // Diesel: soot whenever the engine pulls, a cough now and then on the grid
        const pipe = function () {
            const all = pipesOf(car), p = all[Math.floor(rnd() * all.length)];
            return { x: car.x + (cos * p[0] - sin * p[1]) * len, y: car.y + (sin * p[0] + cos * p[1]) * len, dx: cos * p[2] - sin * p[3], dy: sin * p[2] + cos * p[3] };
        };
        const working = race.phase === 'racing' && v > 25 && gain > -60;     // these engines never burn clean
        if (working || memo.pull > 18 || car.nitroTime > 0) {
            const thin = RTG.isKart(car.entry.classId) ? 0.16 : 1; // a two-stroke only trails a little blue haze
            const rate = thin * Math.min(46, 12 + v / 6 + memo.pull * 0.14 + (car.nitroTime > 0 ? 8 : 0));
            for (let n = due(memo, 'soot', rate * less * dt); n > 0; n--) {
                // Set back along the way driven since the last frame, or fast cars would leave dots
                const p = pipe(), v0 = 34 + rnd() * 24, late = rnd() * dt + rnd() * 0.02;
                smoke('diesel', p.x - car.vx * late, p.y - car.vy * late, z + 5, car.vx * 0.3 + p.dx * v0 + spread(12), car.vy * 0.3 + p.dy * v0 + spread(12), 13, (0.7 + clamp(memo.pull / 260, 0, 0.55)) * (thin < 1 ? 0.5 : 1), level, thin < 1 ? [0.5, 0.52, 0.56] : null, thin < 1 ? 0.3 : 0.82 + clamp(memo.pull / 180, 0, 0.18));
            }
        } else if (v < 30) {
            for (let n = due(memo, 'soot', (race.phase === 'countdown' ? 7 : 3) * less * dt); n > 0; n--) {
                const p = pipe();
                smoke('idle', p.x, p.y, z + 4, p.dx * 20 + spread(6), p.dy * 20 + spread(6), 5, 0.8, level);
            }
        }

        // Sparks with the flames out of the pipes: lifting off, a good handbrake turn, nitro
        const nitro = car.nitroTime > 0, burst = car.launch > 0;
        if (nitro || burst || memo.flash > 0) {
            for (let n = due(memo, 'flame', (nitro ? 34 : 24) * dt); n > 0; n--) {
                const p = pipe();
                sparks(1, p.x, p.y, z + 4, 26, 10, level, g, car.vx * 0.55 + p.dx * 90, car.vy * 0.55 + p.dy * 90);
            }
        }

        // Wounded engines: white steam first, black smoke later, fire at the end
        const hurt = car.damage || 0;
        if (hurt > 0.25) {
            const bad = clamp((hurt - 0.55) / 0.3, 0, 1);
            for (let n = due(memo, 'steam', (6 + (hurt - 0.25) * 30) * (car.out ? 2.4 : hurt >= 0.8 ? 1.5 : 1) * less * dt); n > 0; n--) {
                const x = car.x + cos * len * 0.3 + spread(6), y = car.y + sin * len * 0.3 + spread(6);
                smoke(rnd() < bad ? 'engine' : 'steam', x, y, z + 7, car.vx * 0.4 + spread(12), car.vy * 0.4 + spread(12), 16, (0.65 + hurt * 0.4) * (car.out ? 1.5 : 1), level);
                if (hurt > 0.85 && rnd() < 0.7) smoke('fire', x, y, z + 6, car.vx * 0.85 + spread(8), car.vy * 0.85 + spread(8), 14, 0.7, level);
            }
        }

        // On the rims
        if (car.flat > 0 && grounded && v > 25) {
            for (let n = due(memo, 'rim', (16 + v / 5) * less * dt); n > 0; n--) {
                const w = wheel(rnd() < 0.5 ? -1 : 1, -0.36);
                sparks(1, w.x, w.y, g + 1, 40, 34, level, g, car.vx * 0.35, car.vy * 0.35);
                if (rnd() < 0.25) clods(1, w.x, w.y, g + 1, 40, 60, [0.05, 0.05, 0.055], level, g, car.vx * 0.3, car.vy * 0.3, 1.3);
            }
        }
    }

    let party = null;                       // the winner's moment: { x, y, sides, age }

    function celebrate(x, y, angle, first) {
        if (!core || !race) return;
        const level = 0, cos = Math.cos(angle), sin = Math.sin(angle);
        if (!first) {
            for (let i = 0; i < 9; i++) smoke('steam', x + spread(18), y + spread(18), 3, spread(50), spread(50), 14, 1.1, level, [0.5, 0.49, 0.5]);
            sparks(8, x, y, 5, 90, 60, level, 0);
            return;
        }
        const wide = (track.roadHalf || 38) + 5;
        // The car runs on; the flares stand a little ahead, so that it drives into their light
        party = { age: 0, due: 0, x: x + cos * 34, y: y + sin * 34, sides: [-1, 1].map(function (s) { return { x: x + cos * 34 - sin * s * wide, y: y + sin * 34 + cos * s * wide, inX: sin * s, inY: -cos * s }; }) };
        party.sides.forEach(function (p) { sparks(34, p.x, p.y, 5, 260, 130, level, 0, p.inX * 90, p.inY * 90); });
        sparks(24, x, y, 6, 220, 120, level, 0, cos * 80, sin * 80);
    }

    function moveParty(dt) {
        if (!party) return;
        party.age += dt;
        if (party.age > 4.2) {
            party = null;
            return;
        }
        const left = clamp((3.6 - party.age) / 1.2, 0, 1);
        party.due += dt * 60 * left;
        while (party.due >= 1) {
            party.due--;
            const p = party.sides[rnd() < 0.5 ? 0 : 1];
            if (rnd() < 0.55) sparks(1, p.x, p.y, 8, 120, 120, 0, 0, p.inX * 45, p.inY * 45);
            if (rnd() < 0.32) smoke('fire', p.x + spread(3), p.y + spread(3), 5, p.inX * 14, p.inY * 14, 18, 0.75, 0);
            if (rnd() < 0.8) smoke('flare', p.x + spread(9), p.y + spread(9), 8, spread(52) - p.inX * 8, spread(52) - p.inY * 8, 20, 0.4 + rnd() * 1.1, 0);
            if (rnd() < 0.8) {
                bit(ASH, party.x + spread(260), party.y + spread(170), 20 + rnd() * 60, 14 + spread(16), -14 + spread(16), -7, 1.6 + rnd() * 1.6, 0.4 + rnd() * 0.5, rnd() < 0.3 ? HOT : [0.42, 0.4, 0.4], 0.9, 1, 0);
            }
        }
    }

    function isShot(o) {
        return o.type === 'rocket' || o.type === 'homing';
    }

    function followShots(dt) {
        lastShots.length = 0;
        for (const o of race.objects || []) {
            if (isShot(o) || o.type === 'mine') lastShots.push({ x: o.x, y: o.y, level: levelOf(o) });
            if (!isShot(o) || !seen(o.x, o.y)) continue;
            const cos = Math.cos(o.a), sin = Math.sin(o.a), z = groundOf(o) + finite(o.z, 0) + 5, speed = finite(o.speed, 300);
            // A step for every few units flown, so the trail has no gaps at any frame rate
            const n = Math.min(5, Math.max(1, Math.round(speed * dt / 3.2)));
            for (let k = 0; k < n; k++) {
                const back = 8 + speed * dt * k / n;
                if (rnd() < (quality === 2 ? 0.85 : 0.5)) smoke('rocket', o.x - cos * back, o.y - sin * back, z, -cos * 18 + spread(9), -sin * 18 + spread(9), 3, 0.85, levelOf(o));
            }
            if (rnd() < dt * 30) sparks(1, o.x - cos * 9, o.y - sin * 9, z, 20, 8, levelOf(o), groundOf(o), -cos * 60, -sin * 60);
        }
    }

    // ------------------------------------------------------------------ movement

    let gust = 0;

    function movePuffs(dt) {
        const p = puffs, windX = 11 + 6 * gust, windY = -13 + 4 * gust;
        for (let i = 0; i < budget.smoke; i++) {
            if (p.age[i] >= p.life[i]) continue;
            p.age[i] += dt;
            const keep = Math.exp(-p.drag[i] * dt);
            const high = 0.35 + Math.min(1.6, p.z[i] / 22);        // the wind is stronger up there
            p.vx[i] = p.vx[i] * keep + windX * high * (1 - keep);
            p.vy[i] = p.vy[i] * keep + windY * high * (1 - keep);
            p.vz[i] = p.vz[i] * keep + p.lift[i] * dt;
            p.x[i] += p.vx[i] * dt; p.y[i] += p.vy[i] * dt;
            p.z[i] = Math.max(p.level[i] * LEVEL_Z * 0.5, p.z[i] + p.vz[i] * dt);
            p.rot[i] += p.turn[i] * dt * (1 - 0.6 * p.age[i] / p.life[i]);
            p.heat[i] = Math.max(0, p.heat[i] - p.cool[i] * dt);
        }
        // A fast car ploughs through what hangs in the air
        for (const car of race.cars) {
            const v = Math.hypot(car.vx, car.vy);
            if (v < 90 || !seen(car.x, car.y)) continue;
            const force = v * dt * 3.2;
            for (let i = 0; i < budget.smoke; i++) {
                const dx = p.x[i] - car.x, dy = p.y[i] - car.y;
                if (dx > 26 || dx < -26 || dy > 26 || dy < -26 || p.age[i] >= p.life[i]) continue;
                const d = Math.hypot(dx, dy) + 1, push = force * Math.max(0, 1 - d / 26);
                p.vx[i] += dx / d * push + car.vx / v * push * 0.4;
                p.vy[i] += dy / d * push + car.vy / v * push * 0.4;
                p.turn[i] += (dx * car.vy - dy * car.vx) / (d * v) * push * 0.05;
            }
        }
    }

    function moveBits(dt) {
        const b = bits;
        for (let i = 0; i < budget.bits; i++) {
            if (b.age[i] >= b.life[i]) continue;
            b.age[i] += dt;
            if (b.kind[i] === RIPPLE || b.kind[i] === EMBER) continue;
            b.x[i] += b.vx[i] * dt; b.y[i] += b.vy[i] * dt;
            if (b.kind[i] === ASH) {        // sails down, swaying
                b.z[i] = Math.max(1, b.z[i] + b.vz[i] * dt);
                b.x[i] += Math.sin(b.age[i] * 3 + b.seed[i] * 9) * 9 * dt;
                continue;
            }
            b.vz[i] -= (b.kind[i] === SPARK ? 210 : 280) * dt;
            b.z[i] += b.vz[i] * dt;
            if (b.kind[i] === SPARK) {
                const keep = Math.exp(-2.4 * dt);
                b.vx[i] *= keep; b.vy[i] *= keep;
            }
            if (b.z[i] >= b.ground[i] || b.vz[i] > 0) continue;
            b.z[i] = b.ground[i];
            if (b.kind[i] === DROP) {
                b.kind[i] = RIPPLE; b.age[i] = 0; b.life[i] = 0.22; b.size[i] = 0.9 + rnd() * 1.1; b.alpha[i] = 0.16;
            } else if (b.kind[i] === SPARK) {
                b.vz[i] *= -0.45; b.vx[i] *= 0.7; b.vy[i] *= 0.7;
                // Some of the thick ones stay behind as embers
                if (b.size[i] > 0.3 && b.seed[i] < 0.5) {
                    b.kind[i] = EMBER; b.age[i] = 0; b.life[i] = 0.8 + b.seed[i] * 5; b.size[i] = 0.25 + b.seed[i] * b.seed[i] * 2.2; b.vx[i] = b.vy[i] = b.vz[i] = 0;
                }
            } else {
                b.vz[i] = 0; b.vx[i] *= 0.2; b.vy[i] *= 0.2;
            }
        }
    }

    function moveJunk(dt) {
        const j = junk;
        for (let i = 0; i < budget.junk; i++) {
            if (j.age[i] <= 0) continue;
            j.age[i] += dt;
            if (j.burn[i] > 0) {
                j.burn[i] -= dt; j.smoke[i] += dt * 22;
                while (j.smoke[i] >= 1) {
                    j.smoke[i]--;
                    if (seen(j.x[i], j.y[i])) smoke('burning', j.x[i], j.y[i], j.z[i], j.vx[i] * 0.2, j.vy[i] * 0.2, 6, 0.75, j.level[i]);
                }
            }
            const flying = j.z[i] > j.ground[i] || j.vz[i] > 0;
            if (!flying && Math.abs(j.vx[i]) + Math.abs(j.vy[i]) < 4) continue;
            j.x[i] += j.vx[i] * dt; j.y[i] += j.vy[i] * dt; j.a[i] += j.spin[i] * dt;
            if (flying) {
                j.vz[i] -= 260 * dt; j.z[i] += j.vz[i] * dt; j.tumble[i] += j.roll[i] * dt;
                if (j.z[i] <= j.ground[i]) {
                    j.z[i] = j.ground[i]; j.vz[i] *= -0.35; j.vx[i] *= 0.6; j.vy[i] *= 0.6; j.spin[i] *= 0.5; j.roll[i] *= 0.6;
                    if (j.kind[i] !== RUBBER && j.vz[i] > 14 && seen(j.x[i], j.y[i])) sparks(3, j.x[i], j.y[i], j.z[i] + 0.5, 40, 25, j.level[i], j.ground[i], j.vx[i], j.vy[i]);
                    if (j.vz[i] < 14) {
                        j.vz[i] = 0; j.tumble[i] = 0;       // lies flat at last
                    }
                }
            } else {
                const keep = Math.exp(-4 * dt);
                j.vx[i] *= keep; j.vy[i] *= keep; j.spin[i] *= keep;
            }
        }
        // Cars kick loose parts out of their way
        for (const car of race.cars) {
            if (Math.abs(car.vx) + Math.abs(car.vy) < 40 || car.z > 4) continue;
            for (let i = 0; i < budget.junk; i++) {
                if (j.age[i] < 0.6 || j.z[i] > j.ground[i] + 3 || j.level[i] !== levelOf(car)) continue;
                const dx = j.x[i] - car.x, dy = j.y[i] - car.y;
                if (dx * dx + dy * dy > 130) continue;
                const side = dx * -car.vy + dy * car.vx > 0 ? 1 : -1;
                j.vx[i] = car.vx * 0.6 - car.vy * 0.3 * side; j.vy[i] = car.vy * 0.6 + car.vx * 0.3 * side; j.vz[i] = 24 + rnd() * 34;
                j.spin[i] = spread(20); j.roll[i] = 8 + rnd() * 8; j.age[i] = 0.01;
            }
        }
    }

    function moveBlasts(dt) {
        for (let i = blasts.length - 1; i >= 0; i--) {
            const b = blasts[i];
            b.age += dt;
            if (b.age > 4) {
                blasts.splice(i, 1);
                continue;
            }
            if (b.age < 0.12 || b.age > 2.4 || !seen(b.x, b.y)) continue;
            b.soot += dt * (quality === 2 ? 26 : 14) * (1 - b.age / 3);
            while (b.soot >= 1) {
                b.soot--;
                const i2 = smoke('column', b.x + spread(9), b.y + spread(7), b.ground + 2, spread(16), spread(12), 26 + rnd() * 14, 0.75 + rnd() * 0.3, b.level);
                puffs.heat[i2] *= clamp(1.4 - b.age * 0.8, 0, 1.4);
                if (rnd() < 0.9) smoke('fire', b.x + spread(15), b.y + spread(12), b.ground + 1, spread(14), spread(10), 10, 1.1 * clamp(1.5 - b.age * 0.4, 0.5, 1.2), b.level);
            }
        }
    }

    function moveSources(dt) {
        for (let i = sources.length - 1; i >= 0; i--) {
            const s = sources[i];
            if (s.off) {
                sources.splice(i, 1);
                continue;
            }
            if (!seen(s.x, s.y)) continue;
            s.due = Math.min(3, s.due + dt * s.rate * (quality === 2 ? 1 : 0.6));
            while (s.due >= 1) {
                s.due--;
                smoke(s.kind, s.x + spread(4), s.y + spread(3), s.z, spread(8), spread(8), 9 + rnd() * 9, s.scale, s.level);
            }
        }
    }

    function setQuality(dt) {
        if (core.quality !== undefined && core.quality !== null) {
            quality = clamp(Math.round(core.quality), 0, 2);
        } else {
            // Nobody decides for us: two slow seconds take one step down, for the rest of the race
            slowFor = dt > 1 / 42 ? slowFor + dt : Math.max(0, slowFor - dt * 2);
            if (slowFor > 2 && ownLimit > 0) {
                ownLimit--;
                slowFor = 0;
            }
            quality = ownLimit;
        }
        if (budget === BUDGET[quality]) return;
        budget = BUDGET[quality];
        puffs.age.fill(1e6, budget.smoke);
        bits.age.fill(1e6, budget.bits);
        junk.age.fill(0, budget.junk);
    }

    function update(currentRace, dt) {
        if (!core || !currentRace) return;
        if (race !== currentRace) setTrack(currentRace);
        calm = core.reducedMotion !== undefined ? !!core.reducedMotion : !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (!(dt > 0)) return;
        setQuality(dt);
        dt = Math.min(dt, 0.05);
        time += dt;
        gust = Math.sin(time * 0.31) * 0.6 + Math.sin(time * 0.83 + 1) * 0.4;
        for (let i = 0; i < race.cars.length; i++) followCar(i, dt);
        followShots(dt);
        moveSources(dt);
        moveParty(dt);
        flashes.forEach(function (f) { f.age += dt; });
        flashes = flashes.filter(function (f) { return f.age < 0.3; });
        moveBlasts(dt);
        movePuffs(dt);
        moveBits(dt);
        moveJunk(dt);
    }

    // ------------------------------------------------------------------ light and hot air for the others

    function putLight(x, y, z, color, power, radius) {
        if (lightList.length < 24) lightList.push({ x: x, y: y, z: z, r: color[0] * power, g: color[1] * power, b: color[2] * power, radius: radius, angle: 0, cone: 0, shadow: radius > 150 });
    }

    function inView(view, x, y, margin) {
        return x > view.x - margin && y > view.y - margin && x < view.x + view.w + margin && y < view.y + view.h + margin;
    }

    // How bright an explosion is. Calm players get a slow swell instead of a flash.
    function blastPower(age) {
        if (calm) return age < 0.35 ? age / 0.35 * 0.8 : Math.max(0, 0.8 - (age - 0.35) * 0.3);
        const embers = clamp((3 - age) / 1.5, 0, 1) * 0.5 * flutter(age);     // what keeps burning on the ground
        return age < 0.09 ? 1.35 : Math.max(embers, 1.3 * Math.exp(-(age - 0.09) * 3.4));
    }

    function flutter(i) {
        return calm ? 0.85 : 0.82 + 0.12 * Math.sin(time * 31 + i * 5) + 0.06 * Math.sin(time * 53 + i);
    }

    function lights(view) {
        lightList.length = 0;
        if (!core || !race) return lightList;
        for (const b of blasts) {
            const power = blastPower(b.age);
            if (power > 0.02 && inView(view, b.x, b.y, 230)) putLight(b.x, b.y, b.ground + 22, [1, 0.5, 0.17], power, 230);
        }
        for (const f of flashes) {
            const power = f.power * (calm ? 0.35 * Math.sin(f.age / 0.3 * Math.PI) : Math.exp(-f.age * 11));
            if (inView(view, f.x, f.y, 100)) putLight(f.x, f.y, f.z + 8, [1, 0.5, 0.18], power, 95);
        }
        if (party) {
            const power = 1.1 * clamp((3.8 - party.age) / 1.4, 0, 1) * clamp(party.age * (calm ? 1.5 : 12), 0, 1);
            party.sides.forEach(function (p, i) { putLight(p.x, p.y, 14, i ? [1, 0.36, 0.1] : [1, 0.16, 0.42], power * flutter(i), 170); });
        }
        for (const o of race.objects || []) {
            if (isShot(o) && inView(view, o.x, o.y, 90)) putLight(o.x - Math.cos(o.a) * 10, o.y - Math.sin(o.a) * 10, groundOf(o) + 8, o.type === 'homing' ? [0.35, 1, 0.4] : [1, 0.58, 0.22], 1.1 * flutter(o.id || 0), 95);
        }
        for (let i = 0; i < race.cars.length; i++) {
            const car = race.cars[i], memo = cars[i];
            if (!memo || !inView(view, car.x, car.y, 120)) continue;
            const cos = Math.cos(car.a), sin = Math.sin(car.a), z = groundOf(car) + (car.z || 0) + 7;
            // The light comes from where the pipes are, whether that is the tail or the bonnet
            const pipes = pipesOf(car), out = pipes[calm ? 0 : Math.floor(time * 20) % pipes.length] || [-0.5, 0, -1, 0], len = (car.stats && car.stats.len) || 24;
            const px = car.x + (cos * out[0] - sin * out[1]) * len, py = car.y + (sin * out[0] + cos * out[1]) * len;
            if (car.nitroTime > 0) putLight(car.x - cos * 21, car.y - sin * 21, z, [0.3, 0.58, 1], 1.5 * flutter(i), 115);
            else if (car.launch > 0) putLight(px, py, z, [1, 0.5, 0.18], 0.6 * flutter(i), 60);
            else if (memo.flash > 0 && !calm) putLight(px, py, z, [1, 0.5, 0.18], 0.3 * memo.flash / 0.13, 45);
            if (car.damage > 0.85) putLight(car.x + cos * 7, car.y + sin * 7, z + 4, [1, 0.42, 0.12], 0.8 * flutter(i + 3), 75);
        }
        for (let i = 0; i < budget.junk; i++) {
            if (junk.age[i] > 0 && junk.burn[i] > 0 && inView(view, junk.x[i], junk.y[i], 50)) putLight(junk.x[i], junk.y[i], junk.z[i] + 4, [1, 0.45, 0.14], Math.min(0.7, junk.burn[i]) * flutter(i), 42);
        }
        for (const s of sources) {
            if ((s.kind === 'fire' || s.kind === 'burning') && inView(view, s.x, s.y, 90)) putLight(s.x, s.y, s.z + 6, [1, 0.46, 0.15], 0.9 * flutter(s.x), 90);
        }
        return lightList;
    }

    function haze(view) {
        hazeList.length = 0;
        if (!core || !race || calm) return hazeList;
        const put = function (x, y, radius, strength) {
            if (hazeList.length < 8 && inView(view, x, y, radius)) hazeList.push({ x: x, y: y, radius: radius, strength: strength });
        };
        for (const b of blasts) {
            if (b.age < 0.35) put(b.x, b.y, 25 + b.age * 200, 0.3 * (1 - b.age / 0.35));
            else put(b.x + 6, b.y - 8, 34, 0.35 * (1 - b.age / 4));
        }
        for (const car of race.cars) {
            const back = car.nitroTime > 0 ? 34 : 26, v = Math.hypot(car.vx, car.vy);
            if (car.nitroTime > 0 || (track.weather !== 'rain' && (v < 30 || car.damage > 0.6))) put(car.x - Math.cos(car.a) * back, car.y - Math.sin(car.a) * back, car.nitroTime > 0 ? 18 : 10, car.nitroTime > 0 ? 0.9 : 0.35);
        }
        for (const s of sources) {
            if (s.kind === 'fire' || s.kind === 'burning') put(s.x + 3, s.y - 5, 18, 0.5);
        }
        return hazeList;
    }

    // ------------------------------------------------------------------ the graphics card

    // Hands a program to the driver without asking how it went: asking would wait for the compiler.
    function startProgram(vs, fs) {
        const p = gl.createProgram();
        const shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(function (part) {
            const s = gl.createShader(part[0]);
            gl.shaderSource(s, part[1]);
            gl.compileShader(s);
            gl.attachShader(p, s);
            return s;
        });
        gl.linkProgram(p);
        return { p: p, u: {}, shaders: shaders };
    }

    function finishProgram(prog) {
        const p = prog.p;
        if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
            throw new Error('racefx program: ' + gl.getProgramInfoLog(p) + ' ' + prog.shaders.map(function (s) { return gl.getShaderInfoLog(s); }).join(' '));
        }
        prog.shaders.forEach(function (s) { gl.deleteShader(s); });
        const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < n; i++) {
            const name = gl.getActiveUniform(p, i).name;
            prog.u[name] = gl.getUniformLocation(p, name);
        }
    }

    function texture(w, h, format, filter, wrap, data) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        const f = format === 'half' ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : format === 'one' ? [gl.R8, gl.RED, gl.UNSIGNED_BYTE] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, f[0], w, h, 0, f[1], f[2], data || null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        return t;
    }

    function target(textures) {
        const f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        textures.forEach(function (t, i) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); });
        gl.drawBuffers(textures.map(function (t, i) { return gl.COLOR_ATTACHMENT0 + i; }));
        return f;
    }

    function batch(floats) {
        const vao = gl.createVertexArray(), buffer = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, floats * 4, gl.DYNAMIC_DRAW);
        for (let i = 0; i < 3; i++) {
            gl.enableVertexAttribArray(i);
            gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
            gl.vertexAttribDivisor(i, 1);
        }
        gl.bindVertexArray(null);
        return { vao: vao, buffer: buffer };
    }

    const PROGRAMS = {
        puff: [PUFF_VS, PUFF_FS], clear: [CLEAR_VS, CLEAR_FS], lamp: [LAMP_VS, LAMP_FS], cloud: [FULL_VS, CLOUD_FS],
        lay: [FULL_VS, LAY_FS], bit: [BIT_VS, BIT_FS], sky: [SKY_VS, SKY_FS], atlasMaker: [FULL_VS, ATLAS_FS], fogMaker: [FULL_VS, FOG_FS]
    };

    // The work is a list of small steps, so that it can run in slices behind the title screen or between the first frames.
    function setupGpu() {
        gpu = {
            gl: gl, half: !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')),
            parallel: gl.getExtension('KHR_parallel_shader_compile'), sizes: {}, ready: false, failed: false, steps: []
        };
        const g = gpu, names = Object.keys(PROGRAMS);
        // After a lost context nothing of this exists any more; the next picture starts again
        if (gl.canvas && gl.canvas.addEventListener) gl.canvas.addEventListener('webglcontextlost', function () { g.lost = true; }, { once: true });
        names.forEach(function (name) {
            g.steps.push(function () { g[name] = startProgram(PROGRAMS[name][0], PROGRAMS[name][1]); });
        });
        g.steps.push(function () {
            g.empty = gl.createVertexArray();
            g.puffs = batch(puffData.length);
            g.bits = batch(bitData.length);
        });
        g.steps.push(function () {
            g.clears = batch(clearData.length);
            g.lamps = batch(lampData.length);
            g.lampTex = texture(160, 90, g.half ? 'half' : 'byte', gl.LINEAR, gl.CLAMP_TO_EDGE);
            g.lampFbo = target([g.lampTex]);
        });
        names.forEach(function (name) {
            const step = function () { finishProgram(g[name]); };
            step.waits = function () { return !!g.parallel && !gl.getProgramParameter(g[name].p, g.parallel.COMPLETION_STATUS_KHR); };
            g.steps.push(step);
        });
        g.steps.push(function () { g.atlas = bake(g.atlasMaker, 1024, gl.CLAMP_TO_EDGE); });
        g.steps.push(function () { g.fog = bake(g.fogMaker, 256, gl.REPEAT); });
        ['atlas', 'fog'].forEach(function (name) {
            g.steps.push(function () {
                gl.bindTexture(gl.TEXTURE_2D, g[name]);
                gl.generateMipmap(gl.TEXTURE_2D);
            });
        });
        g.next = 0;
    }

    // Draws a texture that never changes: the smoke pictures and the noise
    function bake(prog, size, wrap) {
        const t = texture(size, size, 'byte', gl.LINEAR_MIPMAP_LINEAR, wrap), f = target([t]);
        [gl.BLEND, gl.DEPTH_TEST, gl.SCISSOR_TEST, gl.CULL_FACE].forEach(function (what) { gl.disable(what); });
        gl.bindVertexArray(gpu.empty);
        gl.viewport(0, 0, size, size);
        gl.useProgram(prog.p);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.deleteFramebuffer(f);
        gl.deleteProgram(prog.p);
        return t;
    }

    // Goes on with the setup for some milliseconds, only waiting for the compiler when told to. True when everything is there.
    function advance(ms, wait) {
        const g = gpu;
        if (g.ready || g.failed || gl.isContextLost()) return g.ready;
        const start = performance.now(), oldTarget = gl.getParameter(gl.FRAMEBUFFER_BINDING), oldPort = gl.getParameter(gl.VIEWPORT);
        gl.activeTexture(gl.TEXTURE0);
        try {
            while (g.next < g.steps.length && performance.now() - start < ms) {
                const step = g.steps[g.next];
                if (!wait && step.waits && step.waits()) break;
                step();
                g.next++;
            }
        } catch (e) {
            g.failed = true;                // say it once, then race without effects
            throw e;
        } finally {
            gl.bindVertexArray(null);
            gl.useProgram(null);
            gl.bindTexture(gl.TEXTURE_2D, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, oldTarget);
            gl.viewport(oldPort[0], oldPort[1], oldPort[2], oldPort[3]);
        }
        g.ready = g.next >= g.steps.length;
        return g.ready;
    }

    // Behind the title screen. Whoever calls it may throw this core away; only its gl is used.
    function prepare(newCore) {
        if (!newCore || !newCore.gl || race || (gpu && gpu.gl === newCore.gl && !gpu.lost)) return;
        gl = newCore.gl;
        setupGpu();
        const g = gpu;
        const slice = function () {
            if (gpu !== g || g.ready || g.failed || gl.isContextLost()) return;
            advance(8);
            setTimeout(slice, 16);
        };
        setTimeout(slice, 0);
    }

    // The small buffers for one screen size. A split screen shares them, because both halves are equal.
    function buffersFor(w, h) {
        const key = w + 'x' + h;
        let b = gpu.sizes[key];
        if (!b) {
            const names = Object.keys(gpu.sizes);
            if (names.length > 2) {         // the window was resized: let the oldest go
                const old = gpu.sizes[names[0]];
                [old.c, old.m, old.lit].forEach(function (t) { gl.deleteTexture(t); });
                gl.deleteFramebuffer(old.raw);
                gl.deleteFramebuffer(old.done);
                delete gpu.sizes[names[0]];
            }
            const oldTarget = gl.getParameter(gl.FRAMEBUFFER_BINDING);
            b = { w: w, h: h, c: texture(w, h, 'byte', gl.LINEAR, gl.CLAMP_TO_EDGE), m: texture(w, h, 'byte', gl.LINEAR, gl.CLAMP_TO_EDGE), lit: texture(w, h, gpu.half ? 'half' : 'byte', gl.LINEAR, gl.CLAMP_TO_EDGE) };
            b.raw = target([b.c, b.m]);
            b.done = target([b.lit]);
            gl.bindFramebuffer(gl.FRAMEBUFFER, oldTarget);
            gpu.sizes[key] = b;
        }
        return b;
    }

    // Nothing in the air and nothing on the ground
    function clearAll() {
        cars.length = 0;
        blasts = [];
        views = [];
        lastShots = [];
        flashes = [];
        party = null;
        puffs.age.fill(1e6);
        puffs.life.fill(1);
        bits.age.fill(1e6);
        bits.life.fill(1);
        junk.age.fill(0);
    }

    function setTrack(newRace) {
        race = newRace;
        track = race.track || {};
        air = AIR[track.theme] || AIR.forest;
        clearAll();
        // Old wrecks beside the road still smoulder
        sources = sources.filter(function (s) { return !s.own; });
        (track.props || []).forEach(function (p, i) {
            if (p.type === 'wreck') sources.push({ own: true, kind: 'smoulder', x: p.x, y: p.y, z: 5, level: 0, rate: 2.6, scale: 0.9, due: (i * 0.37) % 1 });
        });
        decks = [];
        (track.grid || []).forEach(function (cell, i) {
            const roof = cell && (cell.over && !cell.over.gap && cell.over || ((cell.tunnel || cell.level === 1) && cell));
            if (!roof) return;
            const x = (i % track.w + 0.5) * 96, y = (Math.floor(i / track.w) + 0.5) * 96, half = track.roadHalf || 38, across = roof.dirs & 10;
            decks.push({ x: x, y: y, hw: across ? 48 : half, hh: across ? half : 48 });
        });
        makeRoad();
    }

    function makeRoad() {
        // Where the road is, coarse and soft: smoke is kept thinner there
        const step = 8, w = Math.max(1, Math.ceil((track.w || 1) * 96 / step)), h = Math.max(1, Math.ceil((track.h || 1) * 96 / step)), data = new Uint8Array(w * h);
        if (RTG.roadDistance && track.grid) {
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) data[y * w + x] = clamp(1 - RTG.roadDistance(track, (x + 0.5) * step, (y + 0.5) * step) / 14, 0, 1) * 255;
            }
        }
        if (gpu.road) gl.deleteTexture(gpu.road);
        gpu.road = texture(w, h, 'one', gl.LINEAR, gl.CLAMP_TO_EDGE, data);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gpu.roadScale = [1 / (w * step), 1 / (h * step)];
    }

    function reset(newCore) {
        core = newCore;
        const lost = gpu && gl === newCore.gl && gpu.lost;
        gl = newCore.gl;
        if (!gpu || gpu.gl !== gl || lost) setupGpu();
        seed = 20261;
        time = 0;
        ownLimit = 2;
        slowFor = 0;
        race = null;
        sources = [];
        views = [];
        party = null;
        flashes = [];
    }

    // ------------------------------------------------------------------ drawing

    let camH = 420, midX = 0, midY = 0;

    function leanX(x, z) {
        return x + (x - midX) * z / camH;
    }

    function leanY(y, z) {
        return y + (y - midY) * z / camH;
    }

    // 1 in the open, 0 for something on the ground that a bridge or a tunnel roof covers. Soft at the edge, by `soft` units.
    function open(x, y, level, soft) {
        if (level) return 1;
        let least = 1;
        for (const d of decks) {
            const out = Math.max(Math.abs(x - d.x) - d.hw, Math.abs(y - d.y) - d.hh);
            if (out < soft) least = Math.min(least, clamp(out / soft + 0.3, 0, 1));
        }
        return least;
    }

    function fillPuffs(view) {
        const p = puffs, d = puffData;
        let n = 0;
        // From the oldest to the newest, so fresh smoke lies on top
        for (let k = 1; k <= budget.smoke; k++) {
            const i = (p.next + k) % budget.smoke;
            const t = p.age[i] / p.life[i];
            if (!(t < 1)) continue;
            const grow = 1 - (1 - t) * (1 - t), size = p.s0[i] + (p.s1[i] - p.s0[i]) * grow, x = leanX(p.x[i], p.z[i]), y = leanY(p.y[i], p.z[i]);
            if (!inView(view, x, y, size)) continue;
            const shown = open(p.x[i], p.y[i], p.level[i], size * 0.7);
            if (shown < 0.02) continue;
            const o = n++ * FLOATS;
            d[o] = x; d[o + 1] = y; d[o + 2] = size; d[o + 3] = p.rot[i];
            d[o + 4] = Math.min(1, p.r[i]); d[o + 5] = Math.min(1, p.g[i]); d[o + 6] = Math.min(1, p.b[i]);
            d[o + 7] = shown * p.alpha[i] * Math.min(1, t * 14 + 0.25) * Math.pow(1 - t, 0.55);
            d[o + 8] = p.pic[i]; d[o + 9] = 0.02 + 0.55 * Math.pow(t, 1.6 - p.wisp[i]); d[o + 10] = p.heat[i]; d[o + 11] = p.soft[i];
        }
        return n;
    }

    // Everything the player must see at speed gets a hole in the smoke.
    function fillClear(view) {
        const d = clearData;
        let n = 0;
        const cut = function (x, y, long, wide, angle, amount) {
            if (n >= MAX_CLEAR || !inView(view, x, y, long)) return;
            const o = n++ * FLOATS;
            d[o] = x; d[o + 1] = y; d[o + 2] = long; d[o + 3] = wide; d[o + 4] = angle; d[o + 5] = amount;
        };
        const own = view.car !== undefined ? view.car : view.slot;
        for (let i = 0; i < race.cars.length; i++) {
            const car = race.cars[i];
            const z = groundOf(car) + Math.max(0, car.z || 0), x = leanX(car.x, z), y = leanY(car.y, z), mine = i === own || (own === undefined && car.entry && car.entry.human);
            cut(x, y, mine ? 21 : 19, mine ? 15 : 13, car.a, mine ? 0.95 : 0.85);
            if (mine) cut(x + Math.cos(car.a) * 75, y + Math.sin(car.a) * 68, 62, 30, car.a, 0.45);
        }
        for (const o of race.objects || []) {
            const z = groundOf(o) + finite(o.z, 0);
            if (!isShot(o)) cut(leanX(o.x, z), leanY(o.y, z), 22, 22, 0, 0.88);
            else cut(leanX(o.x, z), leanY(o.y, z), 13, 9, o.a, 0.8);
        }
        for (const h of track.hazards || []) cut(leanX(h.x, (h.level || 0) * LEVEL_Z), leanY(h.y, (h.level || 0) * LEVEL_Z), finite(h.r, 12) + 13, finite(h.r, 12) + 13, 0, 0.8);
        for (const c of race.cash || []) {
            if (!c.taken) cut(leanX(c.x, (c.level || 0) * LEVEL_Z), leanY(c.y, (c.level || 0) * LEVEL_Z), 14, 14, 0, 0.75);
        }
        return n;
    }

    let bitCount = 0;

    function putBit(x, y, ax, ay, r, g, b, a, wide, kind, s, tilt) {
        if ((bitCount + 1) * FLOATS > bitData.length) return;
        const o = bitCount++ * FLOATS, d = bitData;
        d[o] = x; d[o + 1] = y; d[o + 2] = ax; d[o + 3] = ay; d[o + 4] = r; d[o + 5] = g; d[o + 6] = b; d[o + 7] = a;
        d[o + 8] = wide; d[o + 9] = kind; d[o + 10] = s; d[o + 11] = tilt;
    }

    // Things that lie under the smoke: scrap and its shadows, mud, water.
    function fillSolid(view) {
        const j = junk, b = bits;
        for (let i = 0; i < budget.junk; i++) {
            if (j.age[i] <= 0 || !inView(view, j.x[i], j.y[i], 30) || open(j.x[i], j.y[i], j.level[i], 1) < 1) continue;
            const up = j.z[i] - j.ground[i], s = j.size[i];
            putBit(leanX(j.x[i], j.ground[i]) + 0.7 + up * 0.35, leanY(j.y[i], j.ground[i]) + 0.8 + up * 0.4, s * 1.5, 0, 0, 0, 0, 0.75 / (1 + up * 0.06), s * 1.2, SHADE, 0, 0);
        }
        for (let i = 0; i < budget.junk; i++) {
            if (j.age[i] <= 0 || !inView(view, j.x[i], j.y[i], 30) || open(j.x[i], j.y[i], j.level[i], 1) < 1) continue;
            const s = j.size[i], kind = j.kind[i], wide = s * (kind === PANEL ? 0.7 : kind === BUMPER ? 0.4 : kind === RUBBER ? 0.5 : kind === WHEEL ? 1 : 0.5);
            const flat = Math.max(0.16, Math.abs(Math.cos(j.tumble[i])));
            putBit(leanX(j.x[i], j.z[i]), leanY(j.y[i], j.z[i]), Math.cos(j.a[i]) * s, Math.sin(j.a[i]) * s, j.r[i], j.g[i], j.b[i], 1, wide * flat, kind, j.seed[i], Math.sin(j.tumble[i]) * 1.6);
        }
        for (let i = 0; i < budget.bits; i++) {
            const kind = b.kind[i];
            if (kind === SPARK || kind === EMBER || b.age[i] >= b.life[i]) continue;
            const x = leanX(b.x[i], b.z[i]), y = leanY(b.y[i], b.z[i]), t = b.age[i] / b.life[i];
            if (!inView(view, x, y, 14) || open(b.x[i], b.y[i], b.level[i], 1) < 1) continue;
            if (kind === RIPPLE) {
                const s = b.size[i] * (0.25 + 0.75 * Math.sqrt(t));
                putBit(x, y, s, 0, b.r[i], b.g[i], b.b[i], b.alpha[i] * (1 - t) * besideCars(x, y), s * 0.8, RIPPLE, 0, 0);
            } else if (kind === DROP) {
                const vx = (b.vx[i] + (x - midX) * b.vz[i] / camH) * 0.008, vy = (b.vy[i] + (y - midY) * b.vz[i] / camH) * 0.008, long = Math.hypot(vx, vy) + 0.01, k = Math.max(1, b.size[i] / long);
                putBit(x, y, vx * k, vy * k, b.r[i], b.g[i], b.b[i], b.alpha[i] * besideCars(x, y), b.size[i], DROP, 0, 0);
            } else {
                const a = b.seed[i] * TAU + b.age[i] * 9;
                const hot = kind === ASH && b.r[i] > 0.9;
                if (hot) putBit(x, y, b.size[i], 0, 1, 0.45, 0.12, 0.9 * (1 - t), b.size[i], EMBER, b.seed[i], 0);
                else putBit(x, y, Math.cos(a) * b.size[i] * 1.5, Math.sin(a) * b.size[i] * 1.5, b.r[i], b.g[i], b.b[i], clamp((1 - t) * 5, 0, 1), b.size[i] * 1.2, CLOD, b.seed[i], 0);
            }
        }
    }

    // 0 on a car, 1 a little beside it: water must not cover the paint and the numbers
    function besideCars(x, y) {
        let least = 1;
        for (const car of race.cars) {
            const dx = x - car.x, dy = y - car.y;
            if (Math.abs(dx) > 26 || Math.abs(dy) > 26) continue;
            const cos = Math.cos(car.a), sin = Math.sin(car.a), half = ((car.stats && car.stats.len) || 24) * CAR_SCALE / 2;
            const out = Math.max(Math.abs(dx * cos + dy * sin) - half, Math.abs(dy * cos - dx * sin) - half * 0.5);
            least = Math.min(least, clamp(out / 4, 0, 1));
        }
        return least;
    }

    // Things that shine through the smoke.
    function fillBright(view) {
        const b = bits;
        for (const q of blasts) {
            if (!inView(view, q.x, q.y, 90)) continue;
            const x = leanX(q.x, q.ground), y = leanY(q.y, q.ground);
            if (q.age < 0.42) {
                const t = q.age / 0.42, r = 14 + 78 * (1 - (1 - t) * (1 - t));
                putBit(x, y, r, 0, 0.95, 0.8, 0.65, (1 - t) * (1 - t) * (calm ? 0.12 : 0.24), r * 0.86, WAVE, 0, 0);
            }
            if (!calm && q.age < 0.13) {
                const t = q.age / 0.13, r = 46 * (0.6 + t * 0.6);
                putBit(x, y, r, 0, 1, 0.62, 0.28, 1.1 * (1 - t), r, GLOW, 0.1 + (q.x * 0.37 + 1e4) % 0.8, 0);
            }
            const glow = blastPower(q.age) * 0.05;
            if (glow > 0.01) putBit(x, y, 68, 0, 1, 0.5, 0.2, glow, 60, GLOW, 0.1 + (q.y * 0.37 + 1e4) % 0.8, 0);
        }
        for (let i = 0; i < budget.bits; i++) {
            if ((b.kind[i] !== SPARK && b.kind[i] !== EMBER) || b.age[i] >= b.life[i]) continue;
            const x = leanX(b.x[i], b.z[i]), y = leanY(b.y[i], b.z[i]);
            if (!inView(view, x, y, 12) || open(b.x[i], b.y[i], b.level[i], 1) < 1) continue;
            if (b.kind[i] === EMBER) {      // a glowing crumb that lies there and dies slowly
                const old = b.age[i] / b.life[i], glow = (1 - old) * (calm ? 0.8 : 0.75 + 0.25 * Math.sin(time * 9 + b.seed[i] * 40)), s = b.size[i];
                putBit(x, y, s * 4, 0, 1, 0.36, 0.08, glow * 0.22, s * 4, GLOW, 0, 0);
                putBit(x, y, s, 0, 1, 0.5 - 0.3 * old, 0.12, glow, s * 0.8, EMBER, b.seed[i], 0);
                continue;
            }
            const t = b.age[i] / b.life[i], vx = (b.vx[i] + (x - midX) * b.vz[i] / camH) * 0.042, vy = (b.vy[i] + (y - midY) * b.vz[i] / camH) * 0.042, k = Math.max(1, 0.7 / (Math.hypot(vx, vy) + 0.01));
            putBit(x - vx, y - vy, vx * k, vy * k, 1, b.g[i] * (1.15 - 0.75 * t), b.b[i] * (1 - t), 1 - t * t, b.size[i], SPARK, 0, 0);
        }
        if (party) {
            const power = clamp((3.8 - party.age) / 1.4, 0, 1) * clamp(party.age * (calm ? 1.5 : 12), 0, 1);
            party.sides.forEach(function (p, i) { 
                // A small hot core and two short tongues. The wide glow comes from the smoke that the light falls on.
                const x = leanX(p.x, 6), y = leanY(p.y, 6), f = flutter(i), g = i ? 0.45 : 0.25, b = i ? 0.12 : 0.36;
                putBit(x, y, 13, 0, 1, g, b, 0.36 * power * f, 13, GLOW, 0.2 + i * 0.4 + (calm ? 0 : Math.floor(time * 12) % 5 * 0.03), 0);
                putBit(x, y, 2.2, 0, 1, 0.85, 0.7, power, 1.8, EMBER, i + 0.3, 0);
                for (let k = 0; k < 2; k++) {
                    const a = Math.atan2(p.inY, p.inX) + (k ? 0.45 : -0.15) + (calm ? 0 : 0.3 * Math.sin(time * 31 + k * 2 + i)), long = (k ? 1.8 : 3.6) + 2 * f;
                    putBit(x + Math.cos(a) * long, y + Math.sin(a) * long, Math.cos(a) * long, Math.sin(a) * long, 1, g + 0.1, b, 0.8 * power, 1.9, FLAME, (calm ? time * 0.4 : time) % 20 + i * 3 + k, 0);
                }
            });
        }
        const flame = function (x, y, a, long, wide, color, power, i) {
            const cos = Math.cos(a), sin = Math.sin(a), f = flutter(i * 3);
            long *= 0.75 + 0.4 * f + (calm ? 0 : 0.12 * Math.sin(time * 67 + i * 4));
            putBit(x + cos * long, y + sin * long, cos * long, sin * long, color[0], color[1], color[2], power, wide, FLAME, (calm ? time * 0.4 : time) % 20 + i * 1.7, 0);
        };
        for (let i = 0; i < race.cars.length; i++) {
            const car = race.cars[i], memo = cars[i];
            if (!memo || !inView(view, car.x, car.y, 60) || open(car.x, car.y, levelOf(car), 1) < 1) continue;
            const nitro = car.nitroTime > 0, power = nitro || car.launch > 0 ? 1 : calm ? 0 : Math.min(1, memo.flash / 0.1);
            if (!(power > 0.02)) continue;
            const cos = Math.cos(car.a), sin = Math.sin(car.a), len = (car.stats && car.stats.len) || 24, z = groundOf(car) + Math.max(0, car.z || 0) + 3, x0 = leanX(car.x, z), y0 = leanY(car.y, z);
            pipesOf(car).forEach(function (p, k) {
                const x = x0 + (cos * p[0] - sin * p[1]) * len, y = y0 + (sin * p[0] + cos * p[1]) * len, a = car.a + Math.atan2(p[3], p[2]), id = i * 4 + k;
                if (nitro) {
                    const over = Math.abs(p[0]) < 0.42 ? 0.45 : 1;      // pipes on the bonnet: keep the car readable
                    flame(x, y, a, 9 * over, 1.6 + 1.4 * over, [0.2, 0.42, 1], 0.9, id);
                    flame(x, y, a, 4.6 * over, 1 + 0.6 * over, [0.65, 0.85, 1], 1, id + 9);
                } else {                    // short and ragged: it must not cover the number or the skull
                    const tail = Math.abs(p[0]) > 0.42;      // behind the car there is room for a longer one
                    flame(x, y, a, (tail ? 2.9 : 1.5) + 0.7 * power, tail ? 1.05 : 0.95, [1, 0.4, 0.07], power * 0.75, id);
                    flame(x, y, a, 0.5, 0.45, [0.45, 0.65, 1], power * 0.4, id + 9);
                }
                const wide = nitro ? 13 : 6;
                putBit(x + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5, wide, 0, nitro ? 0.25 : 1, 0.5, nitro ? 1 : 0.16, (nitro ? 0.2 : 0.08) * power, wide, GLOW, 0, 0);
            });
        }
        for (const o of race.objects || []) {
            if (!isShot(o) || !inView(view, o.x, o.y, 40) || open(o.x, o.y, levelOf(o), 1) < 1) continue;
            const z = groundOf(o) + finite(o.z, 0) + 4, green = o.type === 'homing', x = leanX(o.x, z) - Math.cos(o.a) * 7, y2 = leanY(o.y, z) - Math.sin(o.a) * 7;
            flame(x, y2, o.a + Math.PI, 7, 2, green ? [0.3, 0.95, 0.35] : [1, 0.55, 0.16], 1, o.id || 1);
            putBit(x, y2, 20, 0, green ? 0.35 : 1, green ? 1 : 0.6, green ? 0.4 : 0.22, 0.45, 20, GLOW, 0, 0);
        }
    }

    function use(prog, view) {
        gl.useProgram(prog.p);
        if (prog.u.uView) gl.uniform4f(prog.u.uView, view.x, view.y, view.w, view.h);
    }

    function bindTexture(unit, tex, place) {
        if (!place) return;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(place, unit);
    }

    function upload(set, data, count) {
        gl.bindVertexArray(set.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, set.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * FLOATS);
    }

    let sky = null;

    // Whatever the core knows about the sky, with a dark night as the answer to everything it does not say.
    function readSky(view) {
        const s = view.sky || core.sky || {}, night = view.night !== undefined ? view.night : track.night;
        const dir = s.sunDir || s.dir || (s.sun && s.sun.dir) || [-0.55, -0.6, 0.58];
        const d = dir.length ? dir : [dir.x, dir.y, finite(dir.z, 0.6)];
        let sx = d[0], sy = d[1], sz = finite(d[2], 0.6);
        const long = Math.hypot(sx, sy, sz) || 1;
        sx /= long; sy /= long; sz /= long;
        sky = {
            ambient: rgb(s.ambient, night ? [0.05, 0.065, 0.1] : [0.13, 0.14, 0.17]),
            sun: rgb(s.sunRgb || s.sunColor || s.sun, night ? [0.1, 0.14, 0.22] : [0.5, 0.4, 0.29]),
            day: s.day || 0, dir: [sx, sy, sz], fog: rgb(s.fogRgb || s.fogColor || (typeof s.fog === 'object' ? s.fog : null), air.fog)
        };
    }

    function lightUniforms(prog) {
        const u = prog.u;
        bindTexture(3, sky.tex, u.uLight);
        gl.uniform1f(u.uLightTop, sky.topDown ? 1 : 0);
        gl.uniform1f(u.uLinear, core.hdr ? 1 : 0);
        if (u.uAmb) gl.uniform3fv(u.uAmb, sky.ambient);
        if (u.uSun) gl.uniform3fv(u.uSun, sky.sun);
        if (u.uSunDir) gl.uniform3fv(u.uSunDir, sky.dir);
    }

    function ownLight(view) {
        const all = core.lights || lights(view), n = Math.min(MAX_LIGHTS, all.length), d = lampData;
        for (let i = 0; i < n; i++) {
            const l = all[i], o = i * FLOATS;
            d[o] = l.x; d[o + 1] = l.y; d[o + 2] = l.radius; d[o + 3] = l.angle || 0; d[o + 4] = l.r; d[o + 5] = l.g; d[o + 6] = l.b; d[o + 7] = 1; d[o + 8] = l.cone || 0;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.lampFbo);
        gl.viewport(0, 0, 160, 90);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (n) {
            gl.blendFunc(gl.ONE, gl.ONE);
            use(gpu.lamp, view);
            upload(gpu.lamps, d, n);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        }
    }

    const fogCars = new Float32Array(40);

    function carsInFog(view) {
        let n = 0;
        for (const car of race.cars) {
            const z = groundOf(car) + Math.max(0, car.z || 0) + 6, x = leanX(car.x, z), y = leanY(car.y, z), half = ((car.stats && car.stats.len) || 24) * CAR_SCALE / 2;
            if (n < 10 && inView(view, x, y, 20)) fogCars.set([x, y, Math.cos(car.a) * half, Math.sin(car.a) * half], n++ * 4);
        }
        return n;
    }

    function drawBits(view) {
        if (!bitCount) return;
        use(gpu.bit, view);
        lightUniforms(gpu.bit);
        upload(gpu.bits, bitData, bitCount);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bitCount);
        bitCount = 0;
    }

    function drawSky(view) {
        const kind = WEATHER_KIND[track.weather] || 4;
        let count = Math.round(budget.weather * (kind === 4 ? (track.theme === 'circuit' ? 0.07 : 0.3) : kind === 3 ? 0.45 : kind === 1 ? 0.5 : 1) * clamp(view.w * view.h / 52000, 0.35, 1.3));
        if (calm) count = Math.round(count * 0.5);
        if (kind === 4) count = Math.round(count * Math.max(0, 1 - 1.3 * sky.day)); // motes shine in the beams of lamps, not by day
        use(gpu.sky, view);
        lightUniforms(gpu.sky);
        const u = gpu.sky.u, dust = kind === 3 || track.theme === 'desert' || track.theme === 'quarry' ? [0.5, 0.33, 0.19] : [0.42, 0.4, 0.38];
        gl.uniform1f(u.uTime, time * (calm ? 0.6 : 1));
        gl.uniform1f(u.uKind, kind);
        if (kind === 1) {
            gl.uniform1i(u.uCarCount, carsInFog(view));
            gl.uniform4fv(u['uCars[0]'], fogCars);
        }
        gl.uniform1f(u.uCam, camH);
        gl.uniform1f(u.uCalm, calm ? 1 : 0);
        gl.uniform2f(u.uBlow, 0.9, -0.43);
        gl.uniform3fv(u.uDustCol, dust);
        gl.bindVertexArray(gpu.empty);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }

    function draw(newCore, view) {
        if (newCore) core = newCore;
        if (!core || !race || !gpu || gl.isContextLost()) return;
        if (gpu.lost) {
            setupGpu();
            makeRoad();
        }
        if (!advance(6)) return;
        const slot = view.slot || 0;
        views[slot] = { x: view.x, y: view.y, w: view.w, h: view.h };
        for (let i = 0; i < slot; i++) views[i] = views[i] || views[slot];
        camH = finite(view.camH, 420);
        midX = view.x + view.w / 2;
        midY = view.y + view.h / 2;
        const main = gl.getParameter(gl.FRAMEBUFFER_BINDING), port = gl.getParameter(gl.VIEWPORT);
        const pw = finite(view.pw, port[2]), ph = finite(view.ph, port[3]);

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.SCISSOR_TEST);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        readSky(view);
        sky.tex = view.lightTex || core.lightTex;
        sky.topDown = view.lightTopDown !== undefined ? view.lightTopDown : core.lightTopDown;
        if (!sky.tex) {
            ownLight(view);
            sky.tex = gpu.lampTex;
            sky.topDown = false;
        }

        // 1 and 2: the raw cloud with its clear zones
        const small = buffersFor(Math.max(8, Math.round(pw * budget.scale)), Math.max(8, Math.round(ph * budget.scale)));
        const n = fillPuffs(view);
        gl.bindFramebuffer(gl.FRAMEBUFFER, small.raw);
        gl.viewport(0, 0, small.w, small.h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (n) {
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            use(gpu.puff, view);
            bindTexture(0, gpu.atlas, gpu.puff.u.uAtlas);
            upload(gpu.puffs, puffData, n);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
            const cuts = fillClear(view);
            if (cuts) {
                gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
                use(gpu.clear, view);
                upload(gpu.clears, clearData, cuts);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cuts);
            }
        }

        // 3: light it
        const fog = air.amount * (track.weather === 'rain' ? 1.25 : track.weather === 'dust' ? 1.7 : track.weather === 'snow' ? 1.3 : 1) * (1 - 0.88 * sky.day);
        if (n || fog) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, small.done);
            gl.disable(gl.BLEND);
            use(gpu.cloud, view);
            const u = gpu.cloud.u, drift = time * (track.weather === 'dust' ? 0.16 : 0.022);
            bindTexture(0, small.c, u.uC);
            bindTexture(1, small.m, u.uM);
            bindTexture(2, gpu.fog, u.uFog);
            bindTexture(4, gpu.road, u.uRoad);
            lightUniforms(gpu.cloud);
            gl.uniform4f(u.uWorld, gpu.roadScale[0], gpu.roadScale[1], time, fog);
            gl.uniform4f(u.uWind, drift % 1, -drift * 0.3 % 1, drift * 2.1 % 1, drift * 0.5 % 1);
            gl.uniform3f(u.uFogCol, sky.fog[0], sky.fog[1], sky.fog[2]);
            gl.uniform2f(u.uCap, 0.94, 0.72);
            gl.uniform1f(u.uShade, 0.42 - 0.2 * sky.day);
            gl.uniform1i(u.uTaps, budget.taps);
            gl.uniform1i(u.uCarCount, carsInFog(view));
            gl.uniform4fv(u['uCars[0]'], fogCars);
            gl.bindVertexArray(gpu.empty);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.enable(gl.BLEND);
        }

        // 4: everything onto the picture
        gl.bindFramebuffer(gl.FRAMEBUFFER, main);
        gl.viewport(port[0], port[1], port[2], port[3]);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        fillSolid(view);
        drawBits(view);
        if (n || fog) {
            use(gpu.lay, view);
            bindTexture(0, small.lit, gpu.lay.u.uC);
            bindTexture(2, gpu.fog, gpu.lay.u.uFog);
            gl.uniform1f(gpu.lay.u.uGrain, 0.07);
            gl.bindVertexArray(gpu.empty);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        fillBright(view);
        drawBits(view);
        drawSky(view);

        gl.disable(gl.BLEND);
        gl.bindVertexArray(null);
        gl.useProgram(null);
        for (let i = 4; i >= 0; i--) {
            gl.activeTexture(gl.TEXTURE0 + i);
            gl.bindTexture(gl.TEXTURE_2D, null);
        }
    }

    // The driver finishes a shader the first time it is really used. That happens here, in a hidden picture, with one of
    // everything on a few pixels, so that the first explosion of a race does not stop the game.
    function warm(newCore, view) {
        core = newCore;
        gl = newCore.gl;
        if (gl.isContextLost()) return;
        if (!gpu || gpu.gl !== gl || gpu.lost) setupGpu();
        if (!advance(Infinity, true)) return;
        const main = gl.getParameter(gl.FRAMEBUFFER_BINDING), port = gl.getParameter(gl.VIEWPORT), few = Object.assign({}, view, { pw: 64, ph: 64, slot: 0 });
        const x = view.x + view.w / 2, y = view.y + view.h / 2;
        try {
            setTrack(core.race || { cars: [], objects: [], track: { w: 1, h: 1 } });
            const real = track;
            gl.viewport(port[0], port[1], 64, 64);
            for (const weather of ['rain', 'snow', 'dust', null]) {
                track = Object.assign({}, real, { weather: weather });
                Object.keys(SMOKE).forEach(function (kind) { smoke(kind, x + spread(60), y + spread(60), 4, 0, 0, 0, 1, 0); });
                strike(x, y, 4, 1, 0, 0, 0);
                sparks(6, x, y, 4, 60, 40, 0, 0);
                drops(4, x, y, 40, 40, 0, 0);
                clods(4, x, y, 4, 40, 40, DUST.dirt, 0, 0);
                scrap(x, y, 6, 0, 40, 0, 0, true);
                blasts.push({ x: x, y: y, age: 0.05, level: 0, ground: 0, soot: 0, seed: 1 });
                celebrate(x, y, 0, true);
                draw(core, few);
            }
            gl.enable(gl.BLEND);
            ownLight(few);                  // only used without a light texture, but it is a shader too
            gl.viewport(port[0], port[1], port[2], port[3]);
            const w = finite(view.pw, port[2]), h = finite(view.ph, port[3]);
            buffersFor(Math.max(8, Math.round(w * budget.scale)), Math.max(8, Math.round(h * budget.scale)));
            gl.finish();
        } finally {
            clearAll();
            race = null;                    // the first update() of a race sets its own track
            seed = 20261;
            gl.bindFramebuffer(gl.FRAMEBUFFER, main);
            gl.viewport(port[0], port[1], port[2], port[3]);
            [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST].forEach(function (what) { gl.disable(what); });
            gl.bindVertexArray(null);
            gl.useProgram(null);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, null);
        }
    }

    RTG.raceFx = {
        prepare: prepare, warm: warm, reset: reset, event: event, update: update, draw: draw, lights: lights, haze: haze, celebrate: celebrate,
        addSource: function (s) {
            const source = { kind: SMOKE[s.kind] ? s.kind : 'steam', x: s.x, y: s.y, z: s.z || 0, level: s.level || 0, rate: finite(s.rate, 6), scale: finite(s.scale, 1), due: rnd(), off: false };
            sources.push(source);
            return source;
        },
        emit: function (list, dt) {
            if (!core || !race || !list) return;
            dt = Math.min(dt || 0, 0.05);
            for (const e of list) {
                const kind = e.type === 'fire' ? 'fire' : e.type === 'smoke' ? 'smoulder' : 'steam', strength = finite(e.strength, 1);
                const rate = (kind === 'fire' ? 22 : kind === 'steam' ? 11 : 5) * strength * (quality === 2 ? 1 : 0.6);
                if (!seen(e.x, e.y)) continue;
                // The rate is kept on average, so nothing has to be remembered about the emitter
                if (rnd() < rate * dt) smoke(kind, e.x + spread(5), e.y + spread(4), finite(e.z, 0), spread(9), spread(9), 12 + rnd() * 10, 0.6 + 0.5 * strength, e.level || 0);
                if (kind === 'fire') {
                    if (rnd() < 5 * strength * dt) smoke('smoulder', e.x, e.y, finite(e.z, 0) + 12, 6, -8, 14, 0.8, e.level || 0, [0.1, 0.095, 0.1], 1.3);
                    if (rnd() < 5 * strength * dt) sparks(1, e.x, e.y, finite(e.z, 0) + 4, 22, 45, e.level || 0, 0, 6, -9);
                }
            }
        },
        puff: function (kind, x, y, z, vx, vy, vz, scale, level) {
            if (core && SMOKE[kind] && seen(x, y)) smoke(kind, x, y, z || 0, vx || 0, vy || 0, vz || 0, finite(scale, 1), level || 0);
        },
        sparkle: function (n, x, y, z, speed, lift, dirX, dirY) {
            if (core && seen(x, y)) sparks(n, x, y, z, speed, lift, 0, 0, dirX, dirY);
        },
        // For tests and the core's speed display
        stats: function () {
            let live = 0, small = 0, parts = 0;
            for (let i = 0; i < budget.smoke; i++) live += puffs.age[i] < puffs.life[i] ? 1 : 0;
            for (let i = 0; i < budget.bits; i++) small += bits.age[i] < bits.life[i] ? 1 : 0;
            for (let i = 0; i < budget.junk; i++) parts += junk.age[i] > 0 ? 1 : 0;
            return { ready: !!(gpu && gpu.ready), quality: quality, smoke: live, bits: small, junk: parts, blasts: blasts.length, sources: sources.length };
        }
    };
})(typeof window !== 'undefined' ? window : globalThis);
