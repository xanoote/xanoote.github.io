/*
 * RUST TO GLORY - the ceremony after a championship: the real top three of the final table on the steps, in their helmets.
 *
 * Career: every player among the first three sees it before "you move up" (state 'cheers'). It is never saved: a page that is
 * closed here goes on with the next screen. A tournament ends with the same picture (state 'podium').
 * Pictures (pics_podium.js): pp_* = places, pf_* = drivers in pure red, whose paint is dyed here.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG;
    const K = RTG.screens.kit;
    const { clamp, GOLD, METALS } = K;
    const HEADS = { 1: 'CHAMPION!', 2: 'SECOND PLACE', 3: 'THIRD PLACE' };
    const METAL = { 1: 'gold', 2: 'silver', 3: 'bronze' };

    // ------------------------------------------------------------------ the places

    // steps: where the feet stand, in pixels of the picture (1152 x 640). crowd: the band of heads. glow: colour of the light.
    // day = no spotlights and no black figures at the start.
    const PLACES = {
        rough: { pic: 'pp_rough', steps: { 1: [567, 446], 2: [262, 469], 3: [876, 481] }, size: 262, crowd: [40, 1110, 262, 306], glow: '255,206,150', shade: 0.34, flares: [[738, 334], [66, 392]] },
        mid: { pic: 'pp_mid', steps: { 1: [568, 414], 2: [252, 444], 3: [892, 471] }, size: 262, crowd: [570, 1145, 245, 292], glow: '255,214,165', shade: 0.3, flares: [[1080, 372], [205, 366]] },
        top: { pic: 'pp_top', steps: { 1: [556, 448], 2: [236, 474], 3: [893, 477] }, size: 262, crowd: [700, 1150, 300, 372], glow: '255,226,180', shade: 0.24, gold: true },
        kart: { pic: 'pp_kart', steps: { 1: [570, 362], 2: [240, 414], 3: [902, 438] }, size: 222, crowd: null, glow: '255,240,205', shade: 0.1, day: true }
    };
    // Which place belongs to a class. A class can also name its own: RTG.CLASSES[id].podium = 'rough' | 'mid' | 'top'.
    function placeOf(classId) {
        const own = (RTG.CLASSES[classId] || {}).podium;
        const name = RTG.isKart(classId) ? 'kart' : PLACES[own] ? own : RTG.classAbove(classId) === null ? 'top' : classId <= 2 ? 'rough' : 'mid';
        return PLACES[name];
    }

    // ------------------------------------------------------------------ the people

    // Shapes are in pics_podium.js. clear: no arms beside the helmet, so everything above it can go; own: not dyed.
    const POSES = {
        1: { pic: 'pf_a1' }, 2: { pic: 'pf_a2', clear: true }, 3: { pic: 'pf_a3' }
    };
    const KID_POSES = { 1: { pic: 'pf_k1' }, 2: { pic: 'pf_k2' }, 3: { pic: 'pf_k3' } };
    const SHAPE = RTG.PODIUM_SHAPE || {};

    // The young drivers' helmets: shell and band, as in karts.js.
    const YOUNG = {
        band: ['#1c2242', '#f07414'], umbrella: ['#90bcca', '#3c6078'], leaf: ['#dedcd2', '#247a46'], sun: ['#e6ba34', '#b23c22'],
        stripes: ['#dedcd2', '#c62c2c'], split: ['#dedcd2', '#1c8280'], checks: ['#bcbcc0', '#26262a']
    };
    const rgb = hex => { const s = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1); return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)); };

    // Red cloth takes the colour of the team and keeps every fold and shine.
    function dye(ctx, w, h, colorAt) {
        const data = ctx.getImageData(0, 0, w, h), d = data.data;
        for (let i = 0, n = 0; i < d.length; i += 4, n++) {
            if (!d[i + 3]) continue;
            const r = d[i], g = d[i + 1], b = d[i + 2], low = Math.min(g, b), full = r - Math.max(g, b);
            if (full < 12) continue;
            const paint = clamp((full / r - 0.2) / 0.3, 0, 1), to = colorAt(n % w, n / w | 0), light = Math.min(1.12, full / 178), grey = low * 0.75;
            for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - paint) + (grey + to[c] * light) * paint;
        }
        ctx.putImageData(data, 0, 0);
    }

    const made = new Map();
    /** A driver of the table as a canvas; its `foot` is the point that stands on the step, both in layout pixels. */
    function figure(row, pose, tall, shade) {
        const key = [row.key, row.driverId, row.colorId, pose.pic, tall.toFixed(1), shade, RTG.screens.density].join();
        if (made.has(key)) return made.get(key);
        const img = RTG.art.picture(pose.pic), s = SHAPE[pose.pic];
        if (!img || !s) return null;
        const driver = RTG.DRIVERS.find(d => d.id === row.driverId) || {}, hd = RTG.screens.density, k = tall / s.body * hd;
        const PAD = 14 * hd, w = Math.round(img.width * k + 2 * PAD), h = Math.round(img.height * k + PAD);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        // Wax Van Tappen's own helmet is painted looking to the left, so his whole body turns that way.
        const turned = row.driverId === 'vax' && RTG.art.picture('helmet_vax34'), across = x => turned ? img.width - x : x;
        if (turned) { ctx.save(); ctx.translate(2 * PAD + img.width * k, 0); ctx.scale(-1, 1); }
        ctx.drawImage(img, PAD, PAD, img.width * k, img.height * k);
        if (turned) ctx.restore();
        if (pose.pic === 'pf_a2') { // a grey smudge of the picture between the legs
            const x0 = Math.round(Math.min(across(60), across(130)) * k + PAD), y0 = Math.round(550 * k + PAD), bit = ctx.getImageData(x0, y0, Math.ceil(70 * k), Math.ceil(26 * k)), d = bit.data;
            for (let i = 0; i < d.length; i += 4) if (d[i] - Math.min(d[i + 1], d[i + 2]) < 26 && d[i] > 50) d[i + 3] = 0;
            ctx.putImageData(bit, x0, y0);
        }
        const [side, hy, rx, ry] = s.helmet, hx = across(side), at = v => v * k + PAD, look = driver.look || {};
        // Wax Van Tappen's suit is always black, like his helmet is always the same.
        const own = row.driverId === 'vax';
        const team = RTG.COLORS[row.colorId] || RTG.COLORS[0], suit = rgb(own ? '#24242b' : team.main);
        const young = driver.young ? YOUNG[look.helmet] || [team.main, '#dedcd2'] : null, shell = rgb(young ? young[0] : team.main), band = rgb(young ? young[1] : '#e2e0d8');
        const paint = !young && !turned && row.driverId && RTG.art.helmetPaint(row.driverId);
        const top = at(hy + ry), cup = s.cup ? at(s.cup) : 0;
        if (!pose.own) dye(ctx, w, h, (x, y) => {
            const u = (x - at(hx)) / (rx * k), v = (y - at(hy)) / (ry * k), far = u * u + v * v;
            if (turned && Math.abs(u) < 1.3 && v < 1.5 && v > -1.3) return suit;
            if (paint && y < top && (far < 1.25 || v < 0 && v > -1.25 && Math.abs(u) < 1.2)) return paint.colorAt(u, v);
            if (far < 1.25 && y < top) return far > 0.42 && far < 0.72 && v < 0.12 && u < 0.62 ? band : shell;
            return suit;
        });
        if (s.cup) { // the picture's cup is silver: here it is the cup that was won
            const part = document.createElement('canvas');
            part.width = w; part.height = Math.ceil(cup);
            const p = part.getContext('2d');
            p.drawImage(c, 0, 0);
            const data = p.getImageData(0, 0, w, part.height), d = data.data;
            for (let i = 0; i < d.length; i += 4) {
                const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, a = clamp((v - 42) / 30, 0, 1);
                if (!d[i + 3]) continue;
                const to = [v * 1.12 + 14, v * 0.86, v * 0.38];
                for (let n = 0; n < 3; n++) d[i + n] = d[i + n] * (1 - a) + Math.min(255, to[n]) * a;
            }
            ctx.clearRect(0, 0, w, part.height);
            p.putImageData(data, 0, 0);
            ctx.drawImage(part, 0, 0);
        }
        if (paint) paint.emblem(ctx, at(hx), at(hy), rx * k, ry * k);
        if (turned) {
            // The helmet of the picture goes, his own comes, on the same collar.
            const tall34 = ry * 2.02 * k, wide34 = tall34 * turned.width / turned.height;
            ctx.save();
            ctx.globalCompositeOperation = 'destination-out';
            ctx.beginPath();
            ctx.ellipse(at(hx), at(hy - ry * 0.04), rx * 1.04 * k, ry * 1.0 * k, 0, 0, 7);
            ctx.fill();
            if (pose.own || pose.clear) ctx.clearRect(at(hx - rx * 1.5), 0, rx * 3 * k, at(hy + ry * 0.2)); // nothing else is up there
            else { // the arms are close: only what lies right above
                ctx.beginPath();
                ctx.ellipse(at(hx), at(hy - ry * 0.1), rx * 1.02 * k, ry * 1.24 * k, 0, Math.PI, 0);
                ctx.fill();
            }
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = '#0c0c10';
            ctx.beginPath();
            ctx.ellipse(at(hx + rx * 0.1), at(hy + ry * 0.7), rx * 0.62 * k, ry * 0.42 * k, 0, 0, 7);
            ctx.fill();
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(turned, at(hx) - wide34 * 0.5, at(hy + ry * 1.02) - tall34, wide34, tall34);
            ctx.restore();
        }
        // The light comes from above and behind; the feet stand in the dirt of the place.
        const dark = ctx.createLinearGradient(0, h * 0.15, 0, h);
        dark.addColorStop(0, 'rgba(6,6,14,' + shade * 0.35 + ')');
        dark.addColorStop(1, 'rgba(6,6,14,' + Math.min(0.9, shade * 1.9) + ')');
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = dark;
        ctx.fillRect(0, 0, w, h);
        const black = document.createElement('canvas');
        black.width = w; black.height = h;
        const b = black.getContext('2d');
        b.drawImage(c, 0, 0);
        b.globalCompositeOperation = 'source-atop';
        b.fillStyle = '#05050a';
        b.fillRect(0, 0, w, h);
        const point = ([x, y]) => [(x * k + PAD) / hd, (y * k + PAD) / hd];
        const out = { img: c, black, w: w / hd, h: h / hd, foot: point([across(s.foot[0]), s.foot[1]]), bottle: s.bottle && point([across(s.bottle[0]), s.bottle[1]]), turned: !!turned };
        if (made.size > 12) made.clear();
        made.set(key, out);
        return out;
    }

    // ------------------------------------------------------------------ the ceremony

    // Seconds: the lights find the third, the second, the winner; then the corks.
    const LIT = { 3: 0.5, 2: 1.05, 1: 1.75 }, CORK = 2.7, END = 6.2;

    function begin(G, p, table, best) {
        p.t = 0;
        p.table = table.slice(0, 3);
        p.best = best;
        p.done = 0;
        p.foam = [];
        p.place = placeOf(G.classId());
        p.adult = !RTG.isKart(G.classId());
        K.clearBits();
        if (p.place.day || G.reducedMotion()) p.t = 0.4;
    }

    function tick(G, p, dt) {
        const calm = G.reducedMotion();
        p.t += dt;
        const once = (n, when, what) => { if (p.done === n && p.t >= when) { p.done++; what(); } };
        const mine = n => p.table[n - 1] && p.table[n - 1].human;
        once(0, LIT[3], () => { if (p.table[2]) G.sfx(mine(3) ? 'cheer' : 'land', { vol: 0.5 }); });
        once(1, LIT[2], () => { if (p.table[1]) G.sfx(mine(2) ? 'cheer' : 'land', { vol: 0.55 }); });
        once(2, LIT[1], () => {
            G.sfx('land', { vol: 0.8 });
            G.sfx(mine(1) ? 'roar' : 'cheer', { classId: G.classId(), vol: mine(1) ? 0.9 : 0.6 });
            if (!calm) shower(G, p, mine(1) ? 26 : 8);
        });
        once(3, CORK, () => { if (p.adult) G.sfx('steam', { vol: 0.5 }); G.sfx('crowd', { vol: 0.7 }); });
        // A champion gets fire on both sides, again and again.
        if (mine(1) && !calm && p.t > LIT[1] && Math.floor(p.t / 0.8) !== Math.floor((p.t - dt) / 0.8)) shower(G, p, p.t < END ? 16 : 5);
        if (mine(1) && p.done === 4 && p.t > 4.6) { p.done = 5; G.sfx('cheer', { vol: 0.6 }); }
        if (p.t > LIT[1]) K.confetti(G, mine(1) ? 0.5 : p.best <= 3 ? 0.2 : 0.08);
        K.moveBits(dt);
        if (p.adult && !calm && p.nozzle && p.t > CORK && p.t < CORK + 3.4) {
            const push = clamp(1.25 - (p.t - CORK) / 3.4, 0.25, 1);
            for (let i = 0; i < 5; i++) {
                const a = -0.98 + Math.sin(p.t * 5) * 0.1 + (Math.random() - 0.5) * 0.24, v = (120 + Math.random() * 46) * push;
                p.foam.push({ x: p.nozzle[0], y: p.nozzle[1], vx: Math.cos(a) * v * (p.spray || 1), vy: Math.sin(a) * v, life: 0.7 + Math.random() * 0.5, size: 0.25 + Math.random() * 0.75 });
            }
        }
        for (const q of p.foam) { q.life -= dt; q.vy += 190 * dt; q.vx *= 1 - dt * 0.7; q.x += q.vx * dt; q.y += q.vy * dt; }
        p.foam = p.foam.filter(q => q.life > 0);
    }

    function shower(G, p, n) {
        const v = view(G, p.place), gold = ['#ffcc55', '#ffe6a0', '#ff9a3a'];
        for (const x of [p.place.steps[1][0] - 168, p.place.steps[1][0] + 168]) K.burst(v.x + x * v.k, v.y + (p.place.steps[1][1] + 6) * v.k, n, gold, 62, 92);
    }

    // How the picture lies on the screen; the same sum as art.js makes for its backgrounds.
    function view(G, place) {
        const img = RTG.art.picture(place.pic) || { width: 1152, height: 640 }, k = Math.max(256 / img.height, G.W / img.width);
        return { k, x: (G.W - img.width * k) / 2, y: (256 - img.height * k) / 2 };
    }

    const softly = rgbText => K.kept('cheer' + rgbText, 64, 64, (box, c) => {
        const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
        [[0, 0.95], [0.15, 0.5], [0.5, 0.12], [1, 0]].forEach(([at, a]) => g.addColorStop(at, 'rgba(' + rgbText + ',' + a + ')'));
        c.fillStyle = g;
        c.fillRect(0, 0, 64, 64);
    });

    function draw(G, ctx, p) {
        const { place, t } = p, calm = G.reducedMotion(), v = view(G, place), X = x => v.x + x * v.k, Y = y => v.y + y * v.k;
        K.backdrop(G, place.pic);
        const light = (color, x, y, rx, ry, a) => {
            ctx.globalAlpha = clamp(a, 0, 1);
            ctx.globalCompositeOperation = 'lighter';
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(softly(color), x - rx, y - ry, 2 * rx, 2 * ry);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        };
        // Cameras flash among the people.
        if (place.crowd && !calm && t > 0.4) {
            const [x0, x1, y0, y1] = place.crowd, rate = p.best === 1 ? 9 : 5;
            for (let i = 0; i < rate; i++) {
                const n = Math.floor(t * 2.3 + i / rate), age = (t * 2.3 + i / rate) % 1, dice = q => Math.abs(Math.sin(n * 12.9 + i * 78.2 + q * 37.7) * 43758.5) % 1;
                if (age < 0.16) light('235,242,255', X(x0 + dice(1) * (x1 - x0)), Y(y0 + dice(2) * (y1 - y0)), 9, 9, 1 - age * 5);
            }
        }
        // Red flares: one for the third, both for a champion.
        if (place.flares && p.best <= 3) place.flares.forEach(([fx, fy], i) => {
            const side = i ? -1 : 1, x = clamp(X(fx), 4, G.W - 4), y = Y(fy), breath = calm ? 0.8 : 0.72 + Math.sin(t * 19 + side) * 0.08 + Math.sin(t * 7.3) * 0.08;
            if (p.best > 1 && i) return;
            if (!calm) for (let i = 0; i < 6; i++) { const age = (t * 0.4 + i / 6) % 1; K.puff(ctx, x + Math.sin(i * 3 + age * 3) * 6 - side * age * 18, y - age * 96, 6 + age * 26, 0.42 * (1 - age) * Math.min(1, age * 5), i, age < 0.35 ? '#a03524' : '#46221f', age * side); }
            light('255,70,34', x, y, 74, 74, breath * clamp(t, 0, 1));
            light('255,220,180', x, y, 7, 7, breath);
        });
        // On a wide screen they are a little smaller, so that the cup stays below the headline.
        const tall = Math.min(place.size * v.k, (Y(place.steps[1][1]) - (place.day ? 48 : 41)) / 1.23);
        [3, 2, 1].forEach(n => {
            const row = p.table[n - 1];
            if (!row) return;
            const pose = (p.adult ? POSES : KID_POSES)[n], [sx, sy] = place.steps[n], x = clamp(X(sx), 44, G.W - 44), y = Y(sy), on = place.day || calm ? 1 : clamp((t - LIT[n]) / 0.16, 0, 1);
            const flicker = on > 0 && on < 1 ? 0.5 : on;
            const body = figure(row, pose, tall, place.shade);
            if (!place.day) {
                // A spot from high above, right on the driver.
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = flicker * (n === 1 ? 0.95 : 0.6);
                ctx.imageSmoothingEnabled = true;
                ctx.drawImage(beam(place.glow), x - 62, -4, 124, y + 10);
                ctx.restore();
            }
            ctx.imageSmoothingEnabled = true;
            const wideFoot = 34 * v.k / 0.4;
            ctx.globalAlpha = 0.9;
            ctx.drawImage(softly('0,0,6'), x - wideFoot, y - 6, 2 * wideFoot, 12);
            ctx.globalAlpha = 1;
            if (body) {
                // They breathe and rock with the crowd; the winner moves the most.
                const go = calm || !on ? 0 : clamp(t - LIT[n], 0, 1), beat = Math.sin(t * (n === 1 ? 5.2 : 3.4) + n * 2);
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(Math.sin(t * 1.9 + n) * 0.012 * go);
                ctx.scale(1, 1 + beat * (n === 1 ? 0.013 : 0.007) * go);
                ctx.drawImage(body.img, -body.foot[0], -body.foot[1], body.w, body.h);
                if (flicker < 1) { ctx.globalAlpha = 1 - flicker; ctx.drawImage(body.black, -body.foot[0], -body.foot[1], body.w, body.h); }
                ctx.restore();
                if (n === 2) p.spray = body.turned ? -1 : 1;
                if (n === 2 && body.bottle) p.nozzle = [x - body.foot[0] + body.bottle[0], y - body.foot[1] + body.bottle[1]];
            }
            if (n > 1) {
                const cup = RTG.art.trophy(METAL[n]), s = 0.86;
                ctx.globalAlpha = 0.25 + 0.75 * flicker;
                K.put(ctx, cup, x + (n === 2 ? -44 : 20), y + 2 - K.high(cup) * s, K.wide(cup) * s, K.high(cup) * s);
                ctx.globalAlpha = 1;
            }
        });
        if (p.foam.length) {
            const [nx, ny] = p.nozzle;
            if (t < CORK + 3) for (let i = 0; i < 4; i++) { const age = (t * 2.4 + i / 4) % 1; K.puff(ctx, nx + age * 22 * (p.spray || 1), ny - age * 26, 2 + age * 8, 0.32 * (1 - age), i, '#d8d4c8', age); }
            ctx.fillStyle = '#f4efe0';
            for (const q of p.foam) {
                ctx.globalAlpha = Math.min(0.85, q.life * 1.6);
                ctx.beginPath();
                ctx.ellipse(q.x, q.y, q.size * 1.5, q.size * 0.7, Math.atan2(q.vy, q.vx), 0, 7);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }
        K.drawBits(ctx);
        // Names: a plate at the foot of every step.
        [2, 3, 1].forEach(n => {
            const row = p.table[n - 1];
            if (!row || (t < LIT[n] && !place.day)) return;
            const w = clamp(K.width(row.name.toUpperCase()) + 12, 98, 132), x = clamp(X(place.steps[n][0]), w / 2 + 3, G.W - w / 2 - 3), y = Math.min(203, Y(place.steps[n][1]) + (n === 1 ? 9 : 12)), pole = row.country ? 19 : 0;
            K.glass(ctx, x - w / 2, y, w, 25, row.human ? METALS[METAL[n]] : undefined);
            const name = K.fit(row.name.toUpperCase(), w - 8);
            K.text(ctx, name, x, y + 4, { align: 'center', color: row.human ? '#ffffff' : METALS[METAL[n]] });
            const points = row.points + ' PTS', left = Math.round(x - (K.width(points) + pole) / 2);
            K.flag(ctx, row.country, left, y + 14);
            K.text(ctx, points, left + pole, y + 15, { color: METALS[METAL[n]] });
        });
    }

    const beam = glow => K.kept('cheerbeam' + glow, 124, 200, (box, c) => {
        const down = c.createLinearGradient(0, 0, 0, 200);
        down.addColorStop(0, 'rgba(' + glow + ',0.05)');
        down.addColorStop(0.75, 'rgba(' + glow + ',0.2)');
        down.addColorStop(1, 'rgba(' + glow + ',0.02)');
        c.fillStyle = down;
        c.filter = 'blur(' + 3 * RTG.screens.density + 'px)';
        c.beginPath();
        c.moveTo(54, -20); c.lineTo(70, -20); c.lineTo(108, 196); c.lineTo(16, 196);
        c.fill();
    });

    function heading(G, ctx, p, str, small) {
        const drop = G.reducedMotion() ? 0 : Math.pow(clamp(1 - (p.t - 0.15) * 3, 0, 1), 2) * 46;
        const top = ctx.createLinearGradient(0, 0, 0, 58);
        [[0, 0.86], [0.55, 0.62], [1, 0]].forEach(([at, a]) => top.addColorStop(at, 'rgba(4,4,9,' + a + ')'));
        ctx.fillStyle = top;
        ctx.fillRect(0, 0, G.W, 58);
        K.headline(ctx, str, G.W >> 1, 7 - drop, G.W - 16, p.best === 1 ? {} : { gradient: ['#f0ece4', '#a9a49c', '#5c5650'] });
        K.text(ctx, K.fit(small, G.W - 20), G.W >> 1, 33 - drop, { align: 'center', color: '#ffffff' });
    }

    const cheers = {
        /** Has a career just ended a championship among the first three? */
        due(G) {
            const { session, lastRace } = G;
            if (!session || session.mode !== 'career' || !lastRace || !lastRace.lastOfCup || !lastRace.table) return false;
            const at = lastRace.table.findIndex(r => r.human);
            return at >= 0 && at < 3 && ['promo', 'finale'].includes(session.stage);
        },
        enter(G, p) {
            const { table } = G.lastRace;
            begin(G, p, table, table.findIndex(r => r.human) + 1);
            G.music('podium');
            G.sfx('crowd');
        },
        say: G => 'The podium. ' + G.params.table.map((r, i) => (i + 1) + ', ' + r.name + ', ' + r.points + ' points').join('. ') + '.',
        update: (G, dt) => tick(G, G.params, dt),
        draw(G, ctx) {
            const p = G.params;
            draw(G, ctx, p);
            heading(G, ctx, p, HEADS[p.best], RTG.CLASSES[G.classId()].name.toUpperCase() + ' CHAMPIONSHIP');
            K.button(G, 'next', 'GO ON', (G.W >> 1) - 84, 234, 168, 19);
        },
        press(G) {
            // Not by the key that is still going down from the screen before.
            if (G.params.t < 0.9 && !G.reducedMotion()) return;
            G.sfx('select');
            G.go(G.session.stage);
        }
    };

    // The end of a tournament, for one or two players.
    const podium = {
        enter(G, p) {
            const table = G.standings(G.session.raceIndex);
            begin(G, p, table, table.findIndex(r => r.human) + 1);
            p.winner = table[0];
            G.music(p.best <= 3 ? 'podium' : 'lose');
            if (p.best <= 3) G.sfx('crowd');
        },
        say: G => 'The tournament is over. ' + G.params.winner.name + ' wins it with ' + G.params.winner.points + ' points.',
        update: (G, dt) => tick(G, G.params, dt),
        draw(G, ctx) {
            const p = G.params, two = G.session.players.length === 2;
            draw(G, ctx, p);
            heading(G, ctx, p, HEADS[p.best] ? two ? 'P' + p.table[p.best - 1].human + ' ' + HEADS[p.best] : HEADS[p.best] : 'GOOD FIGHT', 'TOURNAMENT, ' + RTG.CLASSES[G.classId()].name.toUpperCase());
            K.button(G, 'next', 'MENU', (G.W >> 1) - 84, 234, 168, 19);
        },
        press(G) {
            if (G.params.t < 0.9 && !G.reducedMotion()) return;
            G.sfx('select');
            G.quitToTitle();
        }
    };

    RTG.podium = { places: PLACES, placeOf, figure, dye };
    RTG.screens.cheers = cheers;
    RTG.screens.podium = podium;
})(typeof window !== 'undefined' ? window : globalThis);
