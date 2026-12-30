/*
 * RUST TO GLORY - rival drivers.
 * Every driver uses the same inputs as a human and reads only public race data. A slow driver is slow because of late
 * hands, timid corners, a light foot and mistakes. How strong a field is, and how much the rivals ahead of the best human
 * let the race stay together, is decided in data.js (entry.pace, entry.clumsy, entry.band); without those fields nothing
 * here looks at who is winning. Nobody ever gets more speed than the car has.
 *
 * How it works:
 *  - Each route (main, and main + joker) becomes a ring of "gates": points on the road centre with a sideways
 *    vector and the free width at that spot. A racing line is relaxed over the gates once per track and cached.
 *  - Each driver turns that line into target speeds from the car's own stats and the surfaces under the line.
 *  - A few times per second a driver picks a lane beside the line, weighing traffic, hazards, cash and temper.
 *  - Every step: steer at a point on the chosen lane, and throttle or brake towards the target speed.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const DT = 1 / 60;
    const TILE = 96;
    const HALF = TILE / 2;
    const TAU = Math.PI * 2;
    const STRAIGHT_GATES = 8;     // gates per straight tile, 12 px apart
    const CORNER_GATES = 7;       // gates per bend
    // How an expert drives. Found by timing laps on all 30 tracks; see habits in createDriver for everybody else.
    const EXPERT = {
        edge: 4,            // px kept between the car's centre and the road edge
        corner: 1.08,       // share of the theoretical bend speed
        brake: 0.58,        // share of the full braking force relied on
        reachBase: 53,      // px and s: how far ahead the wheel is aimed
        reachTime: 0.51,
        travel: 0.985,      // steer by where the car moves (1) or where it points (0)
        turn: 0.77,         // share of the turning rate relied on
        gain: 1.88,         // steering effort
        early: 0.117        // s of looking ahead for speed changes
    };
    // Long bends of the race circuits: the aim point is far round the bend, so a strong hand would cut into the grass inside.
    const LONG = { edge: 12, gain: 1.4 };
    const JOKER_REACH = 130;      // px: closest aim point on the joker lane
    const EDGE_SPARE = 12;        // px over the usual edge a driver accepts to miss something
    const RAIL_EDGE = 13;         // px kept from solid rails and tunnel walls: half a car and a little
    const RAIL_ENTRY = 7;         // gates before the rails where a car lines up between them
    const AGILE = 0.25;           // share of the grip a driver counts on for a swerve
    const SPARE = 6;              // px a car must clear an obstacle by
    const CLEAR = 10;             // px of extra room when steering around something
    const QUIET_TIME = 5;         // s a car is left alone after somebody shot at it
    const SIDESTEP_REACH = 60;    // px: aim point when jumping out of the way of a rocket
    // Demolition derby: in the yard where the road crosses itself hot heads time their run so that they meet a car of the other
    // road. sight: px from the middle, temper: from here on, early: most s that a driver gives away, least: share of the speed
    // kept, aim: px from the prey's place when the wheel is turned at it. rest: s that a human, or this driver, is left alone after it.
    const CHARGE = { sight: 340, temper: 0.35, early: 0.9, late: 0.3, least: 0.6, aim: 150, rest: 7, own: 5, after: 9 };
    // Level crossings. margin: s left over that a driver wants before the train comes, the calmest and the boldest one.
    // gap: px from the rails to the nose of a waiting car; ease: share of the brakes used to get there.
    const RAILS = { calm: 1.5, bold: 0.45, gap: 9, ease: 0.6, sight: 430 };
    const VIEW = 400;             // px: how far away other cars are noticed
    const COMMIT = 130;           // px before an obstacle where the side to pass it is settled
    const CROSS = 6;              // cost of changing sides after that
    const DODGE = 40;             // px: closest aim point when steering around something
    // How far a trait moves a driver's skill where it applies: 1.05 in the rain is worth 0.05 * 3 = 0.15 of skill there.
    const TALENT = { pace: 3, late: 6, start: 0.2, corner: 2.5, clean: 2.5 };
    // The band, when an entry has one: gap in s to the best human where it begins and where it is at full strength, and how
    // fast a driver's tempo may change (share per s), so slowly that it looks like a race and not like waiting.
    const BAND = { from: 0.7, full: 9, change: 0.02 };
    // The match, when an entry has one: the rival's normal pace follows the best human's CLEAN pace, taken over the last three
    // laps in stretches of a sixth of a lap with the worst ones left out. One accident is therefore the human's own to win
    // back. guess: stretches the expected pace counts for at the start, change: share per s the normal pace may move.
    const MATCH = { parts: 6, keep: 18, drop: 2, guess: 2, change: 0.03, least: 0.26 };
    // A very slow human would beat a whole field like that. From this tempo down to that one the rivals move closer to `top`.
    const SLOW = { from: 0.62, full: 0.4, top: 1.04, share: 0.6 };
    // On top of it a little help by distance: from `floor` laps ahead of the best human, all of it this much further on.
    const FLOOR = { full: 0.25, change: 0.04 };
    const HOLD = 0.3;             // laps from `floor` until a front runner is down at `hold` times the human's clean pace
    const FOOT = 0.42;            // the lightest foot on a straight, however slow the driver
    const LEVER = { from: -0.1, time: 0.15, late: 0.3 };      // handbrake: tiles from the middle of the bend, s, tiles
    const EXPERT_RUN = 0.62;      // share of top speed that even a slow driver keeps before a jump over a gap
    const LEVER_CLASS = 4;        // the first class where rivals use it...
    const LEVER_USERS = 3;        // ...and how many: only the best drivers of the field have the touch
    const ROWDY = [1, 1, 0.95, 0.8, 0.8, 0.8, 0.6, 0.5, 0.5, 0.6, 0.15, 0.25];    // how rough each class races
    const DEFAULT_SURFACE = { grip: 0.8, drag: 1, accel: 1 };

    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function wrapAngle(a) {
        while (a > Math.PI) a -= TAU;
        while (a <= -Math.PI) a += TAU;
        return a;
    }
    function seededRandom(seed) {
        let s = seed >>> 0;
        return function () {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = Math.imul(s ^ (s >>> 15), 1 | s);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // ------------------------------------------------------------------ ROUTES AND RACING LINES

    function levelOf(thing) { return thing.level || 0; }

    // Can these two touch, or is one of them on a bridge above the other? On ramps the height decides, not the level.
    function heightOf(track, o) {
        if (typeof o.height === 'number') return o.height;
        return RTG.track ? RTG.track.heightAt(track, o.x, o.y, levelOf(o)) : levelOf(o);
    }
    function meets(track, a, b) { return Math.abs(heightOf(track, a) - heightOf(track, b)) < 0.5; }

    // Cells where one road passes over another. Only there does a point on the map need its level to be placed.
    function crossings(track) {
        const once = new Map(), twice = new Set();
        for (const t of track.path.concat(track.joker ? track.joker.path : [])) {
            const cell = t.r * track.w + t.c;
            if (once.has(cell) && once.get(cell) !== levelOf(t)) twice.add(cell);      // a crossing on the level is open road
            once.set(cell, levelOf(t));
        }
        return twice;
    }

    // Free road to one side of a gate, in px from the centre.
    function freeWidth(track, x, y, dx, dy, limit, level) {
        let d = 0;
        while (d < limit && RTG.roadDistance(track, x + dx * (d + 2), y + dy * (d + 2), level) <= 0) d += 2;
        return d;
    }

    function buildGates(track, tiles) {
        const gates = [], n = tiles.length, crossed = crossings(track);
        for (let i = 0; i < n; i++) {
            const prev = tiles[(i + n - 1) % n], tile = tiles[i], next = tiles[(i + 1) % n];
            const cx = tile.c * TILE + HALF, cy = tile.r * TILE + HALF;
            const ix = tile.c - prev.c, iy = tile.r - prev.r, ox = next.c - tile.c, oy = next.r - tile.r;
            const straight = ix === ox && iy === oy;
            const count = straight ? STRAIGHT_GATES : CORNER_GATES;
            const cell = tile.r * track.w + tile.c, crossing = crossed.has(cell) ? cell : -1;
            const rail = !!tile.rail || crossing >= 0;      // under a bridge the ramps are walls on both sides
            for (let k = 0; k < count; k++) {
                const u = (k + 0.5) / count;
                let x, y, tx, ty;
                if (tile.arc) {
                    const p = RTG.track.arcPoint(tile.arc, (tile.part + u) / tile.arc.m, 0);
                    x = p.x; y = p.y; tx = Math.cos(p.a); ty = Math.sin(p.a);
                } else if (straight) {
                    tx = ix; ty = iy;
                    x = cx + ix * (u - 0.5) * TILE;
                    y = cy + iy * (u - 0.5) * TILE;
                } else {
                    // Sweep around the inner corner of the tile, from the entry side to the exit side.
                    const s = Math.sin(u * Math.PI / 2), c = Math.cos(u * Math.PI / 2);
                    x = cx + (ox - ix) * HALF + (ix * s - ox * c) * HALF;
                    y = cy + (oy - iy) * HALF + (iy * s - oy * c) * HALF;
                    tx = ox * s + ix * c;
                    ty = oy * s + iy * c;
                }
                // (nx, ny) points to the driver's right.
                const g = { x, y, tx, ty, nx: -ty, ny: tx, corner: !straight || !!tile.arc, long: !!tile.arc, level: levelOf(tile), crossing,
                    lifted: tile.ramp || tile.level ? tile.main : -1, main: tile.main, held: false };
                const limit = straight ? track.roadHalf : 46;
                const edge = rail ? RAIL_EDGE : tile.arc ? LONG.edge : EXPERT.edge;
                g.spare = rail ? 0 : EDGE_SPARE;
                g.lo = -Math.max(0, freeWidth(track, x, y, -g.nx, -g.ny, limit, g.level) - edge);
                g.hi = Math.max(0, freeWidth(track, x, y, g.nx, g.ny, limit, g.level) - edge);
                g.rail = rail;
                g.gap = !!tile.gap;
                g.ramp = !!(tile.ramp || prev.ramp || next.ramp);      // on a ramp, or next to one
                gates.push(g);
            }
        }
        // The run-up to a gap: nobody lifts there, or the car falls into it.
        gates.forEach(function (g, i) { if (g.gap) for (let k = 0; k * 12 < 260; k++) gates[(i - k + 2 * gates.length) % gates.length].run = true; });
        // Rails begin abruptly, often right after a bend: be between them well before, and stay so a little after.
        const m = gates.length;
        for (let i = 0; i < m; i++) {
            if (!gates[i].rail) continue;
            for (let k = -RAIL_ENTRY; k <= 2; k++) {
                const g = gates[(i + k + m) % m];
                if (g.rail) continue;
                const free = track.roadHalf - RAIL_EDGE + 2 * Math.max(0, Math.abs(k) - 3);
                g.lo = Math.max(g.lo, -free);
                g.hi = Math.min(g.hi, free);
                g.spare = 0;
            }
        }
        return gates;
    }

    // Narrow the usable road beside hazards, so the ideal line already bends around them.
    function avoidHazards(track, gates) {
        for (const h of track.hazards || []) {
            for (const g of gates) {
                if (g.crossing >= 0 && g.level !== levelOf(h)) continue;
                const dx = h.x - g.x, dy = h.y - g.y;
                const along = Math.abs(dx * g.tx + dy * g.ty), side = dx * g.nx + dy * g.ny;
                if (along > 90 || Math.abs(side) > HALF) continue;
                const room = h.r + 5 - Math.max(0, along - h.r) * 0.35;
                if (room <= 0) continue;
                const left = side - room - g.lo, right = g.hi - side - room;
                if (Math.max(left, right) < 6) continue;      // it fills the road: drive straight over
                if (left > right) g.hi = Math.min(g.hi, side - room); else g.lo = Math.max(g.lo, side + room);
            }
        }
    }

    // Curvature through three points, positive when the road bends right.
    function curvature(ax, ay, bx, by, cx, cy) {
        const x1 = cx - bx, y1 = cy - by, x2 = ax - bx, y2 = ay - by, x3 = cx - ax, y3 = cy - ay;
        const len = Math.sqrt((x1 * x1 + y1 * y1) * (x2 * x2 + y2 * y2) * (x3 * x3 + y3 * y3));
        return len > 1e-6 ? 2 * (x1 * y2 - x2 * y1) / len : 0;
    }

    // Relax the line until curvature changes evenly along it: wide in, late over the apex, wide out.
    // Coarse passes first, because long bends settle very slowly on neighbouring gates alone.
    function relaxLine(gates) {
        const n = gates.length;
        const X = new Float64Array(n), Y = new Float64Array(n), off = new Float64Array(n);
        const place = function (i, o) {
            const g = gates[i];
            off[i] = clamp(o, g.lo, g.hi);
            X[i] = g.x + g.nx * off[i];
            Y[i] = g.y + g.ny * off[i];
        };
        const adjust = function (p, i, q, want) {
            const g = gates[i], dx = X[q] - X[p], dy = Y[q] - Y[p];
            const cross = g.nx * dy - g.ny * dx;
            if (Math.abs(cross) < 1e-6) return;
            const o = -((g.x - X[p]) * dy - (g.y - Y[p]) * dx) / cross;       // on the straight from p to q
            const x = g.x + g.nx * (o + 0.05), y = g.y + g.ny * (o + 0.05);
            const slope = curvature(X[p], Y[p], x, y, X[q], Y[q]) / 0.05;
            place(i, Math.abs(slope) > 1e-9 ? o + want / slope : o);
        };
        for (let i = 0; i < n; i++) place(i, 0);
        for (let step = 16; step >= 1; step >>= 1) {
            const m = Math.floor(n / step), at = function (k) { return ((k % m + m) % m) * step; };
            for (let pass = 0; pass < 60 * Math.sqrt(step) + (step === 1 ? 60 : 0); pass++) {
                for (let k = 0; k < m; k++) {
                    const a = at(k - 2), b = at(k - 1), i = at(k), c = at(k + 1), d = at(k + 2);
                    const before = curvature(X[a], Y[a], X[b], Y[b], X[i], Y[i]);
                    const after = curvature(X[i], Y[i], X[c], Y[c], X[d], Y[d]);
                    const lb = Math.hypot(X[i] - X[b], Y[i] - Y[b]), lc = Math.hypot(X[i] - X[c], Y[i] - Y[c]);
                    adjust(b, i, c, (lc * before + lb * after) / (lb + lc));
                }
            }
            for (let k = 0; k < m; k++) {
                const a = at(k), b = at(k + 1), span = (b - a + n) % n;
                for (let j = 1; j < span; j++) place((a + j) % n, lerp(off[a], off[b], j / span));
            }
        }
        return off;
    }

    function buildRoute(track, tiles) {
        const gates = buildGates(track, tiles);
        avoidHazards(track, gates);
        const off = relaxLine(gates), n = gates.length;
        const route = { n, gates, off, s: new Float64Array(n), ds: new Float64Array(n), kappa: new Float64Array(n),
            surface: [], ground: [], corner: new Int16Array(n), length: 0, hazards: [], cash: [], other: null,
            columns: track.w, crossed: crossings(track), eight: track.arena ? track.path.length : 0 };
        const px = function (i) { return gates[i].x + gates[i].nx * off[i]; };
        const py = function (i) { return gates[i].y + gates[i].ny * off[i]; };
        const raw = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            const a = (i + n - 1) % n, b = (i + 1) % n;
            raw[i] = curvature(px(a), py(a), px(i), py(i), px(b), py(b));
            route.s[i] = route.length;
            route.length += Math.hypot(gates[b].x - gates[i].x, gates[b].y - gates[i].y);
            route.ds[i] = Math.hypot(px(b) - px(i), py(b) - py(i));
            const name = RTG.surfaceAt(track, px(i), py(i), gates[i].level);
            route.ground.push(name);
            route.surface.push(RTG.SURFACES && RTG.SURFACES[name] || DEFAULT_SURFACE);
        }
        // Tyres average the bend over a car length, so single-gate spikes do not matter.
        for (let i = 0; i < n; i++) {
            route.kappa[i] = (raw[(i + n - 1) % n] + 2 * raw[i] + raw[(i + 1) % n]) / 4;
        }
        // Number of the bend each gate leads into; consecutive corner tiles count as one bend.
        let id = 0;
        for (let i = n - 1; i >= 0; i--) {
            if (gates[i].corner && !gates[(i + 1) % n].corner) id++;
            route.corner[i] = id;
            // Bends that end right at the rails of a bridge or tunnel.
            const after = gates[(i + 1) % n];
            gates[i].held = gates[i].corner && (after.corner ? after.held : after.rail);
        }
        for (let i = n - 1; i >= 0 && !gates[i].corner; i--) route.corner[i] = id;
        const pin = function (list, into) {
            (list || []).forEach(function (o, index) {
                const spot = pinTo(route, o);
                if (!spot) return;
                into.push(Object.assign(spot, { index, type: o.type, r: o.r || 0, x: o.x, y: o.y, drop: false }));
            });
        };
        pin(track.hazards, route.hazards);
        pin(track.cash, route.cash);
        return route;
    }

    // Where something on the ground lies along a route, or null when it is beside it.
    function pinTo(route, o) {
        const i = nearestGate(route, o.x, o.y, levelOf(o)), g = route.gates[i];
        const side = (o.x - g.x) * g.nx + (o.y - g.y) * g.ny;
        if (Math.hypot(o.x - g.x, o.y - g.y) > HALF + 4) return null;
        return { side, gate: i, s: route.s[i] + (o.x - g.x) * g.tx + (o.y - g.y) * g.ty };
    }

    // In a crossing only the road on the right level counts.
    // With node (where a car is in the race): from the ground, no ramp or bridge that belongs to another part of the lap.
    function nearestGate(route, x, y, level, node) {
        const cell = Math.floor(y / TILE) * route.columns + Math.floor(x / TILE), crossed = route.crossed.has(cell);
        let best = 0, bestDist = Infinity;
        for (let i = 0; i < route.n; i++) {
            const g = route.gates[i];
            if (crossed && g.crossing === cell && g.level !== level) continue;
            if (node >= 0 && !level && g.lifted >= 0 && Math.abs(g.lifted - node) > 2) continue;
            if (node >= 0 && route.eight) {     // a figure of eight: not the road of the other half of the lap
                const far = Math.abs(g.main - node);
                if (Math.min(far, route.eight - far) > route.eight / 4) continue;
            }
            const d = (g.x - x) * (g.x - x) + (g.y - y) * (g.y - y);
            if (d < bestDist) { bestDist = d; best = i; }
        }
        return best;
    }

    // Direction (1 right, -1 left) of the first bend of each hairpin, by path index; 0 elsewhere. A hairpin is two bends
    // the same way with at most one straight tile between them.
    function findHairpins(path) {
        const n = path.length;
        const turns = path.map(function (b, i) {
            const a = path[(i + n - 1) % n], c = path[(i + 1) % n];
            if (b.arc) return 0;
            return Math.sign((b.c - a.c) * (c.r - b.r) - (b.r - a.r) * (c.c - b.c));
        });
        return turns.map(function (turn, i) {
            const next = turns[(i + 1) % n];
            return turn && (next === turn || !next && turns[(i + 2) % n] === turn) ? turn : 0;
        });
    }

    const plans = new WeakMap();
    function planOf(track) {
        let plan = plans.get(track);
        if (plan) return plan;
        const main = track.path.map(function (t, i) { return Object.assign({}, t, { main: i }); });
        plan = { routes: [buildRoute(track, main)], hairpins: findHairpins(track.path) };
        if (track.joker) {
            const j = track.joker, n = main.length, tiles = [];
            for (let i = j.to; i !== j.from; i = (i + 1) % n) tiles.push(main[i]);
            tiles.push(main[j.from]);
            for (const t of j.path) tiles.push(Object.assign({}, t, { main: -1 }));
            plan.routes.push(buildRoute(track, tiles));
            // Where a gate of one route lies on the other one; -1 where they are apart.
            plan.routes.forEach(function (route, k) {
                const twin = plan.routes[1 - k];
                route.other = route.gates.map(function (g) {
                    const i = nearestGate(twin, g.x, g.y, g.level);
                    return Math.hypot(twin.gates[i].x - g.x, twin.gates[i].y - g.y) < 30 ? i : -1;
                });
            });
        }
        plans.set(track, plan);
        return plan;
    }

    // The ideal line of a track as points in driving order, for the help painted on the road: { x, y, a, bend } with bend 1 right,
    // -1 left, 0 straight on.
    RTG.racingLine = function (track) {
        const route = planOf(track).routes[0], n = route.n;
        const at = function (i) { const k = (i + n) % n, g = route.gates[k], o = route.off[k]; return { x: g.x + g.nx * o, y: g.y + g.ny * o }; };
        return route.gates.map(function (g, i) {
            const p = at(i), a = at(i - 1), b = at(i + 1);
            return { x: p.x, y: p.y, a: Math.atan2(b.y - a.y, b.x - a.x), side: route.off[i], corner: g.corner, bend: Math.abs(route.kappa[i]) < 1 / 420 ? 0 : Math.sign(route.kappa[i]) };
        });
    };

    // ------------------------------------------------------------------ SPEED TARGETS

    // Fastest speed around a bend: held back by tyre grip and by how fast the car can turn its nose, both of which
    // fade towards top speed.
    function bendSpeed(stats, surface, kappa) {
        const H = RTG.HANDLING, loose = clamp((1 - surface.grip) / H.looseRange, 0, 1);
        const grip = stats.grip * surface.grip * (1 - H.looseGripLoss * loose);
        let low = 20, high = stats.top * 1.3;
        for (let pass = 0; pass < 12; pass++) {
            const v = (low + high) / 2, pace = v / stats.top;
            const side = grip * H.gripFade(pace);
            const turn = stats.turn * EXPERT.turn * H.turnFade(pace);
            if (v * v * kappa < side && v * kappa < turn) low = v; else high = v;
        }
        return low;
    }

    // Target speed at each gate for a driver with these habits there, looking back from every bend to where braking must start.
    function speedTargets(route, stats, habit) {
        const H = RTG.HANDLING, n = route.n, v = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            const surface = route.surface[i], bend = Math.abs(route.kappa[i]);
            let limit = bendSpeed(stats, surface, bend);
            // Timid drivers also lift where the car would take the bend flat out.
            if (bend > 1 / 420) limit = Math.min(limit, stats.top / Math.sqrt(surface.drag) * 1.03);
            v[i] = bend > 1 / 420 ? limit * habit[i].cornerPace : stats.top * 1.4;
        }
        // No brakes in the air: the speed for a bend after a jump must be right before take-off.
        const flying = new Uint8Array(n), pace = stats.top * 0.95;
        for (const h of route.hazards) {
            const side = route.off[h.gate] * habit[h.gate].lineShare;
            if (h.type !== 'jump') continue; // it reaches over the whole road
            let left = h.r + pace * 2 * (H.jumpLift + H.jumpLiftPace * pace) / H.gravity;
            for (let i = h.gate; left > 0; i = (i + 1) % n) { flying[i] = 1; left -= route.ds[i]; }
        }
        for (let k = 2 * n - 1; k >= 0; k--) {
            const i = k % n, next = v[(i + 1) % n], surface = route.surface[i];
            if (flying[i]) { v[i] = Math.min(v[i], next); continue; }
            const drag = stats.accel * surface.drag * next * next / (stats.top * stats.top);
            const decel = (stats.brake * (H.brakeBase + H.brakeGrip * Math.min(1, surface.grip)) + drag) * habit[i].brakePace;
            v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * decel * route.ds[i]));
        }
        return { v, boost: stats.nitro > 0 ? boostValue(route, stats, v) : null };
    }

    // Seconds won by opening a bottle at each gate, as a share of the best spot on the lap. Found by driving the
    // speed targets with and without the bottle until both cars are equally fast again.
    function boostValue(route, stats, v) {
        const H = RTG.HANDLING, n = route.n, normal = new Float64Array(n), value = new Float64Array(n);
        const next = function (speed, i, power) {
            const surface = route.surface[i];
            const drag = stats.accel * surface.accel * surface.drag * speed * speed / (stats.top * stats.top);
            const gain = stats.accel * surface.accel * power - drag;
            return Math.min(v[(i + 1) % n], Math.sqrt(Math.max(400, speed * speed + 2 * gain * route.ds[i])));
        };
        let speed = stats.top * 0.5;
        for (let k = 0; k < 2 * n; k++) {
            normal[k % n] = speed;
            speed = next(speed, k % n, 1);
        }
        let best = 0;
        for (let i = 0; i < n; i++) {
            let fast = normal[i], time = 0, won = 0;
            for (let k = 0; k < n && (time < H.nitroTime || fast > normal[(i + k) % n] + 1); k++) {
                const j = (i + k) % n;
                won += route.ds[j] / normal[j] - route.ds[j] / fast;
                time += route.ds[j] / fast;
                fast = next(fast, j, time < H.nitroTime ? H.nitroPower : 1);
            }
            value[i] = won;
            best = Math.max(best, won);
        }
        for (let i = 0; i < n; i++) value[i] = best > 0 ? value[i] / best : 0;
        return value;
    }

    // ------------------------------------------------------------------ WHERE EVERYBODY IS

    // Shared by all drivers of a race and refreshed once per step.
    const fields = new WeakMap();
    function fieldOf(race, plan) {
        let field = fields.get(race);
        if (!field) {
            field = { clock: -1, spots: race.cars.map(function (car) {
                return { route: 0, i: nearestGate(plan.routes[0], car.x, car.y, levelOf(car)), s: 0, side: 0 };
            }), drops: [], known: new Map(),
            // How often each car was shot at, and when last. Rivals share the trouble out evenly with this.
            attacks: race.cars.map(function () { return 0; }), attackTime: race.cars.map(function () { return -99; }),
            charged: race.cars.map(function () { return -99; }) };     // derby: when somebody last drove at each car
            fields.set(race, field);
        }
        const clock = race.time - race.countdown;
        if (clock !== field.clock) {
            field.clock = clock;
            for (let k = 0; k < race.cars.length; k++) locate(plan, field.spots[k], race.cars[k]);
            if (race.objects && (race.objects.length || field.drops.length)) pinDrops(race, plan, field);
        }
        return field;
    }

    // Oil, spikes and mines that cars have laid, pinned to the routes once each.
    function pinDrops(race, plan, field) {
        field.drops.length = 0;
        for (const o of race.objects) {
            if (o.front) continue;
            let drop = field.known.get(o.id);
            if (!drop) {
                drop = { id: o.id, type: o.type, r: RTG.HANDLING.weapons[o.type].r, x: o.x, y: o.y, drop: true,
                    pins: plan.routes.map(function (route) { return pinTo(route, o); }) };
                field.known.set(o.id, drop);
            }
            field.drops.push(drop);
        }
    }

    function locate(plan, spot, car) {
        let route = plan.routes[spot.route];
        if (plan.routes.length > 1) {
            // car.jokerNode is only a hint; without it the car is matched to whichever route it is on.
            if (spot.route === 1 && !spot.wantJoker && route.other[spot.i] >= 0) {
                spot.i = route.other[spot.i];
                spot.route = 0;
                route = plan.routes[0];
            }
        }
        let best = spot.i, bestDist = Infinity;
        for (let d = -3; d <= 5; d++) {
            const i = (spot.i + d + route.n) % route.n, g = route.gates[i];
            const dist = (g.x - car.x) * (g.x - car.x) + (g.y - car.y) * (g.y - car.y);
            if (dist < bestDist) { bestDist = dist; best = i; }
        }
        if (bestDist > 62 * 62) {
            // Lost: put back on the road, far off it, or on the other route.
            for (let k = 0; k < plan.routes.length; k++) {
                const i = nearestGate(plan.routes[k], car.x, car.y, levelOf(car), car.node), g = plan.routes[k].gates[i];
                const dist = Math.pow(g.x - car.x, 2) + Math.pow(g.y - car.y, 2);
                if (dist < bestDist - 1) { bestDist = dist; best = i; spot.route = k; }
            }
            route = plan.routes[spot.route];
        }
        const g = route.gates[best], dx = car.x - g.x, dy = car.y - g.y;
        spot.i = best;
        spot.side = dx * g.nx + dy * g.ny;
        spot.s = route.s[best] + dx * g.tx + dy * g.ty;
    }

    // ------------------------------------------------------------------ THE DRIVER

    RTG.createDriver = function (race, carIndex, seed) {
        const car = race.cars[carIndex], stats = car.stats, track = race.track;
        const plan = planOf(track);
        const random = seededRandom((seed || 1) * 7919 + carIndex * 104729);
        const trait = function (v, fallback) { return clamp(typeof v === 'number' && v === v ? v : fallback, 0, 1); };
        const skill = trait(car.entry.skill, 0.6);
        const temper = trait(car.entry.aggression, 0.5);
        const steady = trait(car.entry.consistency, 0.7);
        const slack = 1 - skill;

        // --- talents: what this driver is good at, from entry.trait. Each one moves the skill up where it applies, less the
        // average of the rivals in the race, so the field as a whole stays as strong as it was. Without a trait: no change.
        const talented = !car.entry.human && !!car.entry.trait;
        const rivals = race.cars.filter(function (c) { return !c.entry.human; });
        function edge(worth) {
            if (!talented) return 0;
            let sum = 0;
            for (const c of rivals) if (c.entry.trait) sum += worth(c.entry.trait);
            return worth(car.entry.trait) - sum / rivals.length;
        }
        const over1 = function (v) { return typeof v === 'number' && v === v ? v - 1 : 0; };
        const cornerEdge = TALENT.corner * edge(function (t) { return over1(t.corner); });
        const cleanEdge = TALENT.clean * edge(function (t) { return over1(t.clean); });
        const lateEdge = race.laps > 1 ? TALENT.late * edge(function (t) { return over1(t.late); }) : 0;
        const calm = clamp(steady + cleanEdge, 0, 1);

        // --- the field's strength, from data.js: 1, 0 and 0 when an entry does not say
        const number = function (v, fallback) { return typeof v === 'number' && v === v ? v : fallback; };
        const pace = clamp(number(car.entry.pace, 1), 0.3, 1);        // share of the car's speed this driver dares to use
        const clumsy = clamp(number(car.entry.clumsy, 0), 0, 1);      // extra chance of a real mistake per bend
        const band = car.entry.human ? 0 : clamp(number(car.entry.band, 0), 0, 0.5);     // tempo given up when far ahead of the humans
        const match = car.entry.human || !race.cars.some(function (c) { return c.entry.human; }) ? 0 : clamp(number(car.entry.match, 0), 0, 2);    // times the human's clean pace, 0: no match
        const expect = clamp(number(car.entry.expect, 1), 0.2, 1.2);   // tempo of a rival as fast as the human is thought to be
        const floor = number(car.entry.floor, 0), limit = clamp(number(car.entry.limit, 0), 0, 0.5), hold = clamp(number(car.entry.hold, 0), 0, 1);     // laps, share of the tempo
        const part = track.path.length / MATCH.parts, humans = race.cars.filter(function (c) { return c.entry.human; });
        const own = { done: 0, last: 0, times: [], tempo: [] };
        const watched = humans.map(function () { return { done: 0, last: 0, times: [], seen: 0, same: new Array(MATCH.guess).fill(expect) }; });
        let normal = match ? clamp(matched(expect), MATCH.least, pace) : pace;
        const sleepy = number(car.entry.slow, 0);          // s late at the lights; such a driver also lets everybody past
        let tell = 0;                                      // s of the three blinks (car.tell) before this driver spins
        let tempo = normal, blunder = 0, blunderTime = 0, blunderSide = 1;

        // How this driver handles the car with the skill moved by `shift`.
        function habits(shift) {
            const slack = 1 - clamp(skill + shift, 0, 1), bendSlack = 1 - clamp(skill + shift + cornerEdge, 0, 1);
            return {
                cornerPace: EXPERT.corner - 0.24 * bendSlack,
                brakePace: EXPERT.brake * (1 - 0.45 * bendSlack),
                lineShare: 1 - 0.45 * (1 - clamp(skill + cornerEdge, 0, 1)),     // how much of the ideal line is used
                nerve: 1 - 0.34 * bendSlack,                       // throttle held through a bend
                push: 1 - 0.07 * slack,                            // throttle held on the straight
                wander: 13 * slack + 3 * (1 - calm),               // px of untidy driving
                react: Math.round(3 + 9 * slack),                  // steps between decisions
                throttleLag: 0.3 * slack,                          // s from brake to full power
                errorRate: (1 - calm) * (0.05 + 0.13 * slack)      // chance of a mistake per bend
            };
        }
        // Skill moved by the ground, the weather and the climb at each gate.
        function groundEdge(route) {
            const known = {};
            return route.gates.map(function (g, i) {
                const name = route.ground[i], climbing = g.ramp || track.theme === 'mountain', key = name + climbing;
                if (known[key] === undefined) known[key] = TALENT.pace * edge(function (t) {
                    const surface = t.surface || {}, weather = t.weather || {};
                    return over1(surface[name]) + over1(weather[track.weather]) + (track.darkNight ? over1(weather.night) : 0) +
                        (climbing ? over1(t.climb) : 0);
                });
                return known[key];
            });
        }
        // One plan per part of the race: first lap, middle laps, last lap. They only differ for early and late drivers.
        // The first lap counts less than the last: places lost in the opening scramble are hard to win back.
        const parts = (lateEdge ? [-lateEdge * TALENT.start, 0, lateEdge] : [0]).map(function (late) {
            return plan.routes.map(function (route) {
                const known = {}, habit = groundEdge(route).map(function (shift) {
                    return known[shift] || (known[shift] = habits(shift + late));
                });
                const drive = speedTargets(route, stats, habit);
                drive.habit = habit;
                return drive;
            });
        });
        let targets = parts[0], traits = targets[0].habit[0];      // those in force right now
        const phaseA = random() * TAU, phaseB = random() * TAU;
        const startDelay = sleepy + 0.04 + slack * (0.12 + 0.35 * random()) + (1 - steady) * 0.12 * random();
        const input = { throttle: 0, brake: 0, steer: 0, nitro: false, handbrake: false, fire: false, drop: false, cycle: false };
        const H = RTG.HANDLING;
        const seen = [];                                       // cars worth thinking about, refreshed per decision
        for (let i = 0; i < race.cars.length; i++) seen.push({ car: null, ahead: 0, side: 0, shift: 0, pace: 0, gate: 0, near: false });

        const spotted = new Set();
        const dangers = [];                                    // things on the road worth avoiding, likewise
        let railWait = false, railGo = 0, railDash = false;     // waiting for the train; s until this driver wakes up after it; on the way across
        let clock = 0, dangerCount = 0, wait = carIndex % traits.react, seenCount = 0;
        let seenRoute = 0;                                     // the route that seen, dangers and bend belong to
        let lane = null, laneWanted = 0;                       // px beside the racing line
        let bend = -1, bendPace = 1, bendWide = 0, fumble = 0; // this bend's form and mistakes
        let swerveSpeed = Infinity;                            // highest speed that still allows the swerve ahead
        let nextShot = 0, alarm = 0, evadeLane = 0, runForIt = false, sidestep = false;
        const shotsLoaded = shotsLeft();
        let caution = 1;                                       // speed factor near a hazard that caught us before
        let aimX = 0, aimY = 0;                                // the point the car is steered at
        let lever = 0, leverTurn = 0, leverTile = -1;          // s left of the pull, its direction, and its hairpin
        let lag = 0, slow = 0, reverse = 0, reverseSteer = 1, heldUp = 0;
        // Bends with oil that caught this driver before: the next lap is taken with more care.
        const wary = (track.hazards || []).map(function () { return 0; });
        // Willingness to lean on others. Highest in the folk racing classes and in the scramble of the first lap.
        const rowdy = clamp(temper * 1.4 - 0.2, 0, 1) * (ROWDY[car.entry.classId] || 0.6);
        let rough = rowdy;
        const leverUser = car.entry.classId >= LEVER_CLASS && !RTG.isKart(car.entry.classId) && race.cars.filter(function (c) {
            return !c.entry.human && c !== car && trait(c.entry.skill, 0.6) > skill;
        }).length < LEVER_USERS;
        const jokerLap = track.joker ? pickJokerLap() : -1;

        function pickJokerLap() {
            if (race.laps < 2) return 0;
            // Hotheads go early to escape the pack, patient drivers wait for a gap later on.
            const late = clamp(0.6 - temper * 0.35 + (random() - 0.5) * 0.95, 0, 0.999);
            return 1 + Math.floor(late * (race.laps - 1));
        }

        // Racing line offset for this driver: beginners stay nearer the middle of the road.
        function lineAt(route, i) { return route.off[i] * traits.lineShare; }

        function pathSide(route, i, shift) {
            const g = route.gates[i];
            return clamp(lineAt(route, i) + shift, g.lo, g.hi);
        }

        function gapAhead(route, from, to) {
            let d = to - from;
            if (d < -route.length / 2) d += route.length; else if (d > route.length / 2) d -= route.length;
            return d;
        }

        // Distances are measured along the road, so a car on the bridge above is far away here and never in the way.
        function look(field, spot, route) {
            seenCount = 0;
            for (let k = 0; k < race.cars.length; k++) {
                if (k === carIndex) continue;
                const other = race.cars[k], where = field.spots[k];
                if (Math.abs(other.x - car.x) > VIEW || Math.abs(other.y - car.y) > VIEW || other.ghost > 0) continue;
                let i = where.i, s = where.s, side = where.side;
                if (where.route !== spot.route) {
                    i = plan.routes[where.route].other[i];
                    if (i < 0) continue;
                    const g = route.gates[i];
                    s = route.s[i] + (other.x - g.x) * g.tx + (other.y - g.y) * g.ty;
                    side = (other.x - g.x) * g.nx + (other.y - g.y) * g.ny;
                }
                const ahead = gapAhead(route, spot.s, s);
                if (ahead < -220 || ahead > VIEW) continue;
                const entry = seen[seenCount++], g = route.gates[i];
                entry.car = other;
                entry.gate = i;
                entry.ahead = ahead;
                entry.side = side;
                entry.shift = side - lineAt(route, i);      // it will most likely keep this distance from the line
                entry.pace = other.vx * g.tx + other.vy * g.ty;
            }
        }

        // List what lies on the road within sight. Beginners look less far ahead and sometimes miss things altogether.
        function watchRoad(field, spot, route, speed) {
            const sight = 70 + 230 * skill;
            dangerCount = 0;
            const add = function (o, pin, need, cost) {
                const ahead = gapAhead(route, spot.s, pin.s);
                if (ahead < -10 || ahead > sight) return;
                const d = dangers[dangerCount] || (dangers[dangerCount] = {});
                dangerCount++;
                d.x = o.x; d.y = o.y;
                d.ahead = ahead;
                d.side = pin.side; d.gate = pin.gate; d.s = pin.s;
                d.need = need; d.cost = cost;
                // Water and ruts only cost a little speed: worth a wider lane, not a swerve.
                d.solid = o.type !== 'jump' && o.type !== 'puddle' && o.type !== 'rut';
                d.wary = o.drop === false ? wary[o.index] : 0;
            };
            for (const h of route.hazards) {
                if (h.type === 'jump' || h.type === 'boost' || (h.type === 'oil' && !wary[h.index] && overlooks(h.index))) continue;
                add(h, h, h.r + 3 + 4 * wary[h.index], h.type === 'oil' ? 4 : 1.6);
            }
            for (let k = 0; k < seenCount; k++) {
                const o = seen[k];
                if (o.pace < 30 && o.ahead > 0) add(o.car, { side: o.side, gate: o.gate, s: spot.s + o.ahead }, (stats.hitWid + o.car.stats.hitWid) / 2 + 2, 4);
            }
            for (const o of field.drops) {
                const pin = o.pins[spot.route];
                if (!pin || overlooks(o.id + 50)) continue;
                if (car.hitImmune > gapAhead(route, spot.s, pin.s) / Math.max(60, speed) + 0.1) continue;     // harmless for now
                add(o, pin, o.r + stats.wid / 2 + 2, o.type === 'oil' ? 8 : 9);
            }
        }

        // Decided once per lap for each thing, and what has been seen is remembered on the next laps.
        function overlooks(id) {
            if (spotted.has(id)) return false;
            const h = Math.sin((id + 1) * 12.9898 + (carIndex + 1) * 78.233 + car.lap * 37.719) * 43758.5453;
            if (h - Math.floor(h) < 0.4 * slack + 0.08 * (1 - steady)) return true;
            spotted.add(id);
            return false;
        }

        // Pick a lane. Cost 1 is about 24 px beside the line.
        function chooseLane(spot, route, speed) {
            const i = spot.i, wanted = targets[spot.route].v[i];
            const myPace = Math.min(stats.top, Math.max(speed, Math.min(wanted, speed + stats.accel * 0.5)));
            let best = 0, bestCost = Infinity;
            for (let c = -6; c <= 6; c++) {
                const shift = c * 8;
                let cost = shift * shift / 1500 + Math.abs(shift) / 80 + Math.abs(shift - lane) / 100;
                for (let k = 0; k < seenCount; k++) {
                    const o = seen[k], side = pathSide(route, o.gate, shift);
                    const touch = (stats.hitWid + o.car.stats.hitWid) / 2, need = touch + 5 - 4 * rough;
                    const len = (stats.hitLen + o.car.stats.hitLen) / 2;
                    let apart = Math.abs(side - o.side);
                    if (Math.abs(o.ahead) < len + 3) {
                        // Alongside: leave room, and never plan a path through the other car.
                        if (apart < need) cost += (5 - 2.5 * rough) * (need - apart) / need;
                        if ((side - o.side) * (spot.side - o.side) < 0) cost += 4;
                    } else if (o.ahead > 0) {
                        const closing = myPace - o.pace;
                        // What counts is the room further on, when the two cars are level.
                        const later = (o.gate + 4 + Math.round(o.ahead / 20)) % route.n;
                        apart = (apart + 2 * Math.abs(pathSide(route, later, shift) - pathSide(route, later, o.shift))) / 3;
                        if (apart < need && closing > -5) {
                            const reach = 45 + 40 * temper + closing * (1.1 + 0.5 * skill);
                            const near = clamp(1 - (o.ahead - len) / reach, 0, 1);
                            cost += 7 * (need - apart) / need * near * clamp((closing + 5) / 25, 0.15, 1);
                        }
                    } else if (o.ahead > -60 && o.pace > speed - 8) {
                        // A car behind: hotheads cover its lane, polite drivers leave the door open.
                        const cover = clamp(1 - Math.abs(side - o.side) / 26, 0, 1);
                        cost -= cover * (temper - 0.45) * (temper > 0.45 ? 1 : 0.9) * (sleepy ? 8 : 1);
                    }
                }
                for (let k = 0; k < dangerCount; k++) {
                    const d = dangers[k], need = d.need + 6;
                    const off = pathSide(route, d.gate, shift) - d.side, apart = Math.abs(off);
                    // Changing one's mind about left or right just before it is the surest way to hit it.
                    if (d.solid && d.ahead < COMMIT && off * (spot.side - d.side) < 0) cost += CROSS * (1 - d.ahead / COMMIT);
                    if (apart < need) cost += d.cost * ((need - apart) / need + (apart < d.need ? 0.4 : 0));
                }
                for (const p of route.cash) {
                    if (race.cash[p.index] && race.cash[p.index].taken) continue;
                    const ahead = gapAhead(route, spot.s, p.s);
                    if (ahead < 5 || ahead > 170) continue;
                    if (Math.abs(pathSide(route, p.gate, shift) - p.side) < 14) cost -= 0.55;
                }
                if (cost < bestCost) { bestCost = cost; best = shift; }
            }
            return best;
        }

        // Called when a new bend comes up: decide how well this one is going to be driven.
        function meetBend(route, i) {
            bend = route.corner[i];
            bendWide = 0;
            bendPace = 1 - (1 - calm) * 0.07 * random();
            let pressure = 0;
            for (let k = 0; k < seenCount; k++) if (seen[k].ahead < 0 && seen[k].ahead > -60) pressure = 1;
            const slip = clumsy > 0 && random() < clumsy;
            if (!slip && random() > traits.errorRate * (1 + 0.8 * pressure)) return;
            if (slip) {
                // Seen from outside: ploughs straight on into the grass, or throws the tail out and loses it.
                blunder = random() < 0.55 ? 1 : 2;
                car.slips = (car.slips || 0) + 1;
                if (sleepy) tell = 0.6;
                blunderTime = blunder === 1 ? 0.7 + 0.5 * random() : 0.6 + 0.4 * random();
                blunderSide = Math.sign(route.kappa[i]) || 1;
                return;
            }
            const kind = random();
            if (kind < 0.45) bendPace = 1.12 + 0.16 * random();           // brakes too late and runs wide
            else if (kind < 0.75) bendWide = 14 + 12 * random();          // misses the apex
            else fumble = 0.25 + 0.35 * random();                         // lifts in a panic
        }

        function chooseRoute(spot) {
            if (!track.joker) return;
            const from = track.joker.from, n = track.path.length;
            if (spot.route === 1) {
                const past = (car.node - from + n) % n, span = (track.joker.to - from + n) % n;
                const missed = !(car.jokerNode >= 0) && past > 0 && past < span;
                if (car.jokerDone || missed) spot.wantJoker = false;
                return;
            }
            if (car.jokerDone) return;
            const away = (from - car.node + n) % n;
            if (away < 1 || away > 2) return;
            const last = car.lap >= race.laps - 1;
            if (last || car.lap >= jokerLap || (car.lap >= Math.max(1, jokerLap - 1) && heldUp > 2)) {
                const i = plan.routes[0].other[spot.i];
                if (i < 0) return;
                spot.route = 1;
                spot.wantJoker = true;
                spot.i = i;
                const g = plan.routes[1].gates[i];
                spot.s = plan.routes[1].s[i] + (car.x - g.x) * g.tx + (car.y - g.y) * g.ty;
            }
        }

        function update() {
            const field = fieldOf(race, plan), spot = field.spots[carIndex];
            input.nitro = input.fire = input.drop = input.cycle = input.handbrake = false;
            if (race.phase === 'countdown') {
                input.throttle = race.countdown < 1.2 ? 0.7 : 0.2;
                input.brake = input.steer = 0;
                return input;
            }
            clock += DT;
            if (clock < startDelay) {
                input.throttle = 0;
                return input;
            }
            for (const e of race.events) if (e.type === 'oil' && e.car === carIndex) remember(plan.routes[spot.route], spot);
            chooseRoute(spot);
            if (lateEdge) targets = parts[car.lap === 0 ? 0 : car.lap < race.laps - 1 ? 1 : 2];
            const route = plan.routes[spot.route], target = targets[spot.route];
            traits = target.habit[spot.i];
            const i = spot.i, gate = route.gates[i], speed = Math.hypot(car.vx, car.vy);
            if (lane === null) lane = laneWanted = spot.side - lineAt(route, i);     // start from the grid slot

            // What a driver has noted is stored by gate number, and those mean nothing on the other route: look again.
            if (spot.route !== seenRoute) {
                seenRoute = spot.route;
                seenCount = dangerCount = wait = 0;
                bend = route.corner[i];
            }
            if (--wait <= 0) {
                wait = traits.react;
                rough = car.lap === 0 ? Math.min(1, rowdy * 1.35) : rowdy;
                look(field, spot, route);
                watchRoad(field, spot, route, speed);
                if (race.objects && race.objects.length) evade(spot, route);
                else { evadeLane = alarm = 0; sidestep = false; }
                laneWanted = clamp((sidestep ? spot.side - lineAt(route, i) : chooseLane(spot, route, speed)) + evadeLane, -60, 60);
                if (shotsLoaded) useWeapons(field, spot, route, speed);
            }
            if (route.corner[i] !== bend) meetBend(route, i);
            lane += clamp(laneWanted - lane, -(30 + speed * 0.3) * DT, (30 + speed * 0.3) * DT);

            // --- steering: aim at a point on the lane, further ahead when faster
            const fullReach = EXPERT.reachBase + speed * EXPERT.reachTime;
            // Cutting the corner where the joker lane rejoins can cost the joker, so follow the road closely there.
            let reach = Math.min(fullReach, car.jokerNode >= 0 ? JOKER_REACH : fullReach);
            if (sidestep) {
                lane = laneWanted;
                reach = Math.min(reach, SIDESTEP_REACH);
            }
            const sway = traits.wander * (Math.sin(clock * 1.9 + phaseA) + Math.sin(clock * 1.13 + phaseB)) * 0.5;
            aimAt(spot, route, reach, lane + sway, bendWide);
            const ram = charge(field, speed);
            if (prey) {
                const far = Math.hypot(prey.x - car.x, prey.y - car.y), t = far / Math.max(80, speed);
                if (far < CHARGE.aim && !prey.entry.human) { aimX = prey.x + prey.vx * t * 0.7; aimY = prey.y + prey.vy * t * 0.7; reach = Math.max(60, far); }
            }
            const danger = prey ? null : inTheWay(spot, route, speed, reach);
            if (danger) reach = steerClear(danger, spot, route, reach);
            const gain = lerp(1, gate.long ? LONG.gain : EXPERT.gain, reach / fullReach);     // a close aim point already steers hard
            const tx = aimX - car.x, ty = aimY - car.y;
            const distance = Math.max(12, Math.hypot(tx, ty)), bearing = Math.atan2(ty, tx);
            const nose = wrapAngle(bearing - car.a);
            const travel = speed > 30 ? wrapAngle(bearing - Math.atan2(car.vy, car.vx)) : nose;
            const error = Math.abs(nose) > 1.2 ? nose : nose * (1 - EXPERT.travel) + travel * EXPERT.travel;
            const yaw = gain * 2 * speed * Math.sin(clamp(error, -1.5, 1.5)) / distance;
            const authority = stats.turn * clamp(speed / 60, 0.25, 1) * H.turnFade(speed / stats.top);
            let steer = clamp(yaw / authority, -1, 1);

            // --- speed
            const lookGate = (i + Math.round(speed * EXPERT.early / 12)) % route.n;
            setTempo();
            // A slow driver loses the time in and around the bends; on a clear straight the car still runs.
            const foot = match ? Math.max(tempo, FOOT) : tempo;
            const open = clamp((target.v[lookGate] / stats.top - 0.7) / 0.25, 0, 1);
            let want = target.v[lookGate] * bendPace * caution * (tempo + (foot - tempo) * open);
            // A lane inside the line bends tighter than the line itself.
            const kappa = route.kappa[lookGate];
            want *= Math.sqrt(clamp(1 - Math.abs(kappa) * Math.max(0, lane * Math.sign(kappa)) * 0.8, 0.6, 1));
            if (gate.run) want = Math.max(want, Math.min(target.v[lookGate], stats.top * (EXPERT_RUN + 0.3 * tempo)));
            const rails = railLimit(speed);      // first: whoever queues for the train may stand still
            want = Math.min(want, swerveSpeed, trafficLimit(spot, route, speed), rails, ram);
            const over = speed - want;
            let throttle = Math.abs(kappa) > 1 / 420 ? traits.nerve : traits.push, brake = 0;
            if (over > 0) {
                throttle = 0;
                brake = clamp(over / 9, 0, 1);
                if (over < 3 && !(car.launch > 0)) { throttle = 0.4 * traits.nerve; brake = 0; }
            }
            if (railWait && want < 12) { throttle = 0; brake = speed > 4 ? Math.max(brake, 0.5) : 1; }
            if (fumble > 0) {
                fumble -= DT;
                if (gate.corner) { throttle = 0; brake = 0.3; }
            }
            if (brake > 0.2 || throttle < 0.2) lag = traits.throttleLag;
            else if (lag > 0) { lag -= DT; throttle = Math.min(throttle, 0.35); }
            // Pointing well away from the road ahead: slow and turn, rather than plough on.
            if (Math.abs(nose) > 1.1) {
                steer = nose > 0 ? 1 : -1;
                throttle = speed > 70 ? 0 : 0.7;
                brake = speed > 110 ? 0.8 : 0;
            }

            // --- getting unstuck: back out, then try again
            if (reverse > 0) {
                reverse -= DT;
                input.throttle = 0;
                input.brake = 1;
                input.steer = reverseSteer;
                return input;
            }
            slow = speed < 14 && !(car.whirl > 0) && !railWait ? slow + DT : 0;     // knocked out by a missile is not stuck
            if (slow > 0.7) {
                slow = 0;
                reverse = 0.7 + 0.5 * random();
                reverseSteer = nose > 0 ? -1 : 1;      // steering works the other way round in reverse
            }

            if (car.nitroLeft > 0 && car.nitroTime <= 0 && throttle > 0.8 &&
                (wantsNitro(target, i, speed, nose) || runForIt)) input.nitro = true;
            runForIt = false;
            if (sleepy) car.tell = tell > 0 && Math.floor(tell / 0.1) % 2 === 1;
            if (tell > 0) { tell -= DT; if (tell > 0) brake = Math.max(brake, car.tell ? 0.3 : 0); }
            // A mistake never starts right in front of rails: the car would end up behind them. It waits for the next bend.
            if (blunder && !(tell > 0) && (gate.corner && !gate.held || blunderTime < 0.6)) {
                blunderTime -= DT;
                if (blunderTime < (blunder === 1 ? 0 : -0.5) || speed < 50) blunder = 0;
                else if (blunder === 1) {
                    steer = 0;
                    throttle = 0.6;
                    brake = 0;
                } else {
                    // The slide, and then a moment to understand which way the car points.
                    steer = blunderTime > 0 ? blunderSide : 0;
                    throttle = brake = 0;
                    input.handbrake = blunderTime > 0;
                }
            }
            input.throttle = throttle * (speed > stats.top * 0.3 && !gate.run ? foot * foot : 1);     // a light foot: top speed goes with the root
            input.brake = brake;
            input.steer = steer;
            handbrake(spot, speed);
            return input;
        }

        // How hard this driver pushes right now. Rivals ahead of the best human relax little by little as the gap grows.
        // Those behind drive at their own pace, never above it.
        function setTempo() {
            if (match) { matchTempo(); return; }
            if (!band) return;
            let best = null;
            for (const c of race.cars) if (c.entry.human && !c.finished && (!best || c.progress > best.progress)) best = c;
            if (!best) return;
            const gap = (car.progress - best.progress) * TILE / (stats.top * 0.7);
            const goal = pace * (1 - band * clamp((gap - BAND.from) / (BAND.full - BAND.from), 0, 1));
            tempo += clamp(goal - tempo, -BAND.change * DT, BAND.change * DT);
        }

        // Notes the time a car needs for every stretch of the track. A car put back on the road is not timed twice.
        function timeStretches(c, book) {
            while (c.progress >= (book.done + 1) * part) {
                book.times[book.done] = race.time - book.last;
                book.last = race.time;
                if (book.tempo) book.tempo[book.done] = tempo;
                book.done++;
            }
        }

        // The tempo at which this rival would be just as fast as the human: the average without the human's worst stretches
        // and without this rival's own worst one.
        function cleanPace(same) {
            const sorted = same.slice().sort(function (a, b) { return a - b; });
            const low = same.length >= 8 ? MATCH.drop : 1, high = same.length >= 8 ? 1 : 0;
            let sum = 0;
            for (let i = low; i < sorted.length - high; i++) sum += 1 / sorted[i];      // times add up, speeds do not
            return (sorted.length - high - low) / sum;
        }

        function matched(human) {
            const slow = clamp((SLOW.from - human) / (SLOW.from - SLOW.full), 0, 1);
            return human * (match + Math.max(0, SLOW.top - match) * SLOW.share * slow);
        }

        function matchTempo() {
            timeStretches(car, own);
            let same = 0, front = -Infinity;
            humans.forEach(function (c, i) {
                const book = watched[i];
                timeStretches(c, book);
                // The first stretch has the standing start in it.
                for (; book.seen < Math.min(book.done, own.done); book.seen++) {
                    if (!book.seen) continue;
                    book.same.push(clamp(own.tempo[book.seen] * own.times[book.seen] / book.times[book.seen], 0.1, 1.3));
                    if (book.same.length > MATCH.keep) book.same.shift();
                    book.clean = 0;
                }
                if (!book.clean) book.clean = cleanPace(book.same);
                same = Math.max(same, book.clean);
                if (!c.finished) front = Math.max(front, c.progress);
            });
            const aim = clamp(matched(same), MATCH.least, pace);
            normal += clamp(aim - normal, -MATCH.change * DT, MATCH.change * DT);
            const ahead = front > -Infinity ? (car.progress - front) / track.path.length : 0;
            let goal = normal * (1 - limit * clamp((ahead - floor) / FLOOR.full, 0, 1));
            // The front runners (hold) get away, but little by little their lead stops growing, before they lap anybody.
            if (hold) goal = normal + (Math.min(normal, same * hold) - normal) * clamp((ahead - floor) / HOLD, 0, 1);
            tempo += clamp(goal - tempo, -FLOOR.change * DT, FLOOR.change * DT);
        }

        // The best drivers throw the car into a hairpin: a short pull at full lock in the middle of its first bend.
        function handbrake(spot, speed) {
            if (!leverUser || spot.route === 1) return;
            const n = plan.hairpins.length, tile = Math.round(car.progress - LEVER.from), node = ((tile % n) + n) % n;
            const turn = plan.hairpins[node], past = car.progress - tile - LEVER.from;
            if (lever <= 0) {
                if (!turn || tile === leverTile || past < 0 || past > LEVER.late) return;
                leverTile = tile;
                if (speed < 90 || car.z > 0 || car.whirl > 0 || car.offRoad > 0.5 || car.oilTime > 0 || Math.abs(car.spin) > 0.5) return;
                // The joker turn-off must be met at a calm speed, and missing it is worth far more than a fast hairpin.
                if (track.joker && !car.jokerDone && (track.joker.from - node + n) % n < 8) return;
                // Not with somebody alongside or something to steer around.
                for (let k = 0; k < seenCount; k++) if (Math.abs(seen[k].ahead) < 45) return;
                for (let k = 0; k < dangerCount; k++) if (dangers[k].solid && dangers[k].ahead < 150) return;
                lever = LEVER.time;
                leverTurn = turn;
            }
            lever -= DT;
            input.throttle = 1;
            input.brake = 0;
            input.steer = leverTurn;
            input.handbrake = true;
        }

        function gateAhead(spot, route, reach) {
            let j = spot.i, left = reach + (spot.s - route.s[j]);
            while (left > 0) {
                const next = (j + 1) % route.n;
                left -= next ? route.s[next] - route.s[j] : route.length - route.s[j];
                j = next;
            }
            return j;
        }

        function aimAt(spot, route, reach, shift, wide) {
            const j = gateAhead(spot, route, reach), g = route.gates[j];
            const side = pathSide(route, j, shift - (wide && g.corner ? Math.sign(route.kappa[j]) * wide : 0));
            aimX = g.x + g.nx * side;
            aimY = g.y + g.ny * side;
        }

        // The first thing on the road that the curve from here to the aim point would run over. The curve leaves in
        // the direction the car is moving now, which is what matters just after a bend.
        function inTheWay(spot, route, speed, reach) {
            let first = null, nearest = Infinity;
            caution = 1;
            swerveSpeed = Infinity;
            const v = Math.max(1, speed), hx = speed > 30 ? car.vx / v : Math.cos(car.a), hy = speed > 30 ? car.vy / v : Math.sin(car.a);
            const length = Math.hypot(aimX - car.x, aimY - car.y);
            for (let k = 0; k < dangerCount; k++) {
                const d = dangers[k], ahead = gapAhead(route, spot.s, d.s);
                if (!d.solid || ahead < 0 || ahead > nearest) continue;
                if (d.wary) caution = Math.min(caution, 1 - 0.05 * d.wary);
                const t = Math.min(1, ahead / reach), g = route.gates[d.gate];
                const px = car.x + hx * length * t * (1 - t) + (aimX - car.x) * t * t;
                const py = car.y + hy * length * t * (1 - t) + (aimY - car.y) * t * t;
                const miss = ahead > reach ? pathSide(route, d.gate, lane) - d.side : (px - d.x) * g.nx + (py - d.y) * g.ny;
                // Close by, being beside it now counts as well: a car still sliding over from a bend is not clear yet.
                const here = spot.side - d.side, close = ahead < COMMIT && (Math.abs(here) < d.need + 2 || here * miss < 0);
                if (Math.abs(miss) > d.need + 2 && !close) continue;
                first = d;
                nearest = ahead;
            }
            return first;
        }

        // Aim beside the obstacle, on the side the lane has chosen, with room to spare.
        function steerClear(d, spot, route, reach) {
            const ahead = gapAhead(route, spot.s, d.s), g = route.gates[d.gate];
            let apart = pathSide(route, d.gate, laneWanted) - d.side;
            const now = spot.side - d.side;
            const side = Math.sign(ahead < 70 && Math.abs(now) > 8 ? now : apart) || 1;
            apart = side * Math.max(Math.abs(apart), d.need + CLEAR);
            const near = Math.min(reach, Math.max(DODGE, ahead)), j = gateAhead(spot, route, near), to = route.gates[j];
            const at = clamp(d.side + apart, Math.min(to.lo, g.lo) - to.spare, Math.max(to.hi, g.hi) + to.spare);
            // Not enough room to swerve at this speed: brake to the speed that leaves the time for it.
            // Coasting on, the car would pass at `drift` from it; the tyres have to make up the rest.
            const v = Math.max(1, Math.hypot(car.vx, car.vy));
            const drift = (car.x - d.x) * g.nx + (car.y - d.y) * g.ny + (car.vx * g.nx + car.vy * g.ny) / v * ahead;
            const across = d.need + SPARE - side * drift, hold = AGILE * stats.grip * route.surface[d.gate].grip;
            if (across > 0) swerveSpeed = Math.max(60, Math.max(ahead - 10, 5) / Math.sqrt(across / hold)) * lerp(1.5, 1, skill);
            aimX = to.x + to.nx * at;
            aimY = to.y + to.ny * at;
            return near;
        }

        function remember(route, spot) {
            let hit = null;
            for (const h of route.hazards) {
                if (h.type === 'oil' && (!hit || Math.abs(gapAhead(route, spot.s, h.s)) < Math.abs(gapAhead(route, spot.s, hit.s)))) hit = h;
            }
            if (hit) wary[hit.index] = Math.min(3, wary[hit.index] + 0.5 + skill);
        }

        // ---- weapons

        function shotsLeft() {
            let sum = 0;
            for (const id in car.ammo) sum += car.ammo[id];
            return sum;
        }

        // Worth shooting at: can be hurt now, was left alone for a while, and has not had more than its share.
        // This treats humans and rivals alike, so nobody gets ganged up on.
        function fairGame(field, other) {
            if (!meets(track, car, other) || other.finished || other.ghost > 0 || other.hitImmune > 0.2 || other.whirl > 0) return false;
            if (race.time - field.attackTime[other.index] < QUIET_TIME) return false;
            let least = Infinity;
            for (const o of seen) if (o.car && o.near && field.attacks[o.car.index] < least) least = field.attacks[o.car.index];
            return field.attacks[other.index] <= Math.min(least, average(field.attacks)) + 1;
        }
        function average(list) {
            let sum = 0;
            for (const v of list) sum += v;
            return sum / list.length;
        }

        // Straight road from here to there, so a shot does not end in a tree.
        function openRoad(x, y) {
            const steps = Math.ceil(Math.hypot(x - car.x, y - car.y) / 24);
            for (let i = 1; i <= steps; i++) {
                if (RTG.roadDistance(track, lerp(car.x, x, i / steps), lerp(car.y, y, i / steps), levelOf(car)) > 10) return false;
            }
            return true;
        }

        // Would a rocket fired now meet this car? Works out where both will be; poor shots misjudge it.
        function linedUp(o) {
            const spec = H.weapons.rocket, cos = Math.cos(car.a), sin = Math.sin(car.a);
            const rocket = Math.max(spec.minSpeed, car.speed + spec.extraSpeed);
            const time = (o.ahead - 10) / Math.max(60, rocket - o.pace);
            if (time <= 0 || time > spec.life * 0.8) return false;
            const x = o.car.x + o.car.vx * time, y = o.car.y + o.car.vy * time;
            const dx = x - car.x, dy = y - car.y;
            const miss = dy * cos - dx * sin + (random() - 0.5) * 50 * slack * Math.min(1, o.ahead / 120);
            return dx * cos + dy * sin > 0 && Math.abs(miss) < o.car.stats.wid / 2 + 3 && openRoad(x, y);
        }

        // The homing missile picks its own target: the nearest car ahead of the nose. Fire only if that one is right.
        function homingTarget() {
            let best = null, nearest = Infinity;
            for (let k = 0; k < seenCount; k++) {
                const o = seen[k], dx = o.car.x - car.x, dy = o.car.y - car.y, dist = Math.hypot(dx, dy);
                if (!meets(track, car, o.car)) continue;
                if (dist > nearest || Math.abs(wrapAngle(Math.atan2(dy, dx) - car.a)) > H.weapons.homing.cone) continue;
                nearest = dist;
                best = o;
            }
            return best && nearest > 90 && (random() < 0.5 * slack || openRoad(best.car.x, best.car.y)) ? best : null;
        }

        function useWeapons(field, spot, route, speed) {
            const left = shotsLeft();
            if (!left || race.time < H.weapons.safeStart + 1 || race.time < nextShot || car.whirl > 0 || car.z > 0 || Math.abs(car.spin) > 1) return;
            // Shots are spread over the race: hotheads are ahead of the plan, cool heads behind it.
            const done = clamp(car.progress / (race.laps * track.path.length), 0, 1);
            if (shotsLoaded - left > shotsLoaded * (done * 1.1 - 0.05) + 0.6 * temper) return;
            const bendNear = !route.gates[spot.i].corner && route.gates[gateAhead(spot, route, 130)].corner;
            for (let k = 0; k < seenCount; k++) seen[k].near = Math.abs(seen[k].ahead) < 200;
            for (let k = seenCount; k < seen.length; k++) seen[k].near = false;
            let weapon = null, target = null;
            if (car.ammo.homing > 0) {
                const o = homingTarget();
                if (o && fairGame(field, o.car)) { weapon = 'homing'; target = o.car; }
            }
            for (let k = 0; k < seenCount && !weapon; k++) {
                const o = seen[k];
                if (o.ahead > 25) {
                    if (!car.ammo.rocket || o.ahead < (done > 0.8 ? 55 : 80)) continue;      // point blank gives nobody a chance
                    // Cool heads only shoot at somebody who is holding them up.
                    const range = temper < 0.35 && heldUp < 1 ? 0 : 140 + 110 * temper;
                    if (o.ahead < range && fairGame(field, o.car) && linedUp(o)) { weapon = 'rocket'; target = o.car; }
                } else if (o.ahead < -25 && (car.ammo.oil > 0 || car.ammo.spikes > 0 || car.ammo.mine > 0)) {
                    const range = (bendNear ? 170 : 90) + 30 * temper;
                    if (-o.ahead > range || o.pace < speed - 25 || Math.abs(o.side - spot.side) > (bendNear ? 40 : 14 + 14 * slack)) continue;
                    if (!fairGame(field, o.car)) continue;
                    weapon = rearChoice(bendNear);
                    target = o.car;
                }
            }
            if (!weapon) return;
            const front = weapon === 'rocket' || weapon === 'homing';
            if ((front ? car.front : car.rear) !== weapon) {
                input.cycle = true;          // one press per decision; the shot follows when it is in the slot
                return;
            }
            if (front) input.fire = true; else input.drop = true;
            field.attacks[target.index] += front ? 1 : 0.5;
            field.attackTime[target.index] = race.time;
            nextShot = race.time + 2.5 + (1 - temper) * 4 + 3 * random();
        }

        // Oil works best where the next car has to turn.
        function rearChoice(bendNear) {
            const order = bendNear ? ['oil', 'mine', 'spikes'] : ['mine', 'spikes', 'oil'];
            for (const id of order) if (car.ammo[id] > 0) return id;
            return null;
        }

        // Shaking off a missile: it turns slowly, so hide behind the inside of the next bend, and use a bottle to get
        // there first. An unguided rocket coming up behind is simply sidestepped by those who notice it.
        function evade(spot, route) {
            evadeLane = 0;
            sidestep = false;
            alarm = car.lockedBy >= 0 ? alarm + DT * traits.react : 0;
            if (alarm > 0.1 + 0.6 * slack && skill > 0.45) {
                const j = gateAhead(spot, route, 90), g = route.gates[j];
                if (g.corner) evadeLane = Math.sign(route.kappa[j]) * 18 * skill;
                else runForIt = true;
            }
            if (alarm || skill < 0.6 || !race.objects) return;
            const cos = Math.cos(car.a), sin = Math.sin(car.a);
            for (const o of race.objects) {
                if (!o.front || o.owner === carIndex || !meets(track, car, o)) continue;
                const dx = car.x - o.x, dy = car.y - o.y, oc = Math.cos(o.a), os = Math.sin(o.a);
                const away = dx * oc + dy * os, miss = dy * oc - dx * os;
                if (away < 20 || away > 220 || Math.abs(miss) > 14 || overlooks(o.id + 50)) continue;
                const right = (-sin * -os + cos * oc) > 0 ? 1 : -1;
                evadeLane = (miss * right >= 0 ? 1 : -1) * 26;
                sidestep = true;
            }
        }

        // Highest speed before a level crossing. The lamps tell that a train is coming; everybody can see how far away it is.
        // Whoever gets over with time to spare goes, the others stop in line and leave when its tail is gone.
        function railLimit(speed) {
            const t = race.train, was = railWait;
            railWait = false;
            if (!t) return Infinity;
            if (railGo > 0) railGo -= DT;
            if (!t.warn && !(railGo > 0)) { railDash = false; return Infinity; }
            for (const c of track.train.crossings) {
                const left = (c.x - car.x) * c.dx, half = stats.len / 2, body = t.hw + half + 2;
                if (left > RAILS.sight || left < -body || Math.abs(car.y - c.y) > 75 || heightOf(track, car) >= 0.5) continue;
                if (left < body - 1) return Infinity;      // already in its way: get off, forwards
                if (!t.warn) { railWait = was; return was ? 0 : Infinity; }        // the tail is gone, and it takes a moment to notice
                const v = Math.max(speed, 45), over = (left + body) / v, stop = left - body - RAILS.gap - 5 * slack;
                const margin = lerp(RAILS.calm, RAILS.bold, temper), late = speed * speed / (2 * stats.brake * 0.8) > stop + RAILS.gap;
                if (over + (late || railDash ? 0.12 : margin) < t.comes) { railDash = true; return Infinity; }
                railDash = false;
                if (t.comes < 0.5 && (left - body) / v > t.opens + 0.15 + 0.3 * slack) return Infinity;       // gone before this car gets there
                railWait = true;
                railGo = 0.08 + 0.4 * slack * (0.5 + 0.5 * steady);
                return stop > 1 ? Math.sqrt(2 * stats.brake * RAILS.ease * stop) : 0;
            }
            return Infinity;
        }

        // Derby: the speed at which this car reaches the middle of the yard together with one that comes from the side.
        // Nobody is driven at twice in a row, and a human no more often than CHARGE.rest allows.
        let prey = null, nextCharge = 0;
        function charge(field, speed) {
            const yard = track.arena, was = prey;
            prey = null;
            if (!yard || temper < CHARGE.temper || race.time < CHARGE.after || (race.time < nextCharge && !was) || speed < 50 || car.z > 0 || car.whirl > 0 || car.offRoad > 0) return Infinity;
            const hx = car.vx / speed, hy = car.vy / speed, dx = yard.x - car.x, dy = yard.y - car.y, left = dx * hx + dy * hy;
            if (left < -yard.r * 0.5 || left > CHARGE.sight || Math.abs(dy * hx - dx * hy) > 90) return Infinity;
            let best = CHARGE.early, at = 0;
            for (const o of race.cars) {
                const v = Math.hypot(o.vx, o.vy);
                if (o === car || o.finished || o.ghost > 0 || v < 50 || o.z > 0 || o.whirl > 0 || Math.abs(o.vx * hx + o.vy * hy) > 0.6 * v) continue;
                if (o !== was && race.time - field.charged[o.index] < (o.entry.human ? CHARGE.rest : 1.5)) continue;
                // Where the two ways cross, and when each of them is there
                const cross = hx * o.vy - hy * o.vx, ox = o.x - car.x, oy = o.y - car.y;
                const way = (ox * o.vy - oy * o.vx) / cross, time = (ox * hy - oy * hx) / cross;
                if (way < 10 || way > CHARGE.sight || time < 0.05 || Math.hypot(car.x + hx * way - yard.x, car.y + hy * way - yard.y) > yard.r) continue;
                const early = time - way / speed;
                if (early < -CHARGE.late || Math.abs(early) > best) continue;
                best = Math.abs(early);
                prey = o;
                at = early > 0 ? Math.max(CHARGE.least * speed, way / time) : Infinity;
            }
            if (!prey) { if (was) nextCharge = race.time + CHARGE.own; return Infinity; }
            field.charged[prey.index] = race.time;
            return at;
        }

        // Highest speed that does not end in the boot of the car in front.
        function trafficLimit(spot, route, speed) {
            let limit = Infinity, blocked = false;
            for (let k = 0; k < seenCount; k++) {
                const o = seen[k];
                if (o.ahead <= 0) continue;
                // Measured between decisions too, so nobody brakes for where a car was.
                const dx = o.car.x - car.x, dy = o.car.y - car.y, v = Math.max(speed, 1);
                const cos = speed > 20 ? car.vx / v : Math.cos(car.a), sin = speed > 20 ? car.vy / v : Math.sin(car.a);
                const ahead = dx * cos + dy * sin, apart = Math.abs(dy * cos - dx * sin);
                if (ahead < 0 || ahead > 150 || apart > (stats.hitWid + o.car.stats.hitWid) / 2 + 1) continue;
                // Once the chosen lane leads past the car, close right up to it.
                const passing = Math.abs(laneWanted - o.shift) > (stats.hitWid + o.car.stats.hitWid) / 2 + 1;
                const gap = ahead - (stats.hitLen + o.car.stats.hitLen) / 2 - (passing ? 1 - 3 * rough : railWait ? 5 + slack * 4 : lerp(8, -2, rough) + slack * 5);
                const pace = Math.max(0, o.car.vx * cos + o.car.vy * sin);
                limit = Math.min(limit, gap > 0 ? Math.sqrt(pace * pace + 2 * stats.brake * 0.9 * gap) + (passing ? 12 + 30 * rough : 0) : pace - 6 + (passing ? 36 : 6) * rough);
                if (ahead < 75) blocked = true;
            }
            if (!railWait) limit = Math.max(limit, 40);        // never wait behind a parked car: squeeze or shove past
            heldUp = blocked ? heldUp + DT : Math.max(0, heldUp - DT);
            return limit;
        }

        function wantsNitro(target, i, speed, nose) {
            if (Math.abs(nose) > 0.2 || Math.abs(car.slip) > 30 || speed < stats.top * 0.35) return false;
            for (let k = 0; k < seenCount; k++) {
                if (seen[k].ahead > 0 && seen[k].ahead < 60 && Math.abs(seen[k].side - field().side) < 14) return false;
            }
            // Good drivers wait for the best spots; in the last laps any decent one will do, so nobody takes a
            // bottle home.
            const hurry = car.nitroLeft >= race.laps - car.lap;
            return target.boost[i] > (hurry ? 0.75 : lerp(0.5, 0.9, skill));
        }
        function field() { return fields.get(race).spots[carIndex]; }

        return { update };
    };
})(typeof window !== 'undefined' ? window : globalThis);
