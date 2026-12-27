/*
 * RUST TO GLORY - karts.js
 * Everything that only the go-karts have: how a kart looks from above and from the side, the closed helmets of the young
 * drivers, straw bales and hand-painted boards, and the help painted on the road. All of it is drawn here, there are no pictures.
 *
 * RTG.karts.top(classId)                  layers like art.carTop (416 x 256, nose to the right, no light in them)
 * RTG.karts.topParts(classId, up, number) overlay like art.carTopParts: number and helmet. up.helmet = look.helmet in data.js
 * RTG.karts.helmet(design, size, color)   helmet from the side as a canvas. No face is ever drawn.
 * RTG.karts.thing(name)                   'bale', 'board0'..'board3', 'dash', 'cone' as canvases with .hd = pixels per world pixel
 * RTG.karts.marks(track)                  painted help for the lesson of a track: [{ x, y, a, image }]
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};
    const W = 416, H = 256, S = 2; // S: everything is drawn twice as large and scaled down, so that edges are smooth
    const cache = new Map();
    const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    function canvasOf(w, h) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w));
        c.height = Math.max(1, Math.round(h));
        return c;
    }
    function grain(x, y, s) {
        let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    // Smooth noise, 0..1
    function mist(x, y, s) {
        const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
        return (grain(i, j, s) * (1 - a) + grain(i + 1, j, s) * a) * (1 - b) + (grain(i, j + 1, s) * (1 - a) + grain(i + 1, j + 1, s) * a) * b;
    }

    // ------------------------------------------------------------------ a kart from above

    // A field of heights with a colour, a share of team paint and a roughness at every point; the highest thing wins.
    function relief() {
        const w = W * S, h = H * S, z = new Float32Array(w * h).fill(-1), rgb = new Uint8Array(w * h * 3), paint = new Uint8Array(w * h), rough = new Uint8Array(w * h);
        const put = function (x, y, height, m, shade) {
            if (x < 0 || y < 0 || x >= w || y >= h) return;
            const p = y * w + x;
            if (z[p] > height) return;
            z[p] = height;
            for (let c = 0; c < 3; c++) rgb[p * 3 + c] = clamp(m.c[c] * shade, 0, 255);
            paint[p] = (m.paint || 0) * 255;
            rough[p] = (m.rough === undefined ? 0.55 : m.rough) * 255;
        };
        const area = function (x0, y0, x1, y1, each) {
            for (let y = Math.max(0, Math.floor(y0 * S)); y <= Math.min(h - 1, y1 * S); y++) for (let x = Math.max(0, Math.floor(x0 * S)); x <= Math.min(w - 1, x1 * S); x++) each((x + 0.5) / S, (y + 0.5) / S, x, y);
        };
        const kit = {
            /** Round bar. */
            rod(x0, y0, x1, y1, r, base, m) {
                const len = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / len, uy = (y1 - y0) / len;
                area(Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r, Math.max(y0, y1) + r, function (x, y, i, j) {
                    const t = clamp((x - x0) * ux + (y - y0) * uy, 0, len), q = Math.hypot(x - x0 - ux * t, y - y0 - uy * t) / r;
                    if (q <= 1) put(i, j, base + Math.sqrt(1 - q * q) * r * 1.6, m, 0.78 + 0.22 * Math.sqrt(1 - q * q));
                });
            },
            pipe(points, r, base, m) { for (let k = 1; k < points.length; k++) kit.rod(points[k - 1][0], points[k - 1][1], points[k][0], points[k][1], r, base, m); },
            /** Dome: helmets, shoulders, knees. */
            dome(cx, cy, rx, ry, base, high, m, turn) {
                const c = Math.cos(turn || 0), s = Math.sin(turn || 0), r = Math.max(rx, ry);
                area(cx - r, cy - r, cx + r, cy + r, function (x, y, i, j) {
                    const u = ((x - cx) * c + (y - cy) * s) / rx, v = (-(x - cx) * s + (y - cy) * c) / ry, q = u * u + v * v;
                    if (q <= 1) put(i, j, base + high * Math.sqrt(1 - q), typeof m === 'function' ? m(u, v) : m, 0.8 + 0.2 * Math.sqrt(1 - q));
                });
            },
            /** Rounded plate. narrow: how much of the width is lost towards the nose. */
            plate(cx, cy, w2, h2, corner, base, m, o) {
                const bevel = o && o.bevel || 4, narrow = o && o.narrow || 0, crown = o && o.crown || 0;
                area(cx - w2 / 2, cy - h2 / 2, cx + w2 / 2, cy + h2 / 2, function (x, y, i, j) {
                    const u = (x - cx) / (w2 / 2), half = h2 / 2 * (1 - narrow * Math.max(0, u)), dx = Math.max(0, Math.abs(x - cx) - w2 / 2 + corner), dy = Math.max(0, Math.abs(y - cy) - half + corner), e = corner - Math.hypot(dx, dy);
                    if (e < 0) return;
                    const inside = Math.min(e, w2 / 2 - Math.abs(x - cx), half - Math.abs(y - cy)), v = Math.abs(y - cy) / half;
                    put(i, j, base - Math.pow(1 - clamp(inside / bevel, 0, 1), 2) * bevel * 1.5 + crown * (1 - v * v), typeof m === 'function' ? m((x - cx) / (w2 / 2), (y - cy) / half) : m, 0.9 + 0.1 * clamp(inside / bevel, 0, 1));
                });
            },
            text(str, cx, cy, size, m, turn) {
                const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
                g.translate(cx * S, cy * S); g.rotate(turn || 0);
                g.font = '900 ' + size * S + 'px Impact, Haettenschweiler, "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(str, 0, size * S * 0.05);
                const r = Math.ceil(size * S * 1.5), x0 = Math.max(0, Math.round(cx * S - r)), y0 = Math.max(0, Math.round(cy * S - r)), a = g.getImageData(x0, y0, 2 * r, 2 * r).data;
                for (let y = 0; y < 2 * r; y++) for (let x = 0; x < 2 * r; x++) if (a[(y * 2 * r + x) * 4 + 3] > 110 && x + x0 < w && y + y0 < h && z[(y + y0) * w + x + x0] >= 0) put(x + x0, y + y0, z[(y + y0) * w + x + x0] + 0.1, m, 1);
            },
            /** Used, not new: dust in the low places, oil, scratches down to the plastic. */
            wear() {
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                    const p = y * w + x;
                    if (z[p] < 0) continue;
                    const u = x / S, v = y / S, dust = clamp((mist(u / 17, v / 13, 5) * 0.7 + mist(u / 5, v / 5, 6) * 0.4 - 0.52) * 2.4, 0, 0.62) * (z[p] > 120 ? 0.3 : 1), scratch = mist(u / 26, v / 1.6, 7) > 0.8 && mist(u / 9, v / 9, 8) > 0.55 ? 0.72 : 1;
                    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = (rgb[p * 3 + c] * scratch * (0.9 + 0.14 * grain(x, y, 9))) * (1 - dust) + [124, 104, 78][c] * dust;
                    paint[p] *= 1 - dust * 0.85;
                    rough[p] = Math.min(255, rough[p] + dust * 160);
                }
            },
            layers() {
                const make = function (fill) {
                    const c = canvasOf(w, h), g = c.getContext('2d'), d = g.createImageData(w, h);
                    for (let p = 0; p < w * h; p++) if (z[p] >= 0) fill(d.data, p * 4, p);
                    g.putImageData(d, 0, 0);
                    const out = canvasOf(W, H), o = out.getContext('2d', { willReadFrequently: true });
                    o.imageSmoothingQuality = 'high';
                    o.drawImage(c, 0, 0, W, H);
                    return out;
                };
                const grey = list => make(function (d, i, p) { d[i] = d[i + 1] = d[i + 2] = clamp(list[p], 0, 255); d[i + 3] = 255; });
                return { body: make(function (d, i, p) { d[i] = rgb[p * 3]; d[i + 1] = rgb[p * 3 + 1]; d[i + 2] = rgb[p * 3 + 2]; d[i + 3] = 255; }), paint: grey(paint), height: grey(z), rough: grey(rough) };
            }
        };
        return kit;
    }

    // What the two karts are made of. x: along, from the tail (left) to the nose (right); all numbers in picture pixels.
    const KARTS = {
        10: { length: 336, tail: 40, nose: 376, rear: { x: 88, y: 88, w: 58, h: 42 }, front: { x: 312, y: 90, w: 52, h: 32 }, pod: 0, engine: 0.85, number: [349, 128, 30], bore: 7 },
        11: { length: 348, tail: 34, nose: 382, rear: { x: 86, y: 95, w: 66, h: 54 }, front: { x: 312, y: 98, w: 56, h: 36 }, pod: 1, engine: 1.15, number: [351, 128, 36], bore: 8 }
    };
    const TEAM = { c: [150, 150, 150], paint: 1, rough: 0.42 }, WHITE = { c: [150, 147, 138], rough: 0.55 }, BLACK = { c: [30, 30, 33], rough: 0.55 }, RUBBER = { c: [24, 24, 25], rough: 0.95 };
    const TUBE = { c: [70, 72, 78], rough: 0.35 }, STEEL = { c: [96, 98, 102], rough: 0.4 }, ALLOY = { c: [110, 109, 105], rough: 0.5 }, SEAT = { c: [44, 45, 50], rough: 0.45 }, FLOOR = { c: [62, 60, 60], rough: 0.7 }, CHAMBER = { c: [82, 70, 58], rough: 0.45 };
    const HELMET = { x: 152, y: 124, rx: 33, ry: 29, base: 128, high: 62 };

    // Paint of a helmet at u (back -1 to front 1) and v (left -1 to right 1), seen from above. null = team paint.
    const DESIGNS = {
        band: (u, v) => Math.abs(u + 0.02) < 0.3 ? [255, 116, 10] : [26, 32, 60],
        umbrella: (u, v) => Math.abs(v) > 0.78 ? [60, 96, 120] : [150, 196, 210],
        leaf: (u, v) => Math.abs(v) < 0.2 || Math.abs(v) > 0.72 ? [36, 122, 70] : [232, 230, 222],
        sun: (u, v) => u + Math.abs(v) * 0.7 < -0.1 ? [178, 60, 34] : [238, 192, 52],
        stripes: (u, v) => Math.abs(Math.abs(v) - 0.34) < 0.13 ? [206, 44, 44] : [228, 226, 220],
        split: (u, v) => v > 0 ? [28, 130, 128] : [232, 230, 222],
        checks: (u, v) => u < 0.1 && (Math.floor(u * 4 + 20) + Math.floor(v * 4 + 20)) % 2 ? [34, 34, 38] : [196, 196, 200]
    };
    const VISOR = [16, 18, 24];
    function helmetDome(r, design) {
        const paintOf = DESIGNS[design];
        r.dome(HELMET.x, HELMET.y, HELMET.rx, HELMET.ry, HELMET.base, HELMET.high, function (u, v) {
            if (u > 0.5 && Math.abs(v) < 0.86) return u < 0.56 ? BLACK : { c: VISOR, rough: 0.08 };
            const c = paintOf ? paintOf(u, v) : null;
            return c ? { c: c.map(k => k * 0.74), rough: 0.3 } : Math.abs(v) < 0.17 ? WHITE : { c: [165, 165, 165], paint: 1, rough: 0.3 };
        });
        if (design !== 'umbrella') return;
        // A sticker, no bigger than a thumb.
        const x = HELMET.x - 8, y = HELMET.y;
        r.dome(x, y, 8.5, 8.5, HELMET.base + HELMET.high * 0.98, 1, function (u, v) { return u < -0.05 ? { c: [0, 0, 0], rough: 0.3 } : { c: Math.floor((v + 1) * 2.5) % 2 ? [236, 234, 228] : [206, 40, 46], rough: 0.3 }; });
        r.rod(x - 9, y, x + 1, y, 1.1, HELMET.base + HELMET.high, { c: [40, 40, 44], rough: 0.4 });
    }

    function build(classId) {
        const k = KARTS[classId], senior = classId === 11, r = relief(), mid = 128, b = k.bore;
        // Frame: pipes, no springs, a flat floor for the feet
        r.plate(258, mid, 116, 66, 8, 16, FLOOR, { bevel: 2 });
        for (const s of [-1, 1]) r.pipe([[k.tail + 22, mid + s * 44], [120, mid + s * 46], [208, mid + s * 40], [290, mid + s * 30], [340, mid + s * 24]], b / 2, 20, TUBE);
        for (const [x, half] of [[72, 46], [206, 42], [292, 32]]) r.rod(x, mid - half, x, mid + half, b / 2, 18, TUBE);
        // Axles, brake disc and the big cog
        r.rod(k.rear.x, mid - k.rear.y, k.rear.x, mid + k.rear.y, 4.5, 30, STEEL);
        r.rod(k.front.x, mid - k.front.y, k.front.x, mid + k.front.y, 3.5, 28, TUBE);
        r.dome(k.rear.x, mid - 27, 23, 3.2, 40, 14, STEEL);
        r.dome(k.rear.x, mid + 33, 26, 2.6, 40, 16, ALLOY);
        // Rear bumper: a bar on the junior, a broad plastic one on the senior
        if (senior) r.plate(k.tail + 12, mid, 24, 196, 11, 52, function (u, v) { return Math.abs(v) < 0.24 ? WHITE : Math.abs(v) > 0.8 ? BLACK : TEAM; }, { bevel: 7, crown: 6 });
        else {
            r.rod(k.tail + 8, mid - 70, k.tail + 8, mid + 70, 5, 34, STEEL);
            for (const s of [-1, 1]) r.rod(k.tail + 8, mid + s * 40, k.tail + 34, mid + s * 42, 4, 30, STEEL);
            r.plate(k.tail + 9, mid, 13, 40, 3, 48, WHITE, { bevel: 2 });
        }
        // Side pods
        for (const s of [-1, 1]) {
            if (senior) {
                r.plate(204, mid + s * 88, 150, 42, 17, 54, function (u, v) { return v * s > 0.55 ? BLACK : Math.abs(u) < 0.3 && v * s > -0.72 ? WHITE : TEAM; }, { bevel: 11, crown: 9 });
            } else {
                r.pipe([[142, mid + s * 46], [148, mid + s * 82], [262, mid + s * 78], [272, mid + s * 36]], 4.5, 26, STEEL);
                r.plate(204, mid + s * 82, 112, 24, 11, 46, function (u) { return Math.abs(u) < 0.26 ? WHITE : TEAM; }, { bevel: 8, crown: 5 });
            }
        }
        // Nose cone and the panel with the number behind it
        r.plate(k.nose - 20, mid, 40, senior ? 178 : 152, 19, 40, function (u, v) { return u > 0.5 && Math.abs(v) < 0.72 ? BLACK : Math.abs(v) > 0.86 ? WHITE : TEAM; }, { bevel: 12, crown: 12, narrow: 0.12 });
        r.plate(k.nose - 58, mid, 52, senior ? 74 : 58, 12, 60, TEAM, { bevel: 6, crown: 8, narrow: 0.1 });
        r.plate(k.number[0], k.number[1], k.number[2] * 0.95, k.number[2] * 1.5, 5, 74, WHITE, { bevel: 2 });
        // The engine sits beside the seat, the fat pipe of a two-stroke runs round it to the back
        const e = k.engine, ex = 126, ey = mid + 60;
        r.plate(ex, ey, 46 * e, 34 * e, 5, 74, { c: [92, 92, 94], rough: 0.5 }, { bevel: 4 });
        for (let i = -3; i <= 3; i++) r.plate(ex + 2, ey + i * 4.6 * e, 34 * e, 2.6 * e, 1, 92 - Math.abs(i), ALLOY, { bevel: 1 });
        r.dome(ex + 2, ey, 7 * e, 7 * e, 92, 8, { c: [170, 40, 34], rough: 0.4 });
        r.plate(ex - 34 * e, ey - 6, 20 * e, 26 * e, 5, 82, BLACK, { bevel: 5 });
        r.pipe([[ex + 24 * e, ey + 6], [ex + 40 * e, ey + 12], [ex + 34 * e, ey + 27 * e]], 5 * e, 44, CHAMBER);
        r.pipe([[ex + 30 * e, ey + 27 * e], [ex - 4, ey + 30 * e]], 9 * e, 40, CHAMBER);
        r.pipe([[ex - 4, ey + 30 * e], [k.tail + 26, ey + 24 * e]], 6 * e, 42, CHAMBER);
        // Fuel tank between the knees, seat, wheel
        r.plate(222, mid, 34, 30, 8, 44, { c: [130, 124, 106], rough: 0.5 }, { bevel: 6 });
        r.dome(138, mid - 4, 46, 41, 44, 34, SEAT);
        r.pipe([[262, mid], [236, mid]], 3, 78, TUBE);
        // The driver: suit in the team's colour, dark gloves and shoes, always a closed helmet
        const suit = { c: [118, 118, 118], paint: 0.94, rough: 0.85 }, dark = { c: [40, 41, 47], rough: 0.85 };
        for (const s of [-1, 1]) {
            r.pipe([[166, mid + s * 18 - 2], [222, mid + s * 33], [250, mid + s * 31]], 13, 54, suit);
            r.pipe([[250, mid + s * 31], [296, mid + s * 21]], 9.5, 44, suit);
            r.rod(296, mid + s * 21, 316, mid + s * 20, 7.5, 40, dark);
            r.pipe([[146, mid + s * 33 - 3], [186, mid + s * 47 - 2], [226, mid + s * 23]], 10.5, 84, function () { return suit; }());
            r.rod(222, mid + s * 24, 233, mid + s * 19, 8, 90, dark);
        }
        r.dome(144, mid - 4, 26, 44, 74, 40, function (u, v) { return Math.abs(v) > 0.52 && Math.abs(v) < 0.7 ? WHITE : suit; });
        for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2, u = (a + 1) / 40 * Math.PI * 2; r.rod(236 + Math.cos(t) * 7, mid + Math.sin(t) * 27, 236 + Math.cos(u) * 7, mid + Math.sin(u) * 27, 3, 86, RUBBER); }
        helmetDome(r, null);
        r.wear();
        const glow = canvasOf(W, H), g = glow.getContext('2d');
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);
        return Object.assign(r.layers(), {
            size: [W, H], length: k.length, glow,
            wheels: [[k.rear, false], [k.front, true]].flatMap(([a, front]) => [-1, 1].map(s => ({ x: a.x, y: mid + s * a.y, w: a.w, h: a.h, front }))),
            ...slick(),
            points: { lamps: [[k.nose, mid, 1]], tails: [[k.tail, mid, 1]], pipes: [[k.tail + 24, ey + 24 * e, -1, 0.1]], steam: [] }, neon: null, unlit: true
        });
    }

    // Smooth racing tyres: a faint seam and some picked-up rubber show that they turn.
    function slick() {
        return memo('slick', function () {
            const w = 64, h = 48, color = canvasOf(w, h), high = canvasOf(w, h), mask = canvasOf(w, h), draw = function (c, f) {
                const g = c.getContext('2d'), d = g.createImageData(w, h);
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = f(x, y, Math.abs((x + 0.5) / w * 2 - 1), Math.abs((y + 0.5) / h * 2 - 1)); d.data.set([q[0], q[1], q[2], q[3] === undefined ? 255 : q[3]], (y * w + x) * 4); }
                g.putImageData(d, 0, 0);
            };
            draw(color, function (x, y, u, v) { const n = 26 + 14 * mist(x / 4 % 16, y / 5, 21) + (grain(x >> 1, y >> 1, 22) > 0.965 ? 34 : 0) + (x % 32 < 2 ? 12 : 0) + (v > 0.86 ? 16 : 0); return [n * 1.04, n, n * 0.97]; });
            draw(high, function (x, y, u, v) { const n = 34 + 34 * Math.sqrt(Math.max(0, 1 - v * v * 0.8)); return [n, n, n]; });
            draw(mask, function (x, y, u, v) { const e = Math.pow(Math.pow(u, 5) + Math.pow(v, 6), 0.2), n = 255 * (1 - Math.pow(u, 3) * 0.62); return [n, n, n, 255 * clamp((1 - e) * 14, 0, 1)]; });
            return { wheel: color, wheelHeight: high, wheelMask: mask };
        });
    }

    function topParts(classId, up, number) {
        const k = KARTS[classId], r = relief(), label = number === undefined || number === null ? '' : String(number).slice(0, 3);
        const plate = { c: [158, 155, 146], rough: 0.5 }, ink = { c: [18, 18, 20], rough: 0.5 };
        if (label) {
            r.plate(k.number[0], k.number[1], k.number[2] * 0.95, k.number[2] * 1.5, 5, 74, plate, { bevel: 2 });
            r.text(label, k.number[0], k.number[1], k.number[2] * (label.length > 1 ? 0.92 : 1.1), ink, Math.PI / 2);
        }
        if (up && DESIGNS[up.helmet]) helmetDome(r, up.helmet);
        const l = r.layers();
        return { body: l.body, height: l.height };
    }

    // ------------------------------------------------------------------ things beside the road and on it

    const HD = 6; // canvas pixels per world pixel
    function sheet(w, h, draw) {
        const c = canvasOf(w * HD, h * HD), g = c.getContext('2d');
        g.scale(HD, HD);
        draw(g, w, h);
        c.hd = HD;
        return c;
    }
    const BOARDS = ['TYRES', 'FAST', 'CLUB', 'SLOW'];
    const THINGS = {
        bale: () => sheet(23, 14, function (g, w, h) {
            g.fillStyle = '#8f7434'; g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, 2); g.fill();
            for (let i = 0; i < 620; i++) {
                const x = 1 + grain(i, 1, 31) * (w - 3), y = 1.4 + grain(i, 2, 31) * (h - 3), l = 1 + grain(i, 3, 31) * 3.4, t = grain(i, 4, 31);
                g.strokeStyle = t < 0.3 ? '#6b5322' : t < 0.7 ? '#c2a04e' : '#ddc277'; g.lineWidth = 0.22 + t * 0.2;
                g.beginPath(); g.moveTo(x, y); g.lineTo(Math.min(w - 1, x + l), y + (grain(i, 5, 31) - 0.5) * 1.6); g.stroke();
            }
            for (const x of [w * 0.3, w * 0.7]) { g.strokeStyle = '#4e3f22'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(x, 1); g.lineTo(x + 0.4, h - 1); g.stroke(); }
        }),
        dash: () => sheet(17, 5, function (g, w, h) {
            g.fillStyle = 'rgba(206,202,186,0.74)';
            g.fillRect(0.6, 0.9, w - 1.2, h - 1.8);
            g.globalCompositeOperation = 'destination-out'; // worn off by the tyres
            for (let i = 0; i < 80; i++) { g.globalAlpha = 0.2 + 0.4 * grain(i, 1, 41); g.beginPath(); g.arc(grain(i, 2, 41) * w, grain(i, 3, 41) * h, 0.12 + grain(i, 4, 41) * 0.35, 0, 7); g.fill(); }
        }),
        cone: () => sheet(11, 11, function (g) {
            g.fillStyle = '#1b1714'; g.beginPath(); g.roundRect(0.8, 0.8, 9.4, 9.4, 1.4); g.fill();
            for (const [r, c] of [[4.1, '#b23a0c'], [2.9, '#aaa598'], [2.0, '#b8420f'], [0.75, '#2a1208']]) { g.fillStyle = c; g.beginPath(); g.arc(5.5, 5.5, r, 0, 7); g.fill(); }
        })
    };
    BOARDS.forEach(function (word, i) {
        THINGS['board' + i] = () => sheet(40, 13, function (g, w, h) {
            g.fillStyle = ['#c9bda2', '#7d9aa0', '#b98d4a', '#a9a698'][i]; g.fillRect(0.5, 0.5, w - 1, h - 1);
            for (let y = 1; y < h; y += 4) { g.fillStyle = 'rgba(40,26,14,0.45)'; g.fillRect(0.5, y + 2.7, w - 1, 0.45); }
            g.save(); g.translate(w / 2, h / 2 + 0.4); g.rotate((grain(i, 1, 51) - 0.5) * 0.06);
            g.font = '9px "Segoe Print", "Comic Sans MS", "Bradley Hand", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ['#7a1f16', '#f0e9d6', '#231a12', '#23415a'][i];
            g.fillText(word, 0, 0); g.restore();
            for (let n = 0; n < 90; n++) { g.fillStyle = 'rgba(60,42,26,' + 0.3 * grain(n, 5, 51 + i) + ')'; g.fillRect(grain(n, 2, 51 + i) * w, grain(n, 3, 51 + i) * h, 1 + grain(n, 4, 51 + i) * 3, 0.4); }
        });
    });

    // The help of races 1 to 3: a light painted line where a good driver goes, and two or three cones on the inside of the bends.
    // Race 1 shows the whole way; race 2 only how to come into a bend, touch the inside and run wide; race 3 also where to lift.
    function marks(track) {
        const list = [];
        if (['steer', 'line', 'lift'].indexOf(track.lesson) < 0 || !RTG.racingLine) return list;
        const line = RTG.racingLine(track), n = line.length;
        const nearBend = function (i) { for (let d = -7; d <= 14; d++) if (line[(i + d + n) % n].corner) return true; return false; };
        let run = 0;
        for (let i = 0; i < n; i++) {
            const p = line[i], q = line[(i + 1) % n];
            run += Math.hypot(q.x - p.x, q.y - p.y);
            if (run < 30) continue;
            run = 0;
            if (track.lesson === 'steer' || nearBend(i)) list.push({ x: p.x, y: p.y, a: p.a, image: 'dash' });
        }
        // Cones stand just off the road, where the line touches the inside.
        for (let i = 0; i < n; i++) {
            const p = line[i], side = Math.sign(p.bend) || 0;
            if (!side || p.side * side < 18) continue;
            let best = true;
            for (let d = -9; d <= 9; d++) if (line[(i + d + n) % n].side * side > p.side * side + 0.01 * Math.sign(d)) best = false;
            if (!best) continue;
            for (const d of [-3, 0, 3]) {
                const c = line[(i + d + n) % n], out = track.roadHalf + 15 - c.side * side, x = c.x - Math.sin(c.a) * side * out, y = c.y + Math.cos(c.a) * side * out, off = RTG.roadDistance(track, x, y);
                if (off > 9 && off < 22) list.push({ x, y, a: 0, image: 'cone' });
            }
        }
        return list;
    }

    /** A closed helmet from the side, w x h layout pixels, as a canvas with .hd. */
    function helmet(design, w, h, colorId, open) {
        return memo(['helmet', design, w, h, colorId, open].join(), function () {
            const hd = 4, c = canvasOf(w * hd, h * hd), g = c.getContext('2d'), k = Math.min(w, h) * hd / 64, team = (RTG.COLORS || [])[colorId || 0] || { main: '#cc3333' };
            c.hd = hd;
            if (!open) { // a warm afternoon behind it, out of focus
                const sky = g.createLinearGradient(0, 0, 0, c.height);
                [[0, '#6f8a94'], [0.55, '#a99a78'], [0.72, '#6d5f45'], [1, '#3c3326']].forEach(([at, fill]) => sky.addColorStop(at, fill));
                g.fillStyle = sky; g.fillRect(0, 0, c.width, c.height);
            }
            g.translate(c.width / 2, c.height * 0.5); g.scale(k, k); g.translate(-32, -31);
            // Collar and shoulders of the suit
            const suit = g.createLinearGradient(6, 50, 58, 66);
            suit.addColorStop(0, team.light || team.main); suit.addColorStop(0.4, team.main); suit.addColorStop(1, team.dark || '#222');
            g.fillStyle = suit; g.beginPath(); g.moveTo(4, 74); g.quadraticCurveTo(7, 57, 22, 53); g.lineTo(42, 53); g.quadraticCurveTo(56, 57, 60, 74); g.fill();
            g.fillStyle = '#17171b'; g.beginPath(); g.roundRect(19, 48, 26, 8, 3); g.fill();
            const shell = new Path2D('M10 32C9 15 21 6 34 7C49 8 57 19 56 31C56 38 55 45 51 49C47 52 38 52 32 51C24 50 15 49 12 44C10 41 10 37 10 32Z');
            g.save(); g.clip(shell);
            const f = DESIGNS[design], base = f ? null : team.main;
            // The paint of the view from above, laid on: x runs from the back (-1) to the front (1), y gives the height
            for (let y = 5; y < 54; y += 0.5) for (let x = 8; x < 58; x += 0.5) {
                const u = (x - 32) / 24, up = (31 - y) / 25, v = Math.sqrt(Math.max(0, 1 - Math.max(0, up) * Math.max(0, up))) * (up < 0 ? 1 : 0.95), p = f ? f(u, design === 'umbrella' ? 0.2 : v) : null;
                g.fillStyle = p ? 'rgb(' + p.map(Math.round).join() + ')' : v < 0.45 ? '#e4e2dc' : base;
                g.fillRect(x, y, 0.6, 0.6);
            }
            if (design === 'umbrella') { // the sticker
                g.save(); g.translate(22, 24); g.rotate(-0.12);
                for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#ece9e0' : '#ce2a2e'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 5, Math.PI * (1 + i / 4), Math.PI * (1.25 + i / 4)); g.fill(); }
                g.strokeStyle = '#26262a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 5); g.arc(1.2, 5, 1.2, Math.PI, 0, true); g.stroke(); g.restore();
            }
            // Round: light from the upper left, dark below, scratches
            const lit = g.createRadialGradient(24, 16, 2, 32, 30, 32);
            [[0, 'rgba(255,252,238,0.6)'], [0.25, 'rgba(255,250,235,0.12)'], [0.6, 'rgba(10,10,20,0.12)'], [1, 'rgba(6,6,14,0.72)']].forEach(([at, fill]) => lit.addColorStop(at, fill));
            g.fillStyle = lit; g.fillRect(6, 4, 54, 52);
            for (let i = 0; i < 26; i++) { g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.18)' : 'rgba(20,16,14,0.3)'; g.lineWidth = 0.25; const x = 12 + grain(i, 1, 61) * 40, y = 10 + grain(i, 2, 61) * 38; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1 + grain(i, 3, 61) * 4, y + grain(i, 4, 61) - 0.5); g.stroke(); }
            g.restore();
            g.strokeStyle = '#0c0c10'; g.lineWidth = 1; g.stroke(shell);
            // Visor: closed and dark, with the sky in it
            const eye = new Path2D('M31 23C39 20 50 21 55 25C57 29 57 34 55 37C47 39 38 39 31 36C28 32 28 27 31 23Z'), glass = g.createLinearGradient(30, 20, 50, 40);
            [[0, '#3f515c'], [0.3, '#9db4b8'], [0.42, '#26313a'], [1, '#07080c']].forEach(([at, fill]) => glass.addColorStop(at, fill));
            g.fillStyle = glass; g.fill(eye); g.lineWidth = 1.6; g.strokeStyle = '#121216'; g.stroke(eye);
            g.fillStyle = '#8b8b90'; g.beginPath(); g.arc(29.5, 30, 1.7, 0, 7); g.fill();
            g.fillStyle = '#101014'; for (const y of [42, 44.6]) g.fillRect(47, y, 6, 1.3);
            return c;
        });
    }

    /**
     * Watches one driver. Call the function it returns after every step of the race: true = this bend was taken well.
     * Well: on the road all the way through, nothing hit, good speed, and from race 2 on also close to the inside.
     */
    function coach(race, car) {
        const line = RTG.racingLine(race.track), n = line.length, close = !race.track.lesson || race.track.lesson === 'steer' ? -99 : 15;
        const inBend = i => line[(i + n) % n].corner ? Math.sign(line[(i + n) % n].bend) : 0;
        let at = 0, best = Infinity, now = null, wait = 0;
        line.forEach(function (p, i) { const d = Math.hypot(p.x - car.x, p.y - car.y); if (d < best) { best = d; at = i; } });
        return function () {
            wait = Math.max(0, wait - 1 / 60);
            if (race.phase === 'countdown' || car.finished) return false;
            const far = i => Math.hypot(line[(i + n) % n].x - car.x, line[(i + n) % n].y - car.y);
            for (let k = 0; k < 6 && far(at + 1) < far(at); k++) at = (at + 1) % n;
            if (far(at) > 150) { now = null; line.forEach(function (p, i) { if (far(i) < far(at)) at = i; }); } // put back on the road somewhere else
            const p = line[at], side = inBend(at);
            let good = false;
            if (now && side !== now.side) {
                good = now.ok && wait === 0 && now.inside > close && now.steps > 25 && now.pace / now.steps > 0.72 * car.stats.top;
                if (good) wait = 4;
                now = null;
            }
            if (side) {
                now = now || { side, ok: true, inside: -99, steps: 0, pace: 0 };
                now.inside = Math.max(now.inside, side * ((car.x - p.x) * -Math.sin(p.a) + (car.y - p.y) * Math.cos(p.a) + p.side));
                now.steps += 1;
                now.pace += car.speed || Math.hypot(car.vx, car.vy);
                if (car.offRoad > 0.15 || race.events.some(e => e.type === 'bump' && (e.car === car.index || e.other === car.index))) now.ok = false;
            }
            return good;
        };
    }

    /** 32 headings of 48 x 48 like art.car, for browsers without the good graphics. */
    function turned(classId, colorId) {
        return memo('turned' + classId + '|' + colorId, function () {
            const top = RTG.karts.top(classId), c = canvasOf(W, H), g = c.getContext('2d'), team = canvasOf(W, H), t = team.getContext('2d'), info = RTG.CLASSES[classId], k = info.len * 1.25 / top.length;
            g.drawImage(top.body, 0, 0);
            const d = t.getImageData(0, 0, W, H), p = top.paint.getContext('2d').getImageData(0, 0, W, H).data, color = parseInt(((RTG.COLORS[colorId] || RTG.COLORS[0]).main || '#cc3333').slice(1), 16);
            for (let i = 0; i < p.length; i += 4) { d.data[i] = color >> 16; d.data[i + 1] = color >> 8 & 255; d.data[i + 2] = color & 255; d.data[i + 3] = p[i + 3] ? p[i] : 0; }
            t.putImageData(d, 0, 0);
            g.globalCompositeOperation = 'multiply';
            g.drawImage(team, 0, 0);
            g.globalCompositeOperation = 'destination-over';
            for (const w of top.wheels) { g.fillStyle = '#1b1b1c'; g.fillRect(w.x - w.w / 2, w.y - w.h / 2, w.w, w.h); }
            return Array.from({ length: 32 }, function (_, i) {
                const out = canvasOf(48, 48), o = out.getContext('2d');
                o.translate(24, 24); o.rotate(i / 32 * Math.PI * 2); o.scale(k, k); o.imageSmoothingQuality = 'high'; o.drawImage(c, -W / 2, -H / 2);
                return out;
            });
        });
    }

    RTG.karts = {
        turned, coach, helmet,
        top: classId => memo('top' + classId, () => build(classId)),
        topParts, marks,
        thing: name => THINGS[name] ? memo(name, THINGS[name]) : null,
        designs: DESIGNS
    };
})(typeof window !== 'undefined' ? window : globalThis);
