/*
 * RUST TO GLORY - racegl.js
 * CORE of the WebGL2 race view: context, cameras, frame order, cars, pickups and weapons, and the way back to render.js.
 *
 * It wraps RTG.createRenderer, so the game calls it like the old view: { hd, begin, frame, consume, camera, setBigMap,
 * setQuality, getQuality }. The picture is made on a canvas of its own and copied into the game's canvas; the instruments
 * on top come from render.js (hud). If WebGL2 or a part is missing, or something breaks on the way, render.js takes over.
 *
 * The other parts: racelight.js (RTG.raceLight), raceground.js (RTG.raceGround), raceprops.js (RTG.raceProps),
 * racefx.js (RTG.raceFx). The contract between them is written in DESIGN.md, v28.
 *
 * Addresses for testing: ?gl=0 always the old view, ?gl=1 shows errors instead of falling back.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const CAM_H = 420;          // height of the camera: a point at height z leans z / CAM_H of its distance from the middle
    const LEVEL_Z = 24;         // one road level
    const TILE = 96;            // side of a track tile in world pixels
    const CAR_Z = 16;           // height 255 in a car's height map
    const CAR_SCALE = 1.25;     // the pictures are a little larger than the collision box, like the old sprites
    const ZOOM_NEAR = 1.6;      // standing still, compared with the old view
    const ZOOM_FAR = 1.28;      // at the top speed of the first cars (170)
    const ZOOM_FAST = 1.1;      // for the fastest cars of the late classes (330)
    const ZOOM_CLASS = { 3: 0.88, 4: 0.85, 6: 0.9, 7: 0.94, 9: 0.94 }; // the camera hangs higher where cars look large (3, 4) or the road comes fast (6, 7, 9)
    const BUILD_MS = 5;         // time per frame for loading that is left over
    const SLOW_MS = 21;         // frames longer than this for a while lower the quality
    const SHARPNESS = [0.66, 0.8, 1]; // share of the full resolution, by quality
    const INSIDE = [0.56, 0.667, 1];  // the same when the light enlarges and sharpens the picture itself (raceLight.enlarges)

    const address = String(root.location && root.location.search);
    const forced = /[?&]gl=1/.test(address);
    const debug = forced || /[?&]debug/.test(address);
    const refused = /[?&]gl=0/.test(address);

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function rgb(color) {
        const s = String(color || '#fff').slice(1);
        const v = parseInt(s, 16);
        return s.length < 6 ? [(v >> 8 & 15) / 15, (v >> 4 & 15) / 15, (v & 15) / 15] : [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
    }

    function canvasOf(w, h) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        return canvas;
    }

    // ------------------------------------------------------------------ shaders

    // A rectangle around `place`, turned by `turn`, lifted to `z` and leaning away from the middle of the view.
    const QUAD_VS = `#version 300 es
        precision highp float;
        layout(location = 0) in vec2 corner;
        uniform vec4 view;      // x, y, w, h
        uniform vec4 place;     // x, y, half width, half height
        uniform vec3 pose;      // cos, sin, z
        uniform float camH;
        out vec2 uv;
        out vec2 lean;          // shift per unit of height, in the picture's own axes
        void main() {
            uv = corner * 0.5 + 0.5;
            vec2 p = corner * place.zw;
            p = place.xy + vec2(p.x * pose.x - p.y * pose.y, p.x * pose.y + p.y * pose.x);
            vec2 middle = view.xy + view.zw * 0.5;
            vec2 away = (p - middle) / camH;
            lean = vec2(away.x * pose.x + away.y * pose.y, away.y * pose.x - away.x * pose.y);
            p += away * pose.z;
            gl_Position = vec4((p.x - view.x) / view.z * 2.0 - 1.0, 1.0 - (p.y - view.y) / view.w * 2.0, 0.0, 1.0);
        }`;

    const GBUFFER = `
        layout(location = 0) out vec4 outA;
        layout(location = 1) out vec4 outB;
        layout(location = 2) out vec4 outC;`;

    const NOISE = `
        float hash(vec2 p) {
            vec3 q = fract(vec3(p.xyx) * 0.1031);
            q += dot(q, q.yzx + 33.33);
            return fract((q.x + q.y) * q.z);
        }
        float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }`;

    // Car body. The height map is walked along the line of sight, so roof, cage and bonnet move against each other.
    const BODY_FS = `#version 300 es
        precision highp float;
        in vec2 uv;
        in vec2 lean;
        uniform sampler2D body, paint, height, rough, glow;
        uniform vec2 units;     // size of the picture in world units
        uniform vec3 pose;
        uniform vec3 team;
        uniform vec4 state;     // damage, mud, brake, seed
        uniform vec4 power;     // lamps, glow, focus, wet
        uniform vec2 tilt;      // roll and pitch: slope of the whole body
        uniform vec4 lamps;     // the two head lamps in the picture
        uniform vec4 tails;     // the two tail lamps
        uniform vec2 widths;    // half the width of head and tail lamps, in world units
        uniform vec4 craters[7];
        uniform float carZ;
        uniform float clock;
        ${GBUFFER}
        ${NOISE}
        float tall(vec2 p) {
            return textureLod(height, p, 0.0).r;
        }
        // How much green fire the painted glow holds here
        float green(vec3 c) {
            return clamp((c.g - c.r) * 3.0, 0.0, 1.0);
        }
        // Dents: soft craters (x, y, 1 / size, depth). Returns the depth and its slope, x and y.
        vec3 dents(vec2 p) {
            vec3 d = vec3(0.0);
            for (int i = 0; i < 7; i++) {
                vec2 r = (p - craters[i].xy) * units * craters[i].z;
                float deep = craters[i].w * exp(-dot(r, r) * 2.2);
                d += vec3(-deep, deep * 4.4 * craters[i].z * r);
            }
            return d;
        }
        // Lamps face away from the car: from above only a thin edge of the glass is seen, at the very end of the body.
        // to = direction of that end. Returns 1 at the edge, fading over less than a unit.
        float rim(vec2 p, float to) {
            float r = 0.0;
            for (int i = 0; i < 4; i++) {
                float far = 0.12 + float(i) * 0.13;
                r += (1.0 - smoothstep(0.3, 0.7, textureLod(body, vec2(p.x + to * far / units.x, p.y), 0.0).a)) * 0.25;
            }
            // Only where the edge looks straight ahead: the strip must not follow the bumper round its corners
            vec2 d = 2.5 / units;
            vec2 out2 = vec2(textureLod(body, p - vec2(d.x, 0.0), 0.0).a - textureLod(body, p + vec2(d.x, 0.0), 0.0).a,
                textureLod(body, p - vec2(0.0, d.y), 0.0).a - textureLod(body, p + vec2(0.0, d.y), 0.0).a);
            // A gap behind the bumper is not the end of the car
            r *= 1.0 - max(textureLod(body, p + vec2(to * 2.0 / units.x, 0.0), 0.0).a, textureLod(body, p + vec2(to * 3.6 / units.x, 0.0), 0.0).a);
            return r * r * 0.8 * smoothstep(0.55, 0.85, out2.x * to / max(length(out2), 0.001));
        }
        void main() {
            // Fixed gradients: with automatic ones Windows unrolls the loop below, and compiling takes seconds
            vec2 gx = dFdx(uv), gy = dFdy(uv);
            vec2 slip = lean * ${CAR_Z.toFixed(1)} / units;
            vec2 p = uv;
            float at = 0.0;
            bool hit = false;
            for (int i = 0; i <= 14; i++) {
                at = 1.0 - float(i) / 14.0;
                p = uv - slip * at;
                if (tall(p) >= at - 0.01 && textureLod(body, p, 0.0).a > 0.5) {
                    hit = true;
                    break;
                }
            }
            if (!hit) {
                discard;
            }
            vec4 b = textureGrad(body, p, gx, gy);
            vec2 px = 1.0 / vec2(textureSize(height, 0));
            // Slope at three scales: rivets, panels, and the shape of the car
            vec2 slope = vec2(0.0);
            for (int k = 0; k < 3; k++) {
                float r = k == 0 ? 1.0 : k == 1 ? 3.0 : 8.0;
                vec2 d = px * r;
                slope += vec2(tall(p + vec2(d.x, 0)) - tall(p - vec2(d.x, 0)), tall(p + vec2(0, d.y)) - tall(p - vec2(0, d.y))) * (k == 0 ? 3.4 : k == 1 ? 3.2 : 2.6);
            }
            vec3 crater = dents(p);
            float d0 = crater.x;
            slope += crater.yz * 9.1;
            vec2 w = p * units;
            float grain = noise(w * 5.0 + state.w * 31.0);
            float coarse = noise(w * 0.9 + state.w * 17.0) * 0.65 + noise(w * 2.3 + state.w * 11.0) * 0.35;
            slope += (vec2(noise(w * 7.0), noise(w * 7.0 + 9.0)) - 0.5) * 0.22;
            slope += tilt;

            float tint = textureGrad(paint, p, gx, gy).r;
            vec3 color = mix(b.rgb, b.rgb * team * 1.25, tint);
            float matt = textureGrad(rough, p, gx, gy).r;
            vec3 light = textureGrad(glow, p, gx, gy).rgb;

            // Scraped to bare metal where it hit something, soot around the engine, mud thrown up from the wheels
            float crushed = clamp(-d0 * 9.0, 0.0, 1.0);
            float scratch = step(0.8, noise(vec2(w.x * 0.7 + w.y * 0.2, w.y * 9.0) + state.w * 5.0)) * step(0.45, coarse);
            float bare = clamp(crushed * 0.8 * step(0.4, grain) + scratch * state.x * 0.9, 0.0, 1.0);
            color = mix(color, vec3(0.42, 0.40, 0.39) * (0.6 + grain * 0.6), bare * 0.75);
            matt = mix(matt, 0.34, bare * 0.6);
            float soot = clamp((state.x - 0.25) * 1.7, 0.0, 1.0) * smoothstep(0.45, 0.85, p.x + coarse * 0.35 - 0.1);
            color *= 1.0 - soot * 0.75;
            float low = 1.0 - smoothstep(0.1, 0.62, tall(p));
            float side = smoothstep(0.16, 0.36, abs(p.y - 0.5));
            float mud = smoothstep(0.62, 0.78, coarse * 0.62 + state.y * (0.34 + low * 0.34 + side * 0.2) + (0.5 - p.x) * 0.12);
            color = mix(color, vec3(0.20, 0.145, 0.10) * (0.7 + grain * 0.55), mud * 0.88);
            matt = mix(matt, 0.88, mud);
            light *= 1.0 - mud * 0.8;

            // Painted lamp fields stay unlit, and a painted flame at the rear is a dull orange. The lamps themselves are thin edges.
            float ends = max(step(p.x, 0.12), step(0.88, p.x));
            // Fires keep their colour and a dark heart: bright paint would burn out to white in the glow.
            vec3 fire = light * light * (0.35 + 0.3 * power.y * noise(w * 1.1 + vec2(power.y * 9.0, state.w)));
            // Green fire through the bonnet: tongues that are blown backwards, over a dark engine
            float seat = green(textureLod(glow, p, 2.0).rgb);
            float blown = max(seat, max(green(textureLod(glow, p + vec2(0.05, 0.0), 3.0).rgb), green(textureLod(glow, p + vec2(0.10, 0.0), 4.0).rgb) * 0.8));
            if (blown > 0.01) {
                float wave = noise(vec2(w.x * 0.5 + clock * 5.0, clock * 1.3)) - 0.5;
                float tongue = noise(vec2(w.x * 0.55 + clock * 9.0, (w.y + wave * 1.6) * 1.5)) * 0.65 + noise(vec2(w.x * 1.3 + clock * 15.0, w.y * 3.1)) * 0.35;
                float heat = clamp(blown * 1.5, 0.0, 1.0) * tongue;
                color *= 1.0 - 0.85 * smoothstep(0.1, 0.4, seat);
                matt = mix(matt, 0.8, seat);
                fire = vec3(0.02, 0.42, 0.07) * smoothstep(0.24, 0.42, heat) + vec3(0.35, 1.5, 0.25) * smoothstep(0.42, 0.62, heat);
                fire += color * vec3(0.1, 1.0, 0.25) * green(textureLod(glow, p, 5.0).rgb) * 0.8 * power.y;
            }
            light = mix(fire, vec3(0.75, 0.26, 0.05) * light.r * light.g * step(p.x, 0.5), ends);
            vec2 front = abs(vec2(p.y) - lamps.yw) * units.y;
            vec2 rear = abs(vec2(p.y) - tails.yw) * units.y;
            float lamp = (1.0 - smoothstep(widths.x * 0.8, widths.x * 1.2, min(front.x, front.y))) * step(0.8, p.x);
            float tail = (1.0 - smoothstep(widths.y * 0.8, widths.y * 1.2, min(rear.x, rear.y))) * step(p.x, 0.2);
            if (lamp > 0.0) {
                light += vec3(1.0, 0.76, 0.42) * power.x * lamp * rim(p, 1.0);
            }
            // Rear wings and bars make the edge too ragged to search for: a thin strip at the lamp itself
            float deep = (p.x - (rear.x < rear.y ? tails.x : tails.z)) * units.x;
            tail *= smoothstep(-0.9, -0.6, deep) * (1.0 - smoothstep(0.3, 0.6, deep));
            if (tail > 0.0) {
                light += vec3(0.6, 0.012, 0.006) * (0.6 + state.z * 1.1) * tail;
            }
            // Deeper tones: dark goes darker, and the body falls off towards its edges
            color = mix(color * color * 1.6, color, 0.75) * 1.12;
            color *= mix(0.72, 1.0, smoothstep(0.08, 0.5, tall(p)));

            vec3 n = normalize(vec3(-slope, 1.0));
            n.xy = vec2(n.x * pose.x - n.y * pose.y, n.x * pose.y + n.y * pose.x);
            outA = vec4(color, power.w * (1.0 - mud));
            outB = vec4(n.xy * 0.5 + 0.5, clamp((carZ + tall(p) * ${CAR_Z.toFixed(1)}) / 96.0, 0.0, 1.0), clamp(matt, 0.08, 1.0));
            outC = vec4(light, power.z);
        }`;

    // Tyres roll: the tread slides along the picture.
    const WHEEL_FS = `#version 300 es
        precision highp float;
        in vec2 uv;
        uniform sampler2D body, height, shape;
        uniform vec3 pose;
        uniform float roll, flatTyre, mud, carZ, focus;
        ${GBUFFER}
        void main() {
            vec2 c = uv * 2.0 - 1.0;
            vec4 still = texture(shape, uv); // round shoulders, which stay put while the tread rolls
            if (still.a < 0.5) {
                discard;
            }
            vec2 p = vec2(fract(uv.x + roll), uv.y);
            vec3 color = textureGrad(body, p, dFdx(uv), dFdy(uv)).rgb;
            float e = 0.03;
            float a = textureLod(height, vec2(fract(p.x + e), p.y), 0.0).r - textureLod(height, vec2(fract(p.x - e + 1.0), p.y), 0.0).r;
            vec3 n = normalize(vec3(-a * 1.4 + c.x * 1.2, c.y * 0.5, 1.0));
            n.xy = vec2(n.x * pose.x - n.y * pose.y, n.x * pose.y + n.y * pose.x);
            color = mix(color, vec3(0.17, 0.125, 0.09), mud * 0.6);
            color *= still.rgb * (1.0 - flatTyre * 0.5);
            outA = vec4(color, 0.0);
            outB = vec4(n.xy * 0.5 + 0.5, (carZ + 4.0) / 96.0, 0.85);
            outC = vec4(0.0, 0.0, 0.0, focus);
        }`;

    // Darkness between a car and the road, multiplied onto the colour that is already there.
    const CONTACT_FS = `#version 300 es
        precision highp float;
        in vec2 uv;
        uniform float strength;
        out vec4 color;
        void main() {
            vec2 c = abs(uv * 2.0 - 1.0);
            float d = length(max(c - vec2(0.62, 0.42), 0.0) / vec2(0.38, 0.58));
            float k = 1.0 - strength * smoothstep(0.0, 0.8, 1.0 - d);
            color = vec4(k, k, k, 1.0);
        }`;

    // Pictures lying on the road or flying over it: cash, weapons. The relief comes from the brightness of the picture.
    const SPRITE_FS = `#version 300 es
        precision highp float;
        in vec2 uv;
        uniform sampler2D body;
        uniform vec3 pose;
        uniform float carZ, shine, focus, wet, relief;
        ${GBUFFER}
        float lum(vec2 p) {
            vec4 c = texture(body, p);
            return dot(c.rgb, vec3(0.3, 0.6, 0.1)) * c.a + c.a * 0.6;
        }
        void main() {
            vec4 c = texture(body, uv);
            if (c.a < 0.5) {
                discard;
            }
            vec2 e = 1.2 / vec2(textureSize(body, 0));
            vec3 n = normalize(vec3(lum(uv - vec2(e.x, 0)) - lum(uv + vec2(e.x, 0)), lum(uv - vec2(0, e.y)) - lum(uv + vec2(0, e.y)), 0.7));
            n.xy = vec2(n.x * pose.x - n.y * pose.y, n.x * pose.y + n.y * pose.x) * relief;
            outA = vec4(c.rgb, wet);
            outB = vec4(n.xy * 0.5 + 0.5, (carZ + relief) / 96.0, mix(mix(0.85, 0.5, relief), 0.12, wet));
            outC = vec4(c.rgb * shine, focus);
        }`;

    // ------------------------------------------------------------------ core

    // As large as the window from the start: a change of size waits for all work the graphics card still has, for seconds
    // while it is preparing shaders.
    function screenCanvas() {
        const ratio = root.devicePixelRatio || 1;
        return canvasOf(Math.round((root.innerWidth || 1920) * ratio), Math.round((root.innerHeight || 1080) * ratio));
    }

    function createCore(canvas) {
        const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
        if (!gl) {
            throw new Error('no WebGL2');
        }
        const core = {
            gl: gl, canvas: canvas, time: 0, dt: 0, race: null, track: null, theme: '', quality: 2, reducedMotion: false,
            hdr: true, camH: CAM_H, sky: null, lights: []
        };

        // Graphics inside the processor start with less detail; watchSpeed lowers it further when needed
        const card = gl.getExtension('WEBGL_debug_renderer_info');
        const cardName = String(gl.getParameter(card ? card.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
        core.best = /swiftshader|llvmpipe|basic render/i.test(cardName) ? 0 : /intel|iris|uhd|mali|adreno|powervr|radeon\(tm\) graphics|vega \d+ graphics/i.test(cardName) ? 1 : 2;
        core.quality = core.best;
        // Remembered, because a context that comes back is empty: everything on it is gone.
        canvas.addEventListener('webglcontextlost', function () { core.gone = true; });

        // Compiling is started here and checked at first use: in between the driver works in the background.
        core.startProgram = function (vs, fs) {
            const program = gl.createProgram();
            const parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(function (p) {
                const shader = gl.createShader(p[0]);
                gl.shaderSource(shader, p[1].trim());
                gl.compileShader(shader);
                gl.attachShader(program, shader);
                return shader;
            });
            gl.linkProgram(program);
            return { program: program, parts: parts };
        };

        core.checkProgram = function (started, name) {
            if (!gl.getProgramParameter(started.program, gl.LINK_STATUS) && !gl.isContextLost()) {
                throw new Error(name + ': ' + (started.parts.map(function (p) { return gl.getShaderInfoLog(p); }).join(' ') + ' ' + gl.getProgramInfoLog(started.program)).trim());
            }
            started.parts.forEach(function (p) { gl.deleteShader(p); });
            return started.program;
        };

        core.program = function (vs, fs, name) {
            return core.checkProgram(core.startProgram(vs, fs), name);
        };


        core.linked = [];
        const link = gl.linkProgram;
        gl.linkProgram = function (program) {
            core.linked.push(program);
            link.call(gl, program);
        };
        const drop = gl.deleteProgram;
        gl.deleteProgram = function (program) {
            core.linked = core.linked.filter(function (p) { return p !== program; });
            drop.call(gl, program);
        };
        core.texture = function (source, options) {
            const o = options || {};
            const texture = gl.createTexture();
            const mip = o.mip !== false;
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, o.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
            const wrap = o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
            if (mip) {
                gl.generateMipmap(gl.TEXTURE_2D);
            }
            return texture;
        };
        return core;
    }

    // Program with its uniforms by name
    function startKits(core) {
        if (RTG.raceLight.setQuality) {
            RTG.raceLight.setQuality(core.quality);
        }
        core.started = { body: core.startProgram(QUAD_VS, BODY_FS), wheel: core.startProgram(QUAD_VS, WHEEL_FS),
            contact: core.startProgram(QUAD_VS, CONTACT_FS), sprite: core.startProgram(QUAD_VS, SPRITE_FS) };
    }

    function kit(core, name) {
        const gl = core.gl;
        const program = core.checkProgram(core.started[name], 'car ' + name);
        const at = {};
        const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < count; i++) {
            const info = gl.getActiveUniform(program, i);
            at[info.name] = gl.getUniformLocation(program, info.name);
        }
        return { program: program, at: at };
    }

    // ------------------------------------------------------------------ the renderer

    // The context is opened while the title screen is up, so that shaders can compile in the background. In steps that wait
    // for the graphics card, because together they would stop the title picture for half a second.
    let early = null;
    let taken = false;          // a renderer exists: the other parts belong to its context now
    let opening = [];           // steps that are left
    const openTimes = [];       // for tests: ms per step, with the wait for the graphics card

    function openEarly() {
        if (early || taken || refused || !RTG.raceLight || !RTG.raceGround) {
            return;
        }
        opening = [
            function () { early = createCore(screenCanvas()); },
            function () { startKits(early); }
        ].concat([RTG.raceLight, RTG.raceGround, RTG.raceFx, RTG.raceProps].filter(function (part) {
            return part && part.prepare;
        }).map(function (part) {
            return function () { part.prepare(early); };
        }));
        let gate = null;            // the graphics card has done the step before
        let since = 0;
        const next = function () {
            if (gate && !taken) {
                if (early.gl.clientWaitSync(gate, 0, 0) === early.gl.TIMEOUT_EXPIRED) {
                    root.setTimeout(next, 10);
                    return;
                }
                early.gl.deleteSync(gate);
                gate = null;
                openTimes.push(Math.round(performance.now() - since));
            }
            if (taken || !opening.length) {
                opening = [];
                return; // a race that starts meanwhile does the rest itself
            }
            try {
                since = performance.now();
                opening.shift()();
                gate = early.gl.fenceSync(early.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                early.gl.flush();
            } catch (e) {
                early = null; // createRenderer meets the same problem and answers it
                opening = [];
            }
            root.setTimeout(next, 20);
        };
        next();
    }

    function createGl(plain) {
        const core = early && !early.gone ? early : createCore(screenCanvas());
        early = null;
        taken = true;
        const canvas = core.canvas;
        const gl = core.gl;
        const Light = RTG.raceLight;
        const Ground = RTG.raceGround;
        const Props = RTG.raceProps;
        const Train = RTG.raceTrain;
        const Fx = RTG.raceFx;
        if (!core.started) {
            startKits(core);
        }
        const kits = {
            body: kit(core, 'body'), wheel: kit(core, 'wheel'), contact: kit(core, 'contact'), sprite: kit(core, 'sprite')
        };
        // After the kits: light starts more shaders, and every question to the driver would have to wait behind them
        if (Light.init(core) === false) {
            throw new Error('light cannot run here');
        }
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);

        let race = null;
        let track = null;
        let built = null;           // the track the other parts are built for
        let storeys = false;        // does this track have anything above the ground?
        let loads = [];             // what is still loading, see DESIGN.md
        let pump = 0;
        let warm = false;           // the shaders have been used once
        let gentle = false;         // loading behind the title: one step, then wait until the graphics card has done it
        let gate = null;            // the mark that says so
        let gateFrom = 0;
        let gateFor = '';
        const loadTimes = [];       // for tests: how long each job took
        let looks = [];
        let cams = [];
        let views = [];
        let used = null;
        let lost = false;
        let broken = null;
        const craters = new Float32Array(28);
        let roofed = [];            // tiles with a bridge or a tunnel roof
        let slowUntil = 0;          // the winner's moment, in real time
        let tube = 0.35;            // strength of the worn tube screen, 0 = off
        let qualityLocked = false;
        const failed = [0, 0, 0]; // how often each quality was too slow
        let slowFor = 0;
        let lastFrame = 0;
        let lastWork = 0;       // script time of the last frame, ms
        let measured = [];      // lengths of the frames in this countdown
        let lowered = false;    // the quality was lowered on the road in this race
        let arrows = [];        // painted on the road when race.guide is set
        let signSeen = 0;       // loading sign: how visible, how full, and how many jobs there were
        let garage = null;      // small picture behind the sign
        let signDone = 0;
        let jobs = 1;
        const stops = [];       // long frames, kept with ?debug or ?gl=1
        const models = new Map();   // car pictures as textures
        const sprites = new Map();  // canvas -> texture
        const errors = [];

        canvas.addEventListener('webglcontextlost', function (e) {
            e.preventDefault();
            lost = true;
        });

        // One broken part must not take the race with it: it is reported once and left out. Only without ground there is
        // nothing to drive on, so that error goes on to the old view.
        function safely(name, work) {
            try {
                return work();
            } catch (e) {
                if (/ground/.test(name)) {
                    throw e;
                }
                if (!errors.some(function (known) { return known.name === name; })) {
                    errors.push({ name: name, text: String(e && e.stack || e) });
                    if (root.console) {
                        root.console.error('racegl ' + name, e);
                    }
                }
                gl.bindVertexArray(null);
                gl.disable(gl.BLEND);
                return undefined;
            }
        }

        function use(k) {
            used = k;
            gl.useProgram(k.program);
            gl.bindVertexArray(vao);
            gl.disable(gl.BLEND);
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.CULL_FACE);
            gl.disable(gl.SCISSOR_TEST);
        }

        function bind(unit, name, texture) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.uniform1i(used.at[name], unit);
        }

        function quad(view, x, y, hw, hh, a, z) {
            gl.uniform4f(used.at.view, view.x, view.y, view.w, view.h);
            gl.uniform4f(used.at.place, x, y, hw, hh);
            gl.uniform3f(used.at.pose, Math.cos(a), Math.sin(a), z);
            gl.uniform1f(used.at.camH, view.camH);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        function release() {
            gl.bindVertexArray(null);
            gl.activeTexture(gl.TEXTURE0);
        }

        // ---------------------------------------------------------------- cars

        // Textures of one car with its upgrades and number. Null while the pictures are still being unpacked.
        function whiteDot() {
            const c = canvasOf(2, 2);
            const g = c.getContext('2d');
            g.fillStyle = '#fff';
            g.fillRect(0, 0, 2, 2);
            return c;
        }

        // Every driver has a race number for life. The game only knows the players' own.
        function numberOf(entry) {
            const index = (RTG.DRIVERS || []).findIndex(function (driver) { return driver.id === entry.driverId; });
            if (entry.number || index < 0) {
                return entry.number;
            }
            const taken = race.cars.some(function (c) { return c.entry.human && Number(c.entry.number) === (index * 7 + 11) % 97 + 1; });
            return taken ? 98 : (index * 7 + 11) % 97 + 1;
        }

        function modelOf(entry) {
            const number = numberOf(entry);
            // The player's crew and the strongest rivals drive with a skull on the roof
            const better = race.cars.filter(function (c) { return !c.entry.human && c.entry.skill > entry.skill; }).length;
            const extras = Object.assign({}, entry.upgrades, { mark: entry.human ? 'player' : better < 2 ? 'rival' : undefined });
            if (RTG.isKart(entry.classId)) { // no parts and no skulls: only the helmet differs
                const driver = (RTG.DRIVERS || []).find(function (d) { return d.id === entry.driverId; });
                for (const k in extras) delete extras[k];
                extras.helmet = driver && driver.look && driver.look.helmet;
            }
            const key = entry.classId + '|' + JSON.stringify(extras) + '|' + (number || '');
            if (models.has(key)) {
                models.get(key).usedIn = race;
                return models.get(key);
            }
            const top = RTG.art.carTop && RTG.art.carTop(entry.classId);
            if (!top) {
                return null;
            }
            let body = top.body;
            let height = top.height;
            let paint = top.paint;
            let rough = top.rough || top.height;
            const extra = RTG.art.carTopParts && RTG.art.carTopParts(entry.classId, extras, number);
            if (extra && extra.body) {
                const over = function (base, layer) {
                    const c = canvasOf(base.width, base.height);
                    const g = c.getContext('2d');
                    g.drawImage(base, 0, 0);
                    g.drawImage(layer, 0, 0, c.width, c.height);
                    return c;
                };
                body = over(body, extra.body);
                height = extra.height ? over(height, extra.height) : height;
                const flat = function (color) {
                    const c = canvasOf(paint.width, paint.height);
                    const g = c.getContext('2d');
                    g.drawImage(extra.body, 0, 0, c.width, c.height);
                    g.globalCompositeOperation = 'source-in';
                    g.fillStyle = color;
                    g.fillRect(0, 0, c.width, c.height);
                    return c;
                };
                rough = over(rough, flat('#999'));
                paint = over(paint, flat('#000')); // bolted-on parts keep their own colour
            }
            const info = RTG.CLASSES[entry.classId] || { len: 24 };
            const model = {
                usedIn: race, top: top, unit: info.len / top.length * CAR_SCALE,
                body: core.texture(body), paint: core.texture(paint), height: core.texture(height), glow: core.texture(top.glow),
                rough: core.texture(rough), wheelShape: core.texture(top.wheelMask || whiteDot()),
                wheel: core.texture(top.wheel, { repeat: true }), wheelHeight: core.texture(top.wheelHeight, { repeat: true })
            };
            models.set(key, model);
            return model;
        }

        // Every upgrade and every rival makes new pictures. Without this a long career would fill the graphics card.
        function dropOldModels() {
            models.forEach(function (model, key) {
                if (model.usedIn !== race) {
                    for (const name of ['body', 'paint', 'height', 'glow', 'rough', 'wheelShape', 'wheel', 'wheelHeight']) {
                        gl.deleteTexture(model[name]);
                    }
                    models.delete(key);
                }
            });
        }

        // Where this car gets its dents, first one first: nose or flanks, 1.3 to 3.4 units wide
        function cratersOf(seed) {
            const list = [];
            for (let k = 0; k < 7; k++) {
                const some = function (n) {
                    const v = Math.sin((seed * 91.7 + k * 12.9 + n * 78.2) * 3.1) * 43758.5;
                    return v - Math.floor(v);
                };
                const nose = some(1) < 0.4;
                list.push([nose ? 0.86 + some(2) * 0.1 : 0.12 + some(3) * 0.76, nose ? 0.22 + some(4) * 0.56 : some(5) < 0.5 ? 0.24 : 0.76,
                    1 / (1.3 + some(6) * 2.1), 0.13 + some(7) * 0.08]);
            }
            return list;
        }

        function freshLook(car, i) {
            return {
                model: null, seed: (i * 0.137 + 0.21) % 1, craters: cratersOf(i), team: rgb((RTG.COLORS[car.entry.colorId] || {}).main),
                roll: 0, pitch: 0, shift: [0, 0], vx: car.vx, vy: car.vy, spin: 0, brake: 0, mud: 0.12 + i % 3 * 0.1, steer: 0, shake: 0, z: 0, bounce: i
            };
        }

        const LOOSE = { gravel: 0.5, dirt: 0.8, mud: 2.4, sand: 0.5, grass: 0.9, rock: 0.2 };

        function moveCar(i, dt) {
            const car = race.cars[i];
            const look = looks[i];
            look.model = look.model || modelOf(car.entry);
            look.z = (car.height === undefined ? car.level || 0 : car.height) * LEVEL_Z + (car.z || 0);
            if (dt <= 0) {
                return;
            }
            const cos = Math.cos(car.a);
            const sin = Math.sin(car.a);
            const ax = (car.vx - look.vx) / dt;
            const ay = (car.vy - look.vy) / dt;
            look.vx = car.vx;
            look.vy = car.vy;
            const ahead = clamp(ax * cos + ay * sin, -420, 420);
            const across = clamp(ay * cos - ax * sin, -520, 520);
            const soft = 1 - Math.exp(-dt * 9);
            look.pitch += (ahead / 420 - look.pitch) * soft;
            look.roll += (across / 520 - look.roll) * soft;
            const v = Math.hypot(car.vx, car.vy);
            const along = car.vx * cos + car.vy * sin;
            look.spin = (look.spin + along * dt / 9) % 1;
            look.brake += (((ahead < -90 && v > 12) || car.tell ? 1 : 0) - look.brake) * (1 - Math.exp(-dt * 16));
            look.steer += (clamp(car.steer || 0, -1, 1) * 0.5 - look.steer) * (1 - Math.exp(-dt * 14));
            const loose = LOOSE[car.surface] || 0;
            look.mud = clamp(look.mud + v * dt * loose * 0.00006 - (car.surface === 'water' ? dt * 0.1 : 0), 0, 1);
            look.shake = Math.max(0, look.shake - dt * 9);
            // Rough ground shakes the body on its springs
            look.bounce += dt * (v < 14 ? 17 : 6 + v * 0.22);
            const rough = v > 8 ? Math.min(1, v / 160) * (loose ? 0.22 : 0.06) : 0;
            const idle = v < 14 ? 0.14 + 0.08 * Math.sin(look.bounce * 0.31) : 0; // big engines rock the cars on the grid
            const amount = core.reducedMotion ? 0 : rough + idle;
            look.shift[0] = -look.pitch * 0.75 + Math.sin(look.bounce * 1.7) * amount;
            look.shift[1] = -look.roll * 0.95 + Math.sin(look.bounce * 2.3 + 1) * amount;
        }

        function seen(view, x, y, margin) {
            return x > view.x - margin && y > view.y - margin && x < view.x + view.w + margin && y < view.y + view.h + margin;
        }

        function isHigh(o) {
            return (o.height === undefined ? o.level || 0 : o.height) >= 0.5;
        }

        // A badly damaged car loses its lamps
        function lampsOn(car) {
            return (car.damage || 0) < 0.85;
        }

        function drawCar(view, i) {
            const car = race.cars[i];
            const look = looks[i];
            const model = look.model;
            if (!model || !seen(view, car.x, car.y, 40)) {
                return;
            }
            const unit = model.unit;
            const size = model.top.size;
            const cos = Math.cos(car.a);
            const sin = Math.sin(car.a);
            const focus = i === view.car ? 1 : 0.7;
            const air = car.z || 0;
            const day = (core.sky && core.sky.day) || 0;

            // Contact shadow: colour only, multiplied
            use(kits.contact);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
            gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE, gl.NONE]);
            gl.uniform1f(used.at.strength, 0.93 * (1 - 0.45 * day) / (1 + air * 0.12));
            quad(view, car.x + 0.6, car.y + 0.8, size[0] * unit * 0.6, size[1] * unit * 0.6, car.a, look.z - air);
            gl.disable(gl.BLEND);
            gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);

            use(kits.wheel);
            bind(0, 'body', model.wheel);
            bind(1, 'height', model.wheelHeight);
            bind(2, 'shape', model.wheelShape);
            gl.uniform1f(used.at.mud, look.mud);
            gl.uniform1f(used.at.carZ, look.z);
            gl.uniform1f(used.at.focus, focus * 0.4);
            gl.uniform1f(used.at.flatTyre, car.flat > 0 ? 1 : 0);
            gl.uniform1f(used.at.roll, look.spin);
            for (const w of model.top.wheels) {
                const lx = (w.x - size[0] / 2) * unit;
                const ly = (w.y - size[1] / 2) * unit;
                quad(view, car.x + lx * cos - ly * sin, car.y + lx * sin + ly * cos, w.w * unit / 2, w.h * unit / 2, car.a + (w.front ? look.steer : 0), look.z + 1);
            }

            use(kits.body);
            bind(0, 'body', model.body);
            bind(1, 'paint', model.paint);
            bind(2, 'height', model.height);
            bind(3, 'rough', model.rough);
            bind(4, 'glow', model.glow);
            gl.uniform2f(used.at.units, size[0] * unit, size[1] * unit);
            gl.uniform3f(used.at.team, look.team[0], look.team[1], look.team[2]);
            gl.uniform4f(used.at.state, clamp(car.damage || 0, 0, 1), look.mud, look.brake, look.seed);
            gl.uniform4f(used.at.power, lampsOn(car) ? 1 - 0.75 * day * (view.rain ? 0.3 : 1) : 0.35 * (1 - day), core.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(core.time * 11 + i * 5) * Math.sin(core.time * 6.1 + i), focus, view.rain ? 0.7 : 0.12);
            for (let k = 0; k < 7; k++) {
                const c = look.craters[k];
                const on = clamp(clamp(car.damage || 0, 0, 1) * 8 - k, 0, 1);
                craters.set([c[0], c[1], c[2], c[3] * on], k * 4);
            }
            gl.uniform4fv(used.at['craters[0]'], craters);
            gl.uniform2f(used.at.tilt, look.pitch * 0.16, look.roll * 0.2);
            gl.uniform1f(used.at.carZ, look.z);
            gl.uniform1f(used.at.clock, core.reducedMotion ? 3 : core.time % 60);
            const points = model.top.points;
            gl.uniform2f(used.at.widths, (points.lamps[0][2] || 40) / 2 * unit, (points.tails[0][2] || 40) / 2 * unit);
            for (const name of ['lamps', 'tails']) {
                const list = points[name];
                const last = list[list.length - 1];
                gl.uniform4f(used.at[name], list[0][0] / size[0], list[0][1] / size[1], last[0] / size[0], last[1] / size[1]);
            }
            const sx = look.shift[0];
            const sy = look.shift[1];
            quad(view, car.x + sx * cos - sy * sin, car.y + sx * sin + sy * cos, size[0] * unit / 2, size[1] * unit / 2, car.a, look.z);
            release();
        }

        // ---------------------------------------------------------------- cash and weapons

        function textureOf(image) {
            let t = sprites.get(image);
            if (!t) {
                if (sprites.size > 160) {
                    sprites.forEach(function (old) { gl.deleteTexture(old); });
                    sprites.clear();
                }
                sprites.set(image, t = core.texture(image));
            }
            return t;
        }

        function drawPicture(view, image, x, y, scale, z, shine, wet, a, flat) {
            const hd = image.hd || 1;
            use(kits.sprite);
            bind(0, 'body', textureOf(image));
            gl.uniform1f(used.at.carZ, z);
            gl.uniform1f(used.at.shine, shine);
            gl.uniform1f(used.at.focus, 0.7);
            gl.uniform1f(used.at.wet, wet);
            gl.uniform1f(used.at.relief, flat ? 0 : 1); // paint has no edges that catch the light
            quad(view, x, y, image.width / hd * scale / 2, image.height / hd * scale / 2, a || 0, z);
            release();
        }

        // For beginners (race.guide): an arrow painted on the straight tile before every bend.
        function arrowsOf(path) {
            const T = RTG.TILE || 96;
            const list = [];
            const n = path.length;
            const way = function (i) {
                const a = path[(i + n) % n];
                const b = path[(i + 1) % n];
                return [b.c - a.c, b.r - a.r];
            };
            for (let i = 0; i < n; i++) {
                const from = way(i - 1);    // into this tile, out of it, and out of the next one
                const to = way(i);
                const then = way(i + 1);
                const turn = to[0] * then[1] - to[1] * then[0];
                if (turn && from[0] === to[0] && from[1] === to[1]) {
                    list.push({ x: (path[i].c + 0.5) * T, y: (path[i].r + 0.5) * T, a: Math.atan2(to[1], to[0]), level: path[i].level || 0, image: turn > 0 ? 'arrowRight' : 'arrowLeft' });
                }
            }
            return list;
        }

        function drawThings(view, high) {
            const base = high ? LEVEL_Z : 0;
            for (const arrow of arrows) {
                const paint = !!arrow.level === high && seen(view, arrow.x, arrow.y, 40) && (RTG.karts && RTG.karts.thing(arrow.image) || RTG.raceHud && RTG.raceHud.thing(arrow.image));
                if (paint) {
                    drawPicture(view, paint, arrow.x, arrow.y, 1, base, 0.05, view.rain ? 0.5 : 0, arrow.a, true);
                }
            }
            (race.cash || []).forEach(function (cash, i) {
                if (!cash.taken && !!cash.level === high && seen(view, cash.x, cash.y, 20)) {
                    const thing = RTG.raceHud && RTG.raceHud.thing('cash');
                    drawPicture(view, thing || RTG.art.cash(0), cash.x, cash.y, 0.68, base + 2, 0.1, 0.2, i * 1.9);
                }
            });
            (race.objects || []).forEach(function (o, i) {
                if (isHigh(o) !== high || !seen(view, o.x, o.y, 24)) {
                    return;
                }
                const flying = o.type === 'rocket' || o.type === 'homing';
                const thing = RTG.raceHud && RTG.raceHud.thing(o.type);
                const image = thing || RTG.art.weapon(o.type, o.a || 0, Math.floor(core.time * (flying ? 20 : 6)) + i).img;
                const rules = RTG.HANDLING && RTG.HANDLING.weapons && RTG.HANDLING.weapons[o.type];
                // The first car through an oil slick carries half of it away
                const scale = o.type === 'oil' && rules && o.r < rules.r ? o.r / rules.r : 1;
                drawPicture(view, image, o.x, o.y, scale, base + (flying ? 5 + (o.z || 0) : 0.5), flying ? 0.35 : 0.08, o.type === 'oil' ? 1 : 0, thing ? o.a || i * 1.3 : 0);
            });
        }

        // ---------------------------------------------------------------- lights and shadows of the cars

        function carLights(view, out) {
            const beam = core.sky && core.sky.beams !== undefined ? core.sky.beams : 1; // by day the headlights are off
            const far = beam > 1 ? 1.3 : 1, tail = beam > 1 ? 1.5 : 1; // rain at night: they reach further and burn brighter
            for (let i = 0; i < race.cars.length; i++) {
                const car = race.cars[i];
                const look = looks[i];
                if (!look.model || !seen(view, car.x, car.y, 190)) {
                    continue;
                }
                const own = i === view.car;
                const cos = Math.cos(car.a);
                const sin = Math.sin(car.a);
                const top = look.model.top;
                const unit = look.model.unit;
                const z = look.z;
                // Places in the picture of the car, moved along it by some units
                const place = function (point, along) {
                    const lx = (point[0] - top.size[0] / 2) * unit + along;
                    const ly = (point[1] - top.size[1] / 2) * unit;
                    return [car.x + lx * cos - ly * sin, car.y + lx * sin + ly * cos];
                };
                if (lampsOn(car) && beam > 0) {
                    // Loose contacts after a hard race
                    const worn = (car.damage || 0) > 0.5 && !core.reducedMotion ? 0.75 + 0.25 * Math.sin(core.time * 9 + i) * Math.sin(core.time * 3.3) : 1;
                    const lamps = top.points.lamps;
                    // Two beams for the own car, which meet a car's length ahead. The others share one far beam, because shadows
                    // are dear, and get two short ones without shadows, so that both lamps are seen to shine.
                    const beams = own || lamps.length < 2 ? lamps : [[(lamps[0][0] + lamps[1][0]) / 2, (lamps[0][1] + lamps[1][1]) / 2]];
                    const k = beam * worn * (own ? 1.15 : 0.7) / Math.sqrt(beams.length);
                    for (const lamp of beams) {
                        const at = place(lamp, 0.5); // just ahead of the bumper: nothing of the car stands in the beam
                        out.push({
                            x: at[0], y: at[1], z: z + 6, r: 3.2 * k, g: 2.7 * k, b: 1.9 * k,
                            radius: (own ? 175 : 145) * far, angle: car.a, cone: beams.length > 1 ? 0.33 : 0.4, shadow: true, prio: own ? 2 : 1, size: 3
                        });
                    }
                }
                if (lampsOn(car) && beam > 0 && !own) {
                    for (const lamp of top.points.lamps) {
                        const at = place(lamp, 0.5);
                        out.push({ x: at[0], y: at[1], z: z + 6, r: 1.9 * beam, g: 1.6 * beam, b: 1.1 * beam, radius: 70, angle: car.a, cone: 0.36, shadow: false, prio: 1, size: 3 });
                    }
                } else if (lampsOn(car) && beam > 0) {
                    // Faint light on the ground right below the lamps, where the beam has not reached the ground yet
                    const lamps = top.points.lamps;
                    const near = place([lamps[0][0], (lamps[0][1] + lamps[lamps.length - 1][1]) / 2], 2.5);
                    out.push({ x: near[0], y: near[1], z: z + 5, r: 0.55 * beam, g: 0.45 * beam, b: 0.3 * beam, radius: 20, angle: car.a, cone: 1.3, shadow: false, prio: own ? 1 : 0, size: 5 });
                }
                const red = (0.6 + look.brake * 1.6) * tail;
                const tails = top.points.tails;
                const behind = place([tails[0][0], (tails[0][1] + tails[tails.length - 1][1]) / 2], -2.5);
                out.push({
                    x: behind[0], y: behind[1], z: z + 5, r: 1.5 * red, g: 0.13 * red, b: 0.06 * red,
                    radius: (34 + look.brake * 22) * tail, angle: 0, cone: 0, shadow: false, prio: own ? 1 : 0, size: 3
                });
                if (look.model.top.neon) {
                    const c = rgb(look.model.top.neon);
                    const k = 1.8;
                    out.push({ x: car.x, y: car.y, z: z + 2, r: c[0] * c[0] * k, g: c[1] * c[1] * k, b: c[2] * c[2] * k, radius: 44, angle: 0, cone: 0, shadow: false, prio: 0, size: 9 });
                }
            }
        }

        function carCasters(view, out) {
            for (let i = 0; i < race.cars.length; i++) {
                const car = race.cars[i];
                const look = looks[i];
                if (look.model && seen(view, car.x, car.y, 90)) {
                    const info = RTG.CLASSES[car.entry.classId];
                    out.push({ x: car.x, y: car.y, angle: car.a, hw: info.len / 2 * CAR_SCALE * 0.94, hh: info.wid / 2 * CAR_SCALE * 0.88, z: look.z + 9, z0: look.z });
                }
            }
        }

        // ---------------------------------------------------------------- cameras

        function moveCamera(cam, view, dt) {
            const car = race.cars[view.car];
            const top = (car.stats && car.stats.top) || 200;
            const speed = Math.hypot(car.vx, car.vy);
            const pace = clamp(speed / top, 0, 1);
            const narrow = view.w < 240;
            let dx = Math.cos(car.a);
            let dy = Math.sin(car.a);
            if (speed > 30) {
                // In a slide the car goes where the velocity points, not where the nose points.
                const k = Math.min(1, (speed - 30) / 90) * 0.7;
                dx += (car.vx / speed - dx) * k;
                dy += (car.vy / speed - dy) * k;
            }
            // Fast cars see further: the picture steps back with speed
            const zoomGoal = (ZOOM_NEAR + (ZOOM_FAR - ZOOM_NEAR) * clamp(speed / 170, 0, 1) + (ZOOM_FAST - ZOOM_FAR) * clamp((speed - 170) / 160, 0, 1)) * (ZOOM_CLASS[car.entry.classId] || 1);
            // Race circuits: up and down the picture is short, so it steps back further there, and the car sits closer to the edge behind it
            const rush = track.theme === 'circuit' ? clamp((speed - 180) / 90, 0, 1) * clamp((Math.abs(dy) - 0.5) / 0.4, 0, 1) : 0;
            if (cam.car !== view.car || cam.w !== view.w || cam.h !== view.h || cam.race !== race) {
                Object.assign(cam, { car: view.car, w: view.w, h: view.h, race: race, zoom: zoomGoal, sx: car.x, sy: car.y, jumpX: 0, jumpY: 0, ax: null });
            }
            cam.zoom += (zoomGoal * (1 - 0.13 * rush) - cam.zoom) * (1 - Math.exp(-dt * 1.4));
            const w = view.w / cam.zoom;
            const h = view.h / cam.zoom;
            const reach = 0.4 + 0.6 * pace;
            // Not further, or the player's car would drive under the instruments along the lower edge
            let tx = dx * reach * w * (narrow ? 0.26 : 0.25);
            let ty = dy * reach * h * (dy < 0 ? 0.19 + 0.13 * rush : 0.27 + 0.05 * rush);
            if (cam.ax === null) {
                cam.ax = cam.bx = tx;
                cam.ay = cam.by = ty;
            }
            // While the car whirls around, the picture stands still instead of swinging with the nose.
            if (car.whirl > 0) {
                tx = cam.ax;
                ty = cam.ay;
            }
            // When a stuck car is put back on the road the camera glides there instead of cutting.
            if (Math.abs(car.x - cam.sx) + Math.abs(car.y - cam.sy) > 36) {
                cam.jumpX += cam.sx - car.x;
                cam.jumpY += cam.sy - car.y;
            }
            cam.sx = car.x;
            cam.sy = car.y;
            const fade = Math.exp(-dt * 7);
            cam.jumpX *= fade;
            cam.jumpY *= fade;
            // Two low-pass filters in a row start and stop softly.
            const k = 1 - Math.exp(-dt * 5);
            cam.ax += (tx - cam.ax) * k;
            cam.ay += (ty - cam.ay) * k;
            cam.bx += (cam.ax - cam.bx) * k;
            cam.by += (cam.ay - cam.by) * k;
            let x = car.x + cam.bx + cam.jumpX - w / 2;
            let y = car.y + cam.by + cam.jumpY - h / 2;
            const shake = looks[view.car].shake;
            if (shake > 0 && !core.reducedMotion) {
                x += Math.sin(core.time * 71) * shake * 0.55;
                y += Math.sin(core.time * 83 + 1) * shake * 0.55;
            }
            const T = RTG.TILE || 96;
            const mapW = track.w * T;
            const mapH = track.h * T;
            cam.x = mapW > w ? clamp(x, 0, mapW - w) : (mapW - w) / 2;
            cam.y = mapH > h ? clamp(y, 0, mapH - h) : (mapH - h) / 2;
            cam.vw = w;
            cam.vh = h;
        }

        // ---------------------------------------------------------------- loading

        // The jobs take turns, because some only wait for the driver. The first picture needs all others to be done.
        function advance(ms) {
            if (gate) {
                if (gentle && gl.clientWaitSync(gate, 0, 0) === gl.TIMEOUT_EXPIRED) {
                    return;
                }
                gl.deleteSync(gate);
                gate = null;
                const waited = performance.now() - gateFrom;
                if (debug && waited > 100) {
                    loadTimes.push('the card needed ' + Math.round(waited) + ' ms for ' + gateFor);
                }
            }
            const until = performance.now() + ms;
            let busy = true;
            while (loads.length && busy && performance.now() < until) {
                busy = false;
                for (const job of loads.slice()) {
                    if (job.last && loads.length > 1) {
                        continue;
                    }
                    const from = performance.now();
                    job.since = job.since || from;
                    const done = safely('loading ' + job.name, function () { return job.step(Math.max(1, until - from)); });
                    const now = performance.now();
                    job.work = (job.work || 0) + now - from;
                    job.longest = Math.max(job.longest || 0, now - from);
                    if (done !== false) {
                        loads.splice(loads.indexOf(job), 1);
                        loadTimes.push(job.name + ' ' + Math.round(now - job.since) + ' ms, work ' + Math.round(job.work) + ', longest ' + Math.round(job.longest));
                        busy = true;
                    } else if (now - from > 0.5) {
                        busy = true;
                    }
                    if (gentle && now - from > 0.5) {
                        gate = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                        gateFrom = now;
                        gateFor = job.name;
                        gl.flush();
                        return;
                    }
                    if (now > until) {
                        break;
                    }
                }
            }
        }

        // Between the preview and the start there are no frames, so loading goes on by itself.
        function keepLoading() {
            root.clearTimeout(pump);
            if (loads.length && !lost) {
                pump = root.setTimeout(function () {
                    try {
                        advance(8);
                    } catch (e) {
                        broken = e; // the next frame reports it to whoever can change views
                        return;
                    }
                    keepLoading();
                }, 12);
            }
        }

        function begin(newRace, settings) {
            race = newRace;
            gentle = !!(settings && settings.gentle);
            measured = [];
            lowered = false;
            signDone = 0;
            jobs = 1;
            garage = null;
            track = race.track;
            arrows = track.lesson && RTG.karts ? RTG.karts.marks(track) : race.guide ? arrowsOf(track.path) : [];
            Object.assign(core, { race: race, track: track, theme: track.theme, time: 0, fanLevel: settings && settings.fanLevel });
            core.sky = Light.sky ? Light.sky(track) : core.sky;
            storeys = track.grid.some(function (t) { return t && (t.level || t.ramp || t.tunnel || t.over); });
            const again = built && built.index === track.index && built.theme === track.theme && built.time === track.time && built.grid.length === track.grid.length;
            // One slow spell must not blur every later race: try one step up again, until that step has failed twice.
            if (!again && !qualityLocked && core.quality < core.best && failed[core.quality + 1] < 2) {
                applyQuality(core.quality + 1);
            }
            const parts = [['ground', Ground], ['props', Props], ['train', Train]].filter(function (part) { return part[1]; });
            loads = again ? loads.filter(function (job) { return job.name !== 'cars' && job.name !== 'first picture'; }) : [];
            for (const part of parts) {
                const name = part[0];
                const module = part[1];
                if (again) {
                    if (module.reset) {
                        safely(name + ' reset', function () { module.reset(core, track); });
                    }
                    continue;
                }
                if (built && module.dispose) {
                    safely(name + ' dispose', function () { module.dispose(); });
                }
                const job = safely(name + ' build', function () { return module.build(core, track, track.theme); });
                if (job && job.step) {
                    loads.push({ name: name, step: function (ms) { return job.step(ms); } });
                }
            }
            built = track;
            slowUntil = 0;
            roofed = track.path.concat(track.joker ? track.joker.path : []).filter(function (p) {
                return p.level === 1 && !p.gap || p.tunnel;
            }).map(function (p) {
                const cell = track.grid[p.r * track.w + p.c];
                const road = p.level === 1 && cell.over ? cell.over : cell;
                return { c: p.c, r: p.r, alongX: !!(road.dirs & 10), deck: p.level === 1 };
            });
            // One car a time, so that no frame has to wait for all eight
            let next = 0;
            loads.unshift({ name: 'cars', step: function () {
                if (next < race.cars.length) {
                    modelOf(race.cars[next++].entry);
                }
                if (next < race.cars.length) {
                    return false;
                }
                dropOldModels();
                return true;
            } });
            if (!warm) {
                const step = warmPicture();
                loads.push({ name: 'first picture', last: true, step: function () {
                    warm = step();
                    return warm;
                } });
            }
            if (Fx) {
                safely('effects reset', function () { Fx.reset(core); });
            }
            looks = race.cars.map(freshLook);
            cams = [];
            plain.begin(race, Object.assign({}, settings, { hudOnly: true }));
            keepLoading();
        }

        // ---------------------------------------------------------------- events

        function shake(i, amount) {
            if (looks[i]) {
                looks[i].shake = Math.max(looks[i].shake, amount);
            }
        }

        function consume(events, fromRace) {
            if (fromRace && fromRace !== race) {
                begin(fromRace);
            }
            if (!race || !events) {
                return;
            }
            plain.consume(events, race);
            for (const e of events) {
                if (Fx) {
                    safely('effects event', function () { Fx.event(e); });
                }
                const force = e.force || 0;
                if (e.type === 'bump') {
                    if (force > 0.4) {
                        shake(e.car, 0.6 + force * 2);
                        shake(e.other, 0.6 + force * 2);
                    }
                    if (e.other < 0 && force > 0.15 && Props && Props.hit) {
                        pushProp(e, force);
                    }
                } else if (e.type === 'train') {
                    if (e.what === 'clack' || e.what === 'hit') { // the ground shakes beside the line
                        race.cars.forEach(function (car, i) {
                            const near = car.entry.human ? 1 - Math.abs(car.x - e.x) / 170 : 0;
                            if (near > 0 && Math.abs(car.y - e.y) < 260) {
                                shake(i, near * 0.7);
                            }
                        });
                    }
                } else if (e.type === 'finish' && race.cars[e.car].entry.human) {
                    const car = race.cars[e.car];
                    if ((e.position || car.position) === 1 && race.cars.filter(function (c) { return c.entry.human; }).length === 1) {
                        slowUntil = Date.now() + 900;
                    }
                    if (!Fx || !Fx.celebrate) {
                        continue;
                    }
                    safely('celebrate', function () { Fx.celebrate(car.x, car.y, car.a, (e.position || car.position) === 1); });
                } else if (e.type === 'land' && force > 0.5) {
                    shake(e.car, 1 + force * 1.4);
                } else if (e.type === 'explode') {
                    race.cars.forEach(function (car, i) {
                        const near = 1 - Math.hypot(car.x - e.x, car.y - e.y) / 120;
                        shake(i, near > 0 ? 0.8 + near * 2.4 : 0);
                    });
                } else if (e.type === 'hit' && e.weapon !== 'oil' && e.weapon !== 'spikes') {
                    shake(e.car, 3);
                }
            }
        }

        function pushProp(e, force) {
            const car = race.cars[e.car];
            let best = null;
            let near = 14;
            for (const p of track.props || []) {
                const d = Math.hypot(p.x - e.x, p.y - e.y) - (p.r || 0);
                if (d < near) {
                    near = d;
                    best = p;
                }
            }
            if (best) {
                const d = Math.hypot(best.x - car.x, best.y - car.y) || 1;
                safely('props hit', function () { Props.hit(best, force, (best.x - car.x) / d, (best.y - car.y) / d); });
            }
        }

        // ---------------------------------------------------------------- one frame

        // Slow frames for a while: less detail. It stays so, because a change rebuilds shaders and costs a hitch.
        // The countdown shows how fast this computer is, and the quality is chosen there. A change on the road costs a
        // short stop, so it happens at most once in a race.
        function watchSpeed() {
            const now = performance.now();
            const took = now - lastFrame;
            const waited = loads.length > 0;
            lastFrame = now;
            if (debug && took > 100 && took < 60000) {
                stops.push({ ms: Math.round(took), script: Math.round(lastWork), race: Math.round(race.time * 10) / 10, phase: race.phase, quality: core.quality, loading: waited, at: new Date().toISOString() });
                stops.splice(0, stops.length - 200);
            }
            if (qualityLocked || waited || took > 250 || !core.quality) {
                return;
            }
            if (race.phase === 'countdown') {
                measured.push(took);
                if (measured.length === 50) {
                    // The first frames still finish the loading
                    const middle = measured.slice(10).sort(function (x, y) { return x - y; })[20];
                    if (middle > SLOW_MS) {
                        failed[core.quality]++;
                        applyQuality(core.quality - 1);
                        measured = [];
                    }
                }
                return;
            }
            slowFor = took > SLOW_MS ? slowFor + took : Math.max(0, slowFor - took * 0.5);
            if (slowFor > 1500 && !lowered) {
                lowered = true;
                failed[core.quality]++;
                applyQuality(core.quality - 1);
            }
        }

        function applyQuality(level) {
            core.quality = level;
            slowFor = 0;
            if (Light.setQuality) {
                Light.setQuality(level);
            }
        }

        // density: pixels per layout pixel of the lit picture, full: of the canvas
        function viewOf(s, v, density, dt, full) {
            const cam = cams[v] || (cams[v] = {});
            moveCamera(cam, s, dt);
            const px = Math.round(s.x * density);
            const py = Math.round(s.y * density);
            const car = race.cars[s.car];
            const outX = Math.round(s.x * full);
            const outY = Math.round(s.y * full);
            return {
                out: { x: outX, y: outY, w: Math.round((s.x + s.w) * full) - outX, h: Math.round((s.y + s.h) * full) - outY },
                slot: v, car: s.car, x: cam.x, y: cam.y, w: cam.vw, h: cam.vh, scale: cam.zoom * density, camH: CAM_H,
                px: px, py: py, pw: Math.round((s.x + s.w) * density) - px, ph: Math.round((s.y + s.h) * density) - py,
                level: 0, night: !!track.night, rain: track.weather === 'rain', time: core.time, reduced: core.reducedMotion, tube: tube,
                focus: { x: car.x, y: car.y, level: isHigh(car) ? 1 : 0 }, lights: [], haze: []
            };
        }

        // Pixels per layout pixel that the window has room for. The race keeps this size even if the menus were made
        // coarser on a slow computer: it saves time with its own quality levels instead.
        function windowScale(W, H) {
            const ratio = root.devicePixelRatio || 1;
            const scale = Math.min((root.innerWidth || 0) * ratio / W, (root.innerHeight || 0) * ratio / H);
            // Very fine screens: every second or third pixel, like layout() in game.js
            return scale / Math.max(1, Math.ceil(scale / 4.5));
        }

        function frame(ctx, currentRace, screens, dt, W, H) {
            if (currentRace !== race) {
                begin(currentRace);
            }
            if (lost || broken) {
                throw broken || new Error('context lost');
            }
            dt = clamp(dt || 0, 0, 0.1);
            watchSpeed();
            core.dt = dt;
            core.time += dt;
            core.reducedMotion = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
            if (loads.length && loads[loads.length - 1].last) {
                loads.pop(); // no time for the hidden picture: the first real one, in the countdown, does its work
                warm = true;
                warmNow = true;
                if (Light.setQuality) {
                    Light.setQuality(core.quality);
                }
            }
            advance(BUILD_MS);

            const screen = clamp(Math.max((ctx.getTransform && ctx.getTransform().a) || 1, windowScale(W, H)), 0.5, 8);
            const density = screen * (Light.enlarges ? INSIDE : SHARPNESS)[core.quality];
            const full = Light.enlarges ? screen : density;
            const pw = Math.round(W * full);
            const ph = Math.round(H * full);
            if (canvas.width !== pw || canvas.height !== ph) {
                canvas.width = pw;
                canvas.height = ph;
            }
            for (let i = 0; i < looks.length; i++) {
                moveCar(i, dt);
            }
            for (const part of [Ground, Props, Train]) {
                if (part && part.update) {
                    safely('update', function () { part.update(race, dt); });
                }
            }
            cams.length = screens.length;
            views = screens.map(function (s, v) { return viewOf(s, v, density, dt, full); });
            if (Fx) {
                if (Props && Props.emitters && Fx.emit) {
                    for (const view of views) {
                        safely('emitters', function () { Fx.emit(Props.emitters(view), dt); });
                    }
                }
                safely('effects update', function () { Fx.update(race, dt); });
            }
            for (const view of views) {
                drawView(view);
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);

            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(canvas, 0, 0, W, H);
            ctx.restore();
            if (roofed.length) {
                views.forEach(function (view, v) { drawHidden(ctx, screens[v], view, cams[v].zoom); });
            }
            plain.hud(ctx, race, screens, dt, W, H, views.map(function (view, v) { return { x: view.x, y: view.y, scale: cams[v].zoom }; }), RTG.raceHud);
            drawLoading(ctx, dt, W, H);
            lastWork = performance.now() - lastFrame;
        }

        // The countdown waits while jobs are left (see game.js). A half-built race stays behind the sign.
        // The room the car comes from. art.js still has it from the garage screen, so it costs nothing new there.
        function garageOf(W, H) {
            const c = canvasOf(Math.round(W * 2), Math.round(H * 2));
            safely('garage behind the sign', function () {
                const room = RTG.art.background(RTG.isKart(track.classId) ? 'kartbay' : 'garage' + track.classId, W);
                c.getContext('2d').drawImage(room, 0, 0, c.width, c.height);
            });
            return c;
        }

        function drawLoading(ctx, dt, W, H) {
            // Without ground there is nothing to drive on, so the sign also covers a race that got going too early.
            const bare = loads.some(function (job) { return job.name === 'ground'; });
            const busy = loads.length > 0 && (bare || race.phase === 'countdown');
            if (busy) {
                jobs = Math.max(jobs, loads.length);
                signSeen = 1;
            } else {
                signSeen = Math.max(0, signSeen - Math.max(dt, 0.008) * 4);
            }
            if (signSeen > 0 && RTG.raceHud && RTG.raceHud.loading) {
                const target = busy ? 1 - (loads.length - 0.4) / jobs : 1;
                signDone += (Math.max(target, signDone) - signDone) * 0.12;
                RTG.raceHud.loading(ctx, W, H, track.name, busy ? signDone : 1, signSeen, garage || (garage = garageOf(W, H)));
            }
        }

        // Lights and shadow casters of all parts for one view
        function gather(view) {
            const casters = [];
            carLights(view, view.lights);
            carCasters(view, casters);
            for (const part of [Ground, Train, Props, Fx]) {
                for (const what of [['lights', view.lights], ['casters', casters]]) {
                    if (part && part[what[0]]) {
                        safely(what[0], function () {
                            for (const item of part[what[0]](view) || []) {
                                what[1].push(item);
                            }
                        });
                    }
                }
            }
            core.lights = view.lights;
            return casters;
        }

        // Whether a bridge or tunnel roof hides this point. Whatever is high leans away from the middle.
        function coverOver(view, x, y) {
            const midX = view.x + view.w / 2;
            const midY = view.y + view.h / 2;
            const lean = 1 + LEVEL_Z / CAM_H;
            const px = midX + (x - midX) / lean;
            const py = midY + (y - midY) / lean;
            return roofed.find(function (q) {
                const across = q.alongX ? py - (q.r + 0.5) * TILE : px - (q.c + 0.5) * TILE;
                const along = q.alongX ? px - (q.c + 0.5) * TILE : py - (q.r + 0.5) * TILE;
                return Math.abs(across) < track.roadHalf + 5 && Math.abs(along) < TILE / 2 + 2;
            });
        }

        // The player's own car as it is painted, for the way under a bridge: a bridge does not open like a tunnel roof.
        function ghostOf(look, color) {
            if (!look.ghost) {
                const body = look.model.top.body;
                const c = canvasOf(body.width, body.height);
                const g = c.getContext('2d');
                g.drawImage(body, 0, 0);
                // Team paint soaked into the metal, not laid over it
                g.globalCompositeOperation = 'multiply';
                g.fillStyle = color;
                g.fillRect(0, 0, c.width, c.height);
                g.globalAlpha = 0.35;
                g.globalCompositeOperation = 'source-over';
                g.drawImage(body, 0, 0);
                g.globalAlpha = 1;
                g.globalCompositeOperation = 'destination-in';
                g.drawImage(body, 0, 0);
                look.ghost = c;
            }
            return look.ghost;
        }

        // The shape of a car as a glowing line with a faint fill, made once for each car model and colour
        function shapeOf(look, color, own) {
            if (!look.shape) {
                const image = look.model.top.body;
                const w = Math.round(image.width / 2);
                const h = Math.round(image.height / 2);
                const flat = canvasOf(w + 16, h + 16);
                const f = flat.getContext('2d');
                f.drawImage(image, 8, 8, w, h);
                f.globalCompositeOperation = 'source-in';
                f.fillStyle = own ? '#ffc27a' : color;
                f.fillRect(0, 0, flat.width, flat.height);
                const c = canvasOf(w + 16, h + 16);
                const g = c.getContext('2d');
                // A thin rim of lamp light that fades outwards
                for (const ring of [[6, 0.035], [4, 0.06], [2, 0.16]]) {
                    g.globalAlpha = ring[1];
                    for (let k = 0; k < 16; k++) {
                        g.drawImage(flat, ring[0] * Math.cos(k * Math.PI / 8), ring[0] * Math.sin(k * Math.PI / 8));
                    }
                }
                g.globalAlpha = 1;
                g.globalCompositeOperation = 'destination-out';
                g.drawImage(flat, 0, 0);
                g.globalCompositeOperation = 'source-over';
                f.fillStyle = color;
                f.fillRect(0, 0, flat.width, flat.height);
                g.globalAlpha = 0.1; // more would wash out the car that shows through the roof
                g.drawImage(flat, 0, 0);
                look.shape = c;
            }
            return look.shape;
        }

        // Cars under a bridge or in a tunnel are seen as an outline, otherwise nobody could steer there.
        function drawHidden(ctx, screen, view, zoom) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(screen.x, screen.y, screen.w, screen.h);
            ctx.clip();
            race.cars.forEach(function (car, i) {
                const look = looks[i];
                const cover = look.model && !isHigh(car) && seen(view, car.x, car.y, 24) && coverOver(view, car.x, car.y);
                if (!cover) {
                    return;
                }
                const color = RTG.COLORS && RTG.COLORS[car.entry.colorId];
                const image = shapeOf(look, (color && color.light) || '#ddd', !!car.entry.human);
                const size = 2 * look.model.unit * zoom;
                ctx.save();
                ctx.translate(screen.x + (car.x - view.x) * zoom, screen.y + (car.y - view.y) * zoom);
                ctx.rotate(car.a);
                const deck = car.entry.human && cover.deck;
                if (deck) {
                    const ghost = ghostOf(look, (color && color.main) || '#ddd');
                    ctx.globalAlpha = 0.88;
                    ctx.drawImage(ghost, -ghost.width * size / 4, -ghost.height * size / 4, ghost.width * size / 2, ghost.height * size / 2);
                }
                ctx.globalAlpha = deck ? 0.6 : car.entry.human ? 0.42 : 0.26;
                ctx.drawImage(image, -image.width * size / 2, -image.height * size / 2, image.width * size, image.height * size);
                ctx.restore();
            });
            ctx.restore();
        }

        // One view, in stages. A race draws them in one go; loading takes them one at a time, see warmPicture.
        // all: also use the shaders that this picture happens not to need.
        function* stagesOf(view, all) {
            const casters = gather(view);
            const order = race.cars.map(function (car, i) { return i; }).sort(function (a, b) { return looks[a].z - looks[b].z || race.cars[a].y - race.cars[b].y; });
            Light.begin(view);
            for (const high of storeys ? [false, true] : [false]) {
                view.level = high ? 1 : 0;
                safely('ground', function () { Ground.draw(core, view); });
                yield;
                if (Props && !high) {
                    safely('props low', function () { Props.draw(core, view, 'low'); });
                    yield;
                }
                safely('things', function () { drawThings(view, high); });
                if (all && !high) {
                    safely('warm sprites', function () {
                        const thing = RTG.raceHud && RTG.raceHud.thing('cash');
                        if (thing) {
                            drawPicture(view, thing, view.x + view.w / 2, view.y + view.h / 2, 0.5, 1, 0.1, 0.2, 0);
                        }
                    });
                    for (const part of [Ground, Props]) {
                        if (part && part.warm) {
                            safely('warm', function () { part.warm(core, view); });
                            yield;
                        }
                    }
                }
                for (const i of order) {
                    if (isHigh(race.cars[i]) === high) {
                        safely('cars', function () { drawCar(view, i); });
                    }
                }
                if (Train && !high) {
                    safely('train', function () { Train.draw(core, view); });
                }
                yield;
            }
            view.level = 0;
            if (Props) {
                safely('props high', function () { Props.draw(core, view, 'high'); });
                yield;
            }
            Light.shade(view, view.lights, casters, core.sky);
            yield;
            const air = Light.fx(view) || {};
            view.lightTex = air.light;
            view.lightDir = air.dir;
            if (Fx) {
                if (all && Fx.warm) {
                    safely('warm effects', function () { Fx.warm(core, view); });
                    yield;
                }
                safely('effects draw', function () { Fx.draw(core, view); });
                view.haze = (Fx.haze && safely('haze', function () { return Fx.haze(view); })) || [];
                yield;
            }
            Light.finish(view);
        }

        let warmNow = false;

        function drawView(view) {
            const stages = stagesOf(view, warmNow);
            warmNow = false;
            while (!stages.next().done) {
                // on to the next stage
            }
        }

        // Drivers finish their shaders at the first use, which can take seconds. One hidden picture gets that done early:
        // stage by stage, asking the graphics card whether it is ready instead of waiting for it.
        function warmPicture() {
            let stages = null;
            let fence = null;
            let waits = 0;
            // The next lower quality too: it has shaders of its own, and a slow computer changes in the middle of a race
            const levels = core.quality > 0 && Light.setQuality ? [core.quality, core.quality - 1] : [core.quality];
            return function () {
                if (fence) {
                    const state = gl.clientWaitSync(fence, 0, 0);
                    if (state === gl.TIMEOUT_EXPIRED) {
                        return false;
                    }
                    gl.deleteSync(fence);
                    fence = null;
                }
                if (!stages) {
                    looks.forEach(function (look, i) { moveCar(i, 0); });
                    const h = canvas.height;
                    const level = levels[0];
                    const own = Math.max(0, race.cars.findIndex(function (car) { return car.entry.human; }));
                    cams = [];
                    const view = viewOf({ car: own, x: 0, y: 0, w: canvas.width / h * 256, h: 256 }, 0, h / 256 * (Light.enlarges ? INSIDE : SHARPNESS)[level], 0, h / 256);
                    cams = [];
                    if (level !== core.quality) {
                        Light.setQuality(level);
                        Light.begin(view);
                        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                        if (Light.quality !== level) { // its shaders are not ready yet
                            waits++;
                            if (waits > 400) {
                                Light.setQuality(core.quality);
                                return true;
                            }
                            return false;
                        }
                    }
                    stages = stagesOf(view, true);
                }
                let done = stages.next().done;
                if (done) {
                    levels.shift();
                    stages = null;
                    done = !levels.length;
                    if (done && Light.setQuality) {
                        Light.setQuality(core.quality);
                    }
                }
                gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                gl.flush();
                return done;
            };
        }

        // Like the old camera: car.y - camera(v).y is the car's place on the screen, in layout pixels.
        function camera(v) {
            const view = views[v];
            if (!view) {
                return null;
            }
            const car = race.cars[view.car];
            const zoom = cams[v].zoom;
            return { x: car.x - (car.x - view.x) * zoom, y: car.y - (car.y - view.y) * zoom, w: view.w * zoom, h: view.h * zoom };
        }

        return {
            core: core, errors: errors, begin: begin, frame: frame, consume: consume, camera: camera,
            setBigMap: function (v, on) { plain.setBigMap(v, on); },
            setQuality: function (level) {
                qualityLocked = level !== undefined;
                applyQuality(qualityLocked ? clamp(Math.round(level), 0, 2) : core.best);
            },
            getQuality: function () { return core.quality; },
            lost: function () { return Boolean(core.gone); },
            pace: function () { return Date.now() < slowUntil && !core.reducedMotion ? 0.35 : 1; },
            setTube: function (amount) { tube = clamp(Number(amount) || 0, 0, 1); },
            loading: function () { return loads.length; },
            loadTimes: loadTimes, openTimes: openTimes,
            stops: stops
        };
    }

    // ------------------------------------------------------------------ choice between the two views

    if (root.setTimeout) {
        root.setTimeout(openEarly, 1500); // not behind the loading bar: that would hold up the title
    }

    const createPlain = RTG.createRenderer;

    // Behind the title screen: a renderer with a race that nobody sees, so that the first real one starts at once.
    let spare = null;

    // Asking for a shader that is still compiling stops the page until it is done, for seconds on a cold start.
    // This question does not stop anything.
    function shadersReady(core) {
        const gl = core.gl;
        const parallel = gl.getExtension('KHR_parallel_shader_compile');
        return !parallel || core.linked.every(function (program) {
            return gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR);
        });
    }

    // One small step at a time, with room for the title screen in between. A race that starts meanwhile makes its own renderer.
    function warmBehindTitle() {
        let entries = null;
        let hiddenRace = null;
        const steps = [
            function () { return !opening.length && shadersReady(early); },
            function () {
                const colors = Array.isArray(RTG.COLORS) ? RTG.COLORS : Object.values(RTG.COLORS);
                entries = [0, 1].map(function (i) {
                    return { classId: 0, colorId: colors[i].id === undefined ? i : colors[i].id, human: i ? 0 : 1, number: 7 + i, name: '', upgrades: {}, skill: 0.5, weapons: {} };
                });
                RTG.getTrack(0);
                return true;
            },
            function () {
                hiddenRace = RTG.createRace({ track: RTG.getTrack(0), entries: entries, seed: 1 });
                return true;
            },
            function () {
                spare = makeRenderer();
                return true;
            },
            function () { return !spare.view || !spare.view() || shadersReady(spare.view().core); },
            function () {
                spare.begin(hiddenRace, { gentle: true });
                return true;
            }
        ];
        const next = function () {
            if (!spare && (taken || !early || !RTG.createRace || !RTG.getTrack) || steps.length < 3 && !spare) {
                return; // a real race came first
            }
            try {
                if (steps[0]()) {
                    steps.shift();
                }
            } catch (e) {
                spare = null;
                taken = false;
                if (forced) {
                    throw e;
                }
                return;
            }
            if (steps.length) {
                root.setTimeout(next, 60);
            }
        };
        next();
    }

    if (root.setTimeout) {
        root.setTimeout(warmBehindTitle, 2600);
    }

    RTG.createRenderer = function () {
        const ready = spare;
        spare = null;
        return ready || makeRenderer();
    };

    function makeRenderer() {
        const plain = createPlain();
        if (refused || !RTG.raceLight || !RTG.raceGround) {
            return plain;
        }
        let gl = null;
        try {
            gl = createGl(plain);
        } catch (e) {
            if (forced) {
                throw e;
            }
            if (root.console) {
                root.console.warn('Race view without WebGL: ' + e.message);
            }
            return plain;
        }
        let settings;
        let tube = null;
        let tries = 0;
        let race = null;
        // Whatever goes wrong from here on, the race goes on in the old view.
        const guarded = function (name) {
            return function () {
                if (gl) {
                    try {
                        return gl[name].apply(null, arguments);
                    } catch (e) {
                        if (forced) {
                            throw e;
                        }
                        if (root.console) {
                            root.console.error('Race view changes to render.js', e);
                        }
                        gl = null;
                        if (race && name !== 'begin') {
                            plain.begin(race, Object.assign({}, settings, { hudOnly: false }));
                        }
                    }
                }
                return plain[name].apply(null, arguments);
            };
        };
        const start = guarded('begin');
        const revive = function () {
            if (gl || tries >= 3) {
                return;
            }
            tries++;
            try {
                gl = createGl(plain);
                if (gl && tube !== null) {
                    gl.setTube(tube);
                }
            } catch (e) {
                gl = null;
            }
        };
        const api = {
            hd: true,
            view: function () { return gl; }, // for tests: the WebGL side, or null after a fallback
            begin: function (newRace, wanted) {
                race = newRace;
                settings = wanted || settings;
                // The browser can take the graphics card away for a moment, often a tablet that changed app: try again for the next race.
                if (gl && gl.lost()) {
                    gl = null;
                }
                revive();
                start(newRace, settings);
            }
        };
        for (const name of ['frame', 'consume', 'camera', 'setBigMap', 'setQuality', 'getQuality']) {
            api[name] = guarded(name);
        }
        api.pace = function () {
            return gl ? gl.pace() : 1;
        };
        api.setTube = function (amount) {
            tube = amount;
            if (gl) {
                gl.setTube(amount);
            }
        };
        return api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
