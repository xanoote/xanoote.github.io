/*
 * RUST TO GLORY - racehud.js
 * The instruments of the WebGL race view, in full screen resolution: scratched steel, brass dials and stencilled paint,
 * like the walls and workbenches of the garages. render.js (hud) decides what there is to say and calls this to paint it.
 *
 * RTG.raceHud.view(ctx, view, facts)      everything on top of one view; ctx is scaled and moved to the view's corner
 * RTG.raceHud.divider(ctx, views, W, H)   bar between two views
 * RTG.raceHud.loading(ctx, W, H, name, done, seen, back)   sign that covers the race while it is being built
 * RTG.raceHud.thing(type)                 painted picture of a pickup or weapon seen from above: cash, oil, spikes, mine,
 *                                         rocket, homing. Nose to the right. img.hd = picture pixels per world pixel
 * All sizes are layout pixels (the screen is 256 high).
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const TAU = Math.PI * 2;
    const FACE = 'Impact, Haettenschweiler, "Franklin Gothic Heavy", "Arial Narrow", "Roboto Condensed", sans-serif';
    const PAINT = '#e6dcc6';    // worn off-white
    const DIM = '#9a9184';
    const AMBER = '#ffb43c';
    const RED = '#ff4a2e';
    const GREEN = '#8fe04c';
    const COLD = '#8fd4ee';
    const ORDINALS = ['', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH'];

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function seeded(seed) {
        let s = seed >>> 0;
        return function () {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = s;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Pictures that are painted once per size and screen resolution
    const store = new Map();
    let fine = 4;               // canvas pixels per layout pixel

    function picture(key, w, h, paint) {
        const name = key + '|' + w + 'x' + h + '@' + fine.toFixed(2);
        let canvas = store.get(name);
        if (!canvas) {
            if (store.size > 120) {
                store.clear();
            }
            canvas = document.createElement('canvas');
            canvas.width = Math.ceil(w * fine);
            canvas.height = Math.ceil(h * fine);
            const g = canvas.getContext('2d');
            g.scale(fine, fine);
            paint(g, w, h);
            store.set(name, canvas);
        }
        return canvas;
    }

    function put(ctx, canvas, x, y, w, h) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(canvas, x, y, w, h);
    }

    // The menus have letters of their own, RTG.screens.letters = { picture(str, options), width(str, options), heights, edge }.
    // The instruments use the same ones; without them a font of the computer does.
    const CAPITAL = 0.79;       // height of a capital, as a share of the font size
    const advances = new Map();

    // Small numbers are read at a glance while driving, so they keep the plain face: a stencilled 6 looks like an 8.
    function sheet(size, str) {
        const letters = root.RTG.screens && root.RTG.screens.letters;
        if (!letters || (size < 20 && /^[\d:.\-\/ ]+$/.test(str))) {
            return null;
        }
        const font = size < 9 ? 'plate' : 'big';
        return { letters: letters, font: font, scale: size * CAPITAL / letters.heights[font] };
    }

    // Numbers change all the time: they are put together from single digits, which are painted only once.
    function piecesOf(str) {
        return /^[\d:.\-\/ ]+$/.test(str) ? str.split('') : [str];
    }

    function advance(from, piece) {
        const key = from.font + piece;
        if (!advances.has(key)) {
            // The menus round widths up; ten in a row keep the rounding small
            advances.set(key, piece.length > 1 ? from.letters.width(piece, { font: from.font }) : from.letters.width(piece === ' ' ? '- - - - - - - - - - -' : piece.repeat(10), { font: from.font }) / (piece === ' ' ? 21 : 10));
            if (advances.size > 600) {
                advances.clear();
                return advance(from, piece);
            }
        }
        return advances.get(key) * from.scale;
    }

    // flat: no shadow, for dark letters on a light plate
    function write(ctx, str, x, y, size, color, align, spread, flat) {
        const from = sheet(size, str);
        if (from) {
            str = String(str);
            const pieces = piecesOf(str);
            const total = width(ctx, str, size);
            let left = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
            ctx.imageSmoothingEnabled = true;
            for (const piece of pieces) {
                if (piece.trim()) {
                    const image = from.letters.picture(piece, { font: from.font, scale: from.scale, color: color, shadow: !flat });
                    const k = from.scale / image.hd;
                    ctx.drawImage(image, left - from.letters.edge * from.scale, y - (CAPITAL * size) - from.letters.edge * from.scale, image.width * k, image.height * k);
                }
                left += advance(from, piece);
            }
            return total;
        }
        ctx.font = size + 'px ' + FACE;
        ctx.textAlign = align || 'left';
        ctx.textBaseline = 'alphabetic';
        if (ctx.letterSpacing !== undefined) {
            ctx.letterSpacing = (spread || 0) + 'px';
        }
        if (!flat) {
            ctx.fillStyle = 'rgba(0,0,0,0.75)';
            ctx.fillText(str, x + size * 0.05, y + size * 0.07);
        }
        ctx.fillStyle = color;
        ctx.fillText(str, x, y);
        return ctx.measureText(str).width;
    }

    function width(ctx, str, size, spread) {
        const from = sheet(size, str);
        if (from) {
            return piecesOf(String(str)).reduce(function (sum, piece) { return sum + advance(from, piece); }, 0);
        }
        ctx.font = size + 'px ' + FACE;
        if (ctx.letterSpacing !== undefined) {
            ctx.letterSpacing = (spread || 0) + 'px';
        }
        return ctx.measureText(str).width;
    }

    // ------------------------------------------------------------------ steel

    function corners(g, x, y, w, h, cut) {
        g.beginPath();
        g.moveTo(x + cut, y);
        g.lineTo(x + w - cut, y);
        g.lineTo(x + w, y + cut);
        g.lineTo(x + w, y + h - cut);
        g.lineTo(x + w - cut, y + h);
        g.lineTo(x + cut, y + h);
        g.lineTo(x, y + h - cut);
        g.lineTo(x, y + cut);
        g.closePath();
    }

    // A piece of dark sheet steel: brushed, scratched, rust in the corners, a rivet at each end. 3 px of room for the shadow.
    // Colours of the painted plates: alarm = dark red, warn = road sign yellow, fine = signal red
    const TONES = { alarm: ['#5a2018', '#34120e', '#1c0a08'], warn: ['#f2b632', '#dc9a20', '#b07214'], fine: ['#c8321c', '#9c2212', '#5a120a'] };

    function plate(ctx, x, y, w, h, tone) {
        const canvas = picture('plate' + (tone || ''), w + 6, h + 6, function (g) {
            const rnd = seeded(w * 131 + h * 17);
            for (let k = 3; k > 0; k--) {
                g.fillStyle = 'rgba(0,0,0,0.16)';
                corners(g, 3 - k * 0.6 + 0.7, 3 - k * 0.6 + 1, w + k * 1.2, h + k * 1.2, 3);
                g.fill();
            }
            corners(g, 3, 3, w, h, 2.4);
            const steel = g.createLinearGradient(3, 3, 3 + w * 0.3, 3 + h);
            const face = TONES[tone] || ['#3b3835', '#24221f', '#131210'];
            steel.addColorStop(0, face[0]);
            steel.addColorStop(0.35, face[1]);
            steel.addColorStop(1, face[2]);
            g.fillStyle = steel;
            g.fill();
            g.save();
            g.clip();
            for (let k = 0; k < w * h * 0.35; k++) { // brushed grain
                g.fillStyle = rnd() < 0.5 ? 'rgba(255,240,215,0.035)' : 'rgba(0,0,0,0.10)';
                g.fillRect(3 + rnd() * w - 4, 3 + rnd() * h, 2 + rnd() * 9, 0.22);
            }
            for (let k = 0; k < 10 + w * 0.3; k++) { // rust creeps in from the rim
                const side = Math.floor(rnd() * 4);
                const rx = side < 2 ? 3 + rnd() * w : side === 2 ? 3 : 3 + w;
                const ry = side < 2 ? (side ? 3 : 3 + h) : 3 + rnd() * h;
                for (let q = 0; q < 14; q++) {
                    const d = rnd() * rnd() * 4.5;
                    const a = rnd() * TAU;
                    g.fillStyle = ['rgba(128,62,26,0.38)', 'rgba(82,38,20,0.42)', 'rgba(168,92,40,0.24)'][q % 3];
                    g.beginPath();
                    g.arc(rx + Math.cos(a) * d, ry + Math.sin(a) * d, 0.25 + rnd() * 0.75, 0, TAU);
                    g.fill();
                }
            }
            for (let k = 0; k < 3 + w / 16; k++) { // scratches down to bright metal
                const sx = 3 + rnd() * w;
                const sy = 3 + rnd() * h;
                g.strokeStyle = 'rgba(216,206,188,' + (0.1 + rnd() * 0.22) + ')';
                g.lineWidth = 0.16 + rnd() * 0.2;
                g.beginPath();
                g.moveTo(sx, sy);
                g.lineTo(sx + (rnd() - 0.3) * 13, sy + (rnd() - 0.5) * 5);
                g.stroke();
            }
            g.restore();
            corners(g, 3.3, 3.3, w - 0.6, h - 0.6, 2.2); // worn bright edge above, dark edge below
            const rim = g.createLinearGradient(0, 3, w * 0.2, 3 + h);
            rim.addColorStop(0, 'rgba(206,190,164,0.75)');
            rim.addColorStop(0.4, 'rgba(120,104,86,0.45)');
            rim.addColorStop(1, 'rgba(0,0,0,0.8)');
            g.strokeStyle = rim;
            g.lineWidth = 0.55;
            g.stroke();
            for (const r of [[5.6, 5.6], [w + 0.4, 5.6], [5.6, h + 0.4], [w + 0.4, h + 0.4]]) {
                rivet(g, r[0], r[1], 1);
            }
        });
        put(ctx, canvas, x - 3, y - 3, w + 6, h + 6);
    }

    function rivet(g, x, y, r) {
        g.fillStyle = 'rgba(0,0,0,0.7)';
        g.beginPath();
        g.arc(x + 0.25, y + 0.35, r * 1.15, 0, TAU);
        g.fill();
        const shine = g.createRadialGradient(x - r * 0.4, y - r * 0.5, 0, x, y, r);
        shine.addColorStop(0, '#d8c8ac');
        shine.addColorStop(0.45, '#7c6c58');
        shine.addColorStop(1, '#2a221c');
        g.fillStyle = shine;
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
    }

    function glowSpot(ctx, x, y, r, color, alpha) {
        const canvas = picture('glow' + color, 32, 32, function (g) {
            const light = g.createRadialGradient(16, 16, 0, 16, 16, 16);
            light.addColorStop(0, color);
            light.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = light;
            g.fillRect(0, 0, 32, 32);
        });
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha *= alpha;
        ctx.drawImage(canvas, x - r, y - r, r * 2, r * 2);
        ctx.restore();
    }

    // ------------------------------------------------------------------ dials

    const FROM = Math.PI * 0.75;    // needle at rest, lower left
    const SWEEP = Math.PI * 1.5;

    function dialFace(ctx, x, y, r, marks, redFrom, word) {
        const canvas = picture('dial' + marks + redFrom + word, r * 2 + 8, r * 2 + 8, function (g, w) {
            const c = w / 2;
            const rnd = seeded(r * 91 + marks);
            g.fillStyle = 'rgba(0,0,0,0.5)';
            g.beginPath();
            g.arc(c + 0.7, c + 1.1, r + 2.6, 0, TAU);
            g.fill();
            // Brass ring, turned on a lathe
            const ring = g.createLinearGradient(c - r, c - r, c + r, c + r);
            ['#f0cf8e', '#8a5e2c', '#4c2f16', '#a87838', '#3a2412', '#7c5426'].forEach(function (color, i) { ring.addColorStop(i / 5, color); });
            g.fillStyle = ring;
            g.beginPath();
            g.arc(c, c, r + 2.4, 0, TAU);
            g.fill();
            for (let k = 0; k < 60; k++) { // tarnish
                const a = rnd() * TAU;
                g.fillStyle = rnd() < 0.6 ? 'rgba(30,16,8,0.4)' : 'rgba(80,120,90,0.25)';
                g.beginPath();
                g.arc(c + Math.cos(a) * (r + 1.2), c + Math.sin(a) * (r + 1.2), 0.2 + rnd() * 0.8, 0, TAU);
                g.fill();
            }
            g.fillStyle = '#050405';
            g.beginPath();
            g.arc(c, c, r + 0.5, 0, TAU);
            g.fill();
            const face = g.createRadialGradient(c, c + r * 0.4, r * 0.1, c, c, r);
            face.addColorStop(0, '#33261a');
            face.addColorStop(0.6, '#17120f');
            face.addColorStop(1, '#070607');
            g.fillStyle = face;
            g.beginPath();
            g.arc(c, c, r - 0.3, 0, TAU);
            g.fill();
            g.lineWidth = r * 0.11;
            g.strokeStyle = '#a3241a';
            g.beginPath();
            g.arc(c, c, r * 0.87, FROM + SWEEP * redFrom, FROM + SWEEP);
            g.stroke();
            for (let k = 0; k <= marks * 2; k++) {
                const a = FROM + SWEEP * k / marks / 2;
                const long = k % 2 ? 0.1 : 0.2;
                g.strokeStyle = k / marks / 2 >= redFrom ? '#ffd9c0' : PAINT;
                g.lineWidth = k % 2 ? 0.3 : 0.6;
                g.beginPath();
                g.moveTo(c + Math.cos(a) * r * 0.93, c + Math.sin(a) * r * 0.93);
                g.lineTo(c + Math.cos(a) * r * (0.93 - long), c + Math.sin(a) * r * (0.93 - long));
                g.stroke();
            }
            if (word) {
                write(g, word, c, c - r * 0.3, r * 0.27, DIM, 'center', 0.3);
            }
        });
        const w = r * 2 + 8;
        put(ctx, canvas, x - w / 2, y - w / 2, w, w);
    }

    function needle(ctx, x, y, r, value, color) {
        const a = FROM + SWEEP * clamp(value, 0, 1.02);
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        for (const pass of [['rgba(0,0,0,0.6)', 0.5, 0.8], [color, 0, 0]]) {
            ctx.fillStyle = pass[0];
            ctx.beginPath();
            ctx.moveTo(x + pass[1] + cos * r * 0.84, y + pass[2] + sin * r * 0.84);
            ctx.lineTo(x + pass[1] - sin * r * 0.065 - cos * r * 0.2, y + pass[2] + cos * r * 0.065 - sin * r * 0.2);
            ctx.lineTo(x + pass[1] + sin * r * 0.065 - cos * r * 0.2, y + pass[2] - cos * r * 0.065 - sin * r * 0.2);
            ctx.fill();
        }
        const hub = picture('hub', 8, 8, function (g) { rivet(g, 4, 4, 3.2); });
        ctx.drawImage(hub, x - r * 0.2, y - r * 0.2, r * 0.4, r * 0.4);
    }

    // Curved shine of the glass
    function glass(ctx, x, y, r) {
        const canvas = picture('glass', r * 2, r * 2, function (g) {
            g.beginPath();
            g.arc(r, r, r * 0.95, Math.PI * 1.02, Math.PI * 1.72);
            g.quadraticCurveTo(r * 0.9, r * 0.45, r * 0.05, r * 0.94);
            const shine = g.createLinearGradient(0, 0, r, r);
            shine.addColorStop(0, 'rgba(210,225,240,0.20)');
            shine.addColorStop(1, 'rgba(210,225,240,0.02)');
            g.fillStyle = shine;
            g.fill();
        });
        put(ctx, canvas, x - r, y - r, r * 2, r * 2);
    }

    // ------------------------------------------------------------------ pickups and weapons, seen from above

    function rough(g, x, y, r, n, rnd, wild) {
        g.beginPath();
        for (let k = 0; k <= n; k++) {
            const a = k / n * TAU;
            const d = r * (1 - wild + rnd() * wild * 2);
            const px = x + Math.cos(a) * d;
            const py = y + Math.sin(a) * d;
            if (k) {
                g.quadraticCurveTo(x + Math.cos(a - Math.PI / n) * d * 1.08, y + Math.sin(a - Math.PI / n) * d * 1.08, px, py);
            } else {
                g.moveTo(px, py);
            }
        }
        g.closePath();
    }

    function rocketBody(g, body, tip) {
        for (const f of [-1, 1]) { // fins
            g.fillStyle = '#2b2826';
            g.beginPath();
            g.moveTo(-6.6, f * 1.2);
            g.lineTo(-8.6, f * 4.4);
            g.lineTo(-5.6, f * 4.2);
            g.lineTo(-2.6, f * 1.4);
            g.fill();
        }
        const round = g.createLinearGradient(0, -2.2, 0, 2.2);
        round.addColorStop(0, '#1a1614');
        round.addColorStop(0.3, body);
        round.addColorStop(0.45, '#e8dcc4');
        round.addColorStop(0.6, body);
        round.addColorStop(1, '#0d0b0a');
        g.fillStyle = round;
        g.fillRect(-7.4, -2, 11, 4);
        g.fillStyle = tip;
        g.beginPath();
        g.moveTo(3.4, -2);
        g.quadraticCurveTo(7.4, -1.6, 8.6, 0);
        g.quadraticCurveTo(7.4, 1.6, 3.4, 2);
        g.fill();
        g.fillStyle = 'rgba(0,0,0,0.6)';
        for (const x of [-5, -1.4, 3.2]) {
            g.fillRect(x, -2, 0.35, 4);
        }
        g.fillStyle = '#ffd070';
        g.fillRect(-8.6, -1.1, 1.4, 2.2);
    }

    const THINGS = {
        cash: [13, 10, function (g, rnd) { // roll of greasy banknotes with a rubber band, and two worn coins
            for (const c of [[-4.2, 3, 1.5], [4.6, -3, 1.3]]) {
                const brass = g.createRadialGradient(c[0] - 0.5, c[1] - 0.5, 0.1, c[0], c[1], c[2]);
                brass.addColorStop(0, '#e8c070');
                brass.addColorStop(1, '#5a3a14');
                g.fillStyle = '#1c1208';
                g.beginPath();
                g.arc(c[0], c[1], c[2] + 0.25, 0, TAU);
                g.fill();
                g.fillStyle = brass;
                g.beginPath();
                g.arc(c[0], c[1], c[2], 0, TAU);
                g.fill();
            }
            g.rotate(-0.35);
            g.fillStyle = '#14120c';
            g.fillRect(-5.1, -2.5, 10.2, 5);
            const roll = g.createLinearGradient(0, -2.3, 0, 2.3);
            ['#6f7a5a', '#c9cda8', '#a3ab82', '#626c4c', '#2c3222'].forEach(function (c, i) { roll.addColorStop(i / 4, c); });
            g.fillStyle = roll;
            g.fillRect(-4.8, -2.2, 9.6, 4.4);
            for (let k = 0; k < 9; k++) { // edges of the notes
                g.fillStyle = k & 1 ? 'rgba(40,46,30,0.55)' : 'rgba(226,226,196,0.4)';
                g.fillRect(-4.8, -2.1 + k * 0.48, 9.6, 0.14);
            }
            for (let k = 0; k < 34; k++) {
                g.fillStyle = 'rgba(56,40,22,0.4)';
                g.fillRect(rnd() * 9 - 4.8, rnd() * 4 - 2.2, 0.2 + rnd() * 0.9, 0.2 + rnd() * 0.3);
            }
            g.fillStyle = '#7c1c12';
            g.fillRect(-0.9, -2.45, 1.5, 4.9);
            g.fillStyle = '#d8583a';
            g.fillRect(-0.9, -1.5, 1.5, 0.8);
            g.fillStyle = '#e4e2c6';
            g.beginPath();
            g.ellipse(4.8, 0, 0.7, 2.2, 0, 0, TAU);
            g.fill();
            g.strokeStyle = '#4a5238';
            g.lineWidth = 0.22;
            for (const r of [1.6, 1, 0.45]) {
                g.beginPath();
                g.ellipse(4.8, 0, r * 0.32, r, 0, 0, TAU);
                g.stroke();
            }
        }],
        oil: [32, 30, function (g, rnd) {
            for (const layer of [[13.4, '#17120f'], [12, '#080709'], [8, '#0e0c12']]) {
                g.fillStyle = layer[1];
                rough(g, 0, 0, layer[0], 11, rnd, 0.13);
                g.fill();
            }
            for (let k = 0; k < 16; k++) { // splashes
                const a = rnd() * TAU;
                g.fillStyle = '#0b090b';
                g.beginPath();
                g.arc(Math.cos(a) * (12 + rnd() * 2.6), Math.sin(a) * (11 + rnd() * 2.6), 0.4 + rnd() * 1.1, 0, TAU);
                g.fill();
            }
            ['rgba(190,60,170,0.34)', 'rgba(60,120,210,0.34)', 'rgba(70,190,130,0.28)', 'rgba(220,170,60,0.26)'].forEach(function (color, k) { // film of diesel
                g.strokeStyle = color;
                g.lineWidth = 0.8;
                rough(g, -2.5, -2, 3 + k * 1.1, 8, rnd, 0.16);
                g.stroke();
            });
        }],
        spikes: [30, 13, function (g, rnd) {
            g.fillStyle = '#1b1715'; // belt of old conveyor rubber
            g.fillRect(-14, -5, 28, 10);
            for (let k = 0; k < 60; k++) {
                g.fillStyle = rnd() < 0.5 ? 'rgba(110,58,28,0.5)' : 'rgba(70,64,60,0.5)';
                g.fillRect(-14 + rnd() * 28, -5 + rnd() * 10, 0.3 + rnd(), 0.3 + rnd() * 0.5);
            }
            g.fillStyle = '#b8902c';
            for (let x = -14; x < 14; x += 4) {
                for (const y of [-5, 4.1]) {
                    g.fillRect(x, y, 2, 0.9);
                }
            }
            for (let r = 0; r < 3; r++) {
                for (let c = 0; c < 8; c++) {
                    const x = -12 + c * 3.4 + (r & 1) * 1.7;
                    const y = -2.9 + r * 2.9;
                    g.fillStyle = 'rgba(0,0,0,0.7)';
                    g.beginPath();
                    g.moveTo(x - 1.1, y + 1);
                    g.lineTo(x + 2.4, y + 1.8);
                    g.lineTo(x + 1.1, y - 0.2);
                    g.fill();
                    g.fillStyle = '#6c6660';
                    g.beginPath();
                    g.moveTo(x - 1.2, y + 0.9);
                    g.lineTo(x, y - 1.5);
                    g.lineTo(x + 1.2, y + 0.9);
                    g.fill();
                    g.fillStyle = '#f2ece0';
                    g.beginPath();
                    g.moveTo(x - 1.2, y + 0.9);
                    g.lineTo(x, y - 1.5);
                    g.lineTo(x - 0.1, y + 0.7);
                    g.fill();
                }
            }
        }],
        mine: [15, 15, function (g, rnd) {
            for (let k = 0; k < 8; k++) {
                const a = k / 8 * TAU + 0.2;
                g.strokeStyle = '#49403a';
                g.lineWidth = 1.3;
                g.beginPath();
                g.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
                g.lineTo(Math.cos(a) * 7, Math.sin(a) * 7);
                g.stroke();
            }
            const shell = g.createRadialGradient(-1.8, -2, 0.5, 0, 0, 5.8);
            shell.addColorStop(0, '#8c8274');
            shell.addColorStop(0.5, '#463e37');
            shell.addColorStop(1, '#14110f');
            g.fillStyle = shell;
            g.beginPath();
            g.arc(0, 0, 5.4, 0, TAU);
            g.fill();
            for (let k = 0; k < 40; k++) {
                g.fillStyle = 'rgba(136,66,28,0.45)';
                g.fillRect(rnd() * 8 - 4, rnd() * 8 - 4, 0.3 + rnd() * 0.9, 0.3 + rnd() * 0.6);
            }
            g.strokeStyle = '#c9a02e';
            g.lineWidth = 0.9;
            g.setLineDash([2, 1.6]);
            g.beginPath();
            g.arc(0, 0, 4, 0, TAU);
            g.stroke();
            g.setLineDash([]);
            const lamp = g.createRadialGradient(-0.3, -0.3, 0, 0, 0, 1.8);
            lamp.addColorStop(0, '#ffd8c0');
            lamp.addColorStop(0.4, '#ff3b1e');
            lamp.addColorStop(1, '#5a0c04');
            g.fillStyle = lamp;
            g.beginPath();
            g.arc(0, 0, 1.7, 0, TAU);
            g.fill();
        }],
        rocket: [19, 11, function (g) { rocketBody(g, '#a03a20', '#d8b04a'); }],
        arrowRight: [62, 44, function (g, rnd) { sprayArrow(g, rnd, 1); }],
        arrowLeft: [62, 44, function (g, rnd) { sprayArrow(g, rnd, -1); }],
        homing: [19, 11, function (g) {
            rocketBody(g, '#46525c', '#b8261c');
            g.fillStyle = '#ff5a3a';
            g.beginPath();
            g.arc(5.6, 0, 0.9, 0, TAU);
            g.fill();
        }]
    };

    const things = new Map();
    // Arrow sprayed on the road before a bend, driving to the right in the picture. side 1 = bends to the right hand.
    function sprayArrow(g, rnd, side) {
        g.scale(1, side);
        g.lineJoin = 'round';
        g.strokeStyle = g.fillStyle = '#c9a53c';
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(-29, -13);
        g.lineTo(-2, -13);
        g.quadraticCurveTo(13, -13, 13, 1);
        g.stroke();
        g.beginPath();
        g.moveTo(-1, 0);
        g.lineTo(27, 0);
        g.lineTo(13, 19);
        g.closePath();
        g.fill();
        // Drops beside the stencil
        for (let i = 0; i < 60; i++) {
            g.beginPath();
            g.arc(-28 + rnd() * 54, -20 + rnd() * 38, 0.2 + rnd() * 0.45, 0, TAU);
            g.fill();
        }
        // Worn off by tyres and stones: the road and its tracks show through
        g.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 3300; i++) {
            const y = -21 + rnd() * 42;
            // Two wheel tracks take more than the rest
            const track = Math.min(Math.abs(y + 13), Math.abs(y - 4)) < 3.2;
            const r = 0.08 + rnd() * rnd() * (track ? 0.42 : 0.26);
            g.beginPath();
            g.ellipse(-31 + rnd() * 62, y, r * (1 + rnd() * 2.5), r, rnd() * 0.3 - 0.15, 0, TAU);
            g.fill();
        }
        for (let i = 0; i < 26; i++) {      // long scratches from spinning tyres
            g.fillRect(-31 + rnd() * 50, -21 + rnd() * 42, 4 + rnd() * 14, 0.1 + rnd() * 0.3);
        }
        // Dirt ground into the paint that is left
        g.globalCompositeOperation = 'source-atop';
        for (let i = 0; i < 90; i++) {
            const x = -31 + rnd() * 62;
            const y = -21 + rnd() * 42;
            const r = 2 + rnd() * 7;
            const dirt = g.createRadialGradient(x, y, 0, x, y, r);
            dirt.addColorStop(0, 'rgba(52,38,24,0.34)');
            dirt.addColorStop(1, 'rgba(52,38,24,0)');
            g.fillStyle = dirt;
            g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        g.globalCompositeOperation = 'source-over';
    }

    function thing(type) {
        const recipe = THINGS[type];
        if (!recipe) {
            return null;
        }
        let canvas = things.get(type);
        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.hd = 10;
            canvas.width = recipe[0] * canvas.hd;
            canvas.height = recipe[1] * canvas.hd;
            const g = canvas.getContext('2d');
            g.scale(canvas.hd, canvas.hd);
            g.translate(recipe[0] / 2, recipe[1] / 2);
            recipe[2](g, seeded(type.length * 77 + 5));
            things.set(type, canvas);
        }
        return canvas;
    }

    // ------------------------------------------------------------------ parts of the view

    const memory = [{}, {}];    // per view: how far each panel has stepped aside

    // Panels go nearly transparent while the player's own car is under them.
    function shy(ctx, f, name, x, y, w, h) {
        const mine = memory[f.slot];
        const at = f.place;
        const cx = (f.car.x - at.x) * at.scale;
        const cy = (f.car.y - at.y) * at.scale;
        const under = cx > x - 20 && cx < x + w + 20 && cy > y - 18 && cy < y + h + 18;
        const now = mine[name] === undefined ? 0 : mine[name];
        mine[name] = clamp(now + (under ? 1 : -1) * f.dt * 6, 0, 1);
        ctx.globalAlpha = 1 - mine[name] * 0.82;
    }

    function blinkOf(f) {
        return f.calm || Math.floor(f.time * 4) % 2 === 0;
    }

    function clockText(seconds, digits) {
        if (!(seconds >= 0) || !isFinite(seconds)) {
            return '-:--.--';
        }
        const m = Math.floor(seconds / 60);
        const s = (seconds - m * 60).toFixed(digits);
        return m + ':' + (s.indexOf('.') < 2 ? '0' : '') + s;
    }

    function colorOf(car) {
        const own = RTG.COLORS && RTG.COLORS[car.entry.colorId];
        return own && own.light || PAINT;
    }

    // With touch pads on the screen the place stands at the top in the middle, beside the bend sign: the corner has buttons.
    function drawPlace(ctx, view, f) {
        const left = RTG.raceHud.pads ? view.w / 2 - 78 : 5;
        shy(ctx, f, 'place', left, 5, 46, 31);
        ctx.save();
        ctx.translate(left - 5, 0);
        placePlate(ctx, f);
        ctx.restore();
    }

    function placePlate(ctx, f) {
        plate(ctx, 5, 5, 46, 31);
        const n = clamp(f.look.shownPosition, 1, 8);
        const moved = f.look.changeFor > 0;
        const color = moved && blinkOf(f) ? (f.look.change > 0 ? GREEN : RED) : n === 1 ? AMBER : PAINT;
        const w = write(ctx, String(n), 11, 32, 29, color);
        write(ctx, ORDINALS[n], 13 + w, 18.5, 10, color);
        if (moved) {
            const up = f.look.change > 0;
            const x = 14 + w;
            ctx.fillStyle = up ? GREEN : RED;
            ctx.beginPath();
            ctx.moveTo(x, up ? 30 : 23);
            ctx.lineTo(x + 8, up ? 30 : 23);
            ctx.lineTo(x + 4, up ? 22 : 31);
            ctx.fill();
        } else {
            write(ctx, '/ ' + f.race.cars.length, 13 + w, 31.5, 10, DIM);
        }
        const car = f.car;
        if (car.entry.human && f.race.cars.filter(function (c) { return c.entry.human; }).length > 1) { // whose view this is
            plate(ctx, 5, 37, 25, 15);
            write(ctx, 'P' + car.entry.human, 17.5, 48.6, 11, colorOf(car), 'center', 0.3);
        }
    }

    function drawLap(ctx, view, f) {
        const race = f.race;
        const car = f.car;
        const laps = race.laps || f.track.laps;
        const lap = clamp((car.lap || 0) + 1, 1, laps);
        const joker = !!f.track.joker;
        const w = 58;
        const h = joker ? 37 : 29;
        const x = view.w - w - 5;
        shy(ctx, f, 'lap', x, 5, w, h);
        plate(ctx, x, 5, w, h);
        const right = x + w - 6;
        write(ctx, 'LAP', x + 6, 15, 7.5, DIM, 'left', 0.4);
        write(ctx, lap + ' / ' + laps, right, 15.5, 9.5, lap === laps ? AMBER : PAINT, 'right');
        const clock = car.out ? car.outTime : car.finished ? car.finishTime : race.time;
        write(ctx, 'TIME', x + 6, 23.2, 6, DIM, 'left', 0.3);
        write(ctx, clockText(clock || 0, car.finished ? 2 : 1), right, 23.4, 8.2, PAINT, 'right');
        if (f.penalty) { // seconds for cut corners, as a red tag on the edge of the plate
            const wide = Math.max(15, Math.ceil(width(ctx, f.penalty, 8.2)) + 7);
            plate(ctx, x - wide + 1, 14.6, wide, 11.4, 'fine');
            write(ctx, f.penalty, x + 1 - wide / 2, 23.3, 8.2, '#fff4e0', 'center');
        }
        write(ctx, 'BEST', x + 6, 30.4, 6, DIM, 'left', 0.3);
        write(ctx, clockText(car.bestLap > 0 ? car.bestLap : -1, 2), right, 30.6, 7, COLD, 'right');
        if (joker) {
            const late = !car.jokerDone && lap === laps && !car.finished;
            const color = car.jokerDone ? GREEN : car.jokerLate || late && !blinkOf(f) ? RED : '#e88a34';
            write(ctx, 'JOKER', x + 6, 38.4, 6, color, 'left', 0.3);
            write(ctx, car.jokerDone ? 'DONE' : car.jokerLate ? '+' + RTG.JOKER_PENALTY + ' S' : late ? 'NOW!' : 'TO DO', right, 38.4, 6.4, color, 'right');
        }
        ctx.globalAlpha = 1;
        const chased = race.phase === 'racing' && race.timeLeft > 0 && !car.finished;
        if (chased) {
            const hurry = race.timeLeft <= 10;
            const y = 5 + h + 3;
            plate(ctx, x, y, w, 27, hurry ? 'alarm' : '');
            write(ctx, 'TIME LEFT', x + w / 2, y + 9.4, 6.4, hurry ? PAINT : '#e88a34', 'center', 0.3);
            write(ctx, String(Math.ceil(race.timeLeft)), x + w / 2, y + 24, 14, hurry && blinkOf(f) ? RED : AMBER, 'center');
        }
        if (f.cut) {
            drawCut(ctx, view, f, 5 + h + (chased ? 33 : 4));
        }
        return chased;
    }

    // A cut corner: a small plate under the times, at the edge, so the road ahead stays free.
    function cutWidth(ctx, cut) {
        return Math.ceil(Math.max(width(ctx, cut.text, 13, 0.3), cut.sub ? width(ctx, cut.sub, 7, 0.2) : 0)) + 18;
    }

    function drawCut(ctx, view, f, y) {
        const cut = f.cut;
        const w = cutWidth(ctx, cut);
        const h = cut.sub ? 29 : 21;
        const x = view.w - 5 - w + (f.calm ? 0 : cut.away * (w + 12));
        shy(ctx, f, 'cut', x, y, w, h);
        plate(ctx, x, y, w, h, cut.bad ? 'fine' : 'warn');
        write(ctx, cut.text, x + w / 2, y + 15.2, 13, cut.bad ? '#fff4e0' : '#140b06', 'center', 0.3, !cut.bad);
        if (cut.sub) {
            write(ctx, cut.sub, x + w / 2, y + 24.6, 7, '#140b06', 'center', 0.2, !cut.bad);
        }
        ctx.globalAlpha = 1;
    }

    function drawDash(ctx, view, f) {
        const car = f.car;
        const k = view.w < 240 ? 0.74 : 0.82;
        const y = -23.5;
        shy(ctx, f, 'dash', 4, view.h - 40, 80 * k, 36);
        ctx.save();
        ctx.translate(1, view.h - 1);
        ctx.scale(k, k);
        const kmh = Math.round(Math.abs(car.speed || 0) * 0.62);
        const top = ((car.stats && car.stats.top) || 200) * 0.62 * 1.25;
        const damage = clamp(car.damage || 0, 0, 1);
        const revs = clamp(car.rpm || 0, 0, 1);
        // Damage behind, speed in front
        const alarm = damage >= 0.8 || car.flat > 0;
        if (!RTG.isKart(car.entry.classId)) { // karts have no damage to show
            dialFace(ctx, 65, y + 8, 12.5, 4, 0.7, '');
            if (alarm && blinkOf(f)) {
                glowSpot(ctx, 65, y + 8, 16, 'rgba(255,60,30,0.55)', 1);
            }
            needle(ctx, 65, y + 8, 12.5, damage, '#e8dcc4');
            write(ctx, car.out ? 'DEAD' : car.flat > 0 ? 'FLAT' : 'DMG', 65, y + 17.4, 5, alarm ? (blinkOf(f) ? RED : PAINT) : DIM, 'center', 0.2);
            glass(ctx, 65, y + 8, 12.5);
        }

        dialFace(ctx, 27, y, 20, 8, 0.85, '');
        glowSpot(ctx, 27, y + 5, 17, 'rgba(255,150,50,0.30)', 0.8);
        // Revs glow along the rim
        ctx.lineWidth = 1.7;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.beginPath();
        ctx.arc(27, y, 12.2, FROM, FROM + SWEEP);
        ctx.stroke();
        ctx.strokeStyle = revs > 0.82 ? RED : revs > 0.6 ? AMBER : '#c98a3a';
        ctx.beginPath();
        ctx.arc(27, y, 12.2, FROM, FROM + SWEEP * revs);
        ctx.stroke();
        needle(ctx, 27, y, 20, kmh / top, RED);
        write(ctx, String(kmh), 27, y + 14.6, 10.5, AMBER, 'center');
        write(ctx, 'KM/H', 27, y + 18.6, 3.6, DIM, 'center', 0.2);
        glass(ctx, 27, y, 20);

        const bottles = Math.min(6, car.nitroLeft || 0);
        const burning = car.nitroTime > 0 ? 1 : 0;
        for (let i = 0; i < bottles + burning; i++) {
            const x = 51 + i * 6.4;
            const hot = i >= bottles;
            put(ctx, picture('bottle' + hot, 6, 14, function (g) {
                const round = g.createLinearGradient(0.6, 0, 5.4, 0);
                (hot ? ['#5a1c08', '#ff9a30', '#fff0c0', '#d84a14', '#3a1006'] : ['#0a1c34', '#2f7ac0', '#bfe6ff', '#1e5a98', '#081428']).forEach(function (c, k) { round.addColorStop(k / 4, c); });
                g.fillStyle = '#0a0808';
                g.fillRect(0.3, 3, 5.4, 10.6);
                g.fillStyle = round;
                g.fillRect(0.8, 3.4, 4.4, 9.8);
                g.fillStyle = '#b9ac98';
                g.fillRect(2, 0.8, 2, 2.6);
                g.fillRect(1.3, 0.6, 3.4, 0.8);
                g.fillStyle = 'rgba(230,220,200,0.85)';
                g.fillRect(0.8, 7, 4.4, 2.2);
            }), x, y - 22, 6, 14);
        }
        ctx.restore();
        ctx.globalAlpha = 1;
    }

    function drawWeapons(ctx, view, f) {
        const car = f.car;
        const rows = [car.front, car.rear].filter(Boolean);
        const empty = f.look.emptyFlash > 0;
        if (!rows.length) {
            return;
        }
        const h = 16;
        const left0 = view.w < 240 ? 64 : 71;
        const top = view.h - 5 - rows.length * (h + 2) + 2;
        shy(ctx, f, 'ammo', left0, top, 34, rows.length * (h + 2));
        rows.forEach(function (id, i) {
            const y = top + i * (h + 2);
            const left = (car.ammo && car.ammo[id]) || 0;
            plate(ctx, left0, y, 34, h, empty && !left ? 'alarm' : '');
            const image = thing(id);
            if (image) {
                glowSpot(ctx, left0 + 12, y + h / 2, 15, 'rgba(255,170,80,0.55)', left ? 0.8 : 0.3); // backlight, or black oil would not show
                const w = image.width / image.hd;
                const k = Math.min(17 / w, 11 / (image.height / image.hd));
                ctx.globalAlpha *= left ? 1 : 0.35;
                put(ctx, image, left0 + 12 - w * k / 2, y + h / 2 - image.height / image.hd * k / 2, w * k, image.height / image.hd * k);
                ctx.globalAlpha = left ? ctx.globalAlpha : 1;
            }
            write(ctx, String(Math.min(9, left)), left0 + 30, y + 12.2, 10.5, f.look.ammoFlash > 0 ? '#ffffff' : left > 1 ? PAINT : left ? '#e88a34' : RED, 'right');
        });
        ctx.globalAlpha = 1;
    }

    // The circuit as a chalk line on smoked glass. Built once per track and size.
    function mapOf(track, maxW, maxH) {
        const all = track.path.concat(track.joker ? track.joker.path : []);
        const c0 = Math.min.apply(null, all.map(function (p) { return p.c; }));
        const c1 = Math.max.apply(null, all.map(function (p) { return p.c; }));
        const r0 = Math.min.apply(null, all.map(function (p) { return p.r; }));
        const r1 = Math.max.apply(null, all.map(function (p) { return p.r; }));
        const step = Math.min((maxW - 12) / (c1 - c0 + 1), (maxH - 12) / (r1 - r0 + 1));
        const w = (c1 - c0 + 1) * step + 12;
        const h = (r1 - r0 + 1) * step + 12;
        const T = RTG.TILE || 96;
        const at = function (x, y) { return [6 + (x / T - c0) * step, 6 + (y / T - r0) * step]; };
        const line = function (g, points, closed) {
            g.beginPath();
            const n = points.length;
            const middle = function (p, q) { return at((p.c + q.c + 1) / 2 * T, (p.r + q.r + 1) / 2 * T); };
            for (let i = 0; i < (closed ? n + 1 : n - 1); i++) {
                const p = points[i % n];
                const q = points[(i + 1) % n];
                const m = middle(p, q);
                const c = at((p.c + 0.5) * T, (p.r + 0.5) * T);
                if (!i) {
                    g.moveTo(closed ? m[0] : c[0], closed ? m[1] : c[1]);
                    if (!closed) {
                        g.lineTo(m[0], m[1]);
                    }
                } else if (p.arc) { // a long bend of a race circuit
                    for (let k = 1; k <= 4; k++) { const b = RTG.track.arcPoint(p.arc, (p.part + k / 4) / p.arc.m, 0), e = at(b.x, b.y); g.lineTo(e[0], e[1]); }
                } else {
                    g.quadraticCurveTo(c[0], c[1], m[0], m[1]);
                }
            }
            if (!closed) {
                const e = points[n - 1];
                const c = at((e.c + 0.5) * T, (e.r + 0.5) * T);
                g.lineTo(c[0], c[1]);
            }
        };
        const canvas = picture('map' + track.index, w, h, function (g) {
            g.lineJoin = g.lineCap = 'round';
            const wide = clamp(step * 0.42, 1.6, 5);
            const layers = [['rgba(0,0,0,0.75)', wide + 2.2], ['rgba(236,222,196,0.95)', wide], ['rgba(70,62,54,0.95)', wide * 0.5]];
            if (track.joker) {
                const detour = [track.path[track.joker.from]].concat(track.joker.path, [track.path[track.joker.to]]);
                [['rgba(0,0,0,0.75)', wide + 2.2], ['#e07a28', wide * 0.8]].forEach(function (l) {
                    line(g, detour, false);
                    g.strokeStyle = l[0];
                    g.lineWidth = l[1];
                    g.stroke();
                });
            }
            layers.forEach(function (l) {
                line(g, track.path, true);
                g.strokeStyle = l[0];
                g.lineWidth = l[1];
                g.stroke();
            });
            if (track.arena) { // the yard of a derby track
                const p = at(track.arena.x, track.arena.y);
                [['rgba(236,222,196,0.95)', 0], ['rgba(70,62,54,0.95)', wide * 0.25]].forEach(function (l) {
                    g.fillStyle = l[0];
                    g.beginPath();
                    g.arc(p[0], p[1], track.arena.r / T * step - l[1], 0, TAU);
                    g.fill();
                });
            }
            if (track.train) { // the railway, with its sleepers
                const x = at(track.train.x, 0)[0];
                g.lineCap = 'butt';
                [['rgba(0,0,0,0.7)', 2.6, []], ['#b98a5a', 2.2, [0.6, 1.5]], ['#d8d4cc', 0.5, []]].forEach(function (l) {
                    g.strokeStyle = l[0];
                    g.lineWidth = l[1];
                    g.setLineDash(l[2]);
                    g.beginPath();
                    g.moveTo(x, 1);
                    g.lineTo(x, h - 1);
                    g.stroke();
                });
                g.setLineDash([]);
            }
            const s = track.path[track.start.index];
            const p = at((s.c + 0.5) * T, (s.r + 0.5) * T);
            g.save();
            g.translate(p[0], p[1]);
            g.rotate(track.start.angle);
            g.fillStyle = '#fff';
            g.fillRect(-0.7, -wide * 0.5 - 1.6, 1.4, wide + 3.2);
            g.restore();
        });
        return { canvas: canvas, w: w, h: h, at: at };
    }

    function drawMap(ctx, view, f) {
        const big = f.big;
        const map = big ? mapOf(f.track, view.w - 30, view.h - 90) : mapOf(f.track, view.w < 240 ? 62 : 82, view.w < 240 ? 52 : 62);
        const x = big ? (view.w - map.w) / 2 : view.w - map.w - 5;
        const y = big ? 44 + (view.h - 90 - map.h) / 2 : view.h - map.h - 5;
        if (!big) {
            shy(ctx, f, 'map', x, y, map.w, map.h);
        } else {
            ctx.globalAlpha = 0.85;
        }
        ctx.fillStyle = big ? 'rgba(8,8,12,0.35)' : 'rgba(8,8,12,0.5)';
        corners(ctx, x, y, map.w, map.h, 4);
        ctx.fill();
        put(ctx, map.canvas, x, y, map.w, map.h);
        const train = f.race.train;
        if (train && train.on) {
            const a = clamp(map.at(0, train.y - train.length)[1], 1, map.h - 1), b = clamp(map.at(0, train.y)[1], 1, map.h - 1), tx = x + map.at(train.x, 0)[0], fat = big ? 5 : 3.2;
            if (b > a) {
                ctx.fillStyle = '#140805';
                ctx.fillRect(tx - fat / 2 - 0.6, y + a - 0.6, fat + 1.2, b - a + 1.2);
                ctx.fillStyle = RED;
                ctx.fillRect(tx - fat / 2, y + a, fat, b - a);
            }
        }
        if (train && train.warn) { // the crossing blinks
            const c = f.track.train.crossings[0], p = map.at(c.x, c.y);
            ctx.strokeStyle = blinkOf(f) ? '#ff5a3c' : 'rgba(255,90,60,0.35)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(x + p[0], y + p[1], big ? 8 : 5, 0, TAU);
            ctx.stroke();
        }
        const order = f.race.cars.map(function (car, i) { return i; }).sort(function (a, b) { return rank(f, a) - rank(f, b); });
        for (const i of order) {
            const car = f.race.cars[i];
            const own = car === f.car;
            const p = map.at(car.x, car.y);
            const r = (own ? 2.7 : car.entry.human ? 2.3 : 1.6) * (big ? 1.5 : 1);
            const color = RTG.COLORS && RTG.COLORS[car.entry.colorId];
            ctx.fillStyle = own ? '#fff' : 'rgba(0,0,0,0.85)';
            ctx.beginPath();
            ctx.arc(x + p[0], y + p[1], r + 0.8, 0, TAU);
            ctx.fill();
            ctx.fillStyle = (color && (color.id === 8 ? color.light : color.main)) || '#fff';
            ctx.beginPath();
            ctx.arc(x + p[0], y + p[1], r, 0, TAU);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function rank(f, i) {
        const car = f.race.cars[i];
        return car === f.car ? 2 : car.entry.human ? 1 : 0;
    }

    // Crossed boards with two lamps while the warning runs and the next thing on this driver's way is the railway. True when shown.
    function drawTrain(ctx, view, f) {
        const train = f.race.train, car = f.car, n = f.track.path.length;
        if (!train || !train.warn || car.finished || f.race.phase !== 'racing' || !f.track.train.crossings.some(function (c) {
            const ahead = (c.node - (car.tile || 0) % n + n) % n;
            return ahead <= 7 && !(ahead === 0 && (car.x - c.x) * c.dx > -20);
        })) return false;
        const left = f.calm || Math.floor(train.clock / 0.4) % 2 === 0;
        const canvas = picture('trainsign' + left, 52, 34, function (g) {
            const rnd = seeded(77);
            g.translate(26, 17);
            for (const a of [0.6, -0.6]) {
                g.save();
                g.rotate(a);
                g.fillStyle = 'rgba(0,0,0,0.5)';
                g.fillRect(-15.4, -2.2, 32, 6.4);
                g.fillStyle = '#0d0b0a';
                g.fillRect(-16, -3.2, 32, 6.4);
                g.fillStyle = '#cfc6b4';
                g.fillRect(-15.3, -2.5, 30.6, 5);
                g.fillStyle = '#9a2c1c';
                g.fillRect(-15.3, -2.5, 7, 5);
                g.fillRect(8.3, -2.5, 7, 5);
                for (let k = 0; k < 30; k++) {
                    g.fillStyle = rnd() < 0.6 ? 'rgba(92,42,18,0.55)' : 'rgba(20,14,12,0.45)';
                    g.beginPath();
                    g.arc(rnd() * 30 - 15, rnd() * 5 - 2.5, rnd() * rnd() * 0.9 + 0.15, 0, TAU);
                    g.fill();
                }
                g.restore();
            }
            for (const s of [-1, 1]) {
                const lit = (s < 0) === left;
                g.fillStyle = '#0b0908';
                g.beginPath(); g.arc(s * 19, 1, 6.6, 0, TAU); g.fill();
                const glass = g.createRadialGradient(s * 19 - 1, 0, 0.5, s * 19, 1, 5.2);
                glass.addColorStop(0, lit ? '#ffd9c4' : '#4a1712');
                glass.addColorStop(0.45, lit ? '#ff3a1e' : '#341010');
                glass.addColorStop(1, lit ? '#a80f06' : '#1c0a0a');
                g.fillStyle = glass;
                g.beginPath(); g.arc(s * 19, 1, 5.2, 0, TAU); g.fill();
            }
        });
        const k = view.w < 240 || RTG.raceHud.pads ? 1 : 1.35; // smaller between the plates of a phone
        put(ctx, canvas, (view.w - 52 * k) / 2, 2, 52 * k, 34 * k);
        if (f.race.driftOnly) write(ctx, 'HOLD DRIFT TO WAIT', view.w / 2, 2 + 34 * k + 9, 8, PAINT, 'center');      // no brake yet: the drift button stops the car
        return true;
    }

    // Battered road sign with the shape of the bend
    // The turn-off to the joker road, shown on every lap until it has been taken.
    function drawJoker(ctx, view, f) {
        const j = f.track.joker, car = f.car, path = f.track.path, n = path.length;
        if (!j || car.jokerDone || car.finished || car.jokerNode >= 0 || f.race.phase !== 'racing' || f.race.time < 5) return false;
        const ahead = (j.from - (car.tile || 0) % n + n) % n;
        if (ahead > 3) return false;
        const at = path[j.from], from = path[(j.from + n - 1) % n], to = j.path[0];
        drawBend(ctx, view, { coming: { soon: true, bend: { inX: at.c - from.c, inY: at.r - from.r, outX: to.c - at.c, outY: to.r - at.r } } });
        const last = car.lap >= (f.race.laps || f.track.laps) - 1;
        const words = last ? 'JOKER ROAD: LAST CHANCE' : 'JOKER ROAD', y = view.w < 240 ? 34 : 47, w = Math.ceil(width(ctx, words, 9, 0.3)) + 16;
        plate(ctx, Math.round((view.w - w) / 2), y, w, 15, last ? 'alarm' : '');
        write(ctx, words, view.w / 2, y + 10.8, 9, last && !blinkOf(f) ? PAINT : AMBER, 'center', 0.3);
        return true;
    }

    function drawBend(ctx, view, f) {
        if (!f.coming) {
            return;
        }
        const b = f.coming.bend;
        const soon = f.coming.soon;
        const canvas = picture('bend' + [b.inX, b.inY, b.outX, b.outY, soon].join(), 34, 34, function (g) {
            const rnd = seeded(b.inX * 3 + b.outY * 7 + 11);
            g.translate(17, 17);
            g.save();
            g.rotate(TAU / 8);
            g.fillStyle = 'rgba(0,0,0,0.45)';
            g.fillRect(-10, -9.4, 21, 21);
            g.fillStyle = '#0d0b0a';
            g.fillRect(-10.6, -10.6, 21.2, 21.2);
            const paint = g.createLinearGradient(-10, -10, 8, 10);
            paint.addColorStop(0, soon ? '#ff8a34' : '#ffcc3e');
            paint.addColorStop(1, soon ? '#b8480e' : '#b07c12');
            g.fillStyle = paint;
            g.fillRect(-9.8, -9.8, 19.6, 19.6);
            g.strokeStyle = '#1a1410';
            g.lineWidth = 0.7;
            g.strokeRect(-8.6, -8.6, 17.2, 17.2);
            g.restore();
            g.strokeStyle = '#16110e';
            g.lineWidth = 3;
            g.lineCap = 'butt';
            g.beginPath();
            g.moveTo(-b.inX * 7.5, -b.inY * 7.5);
            g.quadraticCurveTo(0, 0, b.outX * 4.5, b.outY * 4.5);
            g.stroke();
            g.fillStyle = '#16110e';
            g.beginPath();
            g.moveTo(b.outX * 9, b.outY * 9);
            g.lineTo(b.outX * 3.8 - b.outY * 4.2, b.outY * 3.8 + b.outX * 4.2);
            g.lineTo(b.outX * 3.8 + b.outY * 4.2, b.outY * 3.8 - b.outX * 4.2);
            g.fill();
            for (let k = 0; k < 46; k++) { // stone chips and rust
                const x = rnd() * 24 - 12;
                const y = (rnd() * 2 - 1) * (12 - Math.abs(x));
                g.fillStyle = rnd() < 0.6 ? 'rgba(92,42,18,0.6)' : 'rgba(20,14,12,0.5)';
                g.beginPath();
                g.arc(x, y, rnd() * rnd() * 0.9 + 0.12, 0, TAU);
                g.fill();
            }
        });
        const size = view.w < 240 ? 34 : 48;
        put(ctx, canvas, (view.w - size) / 2, 1, size, size);
    }

    // News on a riveted plate; it slides in from the side.
    function news(ctx, view, y, text, sub, color, away, alarm, small, low) {
        // Low in the picture the touch pads take their part of the width.
        const free = low && RTG.raceHud.free;
        const max = free ? Math.min(view.w - 24, free[1] - free[0] - 8) : small ? view.w - 230 : view.w - 24;
        let size = small ? 15 : 19;
        while (width(ctx, text, size, 0.6) > max - 24 && size > 8) {
            size -= 1;
        }
        const w = Math.round(Math.min(max, Math.max(96, width(ctx, text, size, 0.6) + 30, sub ? width(ctx, sub, 7.6, 0.3) + 26 : 0)));
        const h = sub ? 34 : 26;
        const x = Math.round((free ? (free[0] + free[1] - w) / 2 : (view.w - w) / 2) + away * view.w);
        plate(ctx, x, y, w, h, alarm ? 'alarm' : '');
        write(ctx, text, x + w / 2, y + (sub ? 19.6 : 19.8), size, color, 'center', 0.6);
        if (sub) {
            write(ctx, sub, x + w / 2, y + 29.4, 7.6, PAINT, 'center', 0.3);
        }
    }

    const LAMPS = 0.8; // size of the start lamps

    // The first place along the edges of the view where the start lamps cover no car and no instrument.
    function freeSpot(view, f, y) {
        const w = 96 * LAMPS, h = 34 * LAMPS, r = 15 * f.place.scale, left = RTG.raceHud.pads ? view.w / 2 - 78 : 5;
        const taken = f.race.cars.map(function (car) {
            const p = seenAt(f, car.x, car.y), c = Math.abs(Math.cos(car.a)), s = Math.abs(Math.sin(car.a));
            return [p[0] - r * (c + s * 0.6) - 2, p[1] - r * (s + c * 0.6) - (car === f.car ? 24 : 2), p[0] + r * (c + s * 0.6) + 2, p[1] + r * (s + c * 0.6) + 2];
        }).concat([[left, 5, left + 46, 36], [view.w - 66, 5, view.w, 40]]);
        const mid = (view.w - w) / 2, low = view.h * 0.42;
        const places = [[mid, 4], [mid + 40, 4], [mid + 70, 4], [mid - 70, 4], [view.w - 70 - w, 4], [view.w - w - 5, 44], [56, 4], [5, 56], [view.w - w - 5, low], [5, low], [mid, view.h - 92]];
        let best = null, least = Infinity;
        for (const p of places) {
            let over = 0;
            for (const t of taken) over += Math.max(0, Math.min(p[0] + w, t[2]) - Math.max(p[0], t[0])) * Math.max(0, Math.min(p[1] + h, t[3]) - Math.max(p[1], t[1]));
            if (over < least) { least = over; best = p; }
        }
        return best;
    }

    // Three real lamps in a dented box
    function drawStart(ctx, view, f, y) {
        const race = f.race;
        const go = race.phase !== 'countdown';
        const lit = go ? 3 : clamp(4 - Math.ceil(race.countdown), 0, 3);
        const w = 96;
        const mine = memory[f.slot];
        if (!go || !mine.lamps) {
            mine.lamps = freeSpot(view, f, y);
        }
        ctx.save();
        ctx.translate(mine.lamps[0], mine.lamps[1]);
        ctx.scale(LAMPS, LAMPS);
        plate(ctx, 0, 0, w, 34);
        for (let i = 0; i < 3; i++) {
            const cx = 20 + i * 28;
            const on = i < lit;
            const canvas = picture('lamp' + on + (on && go), 28, 28, function (g) {
                const ring = g.createLinearGradient(3, 3, 25, 25);
                ['#b8aa94', '#4e463c', '#1c1814', '#6e6254'].forEach(function (c, k) { ring.addColorStop(k / 3, c); });
                g.fillStyle = ring;
                g.beginPath();
                g.arc(14, 14, 12, 0, TAU);
                g.fill();
                g.fillStyle = '#070506';
                g.beginPath();
                g.arc(14, 14, 10.4, 0, TAU);
                g.fill();
                const lens = g.createRadialGradient(12, 11, 0.5, 14, 14, 10);
                const tones = !on ? ['#4a2a24', '#22100e', '#0c0606'] : go ? ['#f4ffd8', '#6ee04a', '#114a10'] : ['#fff0c8', '#ff5a22', '#5c0e06'];
                tones.forEach(function (c, k) { lens.addColorStop(k / 2, c); });
                g.fillStyle = lens;
                g.beginPath();
                g.arc(14, 14, 9.6, 0, TAU);
                g.fill();
                g.strokeStyle = 'rgba(0,0,0,0.35)'; // ribbed glass
                g.lineWidth = 0.4;
                for (let k = -8; k <= 8; k += 2.2) {
                    const half = Math.sqrt(92 - k * k);
                    g.beginPath();
                    g.moveTo(14 - half, 14 + k);
                    g.lineTo(14 + half, 14 + k);
                    g.stroke();
                }
            });
            put(ctx, canvas, cx - 14, 3, 28, 28);
            if (on) {
                glowSpot(ctx, cx, 17, 26, go ? 'rgba(110,230,70,0.6)' : 'rgba(255,90,40,0.6)', 0.8);
            }
        }
        ctx.restore();
        if (go) {
            write(ctx, 'GO!', mine.lamps[0] + w * LAMPS / 2, mine.lamps[1] + 34 * LAMPS + 17, 19, GREEN, 'center', 1); // under the lamps, off the cars
        }
    }

    function seenAt(f, x, y) {
        return [(x - f.place.x) * f.place.scale, (y - f.place.y) * f.place.scale];
    }

    function drawNames(ctx, view, f) {
        const waiting = f.race.phase === 'countdown';
        const humans = f.race.cars.filter(function (car) { return car.entry.human; }).length;
        for (const car of f.race.cars) {
            if (!car.entry.human || !(waiting || (humans > 1 && car !== f.car))) {
                continue;
            }
            const p = seenAt(f, car.x, car.y);
            let y = p[1] - 26 - (car.z || 0) * 0.5;
            const below = f.cut && y < 84 && p[0] > view.w - cutWidth(ctx, f.cut) - 18; // the plate for corner cuts covers its place
            if (below) {
                y = p[1] + 40;
            }
            if (p[0] < 0 || p[0] > view.w || y < 8 || y > view.h) {
                continue;
            }
            const color = colorOf(car);
            write(ctx, 'P' + car.entry.human, p[0], y, 11, PAINT, 'center', 0.3);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(p[0] - 4.5, y + (below ? -10.4 : 2.4));
            ctx.lineTo(p[0] + 4.5, y + (below ? -10.4 : 2.4));
            ctx.lineTo(p[0], y + (below ? -15.6 : 7.6));
            ctx.fill();
        }
        for (const t of f.floaters) {
            const p = seenAt(f, t.x, t.y);
            const y = p[1] - t.age * 26 - 12;
            if (p[0] > -10 && p[0] < view.w + 10 && y > -10 && y < view.h) {
                ctx.globalAlpha = clamp((1 - t.age) * 3, 0, 1);
                write(ctx, t.text, clamp(p[0], 26, view.w - 26), Math.max(50, y), 12, t.color, 'center', 0.3);
                ctx.globalAlpha = 1;
            }
        }
    }

    // A missile is after the player: brackets close in, and an arrow shows where it comes from.
    function drawLock(ctx, view, f) {
        const car = f.car;
        if (!(car.lockedBy >= 0) || car.finished) {
            return;
        }
        let missile = null;
        let near = Infinity;
        for (const o of f.race.objects || []) {
            const d = Math.hypot(o.x - car.x, o.y - car.y);
            if (o.type === 'homing' && (o.target === undefined ? o.owner === car.lockedBy : f.race.cars[o.target] === car) && d < near) {
                near = d;
                missile = o;
            }
        }
        const from = missile || f.race.cars[car.lockedBy];
        const p = seenAt(f, car.x, car.y);
        const color = blinkOf(f) ? RED : AMBER;
        const r = 27 + clamp(near, 0, 240) / 26;
        ctx.save();
        ctx.translate(p[0], p[1]);
        ctx.lineCap = 'butt';
        for (const pass of [['rgba(0,0,0,0.7)', 3.4], [color, 1.9]]) {
            ctx.strokeStyle = pass[0];
            ctx.lineWidth = pass[1];
            for (let k = 0; k < 4; k++) {
                ctx.beginPath();
                ctx.arc(0, 0, r, k * TAU / 4 + 0.42, (k + 1) * TAU / 4 - 0.42);
                ctx.stroke();
            }
        }
        if (from) {
            ctx.rotate(Math.atan2(from.y - car.y, from.x - car.x));
            ctx.fillStyle = color;
            ctx.strokeStyle = 'rgba(0,0,0,0.8)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(r + 15, 0);
            ctx.lineTo(r + 4, -6.5);
            ctx.lineTo(r + 6.5, 0);
            ctx.lineTo(r + 4, 6.5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
        write(ctx, 'MISSILE!', clamp(p[0], 30, view.w - 30), p[1] > view.h / 2 ? p[1] - r - 10 : p[1] + r + 18, 12, color, 'center', 0.5);
    }

    function view(ctx, v, f) {
        fine = clamp(ctx.getTransform ? ctx.getTransform().a : 1, 1, 8);
        ctx.lineJoin = 'round';
        const race = f.race;
        const car = f.car;
        if (f.race.track.scene === 'strip' && RTG.topClass) RTG.topClass.neon(ctx, v, f.race, f.car, function (x, y) { return seenAt(f, x, y); }, f.place.scale, f.race.time, f.calm);
        if (f.race.phase === 'countdown' && f.race.track.weather === 'rain' && RTG.TEAMS && f.race.cars.length >= RTG.TEAMS.grid) write(ctx, RTG.BOLL.grid, v.w / 2, v.h * 0.72, 12, PAINT, 'center', 0.3);
        drawNames(ctx, v, f);
        drawLock(ctx, v, f);
        drawPlace(ctx, v, f);
        const chased = drawLap(ctx, v, f);
        drawDash(ctx, v, f);
        drawWeapons(ctx, v, f);
        drawMap(ctx, v, f);
        if (!drawTrain(ctx, v, f) && !drawJoker(ctx, v, f)) drawBend(ctx, v, f);
        // Messages stay in the half of the view where the car is not.
        const mine = memory[f.slot];
        const carY = seenAt(f, car.x, car.y)[1];
        if (carY < v.h * (chased ? 0.56 : 0.44)) {
            mine.low = true;
        } else if (carY > v.h * (chased ? 0.62 : 0.5)) {
            mine.low = false;
        }
        const y = mine.low ? v.h - 96 : chased ? 76 : v.w < 240 ? 44 : 52;
        if (race.phase === 'countdown' || race.time < 1) {
            drawStart(ctx, v, f, y);
        } else if (car.wrongWay && !car.finished) {
            news(ctx, v, y, 'WRONG WAY', 'TURN AROUND', blinkOf(f) ? '#ffffff' : AMBER, 0, true, false, mine.low);
        } else if (car.missed && !car.finished) {
            news(ctx, v, y, 'MISSED A CORNER', 'WE PUT YOU BACK ON THE ROAD', blinkOf(f) ? '#ffffff' : AMBER, 0, true, false, mine.low);
        } else if (f.look.messages.length) {
            const m = f.look.messages[0];
            // After the finish the car is the hero: the plate moves down between the instruments, where there is room
            const aside = car.finished && mine.low && v.w > 380;
            news(ctx, v, aside ? v.h - 42 : y, m.text, m.sub, m.color, f.calm ? 0 : Math.pow(Math.max(0, 1 - m.age * 4), 2), false, car.finished && v.w > 380, mine.low && !aside);
        }
    }

    function divider(ctx, views, W, H) {
        if (views.length < 2) {
            return;
        }
        const across = views[1].y > views[0].y;
        const canvas = picture('bar' + across, across ? W : 5, across ? 5 : H, function (g, w, h) {
            const round = across ? g.createLinearGradient(0, 0, 0, h) : g.createLinearGradient(0, 0, w, 0);
            ['#050405', '#8a7a64', '#3c342c', '#1a1613', '#050405'].forEach(function (c, i) { round.addColorStop(i / 4, c); });
            g.fillStyle = round;
            g.fillRect(0, 0, w, h);
            for (let k = 14; k < (across ? w : h); k += 40) {
                rivet(g, across ? k : w / 2, across ? h / 2 : k, 1.3);
            }
        });
        if (across) {
            put(ctx, canvas, 0, views[1].y - 3.5, W, 5);
        } else {
            put(ctx, canvas, views[1].x - 3.5, 0, 5, H);
        }
    }

    // Shown while the race is still being built: seen 0..1 (fades out at the end), done 0..1.
    // back: a picture to lie behind the sign, if there is one.
    function loading(ctx, W, H, name, done, seen, back) {
        ctx.save();
        ctx.globalAlpha = clamp(seen, 0, 1);
        ctx.fillStyle = '#0a0807';
        ctx.fillRect(0, 0, W, H);
        if (back) {
            ctx.globalAlpha = clamp(seen, 0, 1) * 0.42;
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(back, 0, 0, W, H);
            ctx.globalAlpha = clamp(seen, 0, 1);
        }
        const w = 190;
        const x = Math.round((W - w) / 2);
        const y = Math.round(H / 2) - 30;
        plate(ctx, x, y, w, 60);
        write(ctx, 'WARMING UP', W / 2, y + 24, 18, AMBER, 'center');
        write(ctx, String(name).toUpperCase(), W / 2, y + 38, 9, PAINT, 'center');
        // Fuel gauge: a groove in the plate that fills with glowing metal
        ctx.fillStyle = '#050404';
        ctx.fillRect(x + 14, y + 45, w - 28, 6);
        const bar = ctx.createLinearGradient(x + 15, 0, x + w - 15, 0);
        bar.addColorStop(0, '#6e1c08');
        bar.addColorStop(0.6, '#d8581a');
        bar.addColorStop(1, '#ffc050');
        ctx.fillStyle = bar;
        ctx.fillRect(x + 15, y + 46, (w - 30) * clamp(done, 0, 1), 4);
        ctx.restore();
    }

    RTG.raceHud = { view: view, divider: divider, thing: thing, loading: loading };
})(typeof window !== 'undefined' ? window : globalThis);
