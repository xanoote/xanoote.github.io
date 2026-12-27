/*
 * RUST TO GLORY - what only the top class has: the choice of a teammate, and the neon avenue of the last race.
 *
 * Drivers, teams and what each teammate is good for are in data.js (RTG.TEAMS). All names on the signs are invented.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG;
    const K = RTG.screens.kit;
    const T = RTG.TEAMS;
    const driver = id => RTG.DRIVERS.find(d => d.id === id);

    // ------------------------------------------------------------------ the teammate

    // Asked once in every championship of the top class, before its first garage. With two players there is no free seat.
    function asks(G) {
        const s = G.session;
        return Boolean(s && s.mode === 'career' && s.humans === 1 && !G.testing && s.stage === 'garage' && G.classId() === T.classId && !s.mate);
    }

    const mate = {
        enter(G, p) {
            p.t = 0;
            G.music('garage');
            G.sfx('land');
            G.focus = T.mates[0];
        },
        say: () => 'Choose your teammate. ' + T.mates.map(id => driver(id).name + ': ' + T.mateInfo[id].words.join(' ')).join(' '),
        update(G, dt) { G.params.t += dt; },
        draw(G, ctx) {
            const c = K.column(G), gap = 6, w = Math.floor((c.w - 2 * gap) / 3);
            K.backdrop(G, 'garage' + T.classId, 0.45);
            K.titleBar(G, RTG.CLASSES[T.classId].name.toUpperCase(), 'YOUR TEAM');
            K.headline(ctx, 'CHOOSE YOUR TEAMMATE', c.mid, 24, c.w);
            T.mates.forEach((id, i) => {
                const d = driver(id), x = c.x + i * (w + gap), info = T.mateInfo[id];
                K.glass(ctx, x, 58, w, 154);
                const img = RTG.art.helmetAlone && RTG.art.helmetAlone(id, 58);
                if (img) K.put(ctx, img, x + Math.round((w - K.wide(img)) / 2), 64 + Math.round((56 - K.high(img)) / 2));
                const words = d.name.toUpperCase().split(' '), last = words.pop();
                const pole = K.flag(ctx, d.country, x + Math.round((w - K.width(words.join(' ')) - 16) / 2), 126);
                K.text(ctx, words.join(' '), x + (w >> 1) + (pole >> 1), 127, { align: 'center', color: '#ffffff' });
                K.text(ctx, last, x + (w >> 1), 138, { align: 'center', color: '#ffffff' });
                K.wrap(info.words[0], w - 10, 2).forEach((l, k) => K.text(ctx, l, x + (w >> 1), 154 + k * 10, { align: 'center', color: K.GOLD }));
                K.wrap(info.words[1], w - 10, 3).forEach((l, k) => K.text(ctx, l, x + (w >> 1), 176 + k * 10, { align: 'center' }));
                K.button(G, id, words[0], x, 218, w, 19);
            });
        },
        press(G, id) {
            if (G.params.t < 0.4 || !T.mates.includes(id)) return;
            G.session.mate = id;
            G.sfx('select');
            G.writeSave();
            G.go('garage');
        }
    };

    // What the second car earns for the team in a race.
    function matePay(session, rows, prizes) {
        const row = session.mode === 'career' && session.mate && rows.find(r => r.entry.driverId === session.mate);
        if (!row || row.retired) return null;
        return { name: driver(session.mate).name, place: row.position, pay: Math.max(10, Math.round(prizes[row.position - 1] * T.mateShare * (T.mateInfo[session.mate].pay || 1) / 10) * 10) };
    }

    // ------------------------------------------------------------------ the neon avenue

    const PINK = '#ff3aa8', BLUE = '#36c8ff', VIOLET = '#a05cff', ORANGE = '#ff8a2a', LIME = '#b8ff3a', RED = '#ff3c3c';
    const SIGNS = [['HOTEL', 'COYOTE', PINK, BLUE], ['NEON', 'CACTUS', LIME, PINK], ['STARLITE', 'DINER', BLUE, ORANGE], ['MOTEL', 'MIDNIGHT', VIOLET, PINK], ['PINK', 'TUMBLEWEED', PINK, VIOLET],
        ['COMET', 'THEATRE', ORANGE, BLUE], ['BLUE', 'LIZARD', BLUE, LIME], ['DUSTY', 'ROSE', RED, PINK]];
    const FINE = 3; // canvas pixels for one world pixel
    const kept = new Map();
    const memo = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key); };
    function sheet(w, h, paint) {
        const c = document.createElement('canvas');
        c.width = w * FINE; c.height = h * FINE;
        const g = c.getContext('2d');
        g.scale(FINE, FINE);
        g.lineJoin = g.lineCap = 'round';
        paint(g);
        return { img: c, w, h };
    }
    // One glass tube: a wide glow, a narrow one, the colour and the white hot core.
    function tube(g, color, draw, thick = 1.5) {
        for (const [wide, alpha, blur] of [[thick * 2.6, 0.22, 9], [thick * 1.5, 0.5, 4]]) {
            g.save();
            g.globalAlpha = alpha; g.shadowColor = color; g.shadowBlur = blur * FINE; g.strokeStyle = color; g.lineWidth = wide;
            draw(g);
            g.restore();
        }
        g.strokeStyle = color; g.lineWidth = thick; draw(g);
        g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = thick * 0.38; draw(g);
    }
    const word = (text, x, y, size) => g => { g.font = '900 ' + size + 'px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText(text, x, y); };

    // A hotel front: dark wall, its outline in light, two words and rows of windows.
    const front = i => memo('front' + i, () => sheet(112, 84, g => {
        const [a, b, one, two] = SIGNS[i], shape = i % 4;
        const line = c => {
            c.beginPath();
            if (shape === 0) { c.moveTo(10, 78); c.lineTo(10, 22); c.lineTo(34, 22); c.lineTo(34, 10); c.lineTo(78, 10); c.lineTo(78, 22); c.lineTo(102, 22); c.lineTo(102, 78); }
            else if (shape === 1) { c.moveTo(10, 78); c.lineTo(10, 40); c.arc(56, 40, 46, Math.PI, 0); c.lineTo(102, 78); }
            else if (shape === 2) { c.moveTo(10, 78); c.lineTo(10, 14); c.lineTo(102, 26); c.lineTo(102, 78); }
            else { c.moveTo(10, 78); c.lineTo(10, 24); c.lineTo(32, 12); c.lineTo(56, 24); c.lineTo(80, 12); c.lineTo(102, 24); c.lineTo(102, 78); }
        };
        line(g); g.closePath();
        const wall = g.createLinearGradient(0, 8, 0, 80);
        wall.addColorStop(0, '#171323'); wall.addColorStop(1, '#07060d');
        g.fillStyle = wall; g.fill();
        g.save(); line(g); g.closePath(); g.clip();
        for (let k = 0; k < 40; k++) { const x = 16 + (k * 37 % 80), y = 60 + (k % 3) * 6; g.fillStyle = k * 7 % 5 < 2 ? 'rgba(255,196,110,0.75)' : 'rgba(120,130,170,0.16)'; g.fillRect(x, y, 3, 3); }
        g.restore();
        tube(g, one, c => { line(c); c.stroke(); });
        tube(g, two, word(a, 56, 32, 13), 0.9);
        tube(g, one, word(b, 56, 47, b.length > 8 ? 11.5 : b.length > 7 ? 13 : 16), 1);
    }));
    // A palm from above, with the light of the signs on its leaves
    const palm = i => memo('palm' + i, () => sheet(52, 52, g => {
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.arc(30, 31, 17, 0, 7); g.fill();
        for (let ring = 0; ring < 2; ring++) for (let k = 0; k < 11; k++) { // two rings of feathered leaves, the upper one shorter and lighter
            const a = (k + ring / 2) / 11 * Math.PI * 2 + i, r = (ring ? 15 : 22) + (k * 5 + i) % 4, dx = Math.cos(a), dy = Math.sin(a);
            g.lineWidth = 0.9;
            for (let q = 3; q < r; q += 1.5) for (const side of [-1, 1]) {
                const w = 4.2 * Math.sin(q / r * Math.PI * 0.86 + 0.3), x = 26 + dx * q, y = 26 + dy * q;
                g.strokeStyle = ring ? '#2f5a3c' : '#1a3a28';
                g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * 2.6 - dy * side * w, y + dy * 2.6 + dx * side * w); g.stroke();
            }
            g.lineWidth = 0.7; g.strokeStyle = k % 2 ? 'rgba(255,90,180,0.55)' : 'rgba(80,190,240,0.45)';
            g.beginPath(); g.moveTo(26, 26); g.lineTo(26 + dx * r, 26 + dy * r); g.stroke();
        }
        g.fillStyle = '#2a1c14'; g.beginPath(); g.arc(26, 26, 2.6, 0, 7); g.fill();
    }));
    const pool = color => memo('pool' + color, () => sheet(150, 90, g => {
        g.translate(75, 45); g.scale(1, 0.6);
        const s = g.createRadialGradient(0, 0, 0, 0, 0, 74);
        s.addColorStop(0, color); s.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = s; g.fillRect(-75, -75, 150, 150);
    }));
    // The name of the game over the finish straight, as tall as a house
    const title = (text, on) => memo('title' + text + on, () => sheet(text.length * 25 + 30, 58, g => {
        const x = (text.length * 25 + 30) / 2;
        if (on) tube(g, text === 'RUST' ? '#ff6a1c' : '#ffd23a', word(text, x, 30, 38), 2.4);
        else { g.lineWidth = 2.4; g.strokeStyle = 'rgba(92,84,96,0.8)'; word(text, x, 30, 38)(g); }
    }));

    // Where everything stands: beside the road, never on another piece of it.
    const plans = new WeakMap();
    function plan(track) {
        if (plans.has(track)) return plans.get(track);
        const T = RTG.TILE, path = track.path, n = path.length, R = track.roadHalf, things = [];
        const mid = q => ({ x: (q.c + 0.5) * T, y: (q.r + 0.5) * T });
        const off = (x, y) => RTG.roadDistance(track, x, y); // from the edge of the nearest road
        const clear = (x, y, w, h) => {
            if (x < w || y < h || x > track.w * T - w || y > track.h * T - h) return false;
            for (let dx = -w; dx <= w; dx += w / 2) for (let dy = -h; dy <= h; dy += h / 2) if (off(x + dx, y + dy) < 12) return false;
            return track.props.every(p => !/^(pits|pitwall|stand|post|gantry|truck|tent)$/.test(p.type) || Math.abs(p.x - x) > w + p.r * 0.6 || Math.abs(p.y - y) > h + p.r * 0.6);
        };
        const apart = (x, y, far) => things.every(t => Math.hypot(t.x - x, (t.y - y) * 1.3) > far);
        const home = mid(path[0]), sign = { x: home.x - 20, y: home.y - R - 34, type: 'title' }; // above the pit lane
        things.push(sign);
        let next = 0;
        for (const [type, w, h, far, gap] of [['front', 40, 27, 47, 104], ['palm', 9, 9, 36, 60]]) for (let i = 0; i < n; i++) {
            const q = mid(path[i]), b = mid(path[(i + 1) % n]), a = Math.atan2(b.y - q.y, b.x - q.x);
            for (const side of [-1, 1]) for (const out of type === 'front' ? [far, far + 34] : [far]) {
                const flat = type === 'front' ? Math.abs(Math.sin(a)) * 14 : 0; // the fronts are wider than high
                const x = q.x - Math.sin(a) * side * (R + out + flat), y = q.y + Math.cos(a) * side * (R + out + flat);
                if (Math.abs(x - sign.x) < 210 && Math.abs(y - sign.y) < 90 || !clear(x, y, w, h) || !apart(x, y, gap)) continue;
                things.push({ x, y, type, i: next++ % SIGNS.length });
                break;
            }
        }
        plans.set(track, things);
        return things;
    }

    /** Called by racehud.js before the instruments. at(x, y): a place of the world on the view; scale: view pixels for a world pixel. */
    const wins = new WeakMap(), now = () => performance.now();
    function neon(ctx, view, race, me, at, scale, clock, calm) {
        const put = (s, p, k, dy) => ctx.drawImage(s.img, p[0] - s.w * k / 2, p[1] - s.h * k / 2 + dy * k, s.w * k, s.h * k);
        const won = Boolean(me && me.entry.human && me.finished && race.cars.every(c => c === me || !c.finished || c.finishTime >= me.finishTime));
        ctx.save();
        for (const t of plan(race.track)) {
            const p = at(t.x, t.y), far = (t.type === 'title' ? 240 : 80) * scale;
            if (p[0] < -far || p[0] > view.w + far || p[1] < -far || p[1] > view.h + far) continue;
            if (t.type === 'palm') { put(palm(t.i), p, scale, 0); continue; }
            if (t.type === 'title') {
                // RUST burns badly, GLORY only for the one who has won
                const bad = !calm && Math.sin(clock * 23) + Math.sin(clock * 7.3) > 1.45;
                const a = title('RUST', !bad), b = title('TO GLORY', won), whole = (a.w + b.w - 4) * scale, left = p[0] - whole / 2;
                put(a, [left + a.w * scale / 2, p[1]], scale, 0);
                put(b, [left + whole - b.w * scale / 2, p[1]], scale, 0);
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = bad ? 0.05 : 0.2;
                put(pool('#ff6a1c'), [left + a.w * scale / 2, p[1]], scale * 1.6, 44);
                if (won) { ctx.globalAlpha = 0.3; put(pool('#ffd23a'), [left + whole - b.w * scale / 2, p[1]], scale * 2.2, 40); }
            } else {
                const s = SIGNS[t.i], low = !calm && Math.sin(clock * 19 + t.i * 5) + Math.sin(clock * 4.1 + t.i) > 1.85;
                ctx.globalAlpha = low ? 0.6 : 1;
                put(front(t.i), p, scale * 0.76, 0);
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = low ? 0.1 : 0.3;
                put(pool(s[2]), p, scale * 1.5, 34); // its light on the ground and on the wet road
                ctx.globalAlpha = low ? 0.05 : 0.18;
                put(pool(s[3]), p, scale * 1.5, -24);
            }
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
        }
        // The winner gets it once more, across the whole picture.
        if (won && !wins.has(race)) wins.set(race, now());
        const since = won ? (now() - wins.get(race)) / 1000 : -1; // the race clock stands still by now
        if (since > 0.4) {
            const a = title('RUST', true), b = title('TO GLORY', true), k = view.w * 0.86 / (a.w + b.w - 4), left = view.w * 0.07, y = view.h * 0.3;
            ctx.globalAlpha = calm ? 1 : Math.min(1, (since - 0.4) * 2) * (since < 1.1 && Math.sin(since * 60) > 0.3 ? 0.45 : 1);
            put(a, [left + a.w * k / 2, y], k, 0);
            put(b, [left + (a.w + b.w - 4 - b.w / 2) * k, y], k, 0);
        }
        ctx.restore();
    }

    RTG.topClass = { asks, matePay, neon, plan };
    RTG.screens.mate = mate;
})(typeof window !== 'undefined' ? window : globalThis);
