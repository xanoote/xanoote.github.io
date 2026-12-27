/*
 * RUST TO GLORY - game data: cars, upgrades, money, weapons, rivals, surfaces, colours.
 * Everything worth rebalancing is in TUNING below; the rest of the file is content and small helpers.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    RTG.TILE = 96;
    RTG.POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
    // Place needed in the table of a 3-race championship to move up a class.
    RTG.QUALIFY_PLACE = 3;
    RTG.JOKER_PENALTY = 8;

    // ------------------------------------------------------------------ TUNING
    // Money is counted in "units". One unit is roughly the price of one level-1 upgrade in that class.
    const TUNING = {
        // Money value of one unit in class 0, and its growth per class. Growth is also what makes
        // hoarding weak: money saved for the next class buys only 1/growth as much there.
        unit: 120,
        unitGrowth: 2.0,

        // Upgrade price in units = weight x level factor.
        costWeight: { engine: 1.2, gearbox: 1.0, tyres: 1.2, brakes: 0.7, armor: 0.6, nitro: 0.7 },
        costLevel: [1, 1.7, 2.6],

        // Prize in units for a win, per class. Rises a little because later classes demand more upgrades.
        winUnits: [5.0, 5.2, 5.4, 5.6, 5.8, 6.1, 6.4, 6.8, 7.3, 7.8],
        // Share of the win prize by finishing position. The tail is generous so that nobody gets stuck.
        prizeShare: [1, 0.84, 0.71, 0.60, 0.50, 0.44, 0.39, 0.35],
        // Career only: the part of the prize that is really paid, and of the money on the road, in every mode. Until the shop
        // opens there is nothing to buy but repairs, so the first pay is small and a driver arrives there with one or two parts.
        earlyPay: [0.2, 0.26, 0.48],
        startUnits: 0.5,
        cashUnits: 0.15,

        // Gain per upgrade level, as a fraction of the stock value.
        gain: {
            engine: { accel: 0.060, top: 0.035 },
            gearbox: { accel: 0.090, top: 0.012 },
            tyres: { grip: 0.120, turn: 0.050 },
            brakes: { brake: 0.220, grip: 0.035, turn: 0.030 }
        },
        // Share of damage and of the time lost to a hit that is absorbed, by armor level. Physics uses it unscaled.
        armor: [0, 0.25, 0.45, 0.60],

        // Price of repairing a car from wreck to new, as a share of the prize for 4th place, per class. Never more than the
        // prize for the last place, so everybody who races can pay for the repair.
        repairShare: [0.5, 0.5, 0.35, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25],

        // Price of one shot in units. It is loaded again for every race until the car is replaced. Measured with stand-ins:
        // twice the hits of shots that are used up, and nearly the same places.
        shotUnits: { oil: 0.25, spikes: 0.40, rocket: 0.50, mine: 0.50, homing: 0.80 },
        // Shots carried by a rival of aggression 1, per class. Calmer rivals bring fewer.
        rivalShots: [0, 2, 2, 3, 3, 4, 4, 4, 5, 4],

        // Rival skill per class: the ace and the slowest car. The others lie between, see slotSpread.
        // Tuned on simulated careers with the real tracks, physics and AI, so the row is not a smooth curve:
        // classes 1, 5, 6 and 9 are harder to win in than the numbers suggest (contact, walls and missiles).
        aceSkill: [0.56, 0.54, 0.66, 0.73, 0.65, 0.66, 0.57, 0.79, 0.80, 0.70],
        tailSkill: [0.28, 0.30, 0.34, 0.37, 0.39, 0.41, 0.38, 0.45, 0.46, 0.46],
        slotSpread: [0, 0.10, 0.22, 0.45, 0.62, 0.80, 1],

        // Ace's total engine+gearbox+tyres+brakes levels (0..12) in race 1, 2 and 3 of each class.
        aceLevels: [
            [0, 0, 0], [0, 0, 0],
            [3, 4, 6], [3, 4, 6], [3, 4, 6], [2, 4, 5], [2, 3, 5], [3, 4, 6], [3, 5, 7], [2, 4, 6]
        ],
        // HARD, career only: the rivals' pace in the classes without parts. A fixed number, whatever the player does.
        hardStock: [0.93, 0.93],
        // Share of the ace's levels fitted to each slot, strong to weak.
        slotLevels: [1, 0.9, 0.8, 0.45, 0.3, 0.15, 0],
        // Bottles for the three strongest rivals, per class.
        aceNitro: [0, 0, 0, 1, 1, 1, 1, 2, 2, 2],
        // How much a driver's day form can shuffle the pecking order between the races of a cup.
        form: 0.05,
        // How much home ground lifts a driver in the pecking order, per unit of trait (a trait of 1.04 gives 0.06).
        homeForm: 1.5,

        // How human the rivals are, per class, on NORMAL. Measured with keyboard-only stand-ins for real players, not with
        // computer drivers: a beginner needs 1.4 times as long as an expert, so the first classes must leave room for that.
        // pace: share of the car's speed the ace and the slowest driver dare to use. clumsy: chance per bend that the slowest
        // one runs wide or spins; the ace has a quarter of it. band: tempo a rival gives up when far ahead of the best human.
        acePace: [1, 0.98, 0.94, 0.87, 0.9, 0.92, 0.90, 0.91, 0.92, 0.95],
        tailPace: [0.89, 0.89, 0.80, 0.57, 0.7, 0.70, 0.67, 0.61, 0.61, 0.67],
        // How pace lies between the two, strong to weak. The third one is already beatable, so a place on the podium is open.
        paceSpread: [0, 0.2, 0.55, 0.65, 0.75, 0.87, 1],
        cupPace: [0, 0, 0.01],      // added in race 2 and 3 of a cup, when the player's first upgrades are on
        clumsy: [0.12, 0.11, 0.10, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01],
        band: [0.24, 0.24, 0.27, 0.20, 0.14, 0.11, 0.08, 0.05, 0.03, 0.02],
        // In the first classes the field is made for the player: a rival's normal pace is `match` times the clean pace of the
        // best human (never above its own pace from the tables above), strong to weak. Accidents do not count, see MATCH in
        // ai.js. floor and limit: laps ahead of the player where a rival begins to give up tempo, and how much at most. The
        // front three hardly do, so whoever throws away ten seconds has lost the podium; the rest can be caught.
        match: [[1.02, 0.99, 0.94, 0.92, 0.89, 0.86, 0.79], [1.02, 0.995, 0.96, 0.935, 0.91, 0.87, 0.80], [1.025, 0.994, 0.965, 0.94, 0.913, 0.873, 0.80]],
        floor: [0.05, 0.05, 0.05, 0.15, 0, -0.1, -0.2],
        limit: [0, 0, 0, 0.18, 0.18, 0.18, 0.18],
        // hold: what the front three come down to when a third of a lap further ahead, times the player's clean pace: enough for
        // their lead to stop growing before they lap anybody.
        hold: 0.85,
        // Levels on the rivals' cars there, for the ace in race 1, 2 and 3 (not on HARD).
        aceLift: [[2, 1, 1], [1, 1, 2], [-1, 0, 0]],
        // The player's pace as a share of an expert's lap (par, s, stock car). first: what is expected of somebody new. trust:
        // weight of the newest race. fade: pace a player loses when the car gets faster. tempo: a rival's tempo for a share of 1 (power 1.1).
        learn: { par: [12.8, 16.6, 15.2, 16.2, 17.0, 17.7, 17.8, 21.5, 22.5], first: 0.64, trust: 0.6, fade: 0.03, tempo: 1.08 },
        // EASY, NORMAL and HARD: added to pace, factor on clumsy and band, how much of the ease counts, added to match.
        // HARD promises no mercy, so nothing there may depend on how the player is doing.
        difficulty: [
            { pace: -0.06, clumsy: 1.3, band: 1.3, ease: 1.2, match: -0.04 }, { pace: 0, clumsy: 1, band: 1, ease: 1, match: 0 }, { hard: true, ease: 0 }
        ],
        // Bad results make the rivals ease off, good ones take it back slowly. See RTG.nextEase. Per unit of ease:
        ease: { max: 6, pace: 0.025, band: 0.02, match: 0.015, levels: 0.6, shots: 0.3, step: [-1, -0.6, -0.3, 0.4, 0.9, 1, 1.1, 1.2] }
    };
    RTG.TUNING = TUNING;

    // ------------------------------------------------------------------ CAR CLASSES
    // base: accel and brake px/s2, top px/s, grip px/s2 on asphalt, turn rad/s, mass relative to an average car (1).
    // Grip is high in the snow and sand classes because those surfaces take much of it away again.
    RTG.CLASSES = [
        {
            id: 0, name: 'Folkrace', short: 'FOLK', carName: 'Last Rites', theme: 'forest', drive: 'fwd', len: 24, wid: 13, hit: [30, 13],
            blurb: 'Built from three dead cars, and it still wants revenge.',
            base: { accel: 125, top: 172, grip: 500, brake: 210, turn: 3.5, mass: 1.0 }
        },
        {
            id: 1, name: 'Rokkiralli', short: 'ROKKI', carName: 'Bare Knuckle', theme: 'farm', drive: 'rwd', len: 25, wid: 13, hit: [30, 15],
            blurb: 'No glass, no carpet, no manners, just eight angry cylinders.',
            base: { accel: 140, top: 190, grip: 545, brake: 230, turn: 3.6, mass: 1.1 }
        },
        {
            id: 2, name: 'Dirt Autocross', short: 'AUTOX', carName: 'Alley Rat', theme: 'field', drive: 'fwd', len: 22, wid: 13, hit: [26, 13],
            blurb: 'Low, loud and wanted in four car parks.',
            base: { accel: 158, top: 206, grip: 580, brake: 255, turn: 3.75, mass: 0.85 }
        },
        {
            id: 3, name: 'Club Rallycross', short: 'CLUB RX', carName: 'Joker 16V', theme: 'club', drive: 'fwd', len: 24, wid: 13, hit: [29, 15],
            blurb: 'A full cage, wide hips and a debt to match.',
            base: { accel: 176, top: 222, grip: 590, brake: 275, turn: 3.8, mass: 0.95 }
        },
        {
            id: 4, name: 'Swedish Touring', short: 'TOURING', carName: 'Second Mortgage', theme: 'circuit', drive: 'rwd', len: 26, wid: 13, hit: [37, 17],
            blurb: 'One seat, no radio and a wing you could sleep under.',
            base: { accel: 236, top: 247, grip: 500, brake: 330, turn: 3.6, mass: 1.0 }
        },
        {
            id: 5, name: 'Mega Rallycross', short: 'MEGA RX', carName: 'Blowtorch', theme: 'stadium', drive: 'awd', len: 24, wid: 14, hit: [30, 15],
            blurb: 'Six hundred horses, and all of them breathe fire.',
            base: { accel: 230, top: 254, grip: 655, brake: 325, turn: 4.0, mass: 1.0 }
        },
        {
            id: 6, name: 'Hillclimb Sprint', short: 'HILL', carName: 'Wing And Prayer', theme: 'mountain', drive: 'awd', len: 26, wid: 14, hit: [33, 15.5],
            blurb: 'The wing holds you down; the prayer is for the corners.',
            base: { accel: 240, top: 278, grip: 670, brake: 355, turn: 4.0, mass: 0.9 }
        },
        {
            id: 7, name: 'National Rally', short: 'NATIONAL', carName: 'Black Ice', theme: 'winter', drive: 'awd', len: 24, wid: 13, hit: [29, 14],
            blurb: 'Studs, steel and no feeling in your fingers.',
            base: { accel: 252, top: 290, grip: 860, brake: 385, turn: 4.1, mass: 1.0 }
        },
        {
            id: 8, name: 'Alpine Rally Tour', short: 'ALPINE', carName: 'Night Shift', theme: 'alpine', drive: 'awd', len: 24, wid: 14, hit: [29, 14],
            blurb: 'Six lamps, no sleep and a mountain with no fence.',
            base: { accel: 270, top: 310, grip: 900, brake: 415, turn: 4.2, mass: 1.0 }
        },
        {
            id: 9, name: 'Desert Raid', short: 'RAID', carName: 'Dune Tyrant', theme: 'desert', drive: 'awd', len: 28, wid: 16, hit: [35, 16.5],
            blurb: 'Two tons of bad temper, built to flatten the horizon.',
            base: { accel: 280, top: 330, grip: 920, brake: 440, turn: 4.2, mass: 1.5 }
        }
    ];

    // Round sums look like prize money; 1 237 looks like a bug.
    function roundMoney(value) {
        const step = value < 1000 ? 10 : value < 10000 ? 50 : 500;
        return Math.round(value / step) * step;
    }

    function unit(classId) {
        return TUNING.unit * Math.pow(TUNING.unitGrowth, classId);
    }

    function earlyPay(classId) { return TUNING.earlyPay[classId] || 1; }

    RTG.CLASSES.forEach(function (cls) {
        const win = TUNING.winUnits[cls.id] * unit(cls.id);
        const prizes = function (sum) { return TUNING.prizeShare.map(function (share) { return roundMoney(sum * share); }); };
        cls.prize = prizes(win * earlyPay(cls.id));
        cls.cupPrize = prizes(win); // in a tournament, where parts are sold in every class
    });

    RTG.START_MONEY = roundMoney(TUNING.startUnits * unit(0));
    RTG.CASH_PICKUP = function (classId) { return Math.max(10, roundMoney(TUNING.cashUnits * unit(classId) * earlyPay(classId))); };

    // ------------------------------------------------------------------ UPGRADES
    RTG.UPGRADES = [
        { id: 'engine', name: 'Engine', levels: 3, blurb: 'Higher top speed, and a lot more noise.' },
        { id: 'gearbox', name: 'Gearbox', levels: 3, blurb: 'You speed up faster out of corners.' },
        { id: 'tyres', name: 'Tyres', levels: 3, blurb: 'Better grip in every corner.' },
        { id: 'brakes', name: 'Brakes', levels: 3, blurb: 'You can brake later before a corner.' },
        { id: 'armor', name: 'Armor', levels: 3, blurb: 'Crashes do less damage to your car.' },
        { id: 'nitro', name: 'Nitro', levels: 3, blurb: 'One bottle per level, every race.' }
    ];
    // In a career the first championship is won by driving. Rockets and oil come in the derby (class 1, see unlockClass),
    // parts one class later, so that each of the two is news of its own.
    RTG.PARTS_FROM = 2;

    RTG.upgradeCost = function (classId, upgradeId, nextLevel) {
        const factor = TUNING.costLevel[nextLevel - 1];
        const weight = TUNING.costWeight[upgradeId];
        if (!factor || !weight) return Infinity; // already at the top level, or no such upgrade
        return roundMoney(weight * factor * unit(classId));
    };

    // The part that helps a struggling player most right now, or null: the least developed one that can be paid for. The
    // order was measured with slow keyboard drivers, who gain most from grip and brakes and little from a better gearbox.
    RTG.bestUpgrade = function (classId, upgrades, money) {
        let best = null, lowest = 3;
        ['tyres', 'brakes', 'engine', 'gearbox'].forEach(function (id) {
            const have = level(upgrades, id);
            if (have >= lowest || RTG.upgradeCost(classId, id, have + 1) > money) return;
            best = id;
            lowest = have;
        });
        return best;
    };

    // damage 0..1. Pays for exactly what is broken, so repairing early or late costs the same.
    RTG.repairCost = function (classId, damage) {
        const share = Math.max(0, Math.min(1, Number(damage) || 0));
        if (!share) return 0;
        return Math.max(10, roundMoney(RTG.CLASSES[classId].prize[3] * TUNING.repairShare[classId] * share));
    };

    // ------------------------------------------------------------------ WEAPONS
    // Bought as single shots. slot: which button uses it. max: how many fit on the car.
    RTG.WEAPONS = [
        { id: 'oil', name: 'Oil Slick', slot: 'rear', unlockClass: 1, max: 3, blurb: 'Black, slippery and right behind you.' },
        { id: 'spikes', name: 'Spike Mat', slot: 'rear', unlockClass: 3, max: 3, blurb: 'For people who follow too close.' },
        { id: 'rocket', name: 'Rocket', slot: 'front', unlockClass: 1, max: 3, blurb: 'Flies straight. Aim with the whole car.' },
        { id: 'mine', name: 'Mine', slot: 'rear', unlockClass: 5, max: 2, blurb: 'Waits on the road for up to 30 seconds.' },
        { id: 'homing', name: 'Homing Missile', slot: 'front', unlockClass: 7, max: 2, blurb: 'Finds its own way. Hates corners.' }
    ];

    RTG.weaponsFor = function (classId) {
        return RTG.WEAPONS.filter(function (weapon) { return classId >= weapon.unlockClass; })
            .map(function (weapon) { return weapon.id; });
    };

    RTG.weaponCost = function (classId, id) {
        if (RTG.weaponsFor(classId).indexOf(id) < 0) return Infinity; // unknown, or not sold in this class yet
        return roundMoney(TUNING.shotUnits[id] * unit(classId));
    };

    function level(upgrades, id) {
        const value = upgrades ? Math.floor(Number(upgrades[id])) : 0;
        return value > 0 ? Math.min(3, value) : 0; // also turns NaN into 0
    }

    RTG.carStats = function (classId, upgrades) {
        const cls = RTG.CLASSES[classId];
        const stats = {
            accel: cls.base.accel, top: cls.base.top, grip: cls.base.grip,
            brake: cls.base.brake, turn: cls.base.turn, mass: cls.base.mass,
            armor: TUNING.armor[level(upgrades, 'armor')],
            nitro: level(upgrades, 'nitro'),
            len: cls.len, wid: cls.wid, hitLen: (cls.hit || [cls.len])[0], hitWid: (cls.hit || [0, cls.wid])[1] // hit: the car as it is drawn, for contact between cars; len and wid: for rails and road
        };
        Object.keys(TUNING.gain).forEach(function (id) {
            const gains = TUNING.gain[id];
            // Added on top of the stock value, so buying order never matters.
            Object.keys(gains).forEach(function (key) { stats[key] += cls.base[key] * gains[key] * level(upgrades, id); });
        });
        return stats;
    };

    // ------------------------------------------------------------------ SURFACES
    // Multipliers relative to asphalt. grip: sideways and braking hold. accel: how much drive reaches the ground.
    // drag: resistance; meant to give a top speed of about top / sqrt(drag). skid: leaves dark marks.
    RTG.SURFACES = {
        asphalt: { grip: 1.00, drag: 1.00, accel: 1.00, dust: '#999999', skid: true },
        gravel: { grip: 0.78, drag: 1.06, accel: 0.90, dust: '#bbaa88', skid: true },
        dirt: { grip: 0.74, drag: 1.08, accel: 0.88, dust: '#aa7744', skid: true },
        mud: { grip: 0.60, drag: 1.30, accel: 0.74, dust: '#664422', skid: true },
        sand: { grip: 0.64, drag: 1.22, accel: 0.80, dust: '#eecc88', skid: true },
        snow: { grip: 0.58, drag: 1.14, accel: 0.78, dust: '#eeffff', skid: true },
        ice: { grip: 0.42, drag: 0.98, accel: 0.62, dust: '#bbeeff', skid: false },
        rock: { grip: 0.80, drag: 1.15, accel: 0.88, dust: '#bb9977', skid: false },
        grass: { grip: 0.58, drag: 1.90, accel: 0.62, dust: '#558833', skid: true },
        water: { grip: 0.48, drag: 2.60, accel: 0.55, dust: '#88ccff', skid: false }
    };

    // ------------------------------------------------------------------ CAR COLOURS (12-bit steps)
    RTG.COLORS = [
        { id: 0, name: 'Red', main: '#dd2222', dark: '#881111', light: '#ff7766' },
        { id: 1, name: 'Blue', main: '#2255dd', dark: '#113388', light: '#77aaff' },
        { id: 2, name: 'Yellow', main: '#ffcc11', dark: '#aa7700', light: '#ffee88' },
        { id: 3, name: 'Green', main: '#22aa33', dark: '#116622', light: '#77dd66' },
        { id: 4, name: 'White', main: '#dddddd', dark: '#888899', light: '#ffffff' },
        { id: 5, name: 'Orange', main: '#ff7711', dark: '#aa4400', light: '#ffbb66' },
        { id: 6, name: 'Purple', main: '#9933cc', dark: '#551177', light: '#cc88ff' },
        { id: 7, name: 'Black', main: '#444455', dark: '#222233', light: '#8888aa' }
    ];

    // ------------------------------------------------------------------ COUNTRIES
    // flag = { w: 12, h: 8, colors: { letter: '#rrggbb' }, rows: [8 strings of 12 letters] }, ready to draw pixel by pixel.
    // A dot is see-through. The flags are simplified so that they can be told apart at this size.
    const INKS = {
        R: '#dd2233', M: '#992233', C: '#cc1144', O: '#ff8833', Y: '#ffcc22', A: '#cc9922', T: '#885533', G: '#119944', D: '#006633',
        S: '#66bbee', B: '#2255bb', N: '#112266', W: '#f4f4f4', K: '#181818'
    };

    function drawFlag(steps) {
        const W = 12, H = 8;
        const grid = [];
        // test gets the middle of each pixel, so that shapes come out symmetrical.
        function paint(ink, test) {
            for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (test(x + 0.5, y + 0.5)) grid[y * W + x] = ink;
        }
        const shapes = {
            fill: function (ink) { paint(ink, function () { return true; }); },
            // Stripes: the letters share the height or the width.
            h: function (inks) { for (let y = 0; y < H; y++) shapes.box(inks[Math.floor(y * inks.length / H)], 0, y, W, 1); },
            v: function (inks) { for (let x = 0; x < W; x++) shapes.box(inks[Math.floor(x * inks.length / W)], x, 0, 1, H); },
            box: function (ink, left, top, w, h) { paint(ink, function (x, y) { return x > left && x < left + w && y > top && y < top + h; }); },
            disc: function (ink, cx, cy, r) { paint(ink, function (x, y) { return Math.hypot(x - cx, y - cy) <= r; }); },
            // The cross of the Nordic flags.
            cross: function (ink, width) {
                const half = (width || 2) / 2;
                paint(ink, function (x, y) { return Math.abs(x - 4) < half || Math.abs(y - 4) < half; });
            },
            saltire: function (ink, half) { paint(ink, function (x, y) { return Math.abs(Math.abs(x - 6) - Math.abs(y - 4) * 1.5) <= half; }); },
            // Triangle from the left edge, or from the right one when the length is negative.
            wedge: function (ink, length) {
                const long = Math.abs(length);
                paint(ink, function (x, y) { return (length > 0 ? x : W - x) < long * (1 - Math.abs(y - 4) / 4) + 0.2; });
            },
            diamond: function (ink) { paint(ink, function (x, y) { return Math.abs(x - 6) / 5.4 + Math.abs(y - 4) / 3.6 <= 1; }); },
            // The two stacked triangles of Nepal.
            pennant: function (ink, inset) {
                paint(ink, function (x, y) { return x > inset && y > inset && y < H - inset && x < (y % 4) * 1.9 + 1.6 - inset; });
            },
            dots: function (ink, list) {
                list.split(' ').forEach(function (dot) {
                    const at = dot.split(',').map(Number);
                    grid[at[1] * W + at[0]] = ink;
                });
            }
        };
        steps.forEach(function (step) { shapes[step[0]].apply(null, step.slice(1)); });
        const colors = {};
        grid.forEach(function (ink) { if (INKS[ink]) colors[ink] = INKS[ink]; });
        const rows = [];
        for (let y = 0; y < H; y++) rows.push(grid.slice(y * W, y * W + W).join(''));
        return { w: W, h: H, colors: colors, rows: rows };
    }

    // The country a player starts with: where the browser says it is at home, or Sweden.
    RTG.homeCountry = function () {
        const region = /[-_]([a-z]{2})\b/i.exec(typeof navigator === 'undefined' ? '' : String(navigator.language));
        const code = region ? region[1].toUpperCase() : '';
        return Object.prototype.hasOwnProperty.call(RTG.COUNTRIES, code) ? code : 'SE';
    };

    function country(name, steps) { return { name: name, flag: drawFlag(steps) }; }

    RTG.COUNTRIES = {
        SE: country('Sweden', [['fill', 'B'], ['cross', 'Y']]),
        NO: country('Norway', [['fill', 'R'], ['cross', 'W', 4], ['cross', 'N']]),
        DK: country('Denmark', [['fill', 'R'], ['cross', 'W']]),
        FI: country('Finland', [['fill', 'W'], ['cross', 'B']]),
        IS: country('Iceland', [['fill', 'B'], ['cross', 'W', 4], ['cross', 'R']]),
        GB: country('Great Britain', [['fill', 'N'], ['saltire', 'W', 1.6], ['saltire', 'R', 0.6], ['box', 'W', 4, 0, 4, 8], ['box', 'W', 0, 2, 12, 4], ['box', 'R', 5, 0, 2, 8], ['box', 'R', 0, 3, 12, 2]]),
        IE: country('Ireland', [['v', 'GWO']]),
        NL: country('Netherlands', [['h', 'RRRWWBBB']]),
        BE: country('Belgium', [['v', 'KYR']]),
        FR: country('France', [['v', 'BWR']]),
        ES: country('Spain', [['h', 'RRYYYYRR'], ['box', 'M', 3, 3, 2, 2]]),
        PT: country('Portugal', [['v', 'GGGGGRRRRRRR'], ['disc', 'Y', 5, 4, 2], ['box', 'R', 4, 3, 2, 2]]),
        DE: country('Germany', [['h', 'KKKRRYYY']]),
        CH: country('Switzerland', [['fill', 'R'], ['box', 'W', 5, 1, 2, 6], ['box', 'W', 3, 3, 6, 2]]),
        AT: country('Austria', [['h', 'RRRWWRRR']]),
        IT: country('Italy', [['v', 'GWR']]),
        PL: country('Poland', [['h', 'WR']]),
        CZ: country('Czechia', [['h', 'WR'], ['wedge', 'B', 5]]),
        HU: country('Hungary', [['h', 'RRRWWGGG']]),
        RO: country('Romania', [['v', 'BYR']]),
        EE: country('Estonia', [['h', 'BBBKKWWW']]),
        LV: country('Latvia', [['h', 'MMMWWMMM']]),
        LT: country('Lithuania', [['h', 'YYYGGRRR']]),
        UA: country('Ukraine', [['h', 'BY']]),
        GR: country('Greece', [['h', 'BWBWBWBW'], ['box', 'B', 0, 0, 5, 5], ['box', 'W', 2, 0, 1, 5], ['box', 'W', 0, 2, 5, 1]]),
        US: country('United States', [['h', 'RWRWRWRW'], ['box', 'N', 0, 0, 6, 4], ['dots', 'W', '0,0 2,0 4,0 1,1 3,1 5,1 0,2 2,2 4,2 1,3 3,3 5,3']]),
        CA: country('Canada', [['v', 'RRRWWWWWWRRR'], ['box', 'R', 5, 2, 2, 4], ['box', 'R', 4, 3, 4, 1]]),
        MX: country('Mexico', [['v', 'GWR'], ['box', 'T', 5, 3, 2, 2]]),
        JM: country('Jamaica', [['fill', 'G'], ['wedge', 'K', 6], ['wedge', 'K', -6], ['saltire', 'Y', 1.3]]),
        CU: country('Cuba', [['h', 'BBWWBWBB'], ['wedge', 'R', 5], ['dots', 'W', '1,3 1,4']]),
        BR: country('Brazil', [['fill', 'G'], ['diamond', 'Y'], ['disc', 'N', 6, 4, 1.8]]),
        AR: country('Argentina', [['h', 'SSSWWSSS'], ['box', 'Y', 5, 3, 2, 2]]),
        CL: country('Chile', [['h', 'WR'], ['box', 'B', 0, 0, 4, 4], ['dots', 'W', '1,1 2,1 1,2 2,2']]),
        PE: country('Peru', [['v', 'RWR']]),
        CO: country('Colombia', [['h', 'YYYYBBRR']]),
        AU: country('Australia', [['fill', 'N'], ['box', 'W', 0, 1, 5, 2], ['box', 'W', 2, 0, 2, 4], ['box', 'R', 0, 1, 5, 1], ['box', 'R', 2, 0, 1, 4], ['dots', 'W', '2,6 3,6 9,1 7,3 11,3 9,6 10,4']]),
        NZ: country('New Zealand', [['fill', 'N'], ['box', 'W', 0, 1, 5, 2], ['box', 'W', 2, 0, 2, 4], ['box', 'R', 0, 1, 5, 1], ['box', 'R', 2, 0, 1, 4], ['dots', 'R', '9,1 7,3 11,3 9,6']]),
        ZA: country('South Africa', [['h', 'RRWGGWBB'], ['wedge', 'W', 6], ['wedge', 'G', 5], ['wedge', 'Y', 4], ['wedge', 'K', 3]]),
        KE: country('Kenya', [['h', 'KKWRRWGG'], ['box', 'R', 5, 2, 2, 4], ['dots', 'W', '5,3 6,3 5,4 6,4']]),
        EG: country('Egypt', [['h', 'RRRWWKKK'], ['box', 'A', 5, 3, 2, 2]]),
        ET: country('Ethiopia', [['h', 'GGGYYRRR'], ['disc', 'B', 6, 4, 2], ['box', 'Y', 5, 3, 2, 2]]),
        NG: country('Nigeria', [['v', 'GWG']]),
        MA: country('Morocco', [['fill', 'R'], ['dots', 'D', '5,2 6,2 4,3 7,3 5,4 6,4 4,5 7,5']]),
        SN: country('Senegal', [['v', 'GYR'], ['dots', 'D', '5,3 6,3 5,4 6,4']]),
        GH: country('Ghana', [['h', 'RRRYYGGG'], ['box', 'K', 5, 3, 2, 2]]),
        JP: country('Japan', [['fill', 'W'], ['disc', 'R', 6, 4, 2.3]]),
        KR: country('South Korea', [['fill', 'W'], ['disc', 'R', 6, 4, 2.3], ['box', 'B', 4, 4, 4, 2], ['dots', 'K', '1,1 2,1 9,1 10,1 1,6 2,6 9,6 10,6']]),
        CN: country('China', [['fill', 'R'], ['box', 'Y', 1, 1, 2, 2], ['dots', 'Y', '4,0 5,1 5,3 4,4']]),
        IN: country('India', [['h', 'OOOWWGGG'], ['box', 'N', 5, 3, 2, 2]]),
        NP: country('Nepal', [['fill', '.'], ['pennant', 'B', 0], ['pennant', 'C', 1], ['dots', 'W', '2,2 2,5']]),
        MN: country('Mongolia', [['v', 'RBR'], ['box', 'Y', 1, 2, 2, 4]]),
        KZ: country('Kazakhstan', [['fill', 'S'], ['disc', 'Y', 6, 4, 1.8], ['box', 'Y', 0, 0, 1, 8]]),
        TR: country('Turkey', [['fill', 'R'], ['disc', 'W', 4.5, 4, 2.6], ['disc', 'R', 5.4, 4, 1.9], ['box', 'W', 7, 3, 1, 2]]),
        GE: country('Georgia', [['fill', 'W'], ['box', 'R', 5, 0, 2, 8], ['box', 'R', 0, 3, 12, 2], ['dots', 'R', '2,1 9,1 2,6 9,6']]),
        LB: country('Lebanon', [['h', 'RRWWWWRR'], ['dots', 'G', '5,2 6,2 4,3 5,3 6,3 7,3 4,4 5,4 6,4 7,4'], ['dots', 'T', '5,5 6,5']]),
        SA: country('Saudi Arabia', [['fill', 'D'], ['box', 'W', 2, 2, 8, 1], ['box', 'W', 3, 5, 6, 1]]),
        ID: country('Indonesia', [['h', 'RW']]),
        PH: country('Philippines', [['h', 'BR'], ['wedge', 'W', 5], ['dots', 'Y', '1,3 1,4']]),
        TH: country('Thailand', [['h', 'RWWBBWWR']]),
        VN: country('Vietnam', [['fill', 'R'], ['dots', 'Y', '5,2 6,2 4,3 5,3 6,3 7,3 5,4 6,4 4,5 7,5']])
    };

    // ------------------------------------------------------------------ DRIVERS
    // skill is the driver's standing among the cast; the pace in a given race comes from RTG.opponents.
    // color is the favourite COLORS id. likes is the order in which the driver spends on upgrades,
    // arms the weapons the driver enjoys, favourite first.
    // traitText says in words what the driver does best, trait says it in numbers for ai.js. Everything is a multiplier:
    //   surface.<name> and weather.<rain|snow|dust|night>: pace there. corner: pace through bends. climb: pace on ramps
    //   and in the mountains. clean: above 1 means fewer mistakes. late: pace on the last lap, with the opposite on the
    //   first (1.04 starts at 0.96), so it evens out. Whatever is not written is 1.
    //   No racing line runs on grass or water, and clean and climb are hardly felt alone, so nobody relies only on those.
    // look: { pic: id } is a painted portrait. The older form: skin, hair, suit and accent are colours. hairStyle: short|long|bun|spiky|bald|curly|mohawk.
    //   head: none|cap|beanie|helmet|headband. face: none|beard|moustache|stubble|freckles|scar.
    //   eyes: normal|shades|goggles|glasses|patch. mood: grin|smirk|frown|calm|wild.
    function look(skin, hair, hairStyle, head, face, eyes, mood, suit, accent) {
        return { skin: skin, hair: hair, hairStyle: hairStyle, head: head, face: face, eyes: eyes, mood: mood, suit: suit, accent: accent };
    }

    RTG.DRIVERS = [
        {
            id: 'sixten', name: 'Sixten Skrot', country: 'SE', nick: 'Scrapyard', skill: 0.34, aggression: 0.75, consistency: 0.35, color: 5,
            likes: ['engine', 'tyres', 'gearbox', 'brakes'], arms: ['oil', 'rocket'], quote: 'Brakes? I sold those.',
            traitText: 'Folk race elbows, no brakes', trait: { surface: { gravel: 1.03 }, clean: 0.92 },
            look: look('#eebb99', '#997755', 'bald', 'cap', 'beard', 'normal', 'grin', '#446688', '#ff7711')
        },
        {
            id: 'gunnel', name: 'Gunnel Grus', country: 'SE', nick: 'Last Word', skill: 0.50, aggression: 0.60, consistency: 0.85, color: 6,
            likes: ['tyres', 'brakes', 'gearbox', 'engine'], arms: ['oil', 'spikes'], quote: 'I have buried faster cars than yours.',
            traitText: 'Seasoned and steady on gravel', trait: { surface: { gravel: 1.03 }, clean: 1.06 },
            look: look('#ffccaa', '#dddddd', 'bun', 'none', 'none', 'glasses', 'calm', '#9933cc', '#ffcc11')
        },
        {
            id: 'pekka', name: 'Pekka Pelti', country: 'FI', nick: 'Crowbar', skill: 0.44, aggression: 0.90, consistency: 0.40, color: 7,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'spikes'], quote: 'Every dent has a name. Yours is next.',
            traitText: 'Big jumps, no lifting', trait: { surface: { gravel: 1.03, snow: 1.02 }, clean: 0.93 },
            look: look('#eebb99', '#442211', 'short', 'beanie', 'moustache', 'normal', 'wild', '#444455', '#99aabb')
        },
        {
            id: 'moa', name: 'Moa Mullig', country: 'SE', nick: 'Insomnia', skill: 0.30, aggression: 0.15, consistency: 0.55, color: 4,
            likes: ['tyres', 'engine', 'brakes', 'gearbox'], arms: ['oil'], quote: 'I slept at the lights. You still lost.',
            traitText: 'Wakes up on ice', trait: { surface: { ice: 1.05, snow: 1.03 }, late: 1.02 },
            look: look('#ffddbb', '#ddaa55', 'long', 'beanie', 'freckles', 'normal', 'calm', '#779988', '#eeeecc')
        },
        {
            id: 'bosse', name: 'Bosse Brutal', country: 'SE', nick: 'Roadblock', skill: 0.40, aggression: 0.80, consistency: 0.60, color: 3,
            likes: ['engine', 'brakes', 'gearbox', 'tyres'], arms: ['spikes', 'oil'], quote: 'This is my road. You are litter.',
            traitText: 'Blocks the whole road', trait: { surface: { dirt: 1.02, mud: 1.03 }, late: 0.98 },
            look: look('#ee9977', '#bb5522', 'curly', 'cap', 'stubble', 'normal', 'grin', '#116622', '#ddaa33')
        },
        {
            id: 'colin', name: 'Colin Cutter', country: 'GB', nick: 'Small Print', skill: 0.48, aggression: 0.10, consistency: 0.95, color: 2,
            likes: ['brakes', 'tyres', 'gearbox', 'engine'], arms: ['oil'], quote: 'I read the rules. Then I found the gaps.',
            traitText: 'Clean lines in any weather', trait: { weather: { rain: 1.03, snow: 1.02 }, clean: 1.08 },
            look: look('#ffccaa', '#775533', 'short', 'none', 'none', 'glasses', 'frown', '#ff7711', '#ffffff')
        },
        {
            id: 'dolores', name: 'Dolores Dynamo', country: 'ES', nick: 'Sparks', skill: 0.62, aggression: 0.55, consistency: 0.60, color: 2,
            likes: ['engine', 'gearbox', 'brakes', 'tyres'], arms: ['rocket', 'mine', 'oil'], quote: 'It is only on fire on the outside.',
            traitText: 'Fiery pace in the heat', trait: { surface: { dirt: 1.02 }, weather: { dust: 1.03 }, late: 0.98 },
            look: look('#bb7744', '#221111', 'curly', 'none', 'none', 'goggles', 'grin', '#ffcc11', '#dd2222')
        },
        {
            id: 'baptiste', name: 'Baptiste Bruit', country: 'FR', nick: 'Loudmouth', skill: 0.58, aggression: 0.35, consistency: 0.50, color: 1,
            likes: ['gearbox', 'engine', 'tyres', 'brakes'], arms: ['spikes', 'homing', 'oil'], quote: 'I talked through the whole overtake.',
            traitText: 'Smooth on asphalt passes', trait: { surface: { asphalt: 1.04 }, climb: 1.02 },
            look: look('#eebb99', '#442222', 'long', 'headband', 'stubble', 'normal', 'smirk', '#2255dd', '#ffffff')
        },
        {
            id: 'nkechi', name: 'Nkechi Nova', country: 'NG', nick: 'Supernova', skill: 0.76, aggression: 0.65, consistency: 0.65, color: 5,
            likes: ['engine', 'tyres', 'gearbox', 'brakes'], arms: ['rocket', 'homing', 'spikes'], quote: 'Blink now. You get no second chance.',
            traitText: 'Big moves for a big crowd', trait: { surface: { dirt: 1.02 }, late: 1.03 },
            look: look('#774422', '#221122', 'mohawk', 'none', 'none', 'normal', 'smirk', '#ff7711', '#ffee88')
        },
        {
            id: 'otto', name: 'Otto Overkill', country: 'DE', nick: 'Too Much', skill: 0.68, aggression: 0.98, consistency: 0.45, color: 7,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'mine', 'homing', 'spikes'], quote: 'There was a gap. There is a gap now.',
            traitText: 'Top speed without a limit', trait: { surface: { asphalt: 1.04 }, corner: 0.98 },
            look: look('#ffccaa', '#ddcc88', 'spiky', 'none', 'scar', 'patch', 'wild', '#222233', '#dd2222')
        },
        {
            id: 'mei', name: 'Mei Meridian', country: 'CN', nick: 'Metronome', skill: 0.80, aggression: 0.25, consistency: 0.98, color: 4,
            likes: ['tyres', 'brakes', 'gearbox', 'engine'], arms: ['spikes', 'mine'], quote: 'Every lap the same. Every lap too fast for you.',
            traitText: 'The same perfect lap, always', trait: { corner: 1.02, clean: 1.10 },
            look: look('#eecc99', '#111122', 'bun', 'none', 'none', 'normal', 'calm', '#dddddd', '#22aa99')
        },
        {
            id: 'viktor', name: 'Viktor Vale', country: 'DK', nick: 'The Invoice', skill: 0.84, aggression: 0.70, consistency: 0.75, color: 6,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['homing', 'rocket', 'oil'], quote: 'My spare car costs more than your street.',
            traitText: 'Tight and very late braking', trait: { surface: { asphalt: 1.02 }, corner: 1.03 },
            look: look('#ffddbb', '#eecc66', 'short', 'none', 'none', 'shades', 'smirk', '#551177', '#ffcc11')
        },
        {
            id: 'aino', name: 'Aino Aurora', country: 'FI', nick: 'Cold Blood', skill: 0.88, aggression: 0.40, consistency: 0.88, color: 1,
            likes: ['tyres', 'gearbox', 'brakes', 'engine'], arms: ['oil', 'homing', 'mine'], quote: 'Ice does not forgive. Neither do I.',
            traitText: 'Flawless on gravel and ice', trait: { surface: { gravel: 1.03, ice: 1.04 }, clean: 1.08 },
            look: look('#ffddcc', '#eeeeff', 'long', 'headband', 'freckles', 'normal', 'calm', '#2255dd', '#77ffdd')
        },
        {
            id: 'rocco', name: 'Rocco Ravine', country: 'IT', nick: 'No Guardrail', skill: 0.82, aggression: 0.85, consistency: 0.55, color: 3,
            likes: ['gearbox', 'tyres', 'engine', 'brakes'], arms: ['spikes', 'rocket', 'mine'], quote: 'The cliff moved. I did not.',
            traitText: 'All heart on coastal bends', trait: { surface: { asphalt: 1.02 }, corner: 1.02, climb: 1.02, clean: 0.94 },
            look: look('#cc8855', '#221111', 'curly', 'none', 'moustache', 'shades', 'grin', '#22aa33', '#eeeeee')
        },
        {
            id: 'zahra', name: 'Zahra Zenith', country: 'MA', nick: 'Dust Queen', skill: 0.95, aggression: 0.55, consistency: 0.92, color: 2,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: ['rocket', 'homing', 'mine', 'oil'], quote: 'The desert keeps no trophies. I do.',
            traitText: 'Rules dunes and dry rock', trait: { surface: { sand: 1.04, rock: 1.03 }, weather: { dust: 1.02 } },
            look: look('#aa6633', '#221111', 'long', 'headband', 'none', 'goggles', 'calm', '#ddaa33', '#dd2222')
        },
        {
            id: 'iron', name: 'Ingrid Iron', country: 'NO', nick: 'The Wall', skill: 0.90, aggression: 0.95, consistency: 0.80, color: 7,
            likes: ['brakes', 'engine', 'tyres', 'gearbox'], arms: ['mine', 'spikes', 'oil'], quote: 'You may pass. In theory.',
            traitText: 'Mountain roads and tunnels', trait: { surface: { asphalt: 1.02, snow: 1.02 }, weather: { night: 1.02 }, climb: 1.04 },
            look: look('#eebb99', '#aa3322', 'short', 'helmet', 'scar', 'normal', 'frown', '#444455', '#bbccdd')
        },
        {
            id: 'is-hekla', name: 'Hekla Blöndal', country: 'IS', nick: 'Lava Line', skill: 0.62, aggression: 0.50, consistency: 0.70, color: 1,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: ['oil', 'mine'],
            quote: 'The road ends? Good. Now we race.', press: 'Crossed four rivers on the way here. Early.',
            traitText: 'At home on lava and in rain', trait: { surface: { rock: 1.04, gravel: 1.03, snow: 1.02 }, weather: { rain: 1.04 } },
            look: { pic: 'is-hekla' }
        },
        {
            id: 'ie-cormac', name: 'Cormac Tierney', country: 'IE', nick: 'Blind Crest', skill: 0.56, aggression: 0.60, consistency: 0.55, color: 3,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'oil'],
            quote: 'I hear the corner before I see it.', press: 'Stone wall left, stone wall right, smile in the middle.',
            traitText: 'Flat out on narrow lanes', trait: { surface: { gravel: 1.02, asphalt: 1.02 }, weather: { rain: 1.02 } },
            look: { pic: 'ie-cormac' }
        },
        {
            id: 'nl-femke', name: 'Femke Duinker', country: 'NL', nick: 'Tailwind', skill: 0.70, aggression: 0.35, consistency: 0.80, color: 5,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['homing', 'oil'],
            quote: 'You break the wind. I use it.', press: 'Nobody reads the wind like Duinker.',
            traitText: 'Master of the slipstream', trait: { surface: { asphalt: 1.02 }, weather: { rain: 1.02 }, late: 1.02 },
            look: { pic: 'nl-femke' }
        },
        {
            id: 'be-joris', name: 'Joris Vandaele', country: 'BE', nick: 'Cobblestone', skill: 0.66, aggression: 0.55, consistency: 0.70, color: 2,
            likes: ['tyres', 'brakes', 'gearbox', 'engine'], arms: ['spikes', 'oil'],
            quote: 'Smooth roads make me sleepy.', press: 'Rain, bumps, bad light: a perfect day for Vandaele.',
            traitText: 'Bumps never upset the car', trait: { surface: { rock: 1.02, asphalt: 1.02 }, weather: { rain: 1.03 } },
            look: { pic: 'be-joris' }
        },
        {
            id: 'ch-seraina', name: 'Seraina Caduff', country: 'CH', nick: 'Second Hand', skill: 0.81, aggression: 0.20, consistency: 0.97, color: 0,
            likes: ['brakes', 'tyres', 'gearbox', 'engine'], arms: ['oil', 'mine'],
            quote: 'You were late. By a tenth.', press: 'Five laps, one single line on the asphalt.',
            traitText: 'Brakes on the same spot every lap', trait: { surface: { asphalt: 1.02 }, clean: 1.10 },
            look: { pic: 'ch-seraina' }
        },
        {
            id: 'at-severin', name: 'Severin Hofer', country: 'AT', nick: 'Downhill', skill: 0.83, aggression: 0.60, consistency: 0.65, color: 4,
            likes: ['gearbox', 'brakes', 'tyres', 'engine'], arms: ['rocket', 'spikes'],
            quote: 'Down is a direction. I like it.', press: 'Learned to race on snow, pointing straight down.',
            traitText: 'Fearless down the steep parts', trait: { surface: { snow: 1.03 }, corner: 1.02, climb: 1.02 },
            look: { pic: 'at-severin' }
        },
        {
            id: 'pl-kalina', name: 'Kalina Wrona', country: 'PL', nick: 'Iron Crow', skill: 0.67, aggression: 0.80, consistency: 0.80, color: 7,
            likes: ['engine', 'tyres', 'gearbox', 'brakes'], arms: ['spikes', 'rocket'],
            quote: 'Pass me. I will be back by lunch.', press: 'You can pass Wrona. You cannot stay there.',
            traitText: 'Never gives up a place', trait: { surface: { gravel: 1.02 }, late: 1.03 },
            look: { pic: 'pl-kalina' }
        },
        {
            id: 'cz-radek', name: 'Radek Kovanda', country: 'CZ', nick: 'Glass Hands', skill: 0.61, aggression: 0.20, consistency: 0.90, color: 1,
            likes: ['gearbox', 'tyres', 'brakes', 'engine'], arms: ['oil'],
            quote: 'A good engine should not have to shout.', press: 'Built the gearbox alone. It still shines.',
            traitText: 'So gentle that the car lasts', trait: { surface: { asphalt: 1.02 }, late: 1.02, clean: 1.06 },
            look: { pic: 'cz-radek' }
        },
        {
            id: 'hu-emese', name: 'Emese Szalai', country: 'HU', nick: 'Checkmate', skill: 0.72, aggression: 0.40, consistency: 0.85, color: 6,
            likes: ['brakes', 'tyres', 'gearbox', 'engine'], arms: ['mine', 'spikes'],
            quote: 'You are three corners behind already.', press: 'Every pass is planned before the lights go out.',
            traitText: 'Thinks three corners ahead', trait: { surface: { asphalt: 1.02 }, corner: 1.02, clean: 1.04 },
            look: { pic: 'hu-emese' }
        },
        {
            id: 'ro-horia', name: 'Horia Munteanu', country: 'RO', nick: 'Hairpin', skill: 0.80, aggression: 0.60, consistency: 0.70, color: 2,
            likes: ['gearbox', 'tyres', 'brakes', 'engine'], arms: ['spikes', 'mine'],
            quote: 'A straight road is an unfinished road.', press: 'Forty hairpins before breakfast. For fun.',
            traitText: 'King of the hairpins', trait: { corner: 1.03, climb: 1.03 },
            look: { pic: 'ro-horia' }
        },
        {
            id: 'ee-liis', name: 'Liis Kuusemäe', country: 'EE', nick: 'Offline', skill: 0.54, aggression: 0.35, consistency: 0.80, color: 6,
            likes: ['tyres', 'gearbox', 'engine', 'brakes'], arms: ['oil', 'homing'],
            quote: 'I ran this race last night. You lost.', press: 'Half forest, half computer, all speed.',
            traitText: 'Reads data, flies over crests', trait: { surface: { gravel: 1.03, snow: 1.02 }, clean: 1.03 },
            look: { pic: 'ee-liis' }
        },
        {
            id: 'lv-andris', name: 'Andris Ozols', country: 'LV', nick: 'Ice Channel', skill: 0.52, aggression: 0.30, consistency: 0.85, color: 4,
            likes: ['tyres', 'brakes', 'gearbox', 'engine'], arms: ['oil'],
            quote: 'Steer less. Trust more.', press: 'Drives like a sled on rails.',
            traitText: 'Perfect line through icy bends', trait: { surface: { ice: 1.05, snow: 1.02 }, clean: 1.03 },
            look: { pic: 'lv-andris' }
        },
        {
            id: 'lt-milda', name: 'Milda Balsyte', country: 'LT', nick: 'Rebound', skill: 0.63, aggression: 0.50, consistency: 0.75, color: 3,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'spikes'],
            quote: 'Up is easy. I practise the landing.', press: 'Hangs in the air longer than the crowd can breathe.',
            traitText: 'Long jumps, perfect landings', trait: { surface: { dirt: 1.02, gravel: 1.02 }, clean: 1.03 },
            look: { pic: 'lt-milda' }
        },
        {
            id: 'ua-taras', name: 'Taras Honchar', country: 'UA', nick: 'Heavy Lift', skill: 0.74, aggression: 0.65, consistency: 0.65, color: 1,
            likes: ['engine', 'gearbox', 'brakes', 'tyres'], arms: ['rocket', 'mine'],
            quote: 'Give me a long straight and a full tank.', press: 'Built an engine the size of a small aircraft.',
            traitText: 'Huge speed on the straights', trait: { surface: { asphalt: 1.03, dirt: 1.02 }, corner: 0.98 },
            look: { pic: 'ua-taras' }
        },
        {
            id: 'gr-danae', name: 'Danae Kastriti', country: 'GR', nick: 'Marble', skill: 0.72, aggression: 0.45, consistency: 0.75, color: 4,
            likes: ['tyres', 'gearbox', 'engine', 'brakes'], arms: ['spikes', 'mine'],
            quote: 'The rocks were here first. We are friends.', press: 'Sharp stones, high heat, no complaints.',
            traitText: 'Rough rock is no obstacle', trait: { surface: { rock: 1.04 }, weather: { dust: 1.02 } },
            look: { pic: 'gr-danae' }
        },
        {
            id: 'pt-duarte', name: 'Duarte Nogueira', country: 'PT', nick: 'Big Wave', skill: 0.67, aggression: 0.60, consistency: 0.60, color: 3,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: ['oil', 'spikes'],
            quote: 'Wait for the slide. Then ride it.', press: 'Surfs at dawn, drives sideways by noon.',
            traitText: 'Rides out every big slide', trait: { surface: { gravel: 1.03, sand: 1.02 }, corner: 1.01 },
            look: { pic: 'pt-duarte' }
        },
        {
            id: 'us-wade', name: 'Wade Holloway', country: 'US', nick: 'Dirt Oval', skill: 0.66, aggression: 0.70, consistency: 0.60, color: 1,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'oil'],
            quote: 'Left foot, right foot, both on the gas.', press: 'Drove across a continent to be here. Twice.',
            traitText: 'Full throttle, sideways on dirt', trait: { surface: { dirt: 1.05 } },
            look: { pic: 'us-wade' }
        },
        {
            id: 'ca-harper', name: 'Harper Lachance', country: 'CA', nick: 'Whiteout', skill: 0.79, aggression: 0.45, consistency: 0.80, color: 0,
            likes: ['tyres', 'gearbox', 'brakes', 'engine'], arms: ['oil', 'homing'],
            quote: 'Sorry. That was my corner.', press: 'Very polite. Right up to the green light.',
            traitText: 'Happiest in deep snow', trait: { surface: { snow: 1.05 }, weather: { snow: 1.03 } },
            look: { pic: 'ca-harper' }
        },
        {
            id: 'mx-mateo', name: 'Mateo Zaragoza', country: 'MX', nick: 'Long Road', skill: 0.78, aggression: 0.50, consistency: 0.80, color: 5,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'mine'],
            quote: 'I am only warming up. So is the desert.', press: 'Paints every helmet by hand. Wins in all of them.',
            traitText: 'Stronger the longer it gets', trait: { surface: { sand: 1.02, dirt: 1.02 }, late: 1.03 },
            look: { pic: 'mx-mateo' }
        },
        {
            id: 'jm-shanelle', name: 'Shanelle Barrett', country: 'JM', nick: 'Last Verse', skill: 0.64, aggression: 0.50, consistency: 0.70, color: 3,
            likes: ['gearbox', 'engine', 'tyres', 'brakes'], arms: ['spikes', 'oil'],
            quote: 'Feel the beat, then drop the clutch.', press: 'The bass starts on lap one. The attack on the last.',
            traitText: 'Finds the rhythm in the last laps', trait: { late: 1.05 },
            look: { pic: 'jm-shanelle' }
        },
        {
            id: 'cu-yoel', name: 'Yoel Caballero', country: 'CU', nick: 'Evergreen', skill: 0.56, aggression: 0.45, consistency: 0.85, color: 2,
            likes: ['gearbox', 'engine', 'brakes', 'tyres'], arms: ['oil', 'spikes'],
            quote: 'This engine is older than you. And faster.', press: 'Can hear a loose valve from across the street.',
            traitText: 'Keeps a battered car fast', trait: { surface: { asphalt: 1.02 }, late: 1.02, clean: 1.03 },
            look: { pic: 'cu-yoel' }
        },
        {
            id: 'br-jaciara', name: 'Jaciara Moraes', country: 'BR', nick: 'Cloudburst', skill: 0.80, aggression: 0.60, consistency: 0.65, color: 2,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: ['rocket', 'spikes'],
            quote: 'Everybody slows down in rain. How kind.', press: 'Dark clouds. The crowd starts singing for Moraes.',
            traitText: 'Brilliant in the rain', trait: { surface: { mud: 1.03 }, weather: { rain: 1.05 } },
            look: { pic: 'br-jaciara' }
        },
        {
            id: 'ar-lautaro', name: 'Lautaro Ferreyra', country: 'AR', nick: 'Tango', skill: 0.69, aggression: 0.65, consistency: 0.65, color: 1,
            likes: ['tyres', 'gearbox', 'engine', 'brakes'], arms: ['spikes', 'oil'],
            quote: 'Gravel leads. I follow, very close.', press: 'Two steps left, one right, first place.',
            traitText: 'Dances the car over gravel', trait: { surface: { gravel: 1.04 }, corner: 1.01 },
            look: { pic: 'ar-lautaro' }
        },
        {
            id: 'cl-rayen', name: 'Rayen Fuentes', country: 'CL', nick: 'Salt Flat', skill: 0.86, aggression: 0.40, consistency: 0.85, color: 5,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['homing', 'mine'],
            quote: 'No shade, no rain, no excuses.', press: 'Trains where it has not rained for years.',
            traitText: 'Reads the desert like a map', trait: { surface: { sand: 1.03, rock: 1.02 }, weather: { dust: 1.03 } },
            look: { pic: 'cl-rayen' }
        },
        {
            id: 'pe-amaru', name: 'Amaru Quispe', country: 'PE', nick: 'Keystone', skill: 0.75, aggression: 0.35, consistency: 0.85, color: 6,
            likes: ['tyres', 'brakes', 'gearbox', 'engine'], arms: ['mine', 'spikes'],
            quote: 'Thin air. Fewer people to pass.', press: 'Every move fits, like a wall without mortar.',
            traitText: 'Sure-footed high on stone', trait: { surface: { rock: 1.03 }, climb: 1.03 },
            look: { pic: 'pe-amaru' }
        },
        {
            id: 'co-valeria', name: 'Valeria Restrepo', country: 'CO', nick: 'Uphill', skill: 0.83, aggression: 0.55, consistency: 0.75, color: 2,
            likes: ['gearbox', 'engine', 'tyres', 'brakes'], arms: ['rocket', 'spikes'],
            quote: 'It gets steep here. Goodbye.', press: 'Black coffee, long climb, no mercy.',
            traitText: 'Attacks on every climb', trait: { corner: 1.02, late: 1.01, climb: 1.05 },
            look: { pic: 'co-valeria' }
        },
        {
            id: 'au-angus', name: 'Angus Barlow', country: 'AU', nick: 'Red Dust', skill: 0.79, aggression: 0.70, consistency: 0.70, color: 5,
            likes: ['engine', 'gearbox', 'brakes', 'tyres'], arms: ['rocket', 'spikes'],
            quote: 'Next corner is in 400 miles. Wake me.', press: 'Calls a day\'s drive "just down the road".',
            traitText: 'Sees a way through any dust', trait: { surface: { sand: 1.02, dirt: 1.03 }, weather: { dust: 1.04 } },
            look: { pic: 'au-angus' }
        },
        {
            id: 'nz-aroha', name: 'Aroha Tipene', country: 'NZ', nick: 'Long Cloud', skill: 0.65, aggression: 0.50, consistency: 0.75, color: 7,
            likes: ['tyres', 'gearbox', 'engine', 'brakes'], arms: ['oil', 'homing'],
            quote: 'Lean on the camber. It holds you.', press: 'Never lifts where the road bends and falls away.',
            traitText: 'Full trust on flowing gravel', trait: { surface: { gravel: 1.03 }, corner: 1.02 },
            look: { pic: 'nz-aroha' }
        },
        {
            id: 'za-lwazi', name: 'Lwazi Dlamini', country: 'ZA', nick: 'Off The Map', skill: 0.60, aggression: 0.75, consistency: 0.55, color: 3,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: ['spikes', 'rocket'],
            quote: 'There is always another way past.', press: 'Finds a road where the map shows grass.',
            traitText: 'Quick off the racing line', trait: { surface: { dirt: 1.04, gravel: 1.03 }, clean: 0.96 },
            look: { pic: 'za-lwazi' }
        },
        {
            id: 'ke-akinyi', name: 'Akinyi Otieno', country: 'KE', nick: 'Long Haul', skill: 0.88, aggression: 0.40, consistency: 0.95, color: 0,
            likes: ['tyres', 'gearbox', 'engine', 'brakes'], arms: ['mine', 'oil'],
            quote: 'Start as fast as you like. I will wait.', press: 'Others get tired. Otieno gets started.',
            traitText: 'Endless stamina on rough tracks', trait: { surface: { rock: 1.03, dirt: 1.02 }, late: 1.04 },
            look: { pic: 'ke-akinyi' }
        },
        {
            id: 'eg-tarek', name: 'Tarek Elmasry', country: 'EG', nick: 'Right Angle', skill: 0.85, aggression: 0.30, consistency: 0.95, color: 2,
            likes: ['brakes', 'tyres', 'gearbox', 'engine'], arms: ['mine', 'homing'],
            quote: 'Good lines last for thousands of years.', press: 'Measures the corner once. Never touches the wall.',
            traitText: 'Draws the perfect line', trait: { surface: { sand: 1.02 }, corner: 1.02, clean: 1.05 },
            look: { pic: 'eg-tarek' }
        },
        {
            id: 'et-selam', name: 'Selam Worku', country: 'ET', nick: 'High Ground', skill: 0.77, aggression: 0.30, consistency: 0.90, color: 3,
            likes: ['gearbox', 'tyres', 'engine', 'brakes'], arms: ['oil', 'spikes'],
            quote: 'The last lap is the one I came for.', press: 'Grew up at 2400 metres. Breathes easy anywhere.',
            traitText: 'A little faster every lap', trait: { late: 1.04, climb: 1.03 },
            look: { pic: 'et-selam' }
        },
        {
            id: 'jp-akane', name: 'Akane Kuroda', country: 'JP', nick: 'One Cut', skill: 0.86, aggression: 0.45, consistency: 0.92, color: 4,
            likes: ['tyres', 'brakes', 'gearbox', 'engine'], arms: ['homing', 'spikes'],
            quote: 'One pull. One turn. Done.', press: 'Practised one corner for a year. It shows.',
            traitText: 'Handbrake turns to the millimetre', trait: { corner: 1.04, clean: 1.04 },
            look: { pic: 'jp-akane' }
        },
        {
            id: 'kr-dohyun', name: 'Dohyun Seo', country: 'KR', nick: 'Zero Ping', skill: 0.74, aggression: 0.55, consistency: 0.85, color: 1,
            likes: ['gearbox', 'engine', 'brakes', 'tyres'], arms: ['homing', 'rocket'],
            quote: 'The light is green. You are late.', press: 'Moves before the rest have blinked.',
            traitText: 'Fastest reactions on the grid', trait: { surface: { asphalt: 1.03 }, late: 0.98 },
            look: { pic: 'kr-dohyun' }
        },
        {
            id: 'in-kavya', name: 'Kavya Rathore', country: 'IN', nick: 'Prime Number', skill: 0.75, aggression: 0.30, consistency: 0.92, color: 5,
            likes: ['brakes', 'gearbox', 'tyres', 'engine'], arms: ['homing', 'mine'],
            quote: 'I did the maths. You will not like it.', press: 'Plans a pass like a flight to the moon.',
            traitText: 'Calculates every gap', trait: { corner: 1.02, clean: 1.07, late: 1.01 },
            look: { pic: 'in-kavya' }
        },
        {
            id: 'np-pasang', name: 'Pasang Gurung', country: 'NP', nick: 'Top Camp', skill: 0.87, aggression: 0.40, consistency: 0.85, color: 0,
            likes: ['gearbox', 'tyres', 'engine', 'brakes'], arms: ['spikes', 'mine'],
            quote: 'This is not a hill. This is a doorstep.', press: 'Looks at the mountain. The mountain nods.',
            traitText: 'Climbs like nobody else', trait: { surface: { rock: 1.02 }, climb: 1.06 },
            look: { pic: 'np-pasang' }
        },
        {
            id: 'mn-sarnai', name: 'Sarnai Ganbold', country: 'MN', nick: 'Open Steppe', skill: 0.82, aggression: 0.60, consistency: 0.70, color: 1,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'homing'],
            quote: 'No fences. That is how I drive.', press: 'Rode before walking. Raced soon after.',
            traitText: 'Free and fast on open ground', trait: { surface: { sand: 1.03, gravel: 1.04 }, late: 1.01 },
            look: { pic: 'mn-sarnai' }
        },
        {
            id: 'kz-arman', name: 'Arman Seitkali', country: 'KZ', nick: 'Lift-Off', skill: 0.58, aggression: 0.60, consistency: 0.65, color: 1,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'homing'],
            quote: 'Three, two, one. See you.', press: 'First into turn one. The dust arrives later.',
            traitText: 'Rocket starts', trait: { surface: { dirt: 1.02 }, late: 0.96 },
            look: { pic: 'kz-arman' }
        },
        {
            id: 'tr-elif', name: 'Elif Karaca', country: 'TR', nick: 'Two Shores', skill: 0.73, aggression: 0.90, consistency: 0.70, color: 0,
            likes: ['engine', 'tyres', 'gearbox', 'brakes'], arms: ['spikes', 'mine'],
            quote: 'Side by side? Good. Hold on tight.', press: 'Grips the wheel like a champion wrestler.',
            traitText: 'Strongest wheel to wheel', trait: { surface: { gravel: 1.02, asphalt: 1.02 } },
            look: { pic: 'tr-elif' }
        },
        {
            id: 'ge-levan', name: 'Levan Kobalia', country: 'GE', nick: 'High Tower', skill: 0.78, aggression: 0.75, consistency: 0.55, color: 4,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['rocket', 'spikes'],
            quote: 'Do not look down. Look at my bumper.', press: 'Sings on the way up. Loudest at the edge.',
            traitText: 'Brave where the cliffs begin', trait: { corner: 1.02, climb: 1.04, clean: 0.96 },
            look: { pic: 'ge-levan' }
        },
        {
            id: 'lb-yasmine', name: 'Yasmine Khoury', country: 'LB', nick: 'Snow To Sea', skill: 0.79, aggression: 0.50, consistency: 0.80, color: 3,
            likes: ['tyres', 'gearbox', 'brakes', 'engine'], arms: ['homing', 'oil'],
            quote: 'Snow at ten, beach at eleven. Keep up.', press: 'Changes surface like others change gear.',
            traitText: 'Adapts to any surface', trait: { surface: { asphalt: 1.02, gravel: 1.02, snow: 1.02, sand: 1.02 } },
            look: { pic: 'lb-yasmine' }
        },
        {
            id: 'sa-faris', name: 'Faris Alharbi', country: 'SA', nick: 'Dune Falcon', skill: 0.90, aggression: 0.60, consistency: 0.85, color: 3,
            likes: ['engine', 'gearbox', 'tyres', 'brakes'], arms: ['homing', 'rocket'],
            quote: 'Sand is soft. I am not.', press: 'Sees the firm sand from far above, like a falcon.',
            traitText: 'Floats over soft sand', trait: { surface: { sand: 1.05 }, weather: { dust: 1.02 } },
            look: { pic: 'sa-faris' }
        },
        {
            id: 'id-ayu', name: 'Ayu Wulandari', country: 'ID', nick: 'Cool Magma', skill: 0.76, aggression: 0.35, consistency: 0.90, color: 7,
            likes: ['gearbox', 'tyres', 'engine', 'brakes'], arms: ['rocket', 'mine'],
            quote: 'I live by a volcano. This is quiet.', press: 'Rockets left and right. Pulse: normal.',
            traitText: 'Ice cool under fire', trait: { weather: { rain: 1.03 }, clean: 1.06 },
            look: { pic: 'id-ayu' }
        },
        {
            id: 'ph-dante', name: 'Dante Manalo', country: 'PH', nick: 'Chrome King', skill: 0.52, aggression: 0.65, consistency: 0.60, color: 6,
            likes: ['engine', 'tyres', 'gearbox', 'brakes'], arms: ['spikes', 'oil'],
            quote: 'If it moves, it should shine.', press: 'The brightest car on the grid, and the hardest to stop.',
            traitText: 'Bounces back after every hit', trait: { weather: { rain: 1.02 }, late: 1.02 },
            look: { pic: 'ph-dante' }
        },
        {
            id: 'th-malee', name: 'Malee Srisawat', country: 'TH', nick: 'Eight Limbs', skill: 0.71, aggression: 0.85, consistency: 0.80, color: 6,
            likes: ['brakes', 'tyres', 'gearbox', 'engine'], arms: ['mine', 'spikes'],
            quote: 'You may knock. The door stays shut.', press: 'Bows to the rivals. Then shuts every door.',
            traitText: 'Defends a place like a fighter', trait: { surface: { asphalt: 1.02 }, clean: 1.03 },
            look: { pic: 'th-malee' }
        },
        {
            id: 'vn-quang', name: 'Quang Vu', country: 'VN', nick: 'Needle Eye', skill: 0.70, aggression: 0.65, consistency: 0.75, color: 0,
            likes: ['gearbox', 'tyres', 'brakes', 'engine'], arms: ['rocket', 'oil'],
            quote: 'That gap was wide. For me.', press: 'Threads the pack like limestone and mist.',
            traitText: 'Slips through the smallest gap', trait: { surface: { dirt: 1.02 }, corner: 1.03 },
            look: { pic: 'vn-quang' }
        },
        {
            id: 'sn-awa', name: 'Awa Sarr', country: 'SN', nick: 'Pink Lake', skill: 0.74, aggression: 0.50, consistency: 0.75, color: 6,
            likes: ['engine', 'tyres', 'gearbox', 'brakes'], arms: ['rocket', 'homing'],
            quote: 'All the great roads end at my beach.', press: 'Trains on the beach, with the tide as a clock.',
            traitText: 'Flies over wet sand', trait: { surface: { sand: 1.04 }, weather: { rain: 1.03 }, late: 1.01 },
            look: { pic: 'sn-awa' }
        },
        {
            id: 'gh-kwabena', name: 'Kwabena Osei', country: 'GH', nick: 'Gold Thread', skill: 0.64, aggression: 0.55, consistency: 0.70, color: 2,
            likes: ['gearbox', 'tyres', 'engine', 'brakes'], arms: ['spikes', 'oil'],
            quote: 'Left, right, left. It makes a pattern.', press: 'Every lap a new thread. The pattern is speed.',
            traitText: 'Weaves through the pack', trait: { surface: { dirt: 1.03 }, corner: 1.02 },
            look: { pic: 'gh-kwabena' }
        }
    ];

    const DRIVER_BY_ID = {};
    RTG.DRIVERS.forEach(function (driver) {
        const trait = driver.trait;
        driver.trait = {
            surface: trait.surface || {}, weather: trait.weather || {},
            corner: trait.corner || 1, late: trait.late || 1, clean: trait.clean || 1, climb: trait.climb || 1
        };
        DRIVER_BY_ID[driver.id] = driver;
    });

    // Seven rivals per class. The cast stays the same through a cup so that its standings make sense. Most faces are
    // new in every class. Viktor is the arch-rival who keeps coming back, and Ingrid guards the mountains and the snow.
    const CASTS = [
        ['lv-andris', 'gunnel', 'colin', 'pekka', 'bosse', 'sixten', 'moa'],
        ['viktor', 'is-hekla', 'ie-cormac', 'ee-liis', 'gunnel', 'pekka', 'bosse'],
        ['us-wade', 'jm-shanelle', 'dolores', 'za-lwazi', 'kz-arman', 'ph-dante', 'bosse'],
        ['viktor', 'kr-dohyun', 'hu-emese', 'nl-femke', 'otto', 'be-joris', 'baptiste'],
        ['nkechi', 'gr-danae', 'vn-quang', 'otto', 'pl-kalina', 'gh-kwabena', 'cu-yoel'],
        ['jp-akane', 'viktor', 'br-jaciara', 'nkechi', 'ua-taras', 'tr-elif', 'th-malee'],
        ['iron', 'np-pasang', 'co-valeria', 'rocco', 'ro-horia', 'ge-levan', 'pe-amaru'],
        ['iron', 'aino', 'viktor', 'ca-harper', 'is-hekla', 'lv-andris', 'moa'],
        ['iron', 'aino', 'viktor', 'at-severin', 'ch-seraina', 'mei', 'pekka'],
        ['zahra', 'sa-faris', 'ke-akinyi', 'cl-rayen', 'viktor', 'mn-sarnai', 'au-angus']
    ];
    // When a cup is run again, one midfield seat goes to a guest, so that a retry is not quite the same race.
    const GUESTS = [
        ['lt-milda', 'nz-aroha'], ['ar-lautaro', 'nz-aroha'], ['ar-lautaro', 'et-selam'], ['in-kavya', 'pt-duarte', 'cz-radek'],
        ['mx-mateo', 'lt-milda', 'sn-awa'], ['id-ayu', 'lb-yasmine', 'pt-duarte'], ['et-selam', 'cz-radek', 'in-kavya'],
        ['lb-yasmine', 'nz-aroha'], ['id-ayu', 'cz-radek'], ['eg-tarek', 'mx-mateo', 'sn-awa']
    ];
    // What the tracks of each class are made of, as shares. Drivers who are at home there do a little better.
    const GROUND = [
        { gravel: 0.8, dirt: 0.2 }, { dirt: 0.45, gravel: 0.35, mud: 0.2 }, { dirt: 0.8, gravel: 0.2 }, { asphalt: 0.45, gravel: 0.55 },
        { asphalt: 1 }, { asphalt: 0.5, gravel: 0.4, dirt: 0.1 }, { asphalt: 1 }, { snow: 0.55, gravel: 0.35, ice: 0.1 },
        { snow: 0.5, asphalt: 0.35, ice: 0.15 }, { rock: 0.55, sand: 0.45 }
    ];

    // ------------------------------------------------------------------ OPPONENTS
    // Repeatable noise in 0..1, so a restarted race always meets the same field.
    function noise(a, b) {
        let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    // How well a class suits a driver: 1 is neutral. The mountains reward climbers.
    function homeGround(driver, classId) {
        const ground = GROUND[classId];
        let fit = 0;
        Object.keys(ground).forEach(function (name) { fit += ground[name] * (driver.trait.surface[name] || 1); });
        return fit * (classId === 6 ? driver.trait.climb : 1);
    }

    // The seven rivals of a career cup, or seven drawn from the whole world when a number is given for that.
    function pickCast(classId, attempt, worldSeed) {
        if (worldSeed !== undefined && worldSeed !== null) {
            const seed = Math.floor(Number(worldSeed)) || 0;
            return RTG.DRIVERS.map(function (driver, index) {
                // Mostly luck, with a better chance on home ground.
                return { driver: driver, draw: noise(seed, index + 1000) + (homeGround(driver, classId) - 1) * 6 };
            }).sort(function (a, b) { return b.draw - a.draw; }).slice(0, 7).map(function (row) { return row.driver; });
        }
        const cast = CASTS[classId].map(function (id) { return DRIVER_BY_ID[id]; });
        if (attempt >= 2) {
            const guests = GUESTS[classId];
            const seat = cast.slice().sort(function (a, b) { return b.skill - a.skill; })[4];
            cast[cast.indexOf(seat)] = DRIVER_BY_ID[guests[(attempt - 2) % guests.length]];
        }
        return cast;
    }

    // Spreads levels evenly over the four pace upgrades, favourites first.
    function rivalUpgrades(driver, classId, slot, paceLevels) {
        const upgrades = { engine: 0, gearbox: 0, tyres: 0, brakes: 0, armor: 0, nitro: 0 };
        for (let i = 0; i < Math.min(12, paceLevels); i++) upgrades[driver.likes[i % 4]]++;
        if (paceLevels > 0) {
            upgrades.nitro = slot < 3 ? TUNING.aceNitro[classId] : 0;
            upgrades.armor = Math.min(3, Math.round(driver.aggression * classId / 4));
        }
        return upgrades;
    }

    // Hot heads bring more. Each driver keeps to a personal choice, so rivals can be learned.
    function rivalWeapons(driver, classId, shots) {
        const weapons = {};
        const choice = driver.arms.filter(function (id) { return RTG.weaponsFor(classId).indexOf(id) >= 0; });
        for (let i = 0; choice.length && i < shots; i++) {
            const id = choice[i % choice.length];
            const max = RTG.WEAPONS.find(function (weapon) { return weapon.id === id; }).max;
            weapons[id] = Math.min(max, (weapons[id] || 0) + 1);
        }
        return weapons;
    }

    // Favourite colour if free, otherwise the next free one. Fixed per class, so a rival keeps it all cup long.
    function castColors(cast, taken) {
        const used = {};
        taken.forEach(function (id) { used[id] = true; });
        const result = {};
        cast.forEach(function (driver) {
            if (!used[driver.color]) {
                used[driver.color] = true;
                result[driver.id] = driver.color;
            }
        });
        cast.forEach(function (driver) {
            if (result[driver.id] !== undefined) return;
            const free = RTG.COLORS.find(function (color) { return !used[color.id]; });
            used[free.id] = true;
            result[driver.id] = free.id;
        });
        return result;
    }

    // One hidden number per career, 0 (none) to TUNING.ease.max: how much the rivals ease off. Call it after every race.
    RTG.cleanEase = function (ease) { return Math.max(0, Math.min(TUNING.ease.max, Number(ease) || 0)); };
    RTG.nextEase = function (ease, place) {
        return RTG.cleanEase(RTG.cleanEase(ease) + (TUNING.ease.step[Math.floor(Number(place)) - 1] || 0));
    };

    // A hidden list per career: the pace the player has shown in each class with a floor (share of an expert's, 0 = not yet).
    // Call RTG.learnPace after every career race with the lap times of the player's car.
    RTG.cleanPaces = function (paces) {
        return TUNING.match.map(function (_, i) {
            const value = Array.isArray(paces) ? Number(paces[i]) : 0;
            return value > 0 ? Math.max(0.3, Math.min(1.2, value)) : 0;
        });
    };
    RTG.learnPace = function (paces, raceIndex, laps) {
        const list = RTG.cleanPaces(paces), classId = Math.floor(raceIndex / 3), par = TUNING.learn.par[raceIndex];
        // The first lap has the standing start in it.
        const clean = (Array.isArray(laps) ? laps : []).slice(1).filter(function (t) { return t > 1; }).sort(function (a, b) { return a - b; });
        if (!par || !(classId < list.length) || !clean.length) return list;
        const shown = par / clean[Math.floor(clean.length / 2)], known = list[classId];
        list[classId] = known ? known + (shown - known) * TUNING.learn.trust : shown;
        return RTG.cleanPaces(list);
    };
    // What to expect in a class: what was shown there, or in the class before.
    function expectedPace(paces, classId) {
        const list = RTG.cleanPaces(paces);
        for (let c = classId; c >= 0 && classId < list.length; c--) if (list[c]) return list[c] - (classId - c) * TUNING.learn.fade;
        return 0;
    }

    // humanColors is optional; players normally drive colour 0 and 1.
    // attempt (1 = first) is how many times this cup has been started; from the 2nd on, a guest joins.
    // worldSeed (VS and tournament only): draws the field from all drivers. The same number gives the same field, so keep
    // it through a tournament.
    // options: { difficulty: 0 easy | 1 normal | 2 hard, ease: see RTG.nextEase, paces: see RTG.learnPace }. They change how the rivals drive and what
    // sits on their cars, never who they are.
    RTG.opponents = function (raceIndex, humanCount, humanColors, attempt, worldSeed, options) {
        const classId = Math.floor(raceIndex / 3);
        const humans = humanCount === 2 ? 2 : 1;
        const tries = Math.max(1, Math.floor(Number(attempt)) || 1);
        const cast = pickCast(classId, tries, worldSeed);
        // A second player replaces a midfield rival: the aces stay to beat, the slowest stays to pass.
        const byStanding = cast.slice().sort(function (a, b) { return b.skill - a.skill; });
        const dropped = humans === 2 ? byStanding[4] : null;
        const field = byStanding.filter(function (driver) { return driver !== dropped; });
        const colors = castColors(field, (humanColors || [0, 1]).slice(0, humans));

        const form = {};
        field.forEach(function (driver) {
            const swing = noise(raceIndex, RTG.DRIVERS.indexOf(driver)) * 2 - 1;
            form[driver.id] = driver.skill + swing * TUNING.form + (homeGround(driver, classId) - 1) * TUNING.homeForm;
        });
        field.sort(function (a, b) { return form[b.id] - form[a.id]; });

        const ace = TUNING.aceSkill[classId];
        const tail = TUNING.tailSkill[classId];
        // A career asks with paces. Nobody on that grid has parts while the player cannot buy any.
        const career = !!(options && options.paces), stock = career && classId < (RTG.PARTS_FROM || 0);
        const aceLevels = TUNING.aceLevels[classId][raceIndex % 3];
        const level = TUNING.difficulty[options && options.difficulty] || TUNING.difficulty[1];
        const mercy = RTG.cleanEase(options && options.ease) * level.ease, ease = TUNING.ease;
        const shown = level.hard ? 0 : expectedPace(options && options.paces, classId);
        const mix = function (from, to, share) { return from + (to - from) * share; };
        const round3 = function (value) { return Math.round(value * 1000) / 1000; };
        return field.map(function (driver, index) {
            const slot = humans === 2 && index >= 4 ? index + 1 : index;
            const share = TUNING.slotSpread[slot];
            const levels = stock ? 0 : Math.max(0, Math.round((aceLevels + (!level.hard && TUNING.aceLift[classId] ? TUNING.aceLift[classId][raceIndex % 3] : 0)) * TUNING.slotLevels[slot] - ease.levels * mercy));
            const shots = Math.max(0, Math.round(driver.aggression * TUNING.rivalShots[classId] - ease.shots * mercy));
            const match = level.hard ? 0 : TUNING.match[classId] ? TUNING.match[classId][slot] + level.match - ease.match * mercy : 0;
            const pace = level.hard ? (stock ? TUNING.hardStock[classId] : 1) : mix(TUNING.acePace[classId], TUNING.tailPace[classId], TUNING.paceSpread[slot]) + TUNING.cupPace[raceIndex % 3] + level.pace;
            const clumsy = level.hard ? 0 : TUNING.clumsy[classId] * mix(0.25, 1, share) * level.clumsy;
            const band = level.hard ? 0 : TUNING.band[classId] * level.band;
            return {
                driverId: driver.id,
                name: driver.name,
                country: driver.country,
                trait: driver.trait,
                skill: round3(mix(ace, tail, share)),
                pace: round3(Math.max(0.5, Math.min(1, pace) - ease.pace * mercy)),
                clumsy: round3(clumsy),
                band: round3(Math.min(0.4, band + ease.band * mercy)),
                match: round3(match),
                expect: round3(TUNING.learn.tempo * Math.pow(shown || TUNING.learn.first, 1.1)),
                floor: TUNING.floor[slot],
                limit: match ? TUNING.limit[slot] : 0,
                hold: match && slot < 3 ? TUNING.hold : 0,
                aggression: driver.aggression,
                consistency: driver.consistency,
                upgrades: rivalUpgrades(driver, classId, slot, levels),
                weapons: rivalWeapons(driver, classId, shots),
                colorId: colors[driver.id]
            };
        });
    };
})(typeof window !== 'undefined' ? window : globalThis);
