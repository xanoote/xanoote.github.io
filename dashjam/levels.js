// Dash Jam - level recipes. Caves are generated from a fixed seed, so each level is always the same.
(function (root) {
    'use strict';
    const { T } = root.DashJam;

    // hues: colours for dirt, rock, wall and background. rock/gem/hole: share of the cave they fill.
    const LEVELS = [
        { name: 'FIRST SPIN', tip: 'DIG FOR GEMS. EACH ONE ADDS TO THE SONG. DON\'T STAND UNDER FALLING ROCKS!',
            seed: 11, w: 28, h: 16, rock: .09, gem: .08, hole: .04, quota: 10, time: 120, bpm: 108, hues: [275, 200, 330, 250], root: 45, mode: 'minor' },
        { name: 'ROCK STEADY', tip: 'PRESS DASH TO BLAST AHEAD AND SMASH ROCKS OR BRICKS. GEMS RECHARGE IT.',
            seed: 22, w: 34, h: 18, rock: .16, gem: .08, hole: .05, quota: 14, time: 130, bpm: 112, hues: [165, 25, 45, 190], root: 43, mode: 'dorian', shelves: 3 },
        { name: 'BUZZ KILL', tip: 'BUZZERS HOP ON THE BEAT. DROP A ROCK ON ONE, OR DASH INTO IT.',
            seed: 33, w: 36, h: 18, rock: .12, gem: .07, hole: .05, quota: 14, time: 130, bpm: 116, hues: [22, 220, 280, 10], root: 40, mode: 'minor', buzz: 4 },
        { name: 'FLUTTER BY', tip: 'SQUASHED FLUTTERS BURST INTO NINE GEMS.',
            seed: 44, w: 36, h: 18, rock: .14, gem: .055, hole: .04, quota: 15, time: 140, bpm: 118, hues: [325, 180, 260, 300], root: 48, mode: 'major', flutter: 4 },
        { name: 'STICKY SITUATION', tip: 'THE JAM IS ALIVE! TRAP IT AND IT SETS INTO GEMS. LET IT SPREAD AND IT TURNS TO STONE.',
            seed: 55, w: 36, h: 20, rock: .14, gem: .06, hole: .03, quota: 16, time: 150, bpm: 120, hues: [205, 40, 160, 225], root: 45, mode: 'dorian', jam: 1 },
        { name: 'MIX IT UP', tip: 'DROP ROCKS THROUGH THE MIXER AND THEY COME OUT AS GEMS.',
            seed: 66, w: 36, h: 20, rock: .18, gem: .05, hole: .04, quota: 15, time: 150, bpm: 122, hues: [95, 300, 30, 120], root: 41, mode: 'major', mixers: 2 },
        { name: 'BASS DROP', tip: 'IT\'S A LONG WAY DOWN. SO ARE THE ROCKS.',
            seed: 77, w: 22, h: 36, rock: .2, gem: .08, hole: .07, quota: 20, time: 150, bpm: 126, hues: [240, 5, 190, 265], root: 38, mode: 'minor', buzz: 2, flutter: 1 },
        { name: 'SWARM CHORUS', tip: 'THEY\'VE BEEN PRACTISING.',
            seed: 88, w: 40, h: 20, rock: .13, gem: .07, hole: .05, quota: 20, time: 150, bpm: 130, hues: [45, 265, 340, 30], root: 43, mode: 'dorian', buzz: 5, flutter: 3 },
        { name: 'DOUBLE JAM', tip: 'TWICE AS STICKY.',
            seed: 99, w: 40, h: 22, rock: .15, gem: .07, hole: .04, quota: 22, time: 160, bpm: 132, hues: [180, 330, 55, 205], root: 40, mode: 'minor', jam: 2, flutter: 2 },
        { name: 'ENCORE', tip: 'ONE LAST SONG. PLAY EVERYTHING.',
            seed: 110, w: 44, h: 24, rock: .16, gem: .07, hole: .05, quota: 28, time: 180, bpm: 138, hues: [295, 50, 175, 275], root: 45, mode: 'dorian', buzz: 3, flutter: 3, jam: 1, mixers: 1, shelves: 2 }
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
            w: 34 + pick(10), h: 18 + pick(6), rock: .12 + r() * .06, gem: .075, hole: .03 + r() * .04,
            quota: Math.min(18 + n, 28), time: 160, bpm: Math.min(120 + n * 2, 150),
            hues: [hue, (hue + 150 + pick(60)) % 360, (hue + 90) % 360, (hue + 340) % 360],
            root: 38 + pick(10), mode: ['minor', 'dorian', 'major'][pick(2)],
            buzz: 1 + pick(3), flutter: 1 + pick(2), jam: pick(1), mixers: pick(1), shelves: pick(2)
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
                : v < cfg.rock + cfg.gem ? T.GEM
                : v < cfg.rock + cfg.gem + cfg.hole ? T.EMPTY : T.DIRT;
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
        }

        fill(1, 1, 5, 4, T.DIRT);
        if (!cfg.demo) t[2 * w + 2] = T.PLAYER;
        fill(w - 4, h - 4, 3, 3, T.DIRT);
        t[(h - 3) * w + w - 3] = T.EXIT;

        const ticks = seconds => Math.round(seconds * cfg.bpm * 4 / 60);
        return {
            w, h, t, d, seed: cfg.seed, quota: cfg.quota, time: ticks(cfg.time),
            enemyPeriod: 2, jamRate: .012, jamMax: Math.round(w * h * .16), mixerTime: ticks(30)
        };
    }

    Object.assign(root.DashJam, { LEVELS, getLevel, buildMap });
})(typeof window !== 'undefined' ? window : globalThis);
