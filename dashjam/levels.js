// Dash Jam - level recipes. Caves are generated from a fixed seed, so each level is always the same.
(function (root) {
    'use strict';
    const { T } = root.DashJam;

    // hues: colours for dirt, rock, wall and background. rock/hole: share of the cave they fill.
    // gems: how many are scattered around; enemy rooms and brick vaults add more. All are needed to finish.
    // powers: 0 shield, 1 magnet, 2 turbo, 3 freeze, 4 blast.
    const LEVELS = [
        { name: 'FIRST SPIN', tip: 'COLLECT EVERY GEM TO OPEN THE SHAFT DOOR. DON\'T STAND UNDER FALLING ROCKS!',
            seed: 11, w: 28, h: 16, rock: .08, hole: .04, gems: 12, time: 120, bpm: 112, hues: [275, 200, 330, 250], root: 45, mode: 'minor', powers: [0] },
        { name: 'ROCK STEADY', tip: 'DASH TO BLAST AHEAD AND SMASH ROCKS OR BRICKS. GEMS RECHARGE IT.',
            seed: 22, w: 32, h: 18, rock: .13, hole: .05, gems: 14, time: 140, bpm: 116, hues: [165, 25, 45, 190], root: 43, mode: 'dorian', shelves: 2, vaults: 1, powers: [2] },
        { name: 'BUZZ KILL', tip: 'BUZZERS HOP ON THE BEAT. DROP A ROCK ON ONE, OR DASH INTO IT.',
            seed: 33, w: 34, h: 18, rock: .11, hole: .05, gems: 15, time: 150, bpm: 120, hues: [22, 220, 280, 10], root: 40, mode: 'minor', buzz: 3, powers: [3, 0] },
        { name: 'MAGNETIC', tip: 'THE MAGNET PULLS GEMS RIGHT THROUGH THE DIRT.',
            seed: 44, w: 34, h: 18, rock: .13, hole: .04, gems: 22, time: 170, bpm: 122, hues: [190, 320, 50, 210], root: 47, mode: 'major', vaults: 2, buzz: 1, powers: [1, 1] },
        { name: 'FLUTTER BY', tip: 'SQUASHED FLUTTERS BURST INTO BONUS COINS.',
            seed: 55, w: 36, h: 18, rock: .13, hole: .04, gems: 16, time: 160, bpm: 124, hues: [325, 180, 260, 300], root: 48, mode: 'major', flutter: 4, powers: [0, 4] },
        { name: 'STICKY SITUATION', tip: 'THE JAM IS ALIVE! TRAP IT AND IT SETS INTO COINS. LET IT SPREAD AND IT TURNS TO STONE.',
            seed: 66, w: 36, h: 20, rock: .13, hole: .03, gems: 18, time: 170, bpm: 124, hues: [205, 40, 160, 225], root: 45, mode: 'dorian', jam: 1, powers: [3, 2] },
        { name: 'MIX IT UP', tip: 'DROP ROCKS THROUGH THE MIXER FOR BONUS COINS.',
            seed: 77, w: 36, h: 20, rock: .17, hole: .04, gems: 18, time: 180, bpm: 126, hues: [95, 300, 30, 120], root: 41, mode: 'major', mixers: 2, vaults: 1, powers: [4, 1] },
        { name: 'BASS DROP', tip: 'IT\'S A LONG WAY DOWN. SO ARE THE ROCKS.',
            seed: 88, w: 22, h: 36, rock: .18, hole: .07, gems: 20, time: 180, bpm: 128, hues: [240, 5, 190, 265], root: 38, mode: 'minor', buzz: 2, flutter: 1, powers: [4, 0, 2] },
        { name: 'COLD SNAP', tip: 'FREEZE THE CAVE, THEN WALK INTO ENEMIES TO SHATTER THEM.',
            seed: 99, w: 38, h: 20, rock: .13, hole: .05, gems: 20, time: 190, bpm: 130, hues: [215, 190, 300, 235], root: 45, mode: 'major', buzz: 3, flutter: 3, powers: [3, 3] },
        { name: 'BANK JOB', tip: 'THE BEST GEMS ARE BEHIND BRICKS.',
            seed: 110, w: 38, h: 20, rock: .15, hole: .04, gems: 18, time: 260, bpm: 130, hues: [40, 140, 350, 25], root: 43, mode: 'dorian', vaults: 5, shelves: 1, buzz: 1, powers: [2, 2, 0] },
        { name: 'SWARM CHORUS', tip: 'THEY\'VE BEEN PRACTISING.',
            seed: 121, w: 40, h: 20, rock: .13, hole: .05, gems: 22, time: 210, bpm: 134, hues: [45, 265, 340, 30], root: 43, mode: 'dorian', buzz: 5, flutter: 3, powers: [0, 3, 4] },
        { name: 'DOUBLE JAM', tip: 'TWICE AS STICKY.',
            seed: 132, w: 40, h: 22, rock: .14, hole: .04, gems: 22, time: 240, bpm: 134, hues: [180, 330, 55, 205], root: 40, mode: 'minor', jam: 2, flutter: 2, powers: [3, 2, 1] },
        { name: 'ROCKSLIDE', tip: 'MIND YOUR HEAD.',
            seed: 143, w: 38, h: 22, rock: .24, hole: .06, gems: 22, time: 200, bpm: 138, hues: [10, 205, 95, 350], root: 38, mode: 'minor', shelves: 1, powers: [4, 4, 0] },
        { name: 'NEON RUSH', tip: 'KEEP MOVING. KEEP DASHING.',
            seed: 154, w: 44, h: 20, rock: .14, hole: .05, gems: 28, time: 230, bpm: 146, hues: [300, 170, 60, 280], root: 47, mode: 'major', buzz: 4, vaults: 2, powers: [2, 2, 1] },
        { name: 'ENCORE', tip: 'ONE LAST SONG. PLAY EVERYTHING.',
            seed: 165, w: 44, h: 24, rock: .15, hole: .05, gems: 30, time: 300, bpm: 142, hues: [295, 50, 175, 275], root: 45, mode: 'dorian', buzz: 3, flutter: 3, jam: 1, mixers: 1, shelves: 1, vaults: 2, powers: [0, 1, 2, 3, 4] }
    ];

    function randomFrom(seed) {
        let s = seed | 0;
        return () => {
            s = (s + 0x6D2B79F5) | 0;
            let r = Math.imul(s ^ (s >>> 15), 1 | s);
            r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        };
    }

    // After the last level come endless "remixes", a little harder each time
    function remix(n) {
        const r = randomFrom(9000 + n * 77);
        const pick = max => (r() * (max + 1)) | 0;
        const hue = (r() * 360) | 0;
        return {
            name: `REMIX ${n}`, tip: 'EVERY REMIX IS A NEW CAVE AND A NEW SONG.', seed: 5000 + n * 131,
            w: 34 + pick(10), h: 18 + pick(6), rock: .12 + r() * .06, hole: .03 + r() * .04,
            gems: Math.min(18 + n, 30), time: 220, bpm: Math.min(120 + n * 2, 150),
            hues: [hue, (hue + 150 + pick(60)) % 360, (hue + 90) % 360, (hue + 340) % 360],
            root: 38 + pick(10), mode: ['minor', 'dorian', 'major'][pick(2)],
            buzz: 1 + pick(3), flutter: 1 + pick(2), jam: pick(1), mixers: pick(1), shelves: pick(1), vaults: pick(2),
            powers: [pick(4), pick(4), pick(4)]
        };
    }

    function getLevel(index) {
        return index < LEVELS.length ? LEVELS[index] : remix(index - LEVELS.length + 1);
    }

    function buildMap(cfg) {
        const { w, h } = cfg;
        const r = randomFrom(cfg.seed);
        const between = (a, b) => a + ((r() * (b - a + 1)) | 0);
        const t = new Uint8Array(w * h);
        const d = new Uint8Array(w * h);
        const fill = (x0, y0, fw, fh, tile) => {
            for (let y = Math.max(1, y0); y < Math.min(h - 1, y0 + fh); y++)
                for (let x = Math.max(1, x0); x < Math.min(w - 1, x0 + fw); x++) t[y * w + x] = tile;
        };

        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const v = r();
            t[y * w + x] = !x || !y || x === w - 1 || y === h - 1 ? T.STEEL
                : v < cfg.rock ? T.ROCK
                : v < cfg.rock + cfg.hole ? T.EMPTY : T.DIRT;
        }

        // Brick shelves with gaps to get through
        for (let s = 0; s < (cfg.shelves || 0); s++) {
            const y = Math.round((s + 1) * h / (cfg.shelves + 1));
            fill(2, y, w - 4, 1, T.WALL);
            for (let g = 0; g < 4; g++) fill(between(3, w - 5), y, 2, 1, T.DIRT);
        }

        // Set pieces are kept apart from each other and away from the start (top left)
        const used = [[1, 1, 6, 5]];
        const reserve = (rw, rh) => {
            for (let tries = 0; tries < 300; tries++) {
                const x = between(2, w - rw - 2), y = between(2, h - rh - 2);
                if (used.every(u => x > u[0] + u[2] || x + rw < u[0] || y > u[1] + u[3] || y + rh < u[1])) {
                    used.push([x, y, rw, rh]);
                    return [x, y];
                }
            }
            return null;
        };

        for (let m = 0; m < (cfg.mixers || 0); m++) {
            const spot = reserve(9, 8);
            if (!spot) continue;
            const [x, y] = spot;
            fill(x, y, 9, 8, T.DIRT);
            fill(x + 1, y + 1, 7, 1, T.ROCK);
            fill(x, y + 4, 9, 1, T.WALL);
            fill(x + 1, y + 4, 7, 1, T.MIXER);
            fill(x + 1, y + 5, 7, 2, T.EMPTY);
        }
        for (let j = 0; j < (cfg.jam || 0); j++) {
            const spot = reserve(5, 5);
            if (!spot) continue;
            fill(spot[0], spot[1], 5, 5, T.DIRT);
            fill(spot[0] + 1, spot[1] + 2, 3, 1, T.JAM);
        }
        // Brick vaults hold three gems. There is one gap, or you can dash through the bricks.
        for (let v = 0; v < (cfg.vaults || 0); v++) {
            const spot = reserve(6, 5);
            if (!spot) continue;
            const [x, y] = spot;
            fill(x, y, 6, 5, T.WALL);
            fill(x + 1, y + 1, 4, 3, T.DIRT);
            fill(x + 1, y + 3, 1, 1, T.GEM);
            fill(x + 3, y + 2, 1, 1, T.GEM);
            fill(x + 4, y + 3, 1, 1, T.GEM);
            fill(r() < .5 ? x : x + 5, y + 2, 1, 1, T.DIRT);
        }
        const rooms = [...Array(cfg.buzz || 0).fill(T.BUZZ), ...Array(cfg.flutter || 0).fill(T.FLUTTER)];
        for (const enemy of rooms) {
            const rw = between(3, 5), rh = between(2, 3);
            const spot = reserve(rw + 2, rh + 2);
            if (!spot) continue;
            fill(spot[0], spot[1], rw + 2, rh + 2, T.DIRT);
            fill(spot[0] + 1, spot[1] + 1, rw, rh, T.EMPTY);
            const i = (spot[1] + 1) * w + spot[0] + 1;
            t[i] = enemy;
            d[i] = 1;
            fill(spot[0] + rw, spot[1] + rh, 1, 1, T.GEM); // something worth guarding
        }

        fill(1, 1, 5, 4, T.DIRT);
        if (!cfg.demo) t[2 * w + 2] = T.PLAYER;
        fill(w - 4, h - 4, 3, 3, T.DIRT);
        t[(h - 2) * w + w - 3] = T.EXIT;

        // Spread items out: of several random spots, use the one furthest from the others
        const placed = [[2, 2]];
        const scatter = tile => {
            let best = -1, bestDist = -1;
            for (let tries = 0; tries < 9; tries++) {
                const x = between(1, w - 2), y = between(1, h - 2);
                if (t[y * w + x] !== T.DIRT || (x < 6 && y < 5)) continue;
                const dist = Math.min(...placed.map(p => Math.hypot(p[0] - x, p[1] - y)));
                if (dist > bestDist) { best = y * w + x; bestDist = dist; }
            }
            if (best < 0) return;
            t[best] = tile;
            placed.push([best % w, (best / w) | 0]);
            return best;
        };
        for (const power of cfg.powers || []) {
            const i = scatter(T.POWER);
            if (i) d[i] = power;
        }
        scatter(T.RECORD);
        for (let n = 0; n < cfg.gems; n++) scatter(T.GEM);

        const ticks = seconds => Math.round(seconds * cfg.bpm * 4 / 60);
        return {
            w, h, t, d, seed: cfg.seed, time: ticks(cfg.time),
            enemyPeriod: 2, jamRate: .012, jamMax: Math.round(w * h * .16), mixerTime: ticks(30)
        };
    }

    Object.assign(root.DashJam, { LEVELS, getLevel, buildMap });
})(typeof window !== 'undefined' ? window : globalThis);
