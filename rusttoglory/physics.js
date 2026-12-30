/*
 * RUST TO GLORY - race simulation.
 * Deterministic: fixed 1/60 s steps, and the only randomness is a seeded generator.
 *
 * How progress works (car.node, car.progress, laps):
 *  - Tiles are credited in driving order. The next tile counts when the car's centre is inside it, or, when the car
 *    is off the route, within EDGE_MARGIN px of it (running a little wide or cutting a little is fine).
 *  - ONE missed tile is forgiven when the car reaches the tile after it. Rough ground makes that no faster than
 *    driving the corner. 
 *  - Two or more missed tiles get credit too, up to a quarter of a lap and never past the finish line. If a skip won time
 *    it is a cut: a warning the first time, a time penalty after that (see HANDLING.cuts). After a bigger skip the car is
 *    `missed` until it is back where it left the road, or is put there after a few seconds.
 *  - Driving backwards never removes or adds credit.
 *  - The joker route counts when it is driven from its first tile to the tile where it rejoins, by the same rules. Leaving
 *    the last joker tile may skip the rejoin tile.
 *  - Progress is measured from the finish line, which crosses the CENTRE of the start tile. Cars start slightly
 *    below 0 and finish at laps * path.length. Joker tiles are scaled so both routes are worth the same distance.
 *
 * The freight train (tracks with track.train) lives in race.train, see "the freight train" below. Its times come from the seed of
 * the race and from a clock of its own, never from race.random, so nothing else in the race changes because of it.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const DT = 1 / 60;
    const TILE = 96;
    const HALF = TILE / 2;
    const TAU = Math.PI * 2;

    const EDGE_MARGIN = 40;       // px outside a tile that still counts as the tile when off the route
    const MISSED_RESET = 2.5;     // s on uncredited road before the car is put back
    const STUCK_RESET = 3;        // s of trying to drive without getting anywhere
    const PERSON_MISSED_RESET = 4.5;    // the same for people, who get longer to find the way back
    const WRONG_WARNING = 1;      // s of driving backwards before a person is told
    const LOST_RESET = 8;         // s away from every route tile
    const STUCK_RADIUS = 45;      // px that count as "getting somewhere"
    const GHOST_TIME = 2;         // s without car contact after a reset
    const SECOND_HUMAN_TIME = 45; // s the other human gets once the first one has finished
    const CAR_BOUNCE = 0.35;
    const PROP_BOUNCE = 0.35;
    const RAIL = 2;               // px, half the thickness of a rail
    const FLARE_LONG = 40;        // the mouth of a ramp or tunnel opens like a funnel: this far into the tile...
    const FLARE_WIDE = 18;        // ...from this much wider than the road
    const OVERHANG = 20;          // px of a ramp's tall end that traffic below may still pass under
    // Damage of an impact at the car's own top speed, before armor. Relative, so fast classes are not wrecks by lap two.
    const CAR_DAMAGE = 0.24;
    const DERBY_DAMAGE = 1.25;    // times that on tracks with a yard: there it is the point of the race
    const PROP_DAMAGE = 0.2;
    const LAST_STAND = { from: 0.6, share: 0.5 };  // a person's car is tougher from here on, so that a battered car mostly gets home
    const SAFE_IMPACT = 0.2;      // share of top speed that leaves no mark

    const BRIDGE = 24;            // px, the height of a bridge

    // Everything another file may need to predict a car. `pace` is speed / stats.top.
    const H = RTG.HANDLING = {
        gravity: 420,
        jumpMinSpeed: 70, jumpLift: 35, jumpLiftPace: 0.3,      // take-off vz = jumpLift + jumpLiftPace * speed
        nitroTime: 1.5, nitroPower: 1.8,                        // s per bottle, times normal pull
        // A car has to stay drivable at 1.3 times its top speed, or the bottle is lost in the next bend:
        // extra grip, and the fading below starts later by this share. Both last nitroHold s longer than the push.
        boostTime: 0.8, boostKick: 0.1,                         // road boosts: s of push, and a kick in shares of top speed
        nitroGrip: 1.3, nitroFade: 0.45, nitroHold: 1,
        draftGain: 0.13,                                        // share of drag saved in a full slipstream
        damageFrom: 0.4, damageClear: 0.7,                      // damage where a car starts to suffer, and where it shows
        damageSome: 0.06, damageLoss: 0.22,                     // share of pull and top speed lost at damageClear and at 1
        damageWarn: 0.8,                                        // from here the player is told; at 1 the car is out of the race
        damageGripShare: 0.4,                                   // sideways grip loses this much of the same share
        climbCost: 0.06,                                        // share of top speed lost up to a bridge, regained going down
        // A road that breaks off before a crossing: px from edge to edge with room for the wheels, share of top speed that just
        // clears it, and the longest flight. Whoever is slower lands on the road below, and is helped on after fallTime s.
        gapLength: 104, gapPace: 0.48, gapMost: 124, fallTime: 1.1,
        crestPace: 0.6, crestLift: 38,                          // pace that makes a car light over a crest; take-off vz there
        gripFadeFrom: 0.5, gripFadeLoss: 0.55,                  // sideways grip fades towards top speed...
        turnFadeFrom: 0.4, turnFadeLoss: 0.75,                  // ...and so does the turn rate
        fadeMax: 1.2,
        looseRange: 0.6, looseGripLoss: 0.1,                    // looseness 0..1 = (1 - grip) / looseRange; lost on throttle
        scrub: 0.07,                                            // drag per px/s2 of cornering
        brakeBase: 0.4, brakeGrip: 0.6,                         // braking = stats.brake * (base + grip * surface.grip)
        engineBrake: 45, engineBrakeAccel: 0.2,                 // px/s2 when off the throttle: first + second * stats.accel
        roughDrag: 3.4, roughDragFactor: 1.7, roughGrip: 0.85,  // beside the road, whatever the ground is called
        roughEdge: 10,                                          // px over which leaving the road takes full effect
        minPace: 0.45,                                          // no ground holds a car below this share of top speed
        // Handbrake: during the pull / regrip after a poor one / bite after a good one / launch out of a hairpin.
        // brakeOnly: how much it slows a person's car in races without a brake (race.driftOnly), where it does both jobs.
        handbrake: { minSpeed: 40, grip: 0.28, turn: 1.75, brake: 0.05, brakeOnly: 0.5,
            regrip: 0.12, regripPower: 0,
            biteFrom: 0.2, biteFull: 0.6, biteTime: 0.5, biteGrip: 3.5, biteKeep: 0.7,       // rad the nose swung
            early: 0.3,             // tiles before the middle of the first bend where the pull may end
            hairpinTime: 2,       // s from the end of the pull to the middle of the last bend
            launchTime: 0.35, launchTimeWide: 1.1, launchPower: 2.2 }
    };
    // Share of pull and top speed a damaged car has lost: nothing below 0.4, a little up to 0.7, plenty after that.
    H.damageSlow = function (damage) {
        if (damage <= H.damageFrom) return 0;
        if (damage <= H.damageClear) return H.damageSome * (damage - H.damageFrom) / (H.damageClear - H.damageFrom);
        return H.damageSome + (H.damageLoss - H.damageSome) * (Math.min(1, damage) - H.damageClear) / (1 - H.damageClear);
    };
    // Corner cutting. A skip that wins less than `gain` s is not a cut (`clip`: when only one tile was missed,
    // because clipping the inside of a tight S is ordinary driving).
    H.cuts = { gain: 0.4, clip: 0.6, share: 0.25,      // largest skip with credit, as a share of the lap
        penalty: 2, over: 1, most: 5,       // s per cut after the first; one that wins over 1.5 s costs that + over, rounded up
        wait: 3,                            // s before the next one can count
        settle: 0.15 };                     // s on the new piece of road, in the right direction, before it is credited
    // Help for people in their first classes. AI cars never get it, and from class 4 on nobody does.
    // Every human car, in every class: it stays calm when it leaves the road and comes back.
    H.steady = {
        release: 20,            // per s: the wheel straightens this fast once the key is up
        nose: 1, turn: 0.2,     // beside the road, turning past the road's direction: share of loose swing and of turn rate lost
        settle: 1               // share of help.nudge without a key, for help.recover s after the rough, back on the road
    };
    H.help = {
        byClass: { 0: 1, 1: 0.7, 2: 0.4, 3: 0.4, 10: 1, 11: 0.8 },        // how much of everything below; no entry = none
        tapTo: 0.6, holdRate: 5,            // a tap winds the steering on quickly to tapTo, the rest comes at holdRate per s
        grip: 0.1,                          // extra sideways grip
        roughDrag: 0.4,                     // share of the extra drag beside the road that goes away
        slideAngle: 1.2, slideKeep: 0.8,    // a hit flatter than this (rad) slides along and keeps this share of the speed
        recover: 2.5, recoverPull: 0.4, recoverPace: 0.7,   // s after a mistake with that much extra pull, up to this pace
        damage: 0.5,                        // share of crash damage that is waived
        nudge: 2.2, nudgeEdge: 60,          // rad/s towards the road without a steering key, from this far inside the edge
        stuck: 2, wrong: 3, lost: 4.5       // s until the car is put back on the road
    };
    // A career begins without a brake: in the classes below this one the drift button does both jobs.
    RTG.BRAKE_FROM = 2;
    // Weapons. Times are seconds at armor 0; armor takes its share off effect times, lost speed and damage.
    H.weapons = {
        safeStart: 5,               // s after GO before anything can be used
        reload: 0.35,               // s between two shots of the same car
        immunity: 2.5,              // s after a hit
        ownerSafe: 1,               // s before a drop can hit the car that laid it
        maxObjects: 60,
        clearHeight: 6,             // px a car must fly to clear a drop
        oil: { r: 15, smallR: 10, life: 15, hits: 2, slide: 1.1 },
        spikes: { r: 14, life: 25, flat: 4, flatGrip: 0.65, flatTop: 0.58, damage: 0.1 },
        mine: { r: 8, life: 30, whirl: 0.8, slow: 0.35, hop: 85, damage: 0.3 },
        // stall: a direct hit stops the car dead, and it stands for so long after its spin before the engine pulls again.
        rocket: { r: 4, life: 1.6, minSpeed: 380, extraSpeed: 240, whirl: 0.8, slow: 0.5, stall: 1.1, damage: 0.24 },
        homing: { r: 4, life: 3.5, minSpeed: 300, extraSpeed: 120, turn: 2.4, range: 420, cone: 0.8, breakAngle: 1.2,
            whirl: 0.8, slow: 0.5, stall: 1.1, damage: 0.24 }
    };
    const FRONT_WEAPONS = { rocket: true, homing: true };
    const WEAPON_ORDER = ['oil', 'spikes', 'rocket', 'mine', 'homing'];
    const MAX_DRAG = 1 / (H.minPace * H.minPace);
    const GEARS = [0, 0.2, 0.38, 0.57, 0.78, 1.02];
    const SOFT_PROPS = { cone: true, bush: true };
    const NO_INPUT = { throttle: 0, brake: 0, steer: 0, nitro: false };
    const PLAIN_SURFACE = { grip: 1, drag: 1, accel: 1 };

    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
    function wrapAngle(a) {
        while (a > Math.PI) a -= TAU;
        while (a <= -Math.PI) a += TAU;
        return a;
    }
    H.gripFade = function (pace) {
        return 1 - H.gripFadeLoss * clamp((pace - H.gripFadeFrom) / (1 - H.gripFadeFrom), 0, H.fadeMax);
    };
    H.turnFade = function (pace) {
        return 1 - H.turnFadeLoss * clamp((pace - H.turnFadeFrom) / (1 - H.turnFadeFrom), 0, H.fadeMax);
    };
    function approach(v, target, delta) {
        return v < target ? Math.min(target, v + delta) : Math.max(target, v - delta);
    }
    function cleanInput(v, lo, hi) { return v > lo ? Math.min(v, hi) : v <= lo ? lo : 0; }   // NaN and undefined become 0
    function seededRandom(seed) {
        let s = seed >>> 0;
        return function () {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = Math.imul(s ^ (s >>> 15), 1 | s);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // ---------------------------------------------------------------- track preparation

    function routeTile(prev, tile, next) {
        const t = { c: tile.c, r: tile.r, x: tile.c * TILE + HALF, y: tile.r * TILE + HALF,
            inX: tile.c - prev.c, inY: tile.r - prev.r, outX: next.c - tile.c, outY: next.r - tile.r };
        t.dirX = t.inX + t.outX;
        t.dirY = t.inY + t.outY;
        const len = Math.hypot(t.dirX, t.dirY) || 1;
        t.dirX /= len;
        t.dirY /= len;
        t.cx = t.x; t.cy = t.y;
        if (tile.arc) { // part of a long bend: its place and direction are those of the ring there
            const p = RTG.track.arcPoint(tile.arc, (tile.part + 0.5) / tile.arc.m, 0);
            t.arc = tile.arc; t.part = tile.part;
            t.x = p.x; t.y = p.y;
            t.inX = t.outX = t.dirX = Math.cos(p.a);
            t.inY = t.outY = t.dirY = Math.sin(p.a);
        }
        t.level = tile.level || 0;
        t.ramp = tile.ramp || 0;
        // Height where the road enters and leaves the tile.
        t.h0 = t.ramp ? (t.ramp < 0 ? 1 : 0) : t.level;
        t.h1 = t.ramp ? 1 - t.h0 : t.level;
        t.rail = !!tile.rail;
        t.gap = !!tile.gap;
        return t;
    }

    // Lookup tables that make the per-step work small. Kept beside the track, never written into it.
    const layouts = new WeakMap();
    function layoutOf(track) {
        let L = layouts.get(track);
        if (L) return L;
        const path = track.path, n = path.length, cells = track.w * track.h;
        L = { n, main: [], joker: [], from: -1, span: 0, mainAt: new Int16Array(cells).fill(-1),
            jokerAt: new Int16Array(cells).fill(-1), props: [], hazards: [], hairpins: [],
            overAt: new Int16Array(cells).fill(-1),     // the main route where it is the bridge of a crossing
            twiceAt: new Int16Array(cells).fill(-1),    // the second time the main route comes to a crossing on the level
            hills: false, rails: null, railList: [] };                // is there a bridge; rails per cell on tracks that have any
        for (let i = 0; i < n; i++) {
            L.main.push(routeTile(path[(i + n - 1) % n], path[i], path[(i + 1) % n]));
            const cell = path[i].r * track.w + path[i].c;
            (track.grid[cell].over && path[i].level ? L.overAt : track.grid[cell].role === 'cross' && L.mainAt[cell] >= 0 ? L.twiceAt : L.mainAt)[cell] = i;
        }
        // Hairpins: two bends the same way, next to each other or with one straight tile between. Stored at the first
        // bend as the number of tiles to the last one, positive when it turns right.
        const side = function (i) {
            const t = L.main[i % n];
            return t.inX * t.outY - t.inY * t.outX;
        };
        for (let i = 0; i < n; i++) {
            const s = side(i);
            L.hairpins.push(!s ? 0 : side(i + 1) === s ? s : !side(i + 1) && side(i + 2) === s ? 2 * s : 0);
        }
        if (track.joker) {
            const j = track.joker, jp = j.path;
            L.from = j.from;
            L.span = (j.to - j.from + n) % n;
            for (let i = 0; i < jp.length; i++) {
                L.joker.push(routeTile(i ? jp[i - 1] : path[j.from], jp[i], i + 1 < jp.length ? jp[i + 1] : path[j.to]));
                L.jokerAt[jp[i].r * track.w + jp[i].c] = i;
            }
        }
        for (let i = 0; i < cells; i++) { L.props.push([]); L.hazards.push([]); }
        const bucket = function (list, into, reach) {
            for (const o of list || []) {
                if (!(o.r > 0)) continue;
                const R = o.r + reach;
                const c1 = clamp(Math.floor((o.x + R) / TILE), 0, track.w - 1), r1 = clamp(Math.floor((o.y + R) / TILE), 0, track.h - 1);
                for (let r = clamp(Math.floor((o.y - R) / TILE), 0, track.h - 1); r <= r1; r++) {
                    for (let c = clamp(Math.floor((o.x - R) / TILE), 0, track.w - 1); c <= c1; c++) into[r * track.w + c].push(o);
                }
            }
        };
        bucket(track.props, L.props, 24);
        bucket(track.hazards, L.hazards, 2);
        L.hills = L.main.concat(L.joker).some(function (t) { return t.level || t.ramp; });
        L.gaps = L.main.some(function (t) { return t.gap; });
        buildRails(track, L);
        layouts.set(track, L);
        return L;
    }

    // ---------------------------------------------------------------- bridges and tunnels

    // Height is 0 on the ground, 1 on a bridge and in between on a ramp. Things less than half a level apart can touch,
    // so cars nose to tail on a ramp still meet, and a car on a bridge never meets the one below.
    function meets(a, b) { return Math.abs(a - b) < 0.5; }

    function heightOf(race, o) {
        return race.layout.hills ? RTG.track.heightAt(race.track, o.x, o.y, o.level || 0) : 0;
    }

    // Height for something that moves. A jump of half a level or more is not a road but the tall end of a ramp seen from
    // below, or the open air beside a bridge: both mean the ground.
    function climb(race, o) {
        const h = heightOf(race, o);
        return meets(h, o.height) ? h : 0;
    }

    function heightOnTile(t, car) { return t.h0 + (t.h1 - t.h0) * (tileFraction(t, car) + 0.5); }

    // Rails are thin capsules whose inner face is exactly the road edge.
    function buildRails(track, L) {
        const R = track.roadHalf + RAIL;
        const add = function (x1, y1, x2, y2, h0, h1, toGround) {
            const rail = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, a: Math.atan2(y2 - y1, x2 - x1), half: Math.hypot(x2 - x1, y2 - y1) / 2,
                r: RAIL, h0, h1, toGround };
            L.railList.push(rail);
            const cell = function (v, limit) { return clamp(Math.floor(v / TILE), 0, limit - 1); }, reach = 26;
            for (let r = cell(Math.min(y1, y2) - reach, track.h); r <= cell(Math.max(y1, y2) + reach, track.h); r++) {
                for (let c = cell(Math.min(x1, x2) - reach, track.w); c <= cell(Math.max(x1, x2) + reach, track.w); c++) {
                    L.rails[r * track.w + c].push(rail);
                }
            }
        };
        const addRoute = function (t, prev) {
            if (!t.rail) return;
            if (!L.rails) L.rails = Array.from({ length: track.w * track.h }, function () { return []; });
            const fx = t.inX, fy = t.inY;
            const piece = function (a, wideA, b, wideB, toGround) {
                for (const side of [-1, 1]) {
                    add(t.x + fx * a - fy * side * (R + wideA), t.y + fy * a + fx * side * (R + wideA),
                        t.x + fx * b - fy * side * (R + wideB), t.y + fy * b + fx * side * (R + wideB),
                        t.h0 + (t.h1 - t.h0) * (a / TILE + 0.5), t.h0 + (t.h1 - t.h0) * (b / TILE + 0.5), toGround);
                }
            };
            let from = -HALF, to = HALF;
            if (!prev.rail) {
                from += FLARE_LONG;
                piece(-HALF, FLARE_WIDE, from, 0, !!t.ramp);
            }
            if (t.ramp) {
                // The tall end stands on a wall that stops the traffic below, set back so it does not crowd their road.
                const wall = t.ramp * (HALF - OVERHANG), x = t.x + fx * wall, y = t.y + fy * wall;
                add(x - fy * R, y + fx * R, x + fy * R, y - fx * R, 0, 0, false);
                if (t.ramp > 0) { piece(wall, 0, to, 0, false); to = wall; } else { piece(from, 0, wall, 0, false); from = wall; }
            }
            piece(from, 0, to, 0, !!t.ramp);
        };
        L.main.forEach(function (t, i) { addRoute(t, L.main[(i + L.n - 1) % L.n]); });
        L.joker.forEach(function (t, i) { addRoute(t, i ? L.joker[i - 1] : L.main[L.from]); });
    }

    // `along` is the distance from the middle of the rail.
    function railStops(rail, along, height) {
        const h = rail.h0 + (rail.h1 - rail.h0) * (along / rail.half + 1) / 2;
        return rail.toGround ? height < h + 0.5 : meets(h, height);     // a ramp is solid down to the ground
    }

    function hitRails(race, car) {
        for (const rail of race.layout.rails[cellOf(race.track, car)]) {
            const dx = car.x - rail.x, dy = car.y - rail.y, reach = rail.half + rail.r + car.half + car.r;
            if (dx * dx + dy * dy > reach * reach) continue;
            closest(car, rail);
            if (!railStops(rail, near.t, car.height)) continue;
            const cos = Math.cos(car.a), sin = Math.sin(car.a), ux = Math.cos(rail.a), uy = Math.sin(rail.a);
            let s = near.s, nx = dx + cos * s - ux * near.t, ny = dy + sin * s - uy * near.t, dist = Math.hypot(nx, ny);
            if (dist > 0.5) { nx /= dist; ny /= dist; } else {
                // The nose or tail is through the rail: back to the side the middle of the car is on.
                const side = dy * ux - dx * uy >= 0 ? 1 : -1;
                nx = -uy * side;
                ny = ux * side;
                s = cos * nx + sin * ny > 0 ? -car.half : car.half;
                dist = Math.min(0, (dx + cos * s) * nx + (dy + sin * s) * ny);
            }
            const overlap = car.r + rail.r - dist, lx = cos * s, ly = sin * s;
            if (overlap > 0) bounce(race, car, nx, ny, overlap, lx, ly, car.x + lx - nx * car.r, car.y + ly - ny * car.r);
        }
    }

    // Over a gap there is only air. True while the car is above one or falling into it.
    function flyOver(race, car) {
        const L = race.layout, i = car.level ? L.overAt[cellOf(race.track, car)] : -1, t = i >= 0 ? L.main[i] : null;
        if (!t || !t.gap) { car.over = false; return false; }
        if (!car.over) {
            car.over = true;
            const v = Math.max(20, Math.abs(car.vx * t.dirX + car.vy * t.dirY)), share = v / (car.stats.top * H.gapPace);
            car.vz = H.gravity * Math.min(H.gapMost, H.gapLength * share * share) / (2 * v);
            car.z = Math.max(car.z, 0.01);
            race.events.push({ type: 'jump', car: car.index, big: true });
        } else if (car.z <= 0) {
            // Too slow: from the height of the bridge down to the road below, where the others come.
            car.height = car.level = 0;
            car.over = false;
            car.z = BRIDGE;
            car.vz = 0;
            car.vx *= 0.3;
            car.vy *= 0.3;
            car.fell = H.fallTime;
            car.ghost = Math.max(car.ghost, H.fallTime);
            race.events.push({ type: 'fell', car: car.index });
        }
        return true;
    }

    // Runs after the contacts, when the rails have put every car back between them. Climbing costs a little speed, the
    // way down gives it back, and a fast car goes light over both crests.
    function followRoad(race, car) {
        const before = car.height, now = climb(race, car);
        car.height = now;
        car.level = now >= 0.5 ? 1 : 0;
        if (race.layout.gaps && flyOver(race, car)) return;
        const v = Math.hypot(car.vx, car.vy);
        if (now === before || v < 1 || !meets(now, before)) return;
        const keep = Math.max(0.5, 1 - (now - before) * H.climbCost * car.stats.top / v);
        car.vx *= keep;
        car.vy *= keep;
        if ((now === 1 || before === 1) && car.z === 0 && car.speed > car.stats.top * H.crestPace) {
            car.vz = H.crestLift * car.speed / car.stats.top;
            car.z = 0.01;
            race.events.push({ type: 'jump', car: car.index });
        }
    }

    // ---------------------------------------------------------------- cars

    function createCar(race, index, entry) {
        const track = race.track, L = race.layout, slot = track.slots[index], n = L.n;
        const stats = RTG.carStats(entry.classId, entry.upgrades || {});
        const car = {
            index, entry, stats, x: slot.x, y: slot.y, a: wrapAngle(slot.a), vx: 0, vy: 0, speed: 0, slip: 0, z: 0,
            surface: RTG.surfaceAt(track, slot.x, slot.y), lap: 0, node: 0, progress: 0, position: index + 1,
            finished: false, out: false, warned: false, finishTime: 0, penalty: 0, laps: [], bestLap: null, damage: clamp(Number(entry.damage) || 0, 0, 1),
            nitroLeft: stats.nitro || 0, nitroTime: 0, jokerDone: false, wrongWay: false, rpm: 0.2, cashWon: 0, spin: 0,
            // extras beyond the contract, safe to read
            level: 0,           // 0 on the ground, 1 on a bridge
            height: 0,          // the same without the step: 0..1 along a ramp
            cuts: 0, cutPenalty: 0,     // corner cuts so far, and the seconds they cost at the finish
            missed: false,      // skipped too much: on road that gives no credit
            jokerLate: false,
            jokerNode: -1,      // index in track.joker.path while on the joker route, else -1
            ammo: {}, front: null, rear: null,      // shots on board and the selected weapons
            flat: 0, hitImmune: 0, lockedBy: -1,
            stall: 0,           // the last part of whirl, s: the car stands still with a dead engine
            whirl: 0,           // s left of a spin after a weapon hit; the driver has no control until it ends
            launch: 0,          // s left of the extra pull after a good handbrake hairpin
            handbrake: false,   // true while the handbrake is biting
            steer: 0,           // smoothed steering -1..1
            offRoad: 0,         // 0 on the road .. 1 fully beside it
            gear: 1, draft: 0,  // draft 0..1 = in another car's slipstream
            ghost: 0,           // s left without car contact after a reset
            estimated: false    // true when the finish time was estimated
        };
        // internal state
        car.nitroBite = 0;
        car.recover = 0;        // s left of extra pull after a mistake
        car.help = entry.human ? H.help.byClass[entry.classId] || 0 : 0;
        car.r = stats.wid / 2;
        car.half = Math.max(0, (stats.len - stats.wid) / 2);
        car.bodyR = stats.hitWid / 2; // as wide and as long as it looks: only for contact with other cars
        car.bodyHalf = Math.max(0, (stats.hitLen - stats.hitWid) / 2);
        car.yaw = 0;
        car.vz = 0;
        car.over = false;       // above a gap in the road
        car.fell = 0;           // s until a car that fell into one is helped on
        car.grip = 1;
        car.oilTime = 0;
        car.regrip = 0;
        car.snap = 0;           // s left of the bite after a well timed handbrake slide
        car.wasHandbrake = false;
        car.swing = car.bite = 0;
        car.hairpinTime = car.hairpinEnd = 0;
        car.hairpinWide = false;
        car.slide = 0;          // s left on weapon oil
        car.whirlRate = 0;
        car.reload = 0;
        car.fireHeld = car.dropHeld = car.cycleHeld = false;
        car.cursor = -1;
        if (race.weapons) loadWeapons(car, entry.weapons);
        car.hazard = null;
        car.nitroHeld = false;
        car.trainWait = car.trainSide = car.trainRest = 0;
        car.held = false;       // the brake holds the car before a level crossing, until it is let go
        car.bumpWait = 0;
        car.stuckTime = 0;
        car.stuckX = car.x;
        car.stuckY = car.y;
        car.missTime = 0;
        car.lostTime = 0;
        car.wrongTime = 0;
        car.home = { time: 0, at: 0 };      // when and where in its tile the car last had credit
        car.skipTime = 0;
        car.cutWait = 0;
        car.lapStart = 0;
        // Unwrapped tile count from the finish line tile. Grid slots are behind it, so it starts at 0 or below.
        let best = 0, bestDist = Infinity;
        for (let i = 0; i < n; i++) {
            if (L.main[i].level) continue;      // nobody starts on a bridge
            const d = Math.hypot(L.main[i].x - car.x, L.main[i].y - car.y);
            if (d < bestDist) { bestDist = d; best = i; }
        }
        let k = (best - track.start.index + n) % n;
        if (k > n / 2) k -= n;
        car.tile = k;
        car.node = best;
        car.progress = k + tileFraction(L.main[best], car);
        car.startProgress = car.progress;
        return car;
    }

    function mainIndex(race, k) {
        const n = race.layout.n;
        return ((race.track.start.index + k) % n + n) % n;
    }

    // How far through a tile the car is: -0.5 at the entry edge, 0 in the middle, 0.5 at the exit edge.
    function tileFraction(t, car) {
        if (t.arc) {
            return clamp(bendShare(t.arc, car) * t.arc.m - t.part - 0.5, -0.5, 0.5);
        }
        const dx = car.x - t.x, dy = car.y - t.y;
        const along = t.inX === t.outX && t.inY === t.outY
            ? dx * t.inX + dy * t.inY
            : dx * (t.inX + t.outX) + dy * (t.inY + t.outY);
        return clamp(along / TILE, -0.5, 0.5);
    }

    // How far through a long bend: 0 where it begins, 1 where it ends.
    function bendShare(arc, car) {
        const x = car.x - arc.x, y = car.y - arc.y;
        return Math.atan2(x * arc.ix + y * arc.iy, -(x * arc.ox + y * arc.oy)) / (Math.PI / 2);
    }

    function currentTile(race, car) {
        return car.jokerNode >= 0 ? race.layout.joker[car.jokerNode] : race.layout.main[car.node];
    }

    // ---------------------------------------------------------------- driving

    function driveCar(race, car, input) {
        if (car.whirl > 0) {
            whirl(race, car);
            return;
        }
        const stats = car.stats, track = race.track;
        let throttle = cleanInput(input.throttle, 0, 1), brake = cleanInput(input.brake, 0, 1);
        // Without a brake the drift button is what stops the car for the train, and it holds it there without a slide.
        const stopping = race.driftOnly && !!input.handbrake && !!car.entry.human && waitsForTrain(race, car);
        if (stopping) { throttle = 0; brake = 1; }
        const steerIn = cleanInput(input.steer, -1, 1);
        if (!brake) car.held = false;
        const airborne = car.z > 0;

        car.surface = RTG.surfaceAt(track, car.x, car.y, car.level);
        const surf = (RTG.SURFACES && RTG.SURFACES[car.surface]) || PLAIN_SURFACE;
        car.grip += (surf.grip - car.grip) * 0.2;     // soften the step between two surfaces
        // Some tracks have snow or sand both on and beside the road, so the road edge counts, not only the surface.
        car.offRoad = clamp(RTG.roadDistance(track, car.x, car.y, car.level) / H.roughEdge, 0, 1);
        const loose = clamp((1 - car.grip) / H.looseRange, 0, 1);
        const worn = H.damageSlow(car.damage), health = 1 - worn;
        const flat = car.flat > 0;
        const top = stats.top * health * (flat ? H.weapons.spikes.flatTop : 1);

        const cos = Math.cos(car.a), sin = Math.sin(car.a);
        let vf = car.vx * cos + car.vy * sin;
        let vr = -car.vx * sin + car.vy * cos;
        const v = Math.abs(vf);
        const pace = v / stats.top;

        // Digital keys become a quick ramp: a little slower to wind on at speed, fast to centre or reverse.
        const winding = steerIn * car.steer >= 0 && Math.abs(steerIn) > Math.abs(car.steer);
        let wind = winding ? 8 - 2.5 * Math.min(1, pace) : 12;
        const help = car.help, helper = H.help, calm = H.steady, person = !!car.entry.human;
        if (person) car.recover = car.offRoad > 0.5 ? helper.recover : Math.max(0, car.recover - DT);
        // Back from the rough the car settles along the road by itself while no key is down.
        const guide = person && car.recover > 0 ? Math.max(help, calm.settle * (1 - car.offRoad)) : help;
        if (help && winding && Math.abs(car.steer) >= helper.tapTo) wind += (helper.holdRate - wind) * help;
        if (person && !steerIn) wind = calm.release;
        const past = person && car.offRoad > 0 ? roadTurn(race, car) : 0;     // times a turn: below 0 it goes too far
        car.steer = approach(car.steer, steerIn, wind * DT);

        // Nitro: one bottle per press.
        if (input.nitro && !car.nitroHeld && car.nitroLeft > 0 && car.nitroTime <= 0 && !car.finished) {
            car.nitroLeft--;
            car.nitroTime = H.nitroTime;
            race.events.push({ type: 'nitro', car: car.index });
        }
        car.nitroHeld = !!input.nitro;
        const boosting = car.nitroTime > 0;
        if (boosting) {
            car.nitroTime = Math.max(0, car.nitroTime - DT);
            car.nitroBite = H.nitroHold;
            if (input.nitro && brake < 0.1) throttle = 1;     // the nitro key works as gas too; letting go of the gas lifts
        }

        const nitroBite = Math.min(1, car.nitroBite / 0.3);     // 1 while it lasts, gone over the last 0.3 s
        car.nitroBite = Math.max(0, car.nitroBite - DT);
        const fadePace = pace / (1 + H.nitroFade * nitroBite);

        // Handbrake: locked rear wheels. The nose comes round fast while the car keeps sliding the old way, so it pays
        // where the road doubles back and only costs speed in an ordinary bend.
        const handbrake = !!input.handbrake && !stopping && !airborne && !car.finished && vf > H.handbrake.minSpeed;
        car.handbrake = handbrake;
        const lever = H.handbrake;
        if (handbrake) {
            if (!car.wasHandbrake) car.swing = car.snap = car.launch = car.hairpinTime = 0;
            car.swing += car.yaw * DT;
            car.regrip = lever.regrip;
        } else {
            if (car.wasHandbrake) {
                // The bite: the further the nose has swung round in one pull, the more of the slide turns into drive.
                car.bite = clamp((Math.abs(car.swing) - lever.biteFrom) / (lever.biteFull - lever.biteFrom), 0, 1);
                car.snap = lever.biteTime;
                car.regrip *= 1 - car.bite;
                if (car.bite > 0.5) enterHairpin(race, car);
            }
            if (car.snap > 0) car.snap -= DT;
            if (car.regrip > 0) car.regrip -= DT;
            if (car.hairpinTime > 0) {
                car.hairpinTime -= DT;
                if (car.progress >= car.hairpinEnd && car.offRoad < 0.5) {
                    car.hairpinTime = 0;
                    car.launch = car.hairpinWide ? lever.launchTimeWide : lever.launchTime;
                }
            }
            if (car.launch > 0) car.launch = Math.max(0, car.launch - DT);
        }
        const bite = !handbrake && car.snap > 0 ? car.bite : 0;
        car.wasHandbrake = handbrake;

        // Grip available sideways.
        let grip = stats.grip * car.grip * (1 - H.damageGripShare * worn) * (1 - (1 - H.roughGrip) * car.offRoad);
        // Near top speed the car pushes wide: a bend that is impossible flat out is easy after a lift or a dab of brake.
        grip *= H.gripFade(fadePace);
        if (help) grip *= 1 + helper.grip * help;
        grip *= 1 + (H.nitroGrip - 1) * nitroBite;
        if (car.oilTime > 0) {
            car.oilTime -= DT;
            grip *= 0.3;
        }
        if (car.hazard && car.hazard.type === 'puddle') grip *= 0.75;
        if (car.slide > 0) grip *= 0.25;
        if (flat) grip *= H.weapons.spikes.flatGrip;
        if (handbrake) grip *= lever.grip;
        else if (bite) grip *= 1 + (lever.biteGrip - 1) * bite;
        if (throttle > 0.5) grip *= 1 - H.looseGripLoss * loose;  // power loosens the tail on loose ground

        // --- along the car
        let force = 0;
        if (!airborne) {
            const power = stats.accel * health * (boosting ? H.nitroPower : 1);
            const vmax = top * (car.finished ? 0.7 : 1);
            // Surface accel scales the pull, surface drag sets the speed it settles at: top / sqrt(drag).
            let drag = surf.drag + Math.max(0, Math.max(H.roughDrag, surf.drag * H.roughDragFactor) - surf.drag) * car.offRoad * (1 - helper.roughDrag * help);
            if (car.hazard && car.hazard.type !== 'jump' && car.hazard.type !== 'boost' && car.hazard.type !== 'oil') drag += 0.5;
            drag = Math.min(drag, MAX_DRAG);
            const ratio = v / vmax;
            let resist = stats.accel * surf.accel * drag * (1 - H.draftGain * car.draft) * ratio * ratio;
            resist = Math.min(resist, stats.accel * 2 + 160);
            resist += Math.abs(car.yaw * vf) * H.scrub;       // front tyres scrub off speed in a bend
            if (vf >= -5) {
                force = throttle * power * surf.accel;
                if (car.slide > 0) force *= 0.15;               // wheels spinning in the oil
                if (handbrake) {
                    force = 0;
                    resist += (race.driftOnly && car.entry.human ? lever.brakeOnly : lever.brake) * stats.brake * Math.min(1, car.grip);
                } else if (car.launch > 0) force *= lever.launchPower;
                else if (car.regrip > 0) force *= lever.regripPower;   // the rear wheels spin up again
                if (throttle < 0.05) resist += H.engineBrake + H.engineBrakeAccel * stats.accel;        // engine braking
                if (throttle < 0.05 && !brake && !handbrake && car.entry.human && !car.finished && vf > 6) resist += stats.lift * stats.brake * (H.brakeBase + H.brakeGrip * Math.min(1, car.grip)); // better brakes bite on the lift too
                if (brake > 0) {
                    if (vf > 6) resist += brake * stats.brake * (H.brakeBase + H.brakeGrip * Math.min(1, car.grip));
                    else if (throttle < 0.05 && !holdsForTrain(race, car)) force = -brake * stats.accel * 0.8;
                }
            } else {
                force = -brake * stats.accel * 0.8 * clamp(1 + vf / 75, 0, 1);
                resist += 30 + throttle * stats.brake;
            }
            if (car.recover > 0 && pace < helper.recoverPace) force *= 1 + helper.recoverPull * help;
            if (vf > 0) vf = force < 0 ? vf + (force - resist) * DT : Math.max(0, vf + force * DT - resist * DT);
            else vf = Math.min(vf + force * DT + resist * DT * (vf < 0 ? 1 : 0), Math.max(0, force * DT));
        }

        // --- turning
        const slipAngle = v > 15 ? Math.atan2(vr, v) : 0;     // where the car moves compared to where it points
        const lowSpeed = clamp(vf / 60, -1, 1);
        const highSpeed = H.turnFade(fadePace);
        let yaw = car.steer * stats.turn * lowSpeed * highSpeed;
        if (handbrake) {
            yaw *= lever.turn;
            // Past about 65 degrees the car would only slide backwards.
            if (yaw * slipAngle < 0) yaw *= clamp((1.3 - Math.abs(slipAngle)) / 0.3, 0, 1);
        } else if (v > 40) {
            // The nose may turn only a bit faster than the tyres can bend the path: close to 1 stays planted on
            // asphalt, more lets the tail come round on loose ground. Braking helps the car rotate.
            // Beside the road a person's car keeps its nose close to its path: there a tap must not turn it further than on asphalt.
            // Up to where the nose points at the road ahead, and to catch a slide, the car keeps all its steering.
            const tame = person && yaw * past < 0 && yaw * slipAngle <= 0 ? car.offRoad : 0;
            const limit = Math.max(0.5, grip / v * (1.15 + 1.1 * loose * (1 - calm.nose * tame) + 0.15 * brake) * (1 - calm.turn * tame));
            yaw = clamp(yaw, -limit, limit);
            // A growing slide takes away more and more steering, so holding a key drifts instead of spinning.
            if (yaw * slipAngle < 0) {
                const deep = Math.abs(slipAngle) / (0.3 + 0.5 * loose);
                yaw *= clamp(1 - deep * deep, 0, 1);
            }
        }
        // The tail catches itself when the wheel is straight.
        yaw += slipAngle * (4.5 - 1.8 * loose) * (1 - 0.85 * Math.abs(car.steer)) * (handbrake ? 0.2 : 1);
        if (guide && !steerIn && !handbrake && !airborne && vf > 30) yaw += nudge(race, car) * guide;
        if (airborne) yaw *= 0.35;
        const dizzy = clamp(1 - Math.abs(car.spin) / 6, 0.2, 1);
        car.yaw += (yaw * dizzy - car.yaw) * (0.26 - 0.1 * loose);
        if (car.hazard && car.hazard.type === 'rut' && v > 50 && !airborne) car.yaw += (race.random() - 0.5) * 0.7;
        car.spin *= 1 - 5 * DT;
        if (Math.abs(car.spin) < 0.02) car.spin = 0;

        // --- across the car
        if (!airborne) {
            const before = vf * vf + vr * vr;
            const pull = clamp(-vr * (16 - 11.5 * Math.sqrt(loose)), -grip, grip);
            vr += pull * DT;
            // A powered slide keeps part of the speed the tyres would scrub off.
            if (throttle > 0.5 && vf > 40) {
                const lost = before - vf * vf - vr * vr;
                if (lost > 0) vf = Math.sqrt(vf * vf + lost * (0.35 + (lever.biteKeep - 0.35) * bite));
            }
        }

        car.vx = cos * vf - sin * vr;
        car.vy = sin * vf + cos * vr;
        car.a = wrapAngle(car.a + (car.yaw + car.spin) * DT);
        car.x += car.vx * DT;
        car.y += car.vy * DT;

        fly(race, car);
        updateRpm(car, Math.abs(vf), top, throttle);
        if (car.bumpWait > 0) car.bumpWait -= DT;
        if (car.ghost > 0) car.ghost -= DT;
    }

    // How far the nose has to turn (rad) to point along the road ahead; 0 when the car faces somewhere else entirely.
    function roadTurn(race, car) {
        const L = race.layout, here = currentTile(race, car);
        if (Math.cos(car.a) * here.dirX + Math.sin(car.a) * here.dirY < 0.3) return 0;
        const t = car.jokerNode >= 0 ? L.joker[car.jokerNode + 1] || L.main[mainIndex(race, car.tile + L.span)] : L.main[mainIndex(race, car.tile + 1)];
        return wrapAngle(Math.atan2(t.y + (t.outY - t.inY) * 14 - car.y, t.x + (t.outX - t.inX) * 14 - car.x) - car.a);
    }

    // While the driver steers neither way the car follows the road a little: strongest beside it, weaker near the middle.
    function nudge(race, car) {
        const help = H.help, off = RTG.roadDistance(race.track, car.x, car.y, car.level), turn = roadTurn(race, car);
        return Math.abs(turn) > 1.3 ? 0 : clamp(turn * 3, -1, 1) * help.nudge * clamp((off + help.nudgeEdge) / help.nudgeEdge, 0, 1);
    }

    function fly(race, car) {
        if (car.z <= 0) return;
        car.vz -= H.gravity * DT;
        car.z += car.vz * DT;
        if (car.z <= 0) {
            car.z = 0;
            car.vx *= 0.97;
            car.vy *= 0.97;
            race.events.push({ type: 'land', car: car.index, force: clamp(-car.vz / 150, 0, 1) });
            car.vz = 0;
        }
    }

    // After a hit the car turns exactly once around itself while it slides on, and comes out pointing the way it went in.
    function whirl(race, car) {
        car.surface = RTG.surfaceAt(race.track, car.x, car.y, car.level);
        car.whirl = Math.max(0, car.whirl - DT);
        // A missile takes all the speed: most of it in the spin, the rest at once when the spin is over.
        const dead = car.whirl < car.stall, keep = car.z > 0 ? 1 : 1 - (dead ? 14 : car.stall ? 3.2 : 0.9) * DT;
        car.vx *= keep;
        car.vy *= keep;
        if (!dead) car.a = wrapAngle(car.a + car.whirlRate * DT);
        if (car.stall) car.stuckTime = 0;       // standing here is part of the hit, not a car that is lost
        if (car.whirl <= 0) car.stall = 0;
        car.x += car.vx * DT;
        car.y += car.vy * DT;
        fly(race, car);
        car.handbrake = false;
        car.nitroHeld = true;       // a held key must not open a bottle by itself when the spin ends
        updateRpm(car, Math.hypot(car.vx, car.vy), car.stats.top, 0);
        if (car.bumpWait > 0) car.bumpWait -= DT;
        if (car.ghost > 0) car.ghost -= DT;
    }

    // A good slide inside a hairpin earns a launch out of its last bend. Single bends never do, so there the handbrake
    // only helps to rescue a corner taken too fast.
    function enterHairpin(race, car) {
        const L = race.layout;
        if (car.jokerNode >= 0) return;
        for (let d = -2; d <= 1; d++) {
            const bend = L.hairpins[mainIndex(race, car.tile + d)];
            if (!bend || bend * car.swing <= 0) continue;
            // Let go too early, still on the straight, or after the last bend, and there is no launch.
            const first = car.tile + d, last = first + Math.abs(bend);
            if (car.progress < first - H.handbrake.early || car.progress >= last) continue;
            car.hairpinEnd = last;
            car.hairpinTime = H.handbrake.hairpinTime;
            car.hairpinWide = Math.abs(bend) > 1;
            return;
        }
    }

    function updateRpm(car, v, top, throttle) {
        const ratio = v / top;
        let g = car.gear;
        while (g < 5 && ratio > GEARS[g]) g++;
        while (g > 1 && ratio < GEARS[g - 1] - 0.05) g--;    // overlap so the gearbox does not hunt
        car.gear = g;
        const inGear = clamp((ratio - GEARS[g - 1]) / (GEARS[g] - GEARS[g - 1]), 0, 1);
        const target = Math.min(1, 0.2 + (g > 1 ? 0.25 : 0) + inGear * (g > 1 ? 0.5 : 0.75) + throttle * 0.05);
        car.rpm += (target - car.rpm) * 0.25;
    }

    // ---------------------------------------------------------------- hazards and pickups

    // A jump reaches over the whole road, as it is painted. The other things are round.
    function onHazard(race, h, dx, dy) {
        if (h.type !== 'jump') return dx * dx + dy * dy < h.r * h.r;
        const c = Math.cos(h.a), s = Math.sin(h.a);
        return Math.abs(dx * c + dy * s) < 17 && Math.abs(dy * c - dx * s) < race.track.roadHalf - 2;
    }

    function touchHazards(race, car) {
        if (car.z > 0) return;
        const v = Math.hypot(car.vx, car.vy);
        let inside = null;
        for (const h of race.layout.hazards[cellOf(race.track, car)]) {
            const dx = car.x - h.x, dy = car.y - h.y;
            if (onHazard(race, h, dx, dy) && meets(heightOf(race, h), car.height)) { inside = h; break; }
        }
        if (inside && inside !== car.hazard) {
            if (inside.type === 'jump') {
                if (car.speed > H.jumpMinSpeed) {
                    car.vz = H.jumpLift + H.jumpLiftPace * car.speed;
                    car.z = 0.01;
                    race.events.push({ type: 'jump', car: car.index });
                }
            } else if (inside.type === 'boost') {
                const c = Math.cos(inside.a), s = Math.sin(inside.a);
                if (v > 25 && !car.finished && (car.vx * c + car.vy * s) > 0.6 * v) { // only in the direction of the arrows
                    const kick = car.stats.top * H.boostKick;
                    car.vx += car.vx / v * kick;
                    car.vy += car.vy / v * kick;
                    car.nitroTime = Math.max(car.nitroTime, H.boostTime); // from here on it is like a short bottle, but free
                    race.events.push({ type: 'boost', car: car.index });
                }
            } else if (inside.type === 'oil' && v > 40) {
                car.oilTime = 0.7;
                // Kick the tail the way the car is already turning, or at random when it runs straight.
                const side = Math.abs(car.yaw) > 0.3 ? Math.sign(car.yaw) : race.random() < 0.5 ? -1 : 1;
                car.spin = clamp(car.spin + side * (1.5 + 2 * Math.min(1, v / 220)), -9, 9);
                race.events.push({ type: 'oil', car: car.index });
            } else if (inside.type === 'puddle' && v > 40) {
                race.events.push({ type: 'splash', car: car.index, x: car.x, y: car.y });
            }
        }
        car.hazard = inside;
    }

    function takeCash(race, car) {
        for (const p of race.cash) {
            if (p.taken) continue;
            const dx = car.x - p.x, dy = car.y - p.y;
            if (dx * dx + dy * dy < 20 * 20 && meets(heightOf(race, p), car.height)) {
                p.taken = true;
                car.cashWon += RTG.CASH_PICKUP ? RTG.CASH_PICKUP(car.entry.classId) : 0;
                race.events.push({ type: 'cash', car: car.index, x: p.x, y: p.y });
            }
        }
    }

    function cellOf(track, car) {
        return clamp(Math.floor(car.y / TILE), 0, track.h - 1) * track.w + clamp(Math.floor(car.x / TILE), 0, track.w - 1);
    }

    // ---------------------------------------------------------------- contacts

    function wear(car, amount) {
        const free = car.entry.human ? Math.max(0, LAST_STAND.from - car.damage) : amount;
        car.damage = Math.min(1, car.damage + Math.min(amount, free) + Math.max(0, amount - free) * LAST_STAND.share);
    }

    function hurt(car, impact, amount) {
        const force = impact / car.stats.top - SAFE_IMPACT;
        if (car.finished || force <= 0) return;
        const armor = clamp(car.stats.armor || 0, 0, 1);
        const soft = (RTG.CLASSES[car.entry.classId] || {}).soft || 1;
        wear(car, force * amount * soft * (1 - armor) * (1 - H.help.damage * car.help));
    }

    // Turn a car by a hit of `dv` px/s along (nx, ny) at lever (lx, ly). Light touches barely turn it.
    function twist(car, lx, ly, nx, ny, dv) {
        const inertia = (car.stats.len * car.stats.len + car.stats.wid * car.stats.wid) / 4;
        car.spin = clamp(car.spin + (lx * ny - ly * nx) * dv / inertia * Math.min(1, dv / 80), -9, 9);
    }

    const near = { s: 0, t: 0 };
    // Closest points of two car centre lines. Cars are capsules: round noses slide past each other, never hook.
    function closest(A, B) {
        const ax = Math.cos(A.a), ay = Math.sin(A.a), bx = Math.cos(B.a), by = Math.sin(B.a);
        const dx = B.x - A.x, dy = B.y - A.y;
        const b = ax * bx + ay * by, d = ax * dx + ay * dy, e = bx * dx + by * dy, den = 1 - b * b;
        const rail = B.bodyHalf === undefined, long = rail ? A.half : A.bodyHalf, other = rail ? B.half : B.bodyHalf; // rails go by the size for the road
        let s = den > 1e-4 ? clamp((d - b * e) / den, -long, long) : clamp(d / 2, -long, long);
        const t = clamp(b * s - e, -other, other);
        s = clamp(b * t + d, -long, long);
        near.s = s;
        near.t = t;
    }

    function hitCars(race, A, B, firstPass) {
        const dx = B.x - A.x, dy = B.y - A.y;
        const reach = A.bodyHalf + A.bodyR + B.bodyHalf + B.bodyR;
        if (dx * dx + dy * dy > reach * reach || Math.abs(A.z - B.z) > 8 || !meets(A.height, B.height)) return;
        closest(A, B);
        const ax = Math.cos(A.a) * near.s, ay = Math.sin(A.a) * near.s;
        const bx = Math.cos(B.a) * near.t, by = Math.sin(B.a) * near.t;
        let nx = dx + bx - ax, ny = dy + by - ay, dist = Math.hypot(nx, ny);
        const overlap = A.bodyR + B.bodyR - dist;
        if (overlap <= 0) return;
        if (A.ghost > 0 || B.ghost > 0) {
            // Stay a ghost until clear, so nobody turns solid inside another car.
            if (A.ghost > 0) A.ghost = Math.max(A.ghost, 0.1);
            if (B.ghost > 0) B.ghost = Math.max(B.ghost, 0.1);
            return;
        }
        if (dist < 0.01) {
            // Centre lines cross: separate along the line between the centres, or sideways if those coincide too.
            const d = Math.hypot(dx, dy);
            if (d > 0.01) { nx = dx / d; ny = dy / d; } else { nx = -Math.sin(A.a); ny = Math.cos(A.a); }
        } else { nx /= dist; ny /= dist; }

        const im = 1 / A.stats.mass, jm = 1 / B.stats.mass, sum = im + jm;
        const push = overlap * 0.8 / sum;
        A.x -= nx * push * im;
        A.y -= ny * push * im;
        B.x += nx * push * jm;
        B.y += ny * push * jm;

        const closing = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
        if (closing <= 0) return;
        // Impulse on the centres only (no friction between the cars), so contact can never add speed overall.
        const j = (1 + CAR_BOUNCE) * closing / sum;
        A.vx -= nx * j * im;
        A.vy -= ny * j * im;
        B.vx += nx * j * jm;
        B.vy += ny * j * jm;
        twist(A, ax, ay, -nx, -ny, j * im);
        twist(B, bx, by, nx, ny, j * jm);
        hurt(A, closing, race.track.arena ? CAR_DAMAGE * DERBY_DAMAGE : CAR_DAMAGE);
        hurt(B, closing, race.track.arena ? CAR_DAMAGE * DERBY_DAMAGE : CAR_DAMAGE);
        if (firstPass && closing > 14 && (A.bumpWait <= 0 || B.bumpWait <= 0 || closing > 90)) {
            A.bumpWait = B.bumpWait = 0.2;
            race.events.push({ type: 'bump', car: A.index, other: B.index,
                x: A.x + ax + nx * A.bodyR, y: A.y + ay + ny * A.bodyR, force: clamp(closing / 180, 0, 1) });
        }
    }

    function hitProps(race, car) {
        for (const p of race.layout.props[cellOf(race.track, car)]) {
            const dx = p.x - car.x, dy = p.y - car.y;
            const reach = p.r + car.half + car.r;
            if (dx * dx + dy * dy > reach * reach || !meets(p.level || 0, car.height)) continue;
            const cos = Math.cos(car.a), sin = Math.sin(car.a);
            const s = clamp(dx * cos + dy * sin, -car.half, car.half);
            const lx = cos * s, ly = sin * s;
            let nx = lx - dx, ny = ly - dy;               // from the prop towards the car
            const dist = Math.hypot(nx, ny), overlap = p.r + car.r - dist;
            if (overlap <= 0) continue;
            if (SOFT_PROPS[p.type]) {
                // Cones and bushes are run over: a slap and a little lost speed.
                const v = Math.hypot(car.vx, car.vy);
                if (v > 70) {
                    car.vx *= 0.985;
                    car.vy *= 0.985;
                }
                if (car.bumpWait <= 0 && v > 40) {
                    race.events.push({ type: 'bump', car: car.index, other: -1, x: p.x, y: p.y, force: 0.15 });
                }
                if (v > 40) car.bumpWait = 0.2;
                continue;
            }
            if (dist > 0.01) { nx /= dist; ny /= dist; } else { nx = -cos; ny = -sin; }
            bounce(race, car, nx, ny, overlap, lx, ly, p.x + nx * p.r, p.y + ny * p.r);
        }
    }

    // Solid, immovable contact. (nx, ny) points away from the obstacle.
    function bounce(race, car, nx, ny, overlap, lx, ly, px, py) {
        car.x += nx * overlap;
        car.y += ny * overlap;
        const closing = -(car.vx * nx + car.vy * ny), speed = Math.hypot(car.vx, car.vy);
        if (car.help && closing > 0 && closing < speed * Math.sin(H.help.slideAngle)) {
            slideAlong(race, car, nx, ny, closing, speed, px, py);
            return;
        }
        if (closing > 0) {
            if (car.help) car.recover = H.help.recover;
            car.vx += nx * closing * (1 + PROP_BOUNCE);
            car.vy += ny * closing * (1 + PROP_BOUNCE);
            twist(car, lx, ly, nx, ny, closing * 0.6);
            hurt(car, closing, PROP_DAMAGE);
            if (closing > 14 && (car.bumpWait <= 0 || closing > 90)) {
                car.bumpWait = 0.2;
                race.events.push({ type: 'bump', car: car.index, other: -1, x: px, y: py, force: clamp(closing / 180, 0, 1) });
            }
        }
        // Turn a nose that points into the obstacle towards its free side, so holding the throttle drives around it.
        const cos = Math.cos(car.a), sin = Math.sin(car.a);
        if (cos * nx + sin * ny < -0.2) {
            const side = cos * ny - sin * nx;
            car.spin = approach(car.spin, side >= 0 ? 2.6 : -2.6, 1.3);
        }
    }

    // With help a glancing hit turns the car along the obstacle instead of stopping it.
    function slideAlong(race, car, nx, ny, closing, speed, px, py) {
        const side = car.vx * -ny + car.vy * nx >= 0 ? 1 : -1, tx = -ny * side, ty = nx * side;
        const along = car.vx * tx + car.vy * ty, keep = along + (Math.max(along, speed * H.help.slideKeep) - along) * car.help;
        car.vx = tx * keep + nx * closing * 0.15;
        car.vy = ty * keep + ny * closing * 0.15;
        const turn = wrapAngle(Math.atan2(ty, tx) - car.a);
        if (Math.abs(turn) < 1.4) car.spin = clamp(turn * 6 * car.help, -4, 4);
        car.recover = H.help.recover;
        hurt(car, closing, PROP_DAMAGE);
        if (closing > 14 && (car.bumpWait <= 0 || closing > 90)) {
            car.bumpWait = 0.2;
            race.events.push({ type: 'bump', car: car.index, other: -1, x: px, y: py, force: clamp(closing / 180, 0, 1) });
        }
    }

    function keepOnMap(race, car) {
        const w = race.track.w * TILE, h = race.track.h * TILE, m = 14;
        if (car.x < m) bounce(race, car, 1, 0, m - car.x, 0, 0, 0, car.y);
        else if (car.x > w - m) bounce(race, car, -1, 0, car.x - w + m, 0, 0, w, car.y);
        if (car.y < m) bounce(race, car, 0, 1, m - car.y, 0, 0, car.x, 0);
        else if (car.y > h - m) bounce(race, car, 0, -1, car.y - h + m, 0, 0, car.x, h);
    }

    // ---------------------------------------------------------------- the freight train

    // race.train: { x, hw, y (its front), length, speed, dir 1 (south), on (on the map), warn (the lamps blink), comes (s until its front
    // reaches the road, below 0 when it is there), opens (s until its tail has left the road), pass (how many came before), seed }.
    // It is one long solid box. The front throws cars aside, the sides push them off: nothing gets through, under or stuck.
    const TRAIN = {
        first: 13, firstMore: 8,    // s from GO until the first one is at the road
        every: 20, everyMore: 8,    // s from one train to the next
        warn: 4.4,                  // s of warning before it is there
        aside: 165, ahead: 0.8,     // px/s sideways after a hit by its front; share of its own speed that the car gets along the line
        hop: 62, whirl: 0.85, damage: 0.28, again: 1.5,     // s until the same car can be hurt by the front again
        wake: 45,                   // px/s: a car that leans on a wagon is pushed off at least this fast
        clack: 98                   // px between two pairs of wheels
    };
    H.train = TRAIN;

    function createTrain(track, seed) {
        const line = track.train;
        if (!line) return null;
        const random = seededRandom((seed || 1) * 7907 + 131);
        for (let i = 0; i < 4; i++) random();   // neighbouring seeds start alike
        const road = line.crossings[0];
        const train = { x: line.x, hw: line.hw, y: line.top, length: line.length, speed: line.speed, dir: 1, on: false, warn: false, comes: 99, opens: 99, pass: 0,
            seed: seed || 1, clock: 0, at: TRAIN.first + random() * TRAIN.firstMore, near: road.y - track.roadHalf, far: road.y + track.roadHalf, bottom: line.bottom, random, bell: 0 };
        return train;
    }

    function moveTrain(race) {
        const t = race.train;
        t.clock += DT;
        const before = t.y, was = t.warn;
        // The last lap belongs to the drivers: a train that has not come into sight by then, and whose lamps are still dark, waits,
        // so nobody loses the race to it at the very end.
        const start = Math.max(TRAIN.warn, t.near / t.speed);
        if (!t.on && t.comes < start + 2 * DT && t.comes >= start && race.phase === 'racing' && race.cars[race.order[0]].lap >= race.laps - 1) t.at += DT;
        t.comes = t.at - t.clock;
        t.y = t.near - t.comes * t.speed;
        t.opens = (t.far + t.length - t.y) / t.speed;
        if (t.y - t.length > t.bottom + 60) {
            t.pass++;
            t.at += TRAIN.every + t.random() * TRAIN.everyMore;
            t.comes = t.at - t.clock;
            t.y = t.near - t.comes * t.speed;
            t.opens = (t.far + t.length - t.y) / t.speed;
        }
        t.on = t.y > 0;
        t.warn = t.comes < TRAIN.warn && t.opens > 0;
        if (t.warn && !was) { t.bell = 0; trainSays(race, 'horn'); }
        if (t.warn && t.bell-- <= 0) { trainSays(race, 'bell'); t.bell = 23; }
        if (t.on && before < t.near - 1.1 * t.speed && t.y >= t.near - 1.1 * t.speed) trainSays(race, 'horn');
        // Wheels over the joint at the road
        if (t.y > t.near && t.opens > 0 && Math.floor((t.y - t.near) / TRAIN.clack) !== Math.floor((before - t.near) / TRAIN.clack)) trainSays(race, 'clack');
    }

    function trainSays(race, what) {
        const t = race.train;
        race.events.push({ type: 'train', what, x: t.x, y: what === 'horn' ? Math.min(t.y, t.near) : (t.near + t.far) / 2 });
    }

    function underTrain(t, x, y, r) {
        return t.on && Math.abs(x - t.x) < t.hw + r && y < t.y + r && y > t.y - t.length - r;
    }

    // Distance to the rails for a car that is on its way to them, on the straight before the road crosses; 0 for all others.
    // reach: only within this many px, on top of the way it needs to stop.
    function beforeRails(race, car, reach) {
        for (const c of race.track.train.crossings) {
            const left = (c.x - car.x) * c.dx;
            if (left > 0 && left < reach + car.speed * car.speed / (1.3 * car.stats.brake) && car.height < 0.5 && Math.abs(car.y - c.y) < 75 && Math.cos(car.a) * c.dx > 0.5) return left;
        }
        return 0;
    }

    // Standing before the rails while the lamps blink: here the brake holds the car instead of driving it backwards, so one may just
    // keep it down. With the nose already in the way of the train the car can still back off.
    function waitsForTrain(race, car) {
        if (!race.train || !race.train.warn) return false;
        const left = beforeRails(race, car, 330);
        return left > race.train.hw + car.half + car.r + 3;
    }

    function holdsForTrain(race, car) {
        return car.held = car.held || waitsForTrain(race, car);
    }

    function hitTrain(race, car) {
        const t = race.train;
        if (car.trainWait > 0) car.trainWait -= DT / 2;     // called twice a step
        if (!t.on || car.height >= 0.5) return;
        const reach = car.half + car.r, tail = t.y - t.length;
        if (Math.abs(car.x - t.x) >= t.hw + reach || car.y - reach >= t.y || car.y + reach <= tail) return;
        const cos = Math.cos(car.a), sin = Math.sin(car.a);
        let most = 0, nx = 0, ny = 0, at = 0;
        for (let k = -1; k <= 1; k++) {
            const px = car.x + cos * car.half * k - t.x, py = car.y + sin * car.half * k;
            const qx = clamp(px, -t.hw, t.hw), qy = clamp(py, tail, t.y);
            let dx = px - qx, dy = py - qy, d = Math.hypot(dx, dy), deep;
            if (d > 0.01) { dx /= d; dy /= d; deep = car.r - d; } else { // the middle of the car is inside
                dx = (car.x - t.x || 1) >= 0 ? 1 : -1;
                dy = 0;
                deep = car.r + t.hw - px * dx;
            }
            if (deep > most) { most = deep; nx = dx; ny = dy; at = car.half * k; }
        }
        if (most <= 0) return;
        const front = car.y > t.y - 9;      // it was ahead of the engine, not beside it
        if (front) {
            // Off the line it goes, to the side it is nearer to or already moving to
            if (!(car.trainWait > 0)) {
                car.trainSide = car.x - t.x + car.vx * 0.12 >= 0 ? 1 : -1;
                const hit = Math.hypot(car.vx, car.vy - t.speed), keep = 1 - clamp(car.stats.armor || 0, 0, 1);
                car.vx = car.trainSide * Math.max(TRAIN.aside, Math.abs(car.vx) * 0.5);
                car.vy = t.speed * TRAIN.ahead;
                if (!car.finished) wear(car, TRAIN.damage * keep * (1 - H.help.damage * car.help));
                car.stall = 0;
                car.held = false;
                car.whirl = Math.round(TRAIN.whirl / DT) * DT - DT / 2;
                car.whirlRate = car.trainSide * TAU / TRAIN.whirl;
                car.nitroTime = car.yaw = car.spin = car.steer = car.slide = 0;
                car.hitImmune = Math.max(car.hitImmune, 2);
                car.vz = TRAIN.hop;
                car.z = Math.max(car.z, 0.01);
                if (car.help) car.recover = H.help.recover;
                race.events.push({ type: 'bump', car: car.index, other: -1, x: car.x, y: t.y, force: 1, train: true });
                race.events.push({ type: 'train', what: 'hit', car: car.index, x: car.x, y: t.y, force: clamp(hit / 260, 0.5, 1) });
            }
            car.trainWait = TRAIN.again;
            car.vx = car.trainSide * Math.max(TRAIN.aside * 0.8, Math.abs(car.vx));
            // Shoved ahead while it slides off; at the edge of the map there is only the way to the side.
            const room = race.track.h * TILE - 14 - car.y, side = t.hw + reach - (car.x - t.x) * car.trainSide;
            const push = Math.min(most, Math.max(0, room));
            car.y += push;
            car.x += car.trainSide * Math.min(side, push < most ? 9 : 1.2);
            return;
        }
        const side = car.x >= t.x ? 1 : -1, passing = Math.abs(nx) < 0.5;   // the tail has nothing that pushes back
        if (passing) {
            car.y += ny * most;
            if (car.vy * ny < 0) car.vy = 0;
            return;
        }
        // Along the wagons: a hard wall that moves, which drags the near end of the car a little with it
        const lx = cos * at, ly = sin * at, closing = -car.vx * side;
        bounce(race, car, side, 0, Math.min(most, t.hw + reach - (car.x - t.x) * side), lx, ly, t.x + side * t.hw, car.y + ly);
        if (closing > 25) {
            car.vy += 0.22 * (t.speed - car.vy);
            race.events.push({ type: 'train', what: 'scrape', car: car.index, x: t.x + side * t.hw, y: car.y + ly, force: clamp(closing / 200, 0, 1) });
        }
        if (car.vx * side < TRAIN.wake) car.vx = side * TRAIN.wake;
    }

    function updateDraft(race) {
        for (const car of race.cars) {
            let tow = 0;
            if (car.speed > car.stats.top * 0.5 && car.z === 0) {
                const cos = Math.cos(car.a), sin = Math.sin(car.a);
                for (const o of race.cars) {
                    if (o === car || o.speed < o.stats.top * 0.4 || !meets(o.height, car.height)) continue;
                    const dx = o.x - car.x, dy = o.y - car.y, ahead = dx * cos + dy * sin;
                    if (ahead < 15 || ahead > 130 || Math.abs(dy * cos - dx * sin) > 13) continue;
                    if (Math.cos(o.a - car.a) > 0.9) { tow = 1; break; }
                }
            }
            car.draft = approach(car.draft, tow, DT * 2.5);
        }
    }

    // ---------------------------------------------------------------- weapons

    function slotOf(id) { return FRONT_WEAPONS[id] ? 'front' : 'rear'; }

    function loadWeapons(car, weapons) {
        for (const id of WEAPON_ORDER) {
            const count = Math.floor(Number(weapons && weapons[id]));
            if (!(count > 0)) continue;
            car.ammo[id] = count;
            if (!car[slotOf(id)]) car[slotOf(id)] = id;
        }
    }

    // One button steps through everything on board; each press puts the next weapon into its slot.
    function cycleWeapon(car) {
        for (let k = 1; k <= WEAPON_ORDER.length; k++) {
            const at = (car.cursor + k) % WEAPON_ORDER.length, id = WEAPON_ORDER[at];
            if (car.ammo[id] > 0 && car[slotOf(id)] !== id) {
                car[slotOf(id)] = id;
                car.cursor = at;
                return;
            }
        }
    }

    function spend(car, id) {
        const slot = slotOf(id);
        car.ammo[id]--;
        car.reload = H.weapons.reload;
        if (car.ammo[id] > 0) return;
        const at = WEAPON_ORDER.indexOf(id);
        car[slot] = null;
        for (let k = 1; k < WEAPON_ORDER.length && !car[slot]; k++) {
            const next = WEAPON_ORDER[(at + k) % WEAPON_ORDER.length];
            if (slotOf(next) === slot && car.ammo[next] > 0) car[slot] = next;
        }
    }

    function useWeapons(race, car, input) {
        const fire = !!input.fire && !car.fireHeld, drop = !!input.drop && !car.dropHeld, cycle = !!input.cycle && !car.cycleHeld;
        car.fireHeld = !!input.fire;
        car.dropHeld = !!input.drop;
        car.cycleHeld = !!input.cycle;
        if (car.reload > 0) car.reload -= DT;
        if (car.finished) return;
        if (cycle) cycleWeapon(car);
        if ((!fire && !drop) || race.time < H.weapons.safeStart || car.whirl > 0 || car.reload > 0) return;
        const id = fire ? car.front : car.rear;
        if (!id) {
            race.events.push({ type: 'empty', car: car.index });
            return;
        }
        if (car.z > H.weapons.clearHeight) return;
        spend(car, id);
        launch(race, car, id, fire);
    }

    function launch(race, car, id, front) {
        const spec = H.weapons[id], cos = Math.cos(car.a), sin = Math.sin(car.a);
        const reach = front ? car.half + car.r + 5 : -(car.half + car.r + spec.r + 2);
        const o = { id: ++race.lastObject, type: id, x: car.x + cos * reach, y: car.y + sin * reach, a: car.a, z: front ? 4 : 0,
            owner: car.index, age: 0, front, speed: 0, target: -1,
            level: car.level, height: car.height,
            r: spec.r, left: spec.hits || 1 };     // left = hits until it is used up; r shrinks with it
        settle(race, o);
        if (front) {
            o.speed = Math.max(spec.minSpeed, car.speed + spec.extraSpeed);
            if (id === 'homing') o.target = findTarget(race, car);
        }
        race.objects.push(o);
        if (race.objects.length > H.weapons.maxObjects) {
            const oldest = race.objects.findIndex(function (other) { return !other.front; });
            race.objects.splice(Math.max(0, oldest), 1);
        }
        race.events.push({ type: front ? 'fire' : 'drop', car: car.index, weapon: id, x: o.x, y: o.y });
        if (o.target >= 0) race.events.push({ type: 'lock', car: o.target, by: car.index });
    }

    function settle(race, o) {
        o.height = climb(race, o);
        o.level = o.height >= 0.5 ? 1 : 0;
    }

    // The nearest car ahead that is roughly in front of the nose and not hidden behind a prop.
    function findTarget(race, car) {
        const spec = H.weapons.homing;
        let best = -1, bestDist = spec.range;
        for (const other of race.cars) {
            if (other === car || other.finished || other.ghost > 0 || !meets(other.height, car.height)) continue;
            const dist = Math.hypot(other.x - car.x, other.y - car.y);
            const off = Math.abs(wrapAngle(Math.atan2(other.y - car.y, other.x - car.x) - car.a));
            if (dist < bestDist && off < spec.cone && clearPath(race, car, other)) {
                bestDist = dist;
                best = other.index;
            }
        }
        return best;
    }

    function solidAt(race, x, y, r, height) {
        const track = race.track, L = race.layout;
        if (x < 0 || y < 0 || x >= track.w * TILE || y >= track.h * TILE) return true;
        const cell = Math.floor(y / TILE) * track.w + Math.floor(x / TILE);
        if (race.train && height < 0.5 && underTrain(race.train, x, y, r)) return true;
        for (const p of L.props[cell]) {
            if (!SOFT_PROPS[p.type] && meets(p.level || 0, height) && (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) < (p.r + r) * (p.r + r)) return true;
        }
        if (!L.rails) return false;
        for (const rail of L.rails[cell]) {
            const cos = Math.cos(rail.a), sin = Math.sin(rail.a), dx = x - rail.x, dy = y - rail.y;
            const t = clamp(dx * cos + dy * sin, -rail.half, rail.half);
            if (Math.hypot(dx - cos * t, dy - sin * t) < rail.r + r && railStops(rail, t, height)) return true;
        }
        return false;
    }

    function clearPath(race, from, to) {
        const dx = to.x - from.x, dy = to.y - from.y, rise = to.height - from.height;
        const n = Math.ceil(Math.hypot(dx, dy) / (race.layout.rails ? 3 : 8));      // rails are thin: look closer
        for (let i = 1; i < n; i++) {
            const f = i / n;
            if (solidAt(race, from.x + dx * f, from.y + dy * f, 0, from.height + rise * f)) return false;
        }
        return true;
    }

    // Distance from a point to the car's skin; negative inside.
    function distanceToCar(car, x, y) {
        const cos = Math.cos(car.a), sin = Math.sin(car.a), dx = x - car.x, dy = y - car.y;
        const s = clamp(dx * cos + dy * sin, -car.half, car.half);
        return Math.hypot(dx - cos * s, dy - sin * s) - car.r;
    }

    function updateObjects(race) {
        for (const car of race.cars) car.lockedBy = -1;
        let kept = 0;
        for (const o of race.objects) {
            o.age += DT;
            const alive = o.age < H.weapons[o.type].life && (o.front ? moveProjectile(race, o) : checkDrop(race, o));
            if (alive) {
                race.objects[kept++] = o;
                if (o.target >= 0) race.cars[o.target].lockedBy = o.owner;
            } else if (o.front) race.events.push({ type: 'explode', x: o.x, y: o.y });
        }
        race.objects.length = kept;
    }

    function moveProjectile(race, o) {
        const spec = H.weapons[o.type];
        if (o.target >= 0) {
            const t = race.cars[o.target];
            const turn = wrapAngle(Math.atan2(t.y - o.y, t.x - o.x) - o.a);
            // It loses a car that gets out of its view, behind a prop, or is already being dealt with.
            if (Math.abs(turn) > spec.breakAngle || t.hitImmune > 0 || t.finished || t.ghost > 0
                || !meets(t.height, o.height) || !clearPath(race, o, t)) o.target = -1;
            else o.a = wrapAngle(o.a + clamp(turn, -spec.turn * DT, spec.turn * DT));
        }
        // Steps of at most 3 px, far less than the width of a car, so nothing is ever jumped over.
        const n = Math.ceil(o.speed * DT / 3), dx = Math.cos(o.a) * o.speed * DT / n, dy = Math.sin(o.a) * o.speed * DT / n;
        for (let i = 0; i <= n; i++) {
            if (i) {
                o.x += dx;
                o.y += dy;
                settle(race, o);
            }
            if (solidAt(race, o.x, o.y, spec.r, o.height)) return false;
            for (const car of race.cars) {
                if (car.index === o.owner || car.finished || car.ghost > 0 || car.z > 14 || !meets(car.height, o.height)) continue;
                if (distanceToCar(car, o.x, o.y) > spec.r) continue;
                hitCar(race, car, o);
                return false;
            }
        }
        return true;
    }

    function checkDrop(race, o) {
        const W = H.weapons, spec = W[o.type];
        if (race.train && o.height < 0.5 && underTrain(race.train, o.x, o.y, o.r * 0.5)) { // the wheels take it along
            if (o.type === 'mine') race.events.push({ type: 'explode', x: o.x, y: o.y });
            return false;
        }
        for (const car of race.cars) {
            if (car.finished || car.ghost > 0 || car.hitImmune > 0 || car.z > W.clearHeight || !meets(car.height, o.height)) continue;
            if (car.index === o.owner && o.age < W.ownerSafe) continue;
            if (Math.abs(car.x - o.x) + Math.abs(car.y - o.y) > 60 || distanceToCar(car, o.x, o.y) > o.r) continue;
            if (o.type === 'oil' && Math.hypot(car.vx, car.vy) < 40) continue;
            hitCar(race, car, o);
            if (o.type === 'mine') race.events.push({ type: 'explode', x: o.x, y: o.y });
            if (--o.left <= 0) return false;
            o.r = spec.smallR;                        // the first car carries half of the oil away
        }
        return true;
    }

    // A car that was hit a moment ago stops a projectile but takes no harm.
    function hitCar(race, car, o) {
        if (car.hitImmune > 0) return;
        const spec = H.weapons[o.type], keep = 1 - clamp(car.stats.armor || 0, 0, 1);
        car.hitImmune = H.weapons.immunity;
        race.events.push({ type: 'hit', car: car.index, by: o.owner, weapon: o.type, x: o.x, y: o.y });
        const side = Math.abs(car.yaw) > 0.3 ? Math.sign(car.yaw) : o.id % 2 ? 1 : -1;
        if (spec.damage && !car.finished) wear(car, spec.damage * keep);
        if (o.type === 'oil') {
            car.slide = spec.slide * keep;
            car.spin = side * (2 + 4 * keep);
        } else if (o.type === 'spikes') {
            car.flat = spec.flat * keep;
            race.events.push({ type: 'flat', car: car.index });
        } else {
            const slow = 1 - spec.slow * keep;
            car.vx *= slow;
            car.vy *= slow;
            // Always one full turn, but a well armored car gets it over with sooner.
            const steps = Math.round(spec.whirl * (0.5 + 0.5 * keep) / DT);
            car.stall = spec.stall ? Math.round(spec.stall * (0.4 + 0.6 * keep) / DT) * DT : 0;
            car.whirl = steps * DT + car.stall - DT / 2;
            if (car.stall) car.hitImmune += car.stall;      // time to get going before the next one can hit
            car.whirlRate = side * TAU / (steps * DT);
            car.nitroTime = car.yaw = car.spin = car.steer = car.slide = 0;
            if (spec.hop) {
                car.vz = spec.hop;
                car.z = Math.max(car.z, 0.01);
            }
        }
    }

    function updateWeapons(race, inputs) {
        for (const car of race.cars) {
            if (car.flat > 0) car.flat = Math.max(0, car.flat - DT);
            if (car.slide > 0) car.slide = Math.max(0, car.slide - DT);
            if (car.hitImmune > 0) car.hitImmune = Math.max(0, car.hitImmune - DT);
            useWeapons(race, car, inputs[car.index] || NO_INPUT);
        }
        updateObjects(race);
    }

    // ---------------------------------------------------------------- progress

    function updateProgress(race, car) {
        const track = race.track, L = race.layout, n = L.n;
        const cell = cellOf(track, car);
        const level = function (t) { return !L.hills || meets(heightOnTile(t, car), car.height); };
        const known = function (tiles, i) { return i >= 0 && level(tiles[i]) ? i : -1; };
        const over = known(L.main, L.overAt[cell]);
        // Where the road crosses itself on the level a car is on the way that fits its place in the lap.
        const apart = function (i) { const d = (i - car.node + n) % n; return Math.min(d, n - d); };
        const second = L.twiceAt[cell], ground = second >= 0 && apart(second) < apart(L.mainAt[cell]) ? second : L.mainAt[cell];
        const bend = track.grid[cell] && track.grid[cell].arc;      // in a long bend the angle tells the tile, not the cell
        const onMain = over >= 0 ? over : bend ? bend.first + clamp(Math.floor(bendShare(bend, car) * bend.m), 0, bend.m - 1) : known(L.main, ground), onJoker = known(L.joker, L.jokerAt[cell]);
        const offRoute = onMain < 0 && onJoker < 0;
        const inside = function (t) { return t.arc ? L.main[onMain] === t : Math.abs(car.x - t.x) <= HALF && Math.abs(car.y - t.y) <= HALF && level(t); };
        const reached = function (t) {
            return inside(t) || (offRoute && Math.abs(car.x - t.cx) < HALF + EDGE_MARGIN && Math.abs(car.y - t.cy) < HALF + EDGE_MARGIN && level(t));
        };
        const ahead = function (d) { return L.main[mainIndex(race, car.tile + d)]; };
        const J = L.joker.length, racing = !car.finished;
        const wasTile = car.tile, wasJoker = car.jokerNode;

        if (racing && findSkip(race, car, onMain, onJoker)) {
            // credited there
        } else if (car.jokerNode < 0) {
            if (reached(ahead(1))) car.tile++;
            else if (J && car.node === L.from && reached(L.joker[0])) car.jokerNode = 0;
            else if (J && (car.node + 1) % n === L.from && inside(L.joker[0])) { car.tile++; car.jokerNode = 0; }
            else if (inside(ahead(2))) car.tile += 2;
        } else {
            const jn = car.jokerNode, back = onMain >= 0 ? (onMain - L.from + n) % n : 0;
            // Only ran wide at the fork and came back to the main road further on: the ordinary rules for skips go on from there.
            if (jn === 0 && J > 2 && back > 1 && back <= L.span) car.jokerNode = -1;
            else if (onMain >= 0 && onMain === (L.from + 1) % n && L.span > 1) {
                car.tile++;                 // changed its mind and went back to the main route
                car.jokerNode = -1;
            } else if (jn + 1 < J && reached(L.joker[jn + 1])) car.jokerNode++;
            else if (jn + 2 < J && inside(L.joker[jn + 2])) car.jokerNode += 2;
            else if ((jn + 1 === J && reached(ahead(L.span))) || (jn + 2 === J && inside(ahead(L.span)))
                || (jn + 1 === J && inside(ahead(L.span + 1)))) {
                car.tile += L.span + (jn + 1 === J && inside(ahead(L.span + 1)) ? 1 : 0);
                car.jokerNode = -1;
                if (!car.jokerDone && !car.finished) {
                    car.jokerDone = true;
                    race.events.push({ type: 'joker', car: car.index });
                }
            }
        }
        car.node = mainIndex(race, car.tile);
        if (racing) judgeSkip(race, car, wasTile, wasJoker);

        const here = currentTile(race, car);
        const atHome = reached(here);
        if (atHome) {
            const f = tileFraction(here, car);
            const now = car.jokerNode < 0 ? car.tile + f : car.tile + (car.jokerNode + 1 + f) / (J + 1) * L.span;
            if (now > car.progress) car.progress = now;
            car.home.time = race.time;
            car.home.at = f;
        }
        if (racing) {
            findWay(race, car, atHome, offRoute, onMain, onJoker);
            countLaps(race, car);
            return;
        }

        // On road that gives no credit because too much was skipped (or the car came from the other side).
        let missed = false;
        if (!atHome && !offRoute) {
            const gap = onMain >= 0 ? (onMain - car.node + n) % n : -1;
            missed = car.jokerNode >= 0 ? onMain >= 0 && gap > 0 && gap <= n / 2 : onMain >= 0 ? gap <= n / 2 : car.node !== L.from;
        }
        // Beside a bridge or tunnel there is no way back onto the route further on, so help comes sooner.
        const beside = !atHome && (here.rail || ahead(1).rail) && car.offRoad > 0;
        if (missed || beside) car.missTime += beside ? 1.6 * DT : DT;
        else if (!offRoute) car.missTime = 0;
        car.lostTime = offRoute && !atHome ? car.lostTime + DT : 0;

        const t = onMain >= 0 ? L.main[onMain] : onJoker >= 0 ? L.joker[onJoker] : null;
        if (t) {
            const facing = Math.cos(car.a) * t.dirX + Math.sin(car.a) * t.dirY;
            if (facing < -0.35 && car.speed > 15) car.wrongTime += DT;
            else if (facing > 0) car.wrongTime = 0;
        }
        car.wrongWay = !car.finished && (car.wrongTime > 0.7 || car.missTime > 0.8);
        if (!car.finished) countLaps(race, car);
    }

    // ---- skips, cuts, missed corners and driving backwards

    // Direction of travel along a tile, -1..1; 0 when the car hardly moves.
    function heading(car, t) {
        const v = Math.hypot(car.vx, car.vy);
        return v < 25 ? 0 : (car.vx * t.dirX + car.vy * t.dirY) / v;
    }

    // Credit for a skip of more than one tile, once the car is settled on the new piece of road.
    function findSkip(race, car, onMain, onJoker) {
        const L = race.layout, n = L.n, lane = car.jokerNode >= 0;
        const t = onMain >= 0 ? L.main[onMain] : onJoker >= 0 ? L.joker[onJoker] : null;
        let gap = 0;
        if (onMain >= 0) gap = lane ? 0 : (onMain - car.node + n) % n;
        else if (onJoker >= 0) gap = lane ? onJoker - car.jokerNode : (L.from - car.node + n) % n + onJoker + 1;
        const tile = onMain >= 0 ? car.tile + gap : lane ? car.tile : car.tile + (L.from - car.node + n) % n;
        const fits = t && gap > 2 && gap <= n * H.cuts.share && tile < (car.lap + 1) * n;
        if (!fits || car.offRoad > 0.5 || heading(car, t) < 0.4) {
            car.skipTime = 0;
            return false;
        }
        car.skipTime += DT;
        if (car.skipTime < H.cuts.settle) return false;
        car.skipTime = 0;
        car.tile = tile;
        car.jokerNode = onMain >= 0 ? -1 : onJoker;
        return true;
    }

    // Time a good driver needs for a whole tile when following the road.
    function fairTime(race, car, t) {
        const top = car.stats.top;
        if (t.inX === t.outX && t.inY === t.outY) return TILE / (0.95 * top);
        const surf = RTG.SURFACES[RTG.surfaceAt(race.track, t.x + (t.outX - t.inX) * 14, t.y + (t.outY - t.inY) * 14, t.level)] || PLAIN_SURFACE;
        return HALF * Math.PI / 2 / Math.min(0.9 * top, Math.sqrt(car.stats.grip * surf.grip * 80));
    }

    function judgeSkip(race, car, wasTile, wasJoker) {
        if (car.cutWait > 0) car.cutWait -= DT;
        if (car.tile === wasTile && car.jokerNode === wasJoker) return;
        const L = race.layout, route = [];
        if (wasJoker >= 0 && car.jokerNode < 0 && car.tile < wasTile + L.span) return;       // turned back onto the main road
        const main = function (k) { return L.main[mainIndex(race, k)]; };
        if (wasJoker < 0 && car.jokerNode < 0) for (let k = wasTile; k <= car.tile; k++) route.push(main(k));
        else {
            if (wasJoker < 0) for (let k = wasTile; k <= car.tile; k++) route.push(main(k));
            const last = car.jokerNode < 0 ? L.joker.length - 1 : car.jokerNode;
            for (let k = Math.max(0, wasJoker); k <= last; k++) route.push(L.joker[k]);
            if (car.jokerNode < 0) for (let k = wasTile + L.span; k <= car.tile; k++) route.push(main(k));
        }
        if (route.length < 3) return;             // the next tile, nothing skipped
        const first = route[0], end = route[route.length - 1];
        let fair = (0.5 - car.home.at) * fairTime(race, car, first) + (0.5 + tileFraction(end, car)) * fairTime(race, car, end);
        for (let i = 1; i < route.length - 1; i++) fair += fairTime(race, car, route[i]);
        const gain = fair - (race.time - car.home.time);
        if (gain < (route.length > 3 ? H.cuts.gain : H.cuts.clip) || car.cutWait > 0) return;
        car.cutWait = H.cuts.wait;
        car.cuts++;
        // The price follows the driver's own pace, because a cut wins a slow driver more; bends take longer than the average.
        const own = 1.35 * (route.length - 2 + 0.5 - car.home.at + 0.5 + tileFraction(end, car)) / Math.max(0.5, car.progress / Math.max(1, race.time));
        const won = Math.max(gain, own - (race.time - car.home.time));
        const penalty = car.cuts === 1 ? 0 : won > 1.5 ? Math.min(H.cuts.most, Math.ceil(won + H.cuts.over)) : H.cuts.penalty;
        car.cutPenalty += penalty;
        race.events.push({ type: 'cut', car: car.index, count: car.cuts, penalty });
    }

    function findWay(race, car, atHome, offRoute, onMain, onJoker) {
        const L = race.layout, n = L.n;
        // How far ahead of its credit the car is on the main route; 0 = at or just behind it.
        const gap = onMain >= 0 ? (onMain - car.node + n) % n : 0, before = gap === 0 || gap >= n - 4;
        const here = currentTile(race, car);
        const beside = !atHome && car.offRoad > 0 && (here.rail || L.main[mainIndex(race, car.tile + 1)].rail);
        const yard = race.track.arena, shoved = yard && Math.hypot(car.x - yard.x, car.y - yard.y) < yard.r + 60;     // knocked onto the other road, not lost
        if (shoved) car.missTime = 0;
        else if (beside || !atHome && !offRoute && (onMain >= 0 ? !before : car.jokerNode < 0)) car.missTime += DT;
        else if (!offRoute) car.missTime = 0;
        car.missed = car.missTime > 0.8;
        car.lostTime = offRoute && !atHome ? car.lostTime + DT : 0;

        // Backwards means on the road, moving nose first against the race, on the piece of road the car belongs to.
        const t = onMain >= 0 ? L.main[onMain] : onJoker >= 0 ? L.joker[onJoker] : null;
        const nose = car.vx * Math.cos(car.a) + car.vy * Math.sin(car.a), v = Math.hypot(car.vx, car.vy);
        const backwards = t && !car.missed && before && car.offRoad < 0.5 && car.whirl <= 0 && car.z === 0
            && nose > 0.8 * v && heading(car, t) < -0.5;
        car.wrongTime = backwards ? car.wrongTime + DT : Math.max(0, car.wrongTime - 2 * DT);
        car.wrongWay = car.wrongTime > WRONG_WARNING;
    }

    function countLaps(race, car) {
        const n = race.layout.n, line = (car.lap + 1) * n;
        if (car.progress < line) return;
        // Step back to the moment the line was crossed, so close finishes are separated fairly.
        const late = clamp((car.progress - line) * TILE / Math.max(30, Math.hypot(car.vx, car.vy)), 0, DT);
        const when = race.time - late, time = when - car.lapStart;
        const best = car.bestLap === null || time < car.bestLap;
        car.lapStart = when;
        car.laps.push(time);
        if (best) car.bestLap = time;
        race.events.push({ type: 'lap', car: car.index, time, best });
        if (car.lap + 1 < race.laps) {
            car.lap++;
            return;
        }
        car.finished = true;
        car.penalty = race.track.joker && !car.jokerDone ? jokerPenalty() : 0;
        car.finishTime = when + car.penalty + car.cutPenalty;
        car.wrongWay = car.missed = false;
        race.finishing.push(car);
    }

    function jokerPenalty() { return RTG.JOKER_PENALTY === undefined ? 8 : RTG.JOKER_PENALTY; }

    function updateStuck(race, car, input) {
        if (car.fell > 0 && !car.out) {
            car.fell -= DT;
            if (car.fell <= 0) resetCar(race, car);
            return;
        }
        if (Math.hypot(car.x - car.stuckX, car.y - car.stuckY) > STUCK_RADIUS) {
            car.stuckX = car.x;
            car.stuckY = car.y;
            car.stuckTime = 0;
        } else if (input.throttle > 0.2 || input.brake > 0.2) car.stuckTime += DT;
        if (race.train) { // held up by the train, or just getting going again: not stuck
            if (car.held || car.trainWait > 0 || waitsForTrain(race, car)) car.trainRest = 3;
            if (car.trainRest > 0) {
                car.trainRest -= DT;
                car.stuckTime = 0;
            }
        }
        if (car.out) return;
        const help = H.help;
        if (car.help && !car.finished && (car.stuckTime > help.stuck || car.wrongTime > help.wrong || car.lostTime > help.lost)) resetCar(race, car);
        else if (car.stuckTime > STUCK_RESET || car.missTime > (car.entry.human ? PERSON_MISSED_RESET : MISSED_RESET) || car.lostTime > LOST_RESET) resetCar(race, car);
    }

    function resetCar(race, car) {
        let t = currentTile(race, car);
        // Never on the rails with a train coming: one tile further back.
        if (race.train && race.train.warn && race.track.train.crossings.some(function (c) { return t === race.layout.main[c.node]; })) t = race.layout.main[mainIndex(race, car.tile - 1)];
        // Not where there is no run-up for the jump, nor in the air: on the far side.
        if (race.layout.gaps && car.jokerNode < 0) {
            const main = function (k) { return race.layout.main[mainIndex(race, car.tile + k)]; };
            t = main(0).gap ? main(1) : main(1).gap ? main(2) : t;
        }
        // The middle of a bend lies closer to its inner corner than the tile centre does.
        car.x = t.x + (t.outX - t.inX) * 14;
        car.y = t.y + (t.outY - t.inY) * 14;
        car.height = heightOnTile(t, car);
        car.level = car.height >= 0.5 ? 1 : 0;
        car.a = Math.atan2(t.dirY, t.dirX);
        car.vx = t.dirX * 50;
        car.vy = t.dirY * 50;
        car.whirl = car.stall = car.slide = 0;
        car.z = car.vz = car.yaw = car.spin = car.steer = car.oilTime = 0;
        car.stuckX = car.x;
        car.stuckY = car.y;
        car.stuckTime = car.missTime = car.lostTime = car.wrongTime = 0;
        car.wrongWay = car.missed = false;
        car.home.time = race.time;
        car.skipTime = 0;
        car.ghost = GHOST_TIME;
        race.events.push({ type: 'reset', car: car.index });
    }

    // A car with full damage is out of the race: the engine is dead. It counts as finished for everything that looks for cars still racing.
    function checkWreck(race, car) {
        if (car.finished || RTG.isKart && RTG.isKart(car.entry.classId)) return;
        if (car.damage >= H.damageWarn && !car.warned) {
            car.warned = true;
            race.events.push({ type: 'dying', car: car.index });
        }
        if (car.damage < 1) return;
        car.finished = car.out = true;
        car.outTime = race.time;
        car.wrongWay = car.missed = false;
        car.nitroTime = 0;
        race.events.push({ type: 'out', car: car.index, x: car.x, y: car.y });
    }

    // It rolls to the side of the road that is nearer, and stops there.
    function rollOut(race, car) {
        const t = currentTile(race, car), across = (car.x - t.x) * -t.dirY + (car.y - t.y) * t.dirX, side = across >= 0 ? 1 : -1;
        const turn = wrapAngle(Math.atan2(t.dirY, t.dirX) + side * (Math.abs(across) < race.track.roadHalf * 0.7 ? 0.35 : 0) - car.a);
        return { throttle: 0, brake: car.speed > 25 ? 0.12 : 0, steer: clamp(turn * 2, -1, 1), nitro: false };
    }

    // Finished cars drive themselves around calmly so they do not block the line.
    function cruise(race, car) {
        if (car.out) return rollOut(race, car);
        const t = race.layout.main[mainIndex(race, car.tile + 1)];
        const turn = wrapAngle(Math.atan2(t.y + (t.outY - t.inY) * 14 - car.y, t.x + (t.outX - t.inX) * 14 - car.x) - car.a);
        const want = race.train && race.train.warn && beforeRails(race, car, 60) ? 0 : car.stats.top * (Math.abs(turn) > 0.5 ? 0.3 : 0.5);
        return { throttle: car.speed < want ? 0.8 : 0, brake: car.speed > want * 1.4 ? (want ? 0.5 : 1) : 0, steer: clamp(turn * 2.5, -1, 1), nitro: false };
    }

    // ---------------------------------------------------------------- order and results

    // On the last lap and past the turn-off without the joker road: its penalty is certain now.
    function jokerGone(race, car) {
        const L = race.layout;
        return !!race.track.joker && !car.jokerDone && car.jokerNode < 0 && car.tile > (race.laps - 1) * L.n + (L.from - race.track.start.index + L.n) % L.n;
    }

    // Penalty seconds count in the live order as the distance the car covers in that time.
    function netProgress(race, car) {
        const penalty = car.cutPenalty + (car.jokerLate ? jokerPenalty() : 0);
        return penalty ? car.progress - penalty * Math.max(0.3, car.progress / Math.max(1, race.time)) : car.progress;
    }

    function isAhead(race, a, b) {
        if (a.out !== b.out) return b.out;       // behind everybody who gets home; the one who came furthest first
        if (a.out) return a.progress !== b.progress ? a.progress > b.progress : a.index < b.index;
        if (a.finished !== b.finished) {
            // Over the line with a penalty still running: the other one can get home before that.
            const home = a.finished ? a : b, on = a.finished ? b : a;
            const pace = Math.max(0.3, on.progress / Math.max(1, race.time));
            const first = home.finishTime <= race.time || home.finishTime <= race.time + (race.laps * race.layout.n - netProgress(race, on)) / pace;
            return first === a.finished;
        }
        if (a.finished) return a.finishTime !== b.finishTime ? a.finishTime < b.finishTime : a.index < b.index;
        const A = netProgress(race, a), B = netProgress(race, b);
        return A !== B ? A > B : a.index < b.index;
    }

    function updateOrder(race) {
        const order = race.order, cars = race.cars;
        for (let i = 1; i < order.length; i++) {
            const id = order[i];
            let k = i - 1;
            while (k >= 0 && isAhead(race, cars[id], cars[order[k]])) { order[k + 1] = order[k]; k--; }
            order[k + 1] = id;
        }
        for (let i = 0; i < order.length; i++) cars[order[i]].position = i + 1;
    }

    function finishRace(race) {
        // Cars still out get a time from the distance they have left at the average pace of the field.
        const L = race.layout, total = race.laps * L.n;
        let dist = 0, time = 0;
        for (const car of race.cars) {
            if (car.out) continue;
            dist += car.finished ? total - car.startProgress : car.progress - car.startProgress;
            time += car.finished ? car.finishTime - car.penalty - car.cutPenalty : race.time;
        }
        const pace = Math.max(0.3, dist / Math.max(1, time));     // tiles per second
        for (const car of race.cars) {
            if (car.finished) continue;
            let left = total - car.progress;
            if (race.track.joker && !car.jokerDone) {
                // It either still has the joker ahead of it (extra tiles) or has missed it (penalty).
                const fork = (L.from - race.track.start.index + L.n) % L.n;
                if (car.jokerNode >= 0 || car.progress < (race.laps - 1) * L.n + fork) left += L.joker.length + 1 - L.span;
                else car.penalty = jokerPenalty();
            }
            car.finishTime = race.time + left / pace + car.penalty + car.cutPenalty;
            car.finished = car.estimated = true;
            car.wrongWay = car.missed = false;
            if (car.entry.human) race.finishing.push(car);     // ran out of time
            if (car.bestLap === null) car.bestLap = (car.finishTime - car.penalty - car.cutPenalty) / race.laps;
        }
        race.phase = 'finished';
    }

    RTG.raceResults = function (race) {
        return race.cars.slice().sort(function (a, b) { return isAhead(race, a, b) ? -1 : 1; }).map(function (car, i) {
            return { car: car.index, position: i + 1, time: car.finishTime, bestLap: car.bestLap, penalty: car.penalty,
                cashWon: car.cashWon, ammoLeft: Object.assign({}, race.weapons ? car.ammo : car.entry.weapons), points: RTG.POINTS[i] || 0,
                cuts: car.cuts, cutPenalty: car.cutPenalty, damage: car.damage, estimated: car.estimated, out: car.out };
        });
    };

    // ---------------------------------------------------------------- the race

    function stepCountdown(race, inputs) {
        const before = race.countdown;
        race.countdown = Math.max(0, before - DT);
        for (let n = 3; n >= 1; n--) {
            if (before > n && race.countdown <= n) race.events.push({ type: 'count', n });
        }
        for (const car of race.cars) {
            const input = inputs[car.index] || NO_INPUT;
            car.rpm += (0.2 + 0.65 * cleanInput(input.throttle, 0, 1) - car.rpm) * 0.12;
            car.nitroHeld = !!input.nitro;
            car.fireHeld = !!input.fire;
            car.dropHeld = !!input.drop;
            car.cycleHeld = !!input.cycle;
        }
        if (race.countdown <= 1e-9) {
            race.countdown = 0;
            race.phase = 'racing';
            race.events.push({ type: 'go' });
        }
    }

    function step(race, inputs) {
        race.events.length = 0;
        inputs = inputs || [];
        if (race.phase === 'countdown') {
            stepCountdown(race, inputs);
            return;
        }
        if (race.phase === 'racing') {
            race.tick++;
            race.time = race.tick * DT;
        }
        const cars = race.cars;
        if (race.train) moveTrain(race);
        updateDraft(race);
        for (const car of cars) {
            const input = car.finished ? cruise(race, car) : inputs[car.index] || NO_INPUT;
            driveCar(race, car, input);
            touchHazards(race, car);
            updateStuck(race, car, input);
        }
        // Two passes settle most pile-ups; props and the map edge always have the last word.
        for (let pass = 0; pass < 2; pass++) {
            for (let i = 0; i < cars.length; i++) {
                for (let k = i + 1; k < cars.length; k++) hitCars(race, cars[i], cars[k], pass === 0);
            }
            for (const car of cars) {
                hitProps(race, car);
                if (race.layout.rails) hitRails(race, car);
                keepOnMap(race, car);
                if (race.train) hitTrain(race, car);
            }
        }
        for (const car of cars) {
            const cos = Math.cos(car.a), sin = Math.sin(car.a);
            if (race.layout.hills) followRoad(race, car);
            car.speed = car.vx * cos + car.vy * sin;
            car.slip = car.vy * cos - car.vx * sin;
            if (!car.finished && car.z === 0) takeCash(race, car);
            updateProgress(race, car);
            const late = !car.finished && jokerGone(race, car);
            if (late && !car.jokerLate) race.events.push({ type: 'jokermissed', car: car.index });
            if (!car.finished) car.jokerLate = late;
        }
        if (race.weapons) updateWeapons(race, inputs);
        if (race.phase === 'finished') return;
        for (const car of cars) checkWreck(race, car);
        updateOrder(race);
        if (raceIsOver(race)) {
            finishRace(race);
            updateOrder(race);
        }
        announceFinishers(race);
    }

    function raceIsOver(race) {
        const racing = race.cars.filter(function (c) { return !c.finished; });
        if (!race.humans) return !racing.length;
        const out = racing.filter(function (c) { return c.entry.human; }).length;
        if (out && race.cars.some(function (c) { return c.entry.human && c.finished && !c.out; })) { // a broken car does not start the clock for the other player
            race.timeLeft = race.timeLeft === null ? SECOND_HUMAN_TIME : Math.max(0, race.timeLeft - DT);
            return race.timeLeft === 0;
        }
        return !out;
    }

    // A place is announced once it can no longer change. A car with a joker penalty can still be beaten until its
    // penalty has run out, so its event waits that long, or until the race ends.
    function announceFinishers(race) {
        race.finishing = race.finishing.filter(function (car) {
            if (race.phase !== 'finished' && car.finishTime > race.time) return true;
            race.events.push({ type: 'finish', car: car.index, position: car.position });
            return false;
        });
    }

    RTG.createRace = function (options) {
        const track = options.track;
        const race = {
            track, cars: [], time: 0, phase: 'countdown', countdown: 3.5, events: [], order: [], laps: track.laps,
            cash: (track.cash || []).map(function (p) { return { x: p.x, y: p.y, level: p.level || 0, taken: false }; }),
            layout: layoutOf(track), random: seededRandom(options.seed || 1), tick: 0, finishing: [],
            humans: options.entries.filter(function (e) { return e.human; }).length,
            weapons: options.weapons !== false, objects: [], lastObject: 0,
            train: createTrain(track, options.seed),
            timeLeft: null      // s until the race is called, once one of two humans has finished
        };
        options.entries.forEach(function (entry, i) {
            race.cars.push(createCar(race, i, entry));
            race.order.push(i);
        });
        race.step = function (inputs) { step(race, inputs); };
        updateOrder(race);
        return race;
    };
})(typeof window !== 'undefined' ? window : globalThis);
