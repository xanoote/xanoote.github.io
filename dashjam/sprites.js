// Dash Jam - all artwork, drawn pixel by pixel in code.
(function (root) {
    'use strict';

    const hsl = (h, s, l) => `hsl(${((h % 360) + 360) % 360} ${s}% ${l}%)`;
    const hash = (x, y) => {
        let n = Math.imul(x + 101, 374761393) ^ Math.imul(y + 57, 668265263);
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };

    // color(x, y) returns a colour, or nothing for a see-through pixel
    function sprite(w, h, color) {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const fill = color(x, y);
            if (fill) { g.fillStyle = fill; g.fillRect(x, y, 1, 1); }
        }
        return c;
    }
    const fromRows = (rows, colors) => sprite(rows[0].length, rows.length, (x, y) => colors[rows[y][x]]);
    const mirror = rows => rows.map(r => r + [...r].reverse().join(''));

    // 5x5 font: each letter is one base-32 digit per row
    const FONT = {
        A: 'ehvhh', B: 'uhuhu', C: 'fgggf', D: 'uhhhu', E: 'vgugv', F: 'vgugg', G: 'fgjhf', H: 'hhvhh', I: 'e444e',
        J: '722ic', K: 'hisih', L: 'ggggv', M: 'hrlhh', N: 'hpljh', O: 'ehhhe', P: 'uhugg', Q: 'ehlid', R: 'uhuih',
        S: 'fge1u', T: 'v4444', U: 'hhhhe', V: 'hhha4', W: 'hhlrh', X: 'ha4ah', Y: 'ha444', Z: 'v248v',
        0: 'ejlpe', 1: '4c44e', 2: 'u1egv', 3: 'u1e1u', 4: 'hhv11', 5: 'vgu1u', 6: 'eguhe', 7: 'v1244', 8: 'ehehe', 9: 'ehf1e',
        '!': '44404', '?': 'u1604', '.': '00004', ',': '00048', ':': '04040', '-': '00e00', '+': '04e40', '/': '1248g',
        '\'': '44000', '%': 'h248h', '#': 'avve4', '*': '4eve4', '>': '84248', '<': '24842'
    };
    const textWidth = (str, scale = 1) => (str.length * 6 - 1) * scale;

    function drawText(g, str, x, y, color, { scale = 1, align = 'left', shadow = '#0b0716' } = {}) {
        str = String(str);
        x = Math.round(align === 'center' ? x - textWidth(str, scale) / 2 : align === 'right' ? x - textWidth(str, scale) : x);
        y = Math.round(y);
        for (const [fill, o] of shadow ? [[shadow, scale], [color, 0]] : [[color, 0]]) {
            g.fillStyle = fill;
            for (let i = 0; i < str.length; i++) {
                const glyph = FONT[str[i]];
                if (!glyph) continue;
                for (let row = 0; row < 5; row++) {
                    const bits = parseInt(glyph[row], 32);
                    for (let col = 0; col < 5; col++) {
                        if (bits & (16 >> col)) g.fillRect(x + (i * 6 + col) * scale + o, y + row * scale + o, scale, scale);
                    }
                }
            }
        }
    }

    const HERO = [
        '...KKKKKK...', '..KYYYYYYK..', '.KYYWYYYYYK.', '.HYYYYYYYYH.', 'HHKSSSSSSKHH', 'HHSWKSSWKSHH',
        'HHSWKSSWKSHH', '.HSSSSSSSSH.', '..KSSMMSSK..', '...KRRRRK...', '..SRRWWRRS..', '..SRRRRRRS..', '...KRRRRK...'
    ];
    const LEGS = [['...BB..BB...', '...BB..BB...'], ['..BB...BB...', '..BB........'], ['...BB...BB..', '........BB..']];
    const HERO_COLORS = { K: '#1b1033', Y: '#ffd23f', W: '#ffffff', H: '#23e5db', S: '#ffc79e', M: '#c2375e', R: '#ff4fa3', B: '#7a5cff' };

    const BUZZ = mirror([
        '..K....', '...K.KK', '..KKOOO', '.KOOOOO', '.KKKOOO', 'KOWKKKO', 'KOWWKWO', 'KOWWWWO',
        'KOOOOOO', '.KOKKKK', '.KOKWKW', '..KKOOO', '....KKK'
    ]);
    const WING = ['.PPP...', 'PPPPP.K', 'PPCPPPK', 'PCWCPPK', 'PPCPPPK', '.PPPPPK', '..PPPPK', '.PPPPPK', 'PPCPPPK', 'PPPPP.K', '.PP....'];

    const POWER_HUES = [195, 350, 48, 215, 290];
    const ICONS = [
        ['XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', 'XXXXXXXX', '.XXXXXX.', '.XXXXXX.', '..XXXX..', '...XX...'],
        ['.XXXXXX.', 'XXXXXXXX', 'XX....XX', 'XX....XX', 'XX....XX', '........', 'XX....XX', 'XX....XX'],
        ['...XXXX.', '..XXXX..', '.XXXX...', 'XXXXXXX.', '...XXX..', '..XXX...', '..XX....', '.X......'],
        ['...XX...', '.X.XX.X.', '..XXXX..', 'XXXXXXXX', 'XXXXXXXX', '..XXXX..', '.X.XX.X.', '...XX...'],
        ['..XXXXXX', '..XXXXXX', '..X....X', '..X....X', '..X....X', '.XX...XX', 'XXX..XXX', 'XX...XX.']
    ];

    function makeSprites([dirtHue, rockHue, wallHue]) {
        const S = {};

        // Dirt is crumbly cake with candy sprinkles. Its colour changes as you go deeper.
        const baseHue = dirtHue;
        S.strata = [0, 38, 80, 130].map(shift => {
        const dirtHue = baseHue + shift, L = {};
        L.dirt = [0, 1, 2, 3].map(v => sprite(16, 16, (x, y) => {
            const n = hash(x + v * 40, y), blotch = hash((x >> 2) + v * 9, (y >> 2) + 31);
            const cx = x >> 2, cy = y >> 2, sprinkle = hash(cx + v * 17 + 300, cy + 90);
            if (sprinkle < .13 && (y & 3) === 1 && (x & 3) < 2) return hsl(dirtHue + 60 + sprinkle * 2000, 85, 66);
            return hsl(dirtHue + blotch * 14, 58, 30 + blotch * 7 + (n < .12 ? -7 : n > .9 ? 6 : 0));
        }));
        L.light = hsl(dirtHue + 12, 75, 60);
        L.dark = hsl(dirtHue - 10, 60, 17);
        L.bits = [hsl(dirtHue, 60, 40), hsl(dirtHue + 12, 75, 60), hsl(dirtHue - 10, 60, 24)];
        return L;
        });

        // Eight turns of a rock, so it really rolls
        S.rock = Array.from({ length: 8 }, (_, frame) => {
            const a = frame * Math.PI / 4;
            const craters = [[3.4, 0, 1.9], [2.8, 2.2, 1.5], [4.4, 4, 1.4]].map(([d, o, r]) => [Math.cos(a + o) * d, Math.sin(a + o) * d, r]);
            return sprite(16, 16, (x, y) => {
                const dx = x - 7.5, dy = y - 7.5, dist = Math.hypot(dx, dy);
                if (dist > 7.7) return null;
                if (dist > 6.7) return hsl(rockHue, 40, 16);
                let light = 58 - (dx + dy) * 3.2 + ((x + y) & 1 ? 2.5 : -2.5);
                for (const [cx, cy, r] of craters) if (Math.hypot(dx - cx, dy - cy) < r) light -= 17;
                return hsl(rockHue + (light < 48 ? 18 : 0), 38, Math.round(light / 11) * 11);
            });
        });
        S.rockBits = [hsl(rockHue, 38, 66), hsl(rockHue, 38, 44), hsl(rockHue + 18, 38, 28)];

        // Gems in eight colours, with a glint that sweeps across
        S.gem = Array.from({ length: 8 }, (_, hue) => Array.from({ length: 8 }, (_, frame) => sprite(16, 16, (x, y) => {
            const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), dist = dx + dy;
            if (dist > 7.5) return null;
            const h = hue * 45;
            if (dist > 6.5) return hsl(h, 80, 28);
            if (frame < 6 && Math.abs(x + y - 5 - frame * 4) < 2) return hsl(h, 100, 95);
            if (dist < 3) return hsl(h, 100, 82);
            return hsl(h, 95, y < 8 ? (x < 8 ? 74 : 63) : (x < 8 ? 56 : 45));
        })));

        // Bonus coins spin; drawn at four widths
        S.coin = [5.5, 4, 1.5, 4].map(half => sprite(16, 16, (x, y) => {
            const dx = (x - 7.5) / half, dy = (y - 7.5) / 5.5, dist = Math.hypot(dx, dy);
            if (dist > 1.08) return null;
            if (dist > .82) return '#a85a10';
            return half > 3 && Math.abs(x - 7.5) < 1 && Math.abs(y - 7.5) < 3 ? '#fff6c9' : x < 7 ? '#ffe066' : '#ffb52e';
        }));

        // The golden record: one hidden in every level
        S.record = Array.from({ length: 8 }, (_, frame) => sprite(16, 16, (x, y) => {
            const dx = x - 7.5, dy = y - 7.5, dist = Math.hypot(dx, dy);
            if (dist > 7.8) return null;
            if (dist > 6.9) return '#7a4300';
            if (dist < 1) return '#1b1033';
            if (dist < 3) return '#ff4fa3';
            const shine = Math.cos(2 * (Math.atan2(dy, dx) - frame * Math.PI / 8));
            return shine > .8 ? '#fffbe0' : (Math.round(dist) & 1) ? '#ffcf33' : '#e09a12';
        }));

        S.power = ICONS.map((rows, kind) => [0, 1].map(lit => sprite(16, 16, (x, y) => {
            const dist = Math.hypot(x - 7.5, y - 7.5), hue = POWER_HUES[kind];
            if (dist > 8) return null;
            if (dist > 7) return lit ? '#ffffff' : hsl(hue, 100, 78);
            if ((rows[y - 4] || '')[x - 4] === 'X') return '#ffffff';
            return hsl(hue, 90, (y < 7 ? 50 : 40) + lit * 8);
        })));
        S.icons = ICONS.map((rows, kind) => fromRows(rows, { X: hsl(POWER_HUES[kind], 95, 68) }));

        const brick = light => (x, y) => {
            const row = y >> 2, bx = (x + (row & 1) * 4) & 7;
            if ((y & 3) === 3 || bx === 7) return hsl(wallHue, 45, light - 24);
            return hsl(wallHue + hash(row, (x + (row & 1) * 4) >> 3) * 20, 58, light + ((y & 3) === 0 ? 14 : 0));
        };
        S.wall = sprite(16, 16, brick(46));
        S.mixer = Array.from({ length: 8 }, (_, frame) => sprite(16, 16, (x, y) => {
            if (y < 2 || y > 13) return hsl(wallHue, 20, y === 0 || y === 14 ? 80 : 55);
            return hsl(((x + y + frame * 2) >> 1) * 45, 90, (x + y) & 1 ? 62 : 54);
        }));
        S.steel = sprite(16, 16, (x, y) => {
            const bolt = (x === 3 || x === 12) && (y === 3 || y === 12);
            if (bolt) return hsl(wallHue + 180, 30, 62);
            const light = x === 0 || y === 0 ? 38 : x === 15 || y === 15 ? 12 : (x + y) % 8 < 1 ? 25 : 22;
            return hsl(wallHue + 180, 24, light);
        });

        S.hero = [];
        for (const legs of LEGS) for (const blink of [0, 1]) {
            const rows = HERO.map((r, i) => blink && i === 5 ? r.replace(/WK/g, 'SS') : blink && i === 6 ? r.replace(/WK/g, 'KK') : r);
            S.hero.push(fromRows([...rows, ...legs], HERO_COLORS));
        }
        S.buzz = [0, 1].map(on => fromRows(BUZZ, { K: '#2a0f2e', W: '#ffffff', O: on ? '#ffb02e' : '#ff6b2e' }));
        S.wing = fromRows(WING, { K: '#2a0f2e', P: '#ff6fd0', C: '#7af0ff', W: '#ffffff' });

        S.glow = {};
        for (const [name, color] of [['pink', '255,90,170'], ['cyan', '60,230,230'], ['gold', '255,200,80'], ['white', '255,255,255']]) {
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const g = c.getContext('2d');
            const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
            grad.addColorStop(0, `rgba(${color},.5)`);
            grad.addColorStop(.5, `rgba(${color},.14)`);
            grad.addColorStop(1, `rgba(${color},0)`);
            g.fillStyle = grad;
            g.fillRect(0, 0, 64, 64);
            S.glow[name] = c;
        }
        return S;
    }

    Object.assign(root.DashJam, { hsl, hash, drawText, textWidth, makeSprites, POWER_HUES });
})(window);
