/*
 * RUST TO GLORY - game data: cars, upgrades, money, weapons, rivals, surfaces, colours.
 * Everything worth rebalancing is in TUNING below; the rest of the file is content and small helpers.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    RTG.TILE = 96;
    // ------------------------------------------------------------------ THE LADDER
    // Class ids and race numbers are saved, so they never move. A career climbs this list; what a championship is called on
    // the screen (1 = karts, 2 = folkrace ...) is its place in it. Ids 8 and 10 are not on the list any more: nothing offers them,
    // and old careers in them are moved on when they are loaded (see `rehome` in game.js).
    // Nobody outside this block may count with three races or ten classes.
    RTG.JUNIOR_KART = 10;
    RTG.SENIOR_KART = 11;
    RTG.LADDER = [RTG.SENIOR_KART, 0, 1, 2, 3, 4, 5, 6, 7, 9];
    // Races per championship; every class that is not named has three. tracks.js needs one layout for each race.
    const CUP_RACES = { 10: 5, 11: 2 };
    RTG.isKart = function (classId) { return classId === RTG.JUNIOR_KART || classId === RTG.SENIOR_KART; };
    RTG.raceCount = function (classId) { return CUP_RACES[classId] || 3; };
    RTG.firstRace = function (classId) { let sum = 0; for (let id = 0; id < classId; id++) sum += RTG.raceCount(id); return sum; };
    RTG.classOf = function (raceIndex) { let id = 0; while (id < RTG.SENIOR_KART && raceIndex >= RTG.firstRace(id + 1)) id++; return id; };
    RTG.raceInCup = function (raceIndex) { return raceIndex - RTG.firstRace(RTG.classOf(raceIndex)); };
    RTG.rankOf = function (classId) { return RTG.LADDER.indexOf(classId) + 1; };
    RTG.classAbove = function (classId) { const id = RTG.LADDER[RTG.LADDER.indexOf(classId) + 1]; return id === undefined ? null : id; };
    RTG.classBelow = function (classId) { const at = RTG.LADDER.indexOf(classId); return at > 0 ? RTG.LADDER[at - 1] : null; };
    RTG.POINTS = [10, 8, 6, 5, 4, 3, 2, 1, 0, 0, 0]; // the last three places only exist in the top class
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
        prizeShare: [1, 0.84, 0.71, 0.60, 0.50, 0.44, 0.39, 0.35, 0.35, 0.35, 0.35],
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
        aceSkill: [0.90, 0.90, 0.92, 0.73, 0.65, 0.66, 0.57, 0.79, 0.80, 0.70],
        tailSkill: [0.60, 0.60, 0.60, 0.37, 0.39, 0.41, 0.38, 0.45, 0.46, 0.46],
        slotSpread: [0, 0.10, 0.22, 0.45, 0.62, 0.80, 1],

        // Off the gas a person's car brakes by itself: this share of the full brake, for brake level 0 to 3.
        // Nothing at level 0 in the first two classes and the karts, which have no brake.
        lift: [0.1, 0.25, 0.4, 0.55],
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
        acePace: [1, 1, 1, 0.97, 0.97, 0.97, 0.97, 0.97, 0.92, 0.97],
        tailPace: [0.95, 0.95, 0.90, 0.80, 0.80, 0.80, 0.80, 0.80, 0.61, 0.80],
        // How pace lies between the two, strong to weak. The third one is already beatable, so a place on the podium is open.
        paceSpread: [0, 0.2, 0.55, 0.65, 0.75, 0.87, 1],
        cupPace: [0, 0, 0.01],      // added in race 2 and 3 of a cup, when the player's first upgrades are on
        clumsy: [0.12, 0.11, 0.10, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01],
        band: [0.24, 0.24, 0.27, 0.20, 0.14, 0.11, 0.08, 0.05, 0.03, 0.02],
        // In the first classes the field is made for the player: a rival's normal pace is `match` times the clean pace of the
        // best human (never above its own pace from the tables above), strong to weak. Accidents do not count, see MATCH in
        // ai.js. floor and limit: laps ahead of the player where a rival begins to give up tempo, and how much at most. The
        // front three hardly do, so whoever throws away ten seconds has lost the podium; the rest can be caught.
        match: [[1.02, 1, 0.975, 0.955, 0.94, 0.925, 0.895], [1.02, 1, 0.985, 0.97, 0.955, 0.94, 0.91], [1.03, 1.005, 0.985, 0.965, 0.945, 0.92, 0.88], [1.035, 1.01, 0.98, 0.955, 0.925, 0.885, 0.81], [1.04, 1.015, 0.985, 0.96, 0.93, 0.89, 0.82], [1.07, 1.045, 1.025, 1, 0.965, 0.915, 0.84], [1.085, 1.045, 1.015, 0.99, 0.95, 0.9, 0.83], [1.025, 0.985, 0.96, 0.94, 0.915, 0.875, 0.81], null, [1.01, 0.965, 0.935, 0.915, 0.89, 0.855, 0.79]],
        // The same for somebody slow or new, class 0 to 2: a wider field. keen: the shown pace where it is all this one, and all match.
        gentle: [[1.02, 0.99, 0.95, 0.93, 0.91, 0.89, 0.86], [1.02, 0.995, 0.96, 0.935, 0.91, 0.87, 0.80], [1.025, 0.994, 0.965, 0.94, 0.913, 0.873, 0.80]],
        keen: [0.7, 0.88],
        opener: -0.015,     // added to match in the very first car race
        floor: [0.05, 0.05, 0.05, 0.15, 0, -0.1, -0.2],
        limit: [0, 0, 0, 0.18, 0.18, 0.18, 0.18],
        // hold: what the front three come down to when a third of a lap further ahead, times the player's clean pace: enough for
        // their lead to stop growing before they lap anybody.
        hold: 0.85,
        // Levels on the rivals' cars there, for the ace in race 1, 2 and 3 (not on HARD).
        aceLift: [[3, 3, 3], [3, 3, 3], [1, 2, 2]],
        // Against somebody quick the rivals' own best is not enough to follow `match`. From a shown pace of `from` to `to` these are added
        // bit by bit, per class: skill and pace of the ace and the slowest, levels on the ace's car in race 1, 2 and 3, and what is added to `match`.
        // Not on HARD, which never looks at the player.
        quick: {
            3: { from: 0.9, to: 1, ace: 0.22, tail: 0.14, acePace: 0.03, tailPace: 0.1, levels: [1, 4, 4] },
            4: { from: 1, to: 1.06, ace: 0.25, tail: 0.14, acePace: 0.03, tailPace: 0.1, levels: [1, 4, 4] },
            5: { from: 1, to: 1.06, ace: 0.16, tail: 0.1, acePace: 0.02, tailPace: 0.05, levels: [1, 2, 3] },
            6: { from: 1, to: 1.06, ace: 0.2, tail: 0.1, acePace: 0.02, tailPace: 0.05, levels: [1, 3, 3] },
            9: { from: 0.82, to: 0.92, ace: 0.28, tail: 0.12, acePace: 0.03, tailPace: 0.08, levels: [7, 7, 5], match: 0.045 }
        },
        // The player's pace as a share of an expert's lap (par, s, stock car). first: what is expected of somebody new. trust:
        // weight of the newest race. fade: pace a player loses when the car gets faster. tempo: a rival's tempo for a share of 1 (power 1.1).
        learn: { par: [16.8, 19.6, 21.1, 13.1, 13.4, 15.6, 17.8, 21.5, 22.5, 16.6, 17.8, 19.1, 20.5, 18.8, 23.5, 25, 24.3, 23.6, 21.7, 20.7, 21.7, 21.9, 21.9, 21.1, 21, 21, 21, 23, 20.3, 19.6], first: 0.72, trust: 0.6, fade: 0.03, tempo: 1.08 },
        // EASY, NORMAL and HARD: added to pace, factor on clumsy and band, how much of the ease counts, added to match.
        // HARD promises no mercy, so nothing there may depend on how the player is doing.
        difficulty: [
            { pace: -0.06, clumsy: 1.3, band: 1.3, ease: 1.2, match: -0.04 }, { pace: 0, clumsy: 1, band: 1, ease: 1, match: 0 }, { hard: true, ease: 0, skill: 0.13, pace: 0, clumsy: 0.4, band: 1, match: 0.04 }
        ],
        // Bad results make the rivals ease off, good ones take it back slowly. See RTG.nextEase. Per unit of ease:
        // Go-karts: no money, no parts, no shots, and rivals who drive a clean, calm race. The numbers mean the same as in the
        // tables above; the lists hold one value per slot, strong to weak, or per race.
        karts: {
            10: { aceSkill: 0.62, tailSkill: 0.24, acePace: 1, tailPace: 0.86, clumsy: 0.05, band: 0.2, pace: 10,
                match: [1.0, 0.99, 0.985, 0.975, 0.945, 0.9, 0.8], race: [-0.005, 0, 0, 0.01, 0.01], first: 0.86, par: [36.1, 37.2, 39.2, 37.6, 40] },
            11: { aceSkill: 0.66, tailSkill: 0.26, acePace: 1, tailPace: 0.86, clumsy: 0.05, band: 0.18, pace: 11,
                match: [1.005, 1.0, 0.99, 0.975, 0.94, 0.89, 0.8], race: [0, -0.02], first: 0.815, par: [27.3, 30.3] } // full gas and drift are a good deal quicker than lifting
        },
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
            id: 1, name: 'Demolition Derby', short: 'DERBY', carName: 'Bare Knuckle', theme: 'farm', drive: 'rwd', len: 25, wid: 13, hit: [31.5, 15],
            blurb: 'No glass, two steel beams and a very bad temper.',
            base: { accel: 140, top: 190, grip: 545, brake: 230, turn: 3.6, mass: 1.1 }
        },
        {
            id: 2, name: 'Autocross', short: 'AUTOX', carName: 'Alley Rat', theme: 'field', drive: 'fwd', len: 22, wid: 13, hit: [25, 14.5],
            blurb: 'Small, loud, and the engine would not fit inside.',
            base: { accel: 158, top: 206, grip: 580, brake: 255, turn: 3.75, mass: 0.85 }
        },
        {
            id: 3, name: 'Rallycross', short: 'RALLY X', carName: 'Joker 16V', theme: 'club', drive: 'fwd', len: 24, wid: 13, hit: [25, 15],
            blurb: 'A big wing, wide hips and a debt to match.',
            base: { accel: 176, top: 222, grip: 590, brake: 275, turn: 3.8, mass: 0.95 }
        },
        {
            id: 4, name: 'Swedish Touring', short: 'TOURING', carName: 'Second Mortgage', theme: 'circuit', drive: 'rwd', len: 26, wid: 13, hit: [37, 17],
            blurb: 'One seat, no radio and a wing you could sleep under.',
            base: { accel: 236, top: 247, grip: 500, brake: 330, turn: 3.6, mass: 1.0 }
        },
        {
            id: 5, name: 'British Touring', short: 'BRITISH', carName: 'Elbow Room', theme: 'circuit', drive: 'rwd', len: 24, wid: 14, hit: [32, 18], soft: 0.72, // soft: share of the damage a hit does; built for banging doors
            blurb: 'Low, wide and winged. Nobody here is shy of a door.',
            base: { accel: 262, top: 280, grip: 590, brake: 385, turn: 3.7, mass: 1.0 }
        },
        {
            id: 6, name: 'Rally', short: 'RALLY', carName: 'Hedge Cutter', theme: 'forest', drive: 'awd', len: 25, wid: 14, hit: [32, 16], soft: 0.75,
            blurb: 'Four lamps, four driven wheels and no idea what is behind the hill.',
            base: { accel: 285, top: 283, grip: 820, brake: 420, turn: 4.1, mass: 1.0 }
        },
        {
            id: 7, name: 'Formula B', short: 'FORMULA B', carName: 'Paper Plane', theme: 'circuit', drive: 'rwd', len: 27, wid: 14, hit: [36, 16], soft: 0.6,
            blurb: 'Two wings, four wheels and nothing to hide behind.',
            base: { accel: 375, top: 360, grip: 1080, brake: 640, turn: 3.9, mass: 0.9 }
        },
        {
            id: 8, name: 'Alpine Rally Tour', short: 'ALPINE', carName: 'Night Shift', theme: 'alpine', drive: 'awd', len: 24, wid: 14, hit: [29, 14],
            blurb: 'Six lamps, no sleep and a mountain with no fence.',
            base: { accel: 270, top: 310, grip: 900, brake: 415, turn: 4.2, mass: 1.0 }
        },
        {
            id: 9, name: 'Formula A', short: 'FORMULA A', carName: 'Black Diamond', theme: 'circuit', drive: 'rwd', len: 30, wid: 14, hit: [38, 16], soft: 0.38,
            blurb: 'The fastest car in the world. Somebody gave you the keys.',
            base: { accel: 485, top: 440, grip: 1400, brake: 820, turn: 4.0, mass: 0.9 }
        },
        {
            id: 10, name: 'Junior Karts', short: 'JUNIOR KART', carName: 'Pipe Dream', theme: 'farm', drive: 'rwd', len: 18, wid: 12, hit: [24, 16],
            blurb: 'A pipe frame, four slicks and a seat beside the engine.',
            base: { accel: 78, top: 111, grip: 330, brake: 150, turn: 2.6, mass: 0.8 }
        },
        {
            id: 11, name: 'Senior Karts', short: 'SENIOR KART', carName: 'Loud Pipe', theme: 'farm', drive: 'rwd', len: 20, wid: 14, hit: [27, 18.5],
            blurb: 'Wider, heavier and a lot louder.',
            base: { accel: 88, top: 140, grip: 330, brake: 170, turn: 2.45, mass: 1.15 }
        }
    ];

    // Round sums look like prize money; 1 237 looks like a bug.
    function roundMoney(value) {
        const step = value < 1000 ? 10 : value < 10000 ? 50 : 500;
        return Math.round(value / step) * step;
    }

    function unit(classId) {
        return TUNING.unit * Math.pow(TUNING.unitGrowth, RTG.isKart(classId) ? 0 : classId > 8 ? classId - 1 : classId); // class 8 is not on the ladder, so its step in the prices is left out
    }

    function earlyPay(classId) { return TUNING.earlyPay[classId] || 1; }

    RTG.CLASSES.forEach(function (cls) {
        const win = RTG.isKart(cls.id) ? 0 : TUNING.winUnits[cls.id] * unit(cls.id); // nobody is paid for driving karts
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
        { id: 'brakes', name: 'Brakes', levels: 3, blurb: 'Slows faster when you brake or let go of the gas.' },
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
        { id: 'mine', name: 'Mine', slot: 'rear', unlockClass: 4, max: 2, blurb: 'Waits on the road for up to 30 seconds.' },
        { id: 'homing', name: 'Homing Missile', slot: 'front', unlockClass: 5, max: 2, blurb: 'Finds its own way. Hates corners.' }
    ];

    // Formula is won by driving alone: from this class on nobody has weapons.
    RTG.FORMULA_FROM = 7;
    RTG.weaponsFor = function (classId) {
        return RTG.WEAPONS.filter(function (weapon) { return !RTG.isKart(classId) && classId < RTG.FORMULA_FROM && classId >= weapon.unlockClass; })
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
            lift: level(upgrades, 'brakes') || (classId > 1 && !RTG.isKart(classId)) ? TUNING.lift[level(upgrades, 'brakes')] : 0,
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
        { id: 7, name: 'Black', main: '#444455', dark: '#222233', light: '#8888aa' },
        // Not for the player to choose: the teams of the top class, the car without a team, and the mate's car in a lighter shade of the player's own colour.
        { id: 8, name: 'Obsidian', main: '#15161c', dark: '#08080c', light: '#d6e6f4' },
        { id: 9, name: 'Voltara', main: '#c4e010', dark: '#6a7a08', light: '#eeff88' },
        { id: 10, name: 'Copperhead', main: '#b8602c', dark: '#5c2c10', light: '#f0a878' },
        { id: 11, name: 'Velvet Hammer', main: '#5a2a94', dark: '#2c1450', light: '#b898e8' },
        { id: 12, name: 'Silver', main: '#a8b0bc', dark: '#585e68', light: '#e8eef6' }
    ];
    RTG.PAINTS = 8; // so many of them can be chosen
    RTG.MATE_COLOR = 13; // + the player's own
    RTG.COLORS.slice(0, RTG.PAINTS).forEach(function (own) {
        const part = function (hex, to, k) { return '#' + [1, 3, 5].map(function (at) { return Math.round(parseInt(hex.substr(at, 2), 16) * (1 - k) + to * k).toString(16).padStart(2, '0'); }).join(''); };
        const pale = own.id === 4; // white gets darker
        RTG.COLORS.push({ id: RTG.MATE_COLOR + own.id, name: own.name + ' 2', main: part(own.main, pale ? 90 : 255, 0.42), dark: part(own.dark, 60, 0.3), light: part(own.light, 255, 0.4) });
    });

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
        MC: country('Monaco', [['h', 'RW']]),
        QA: country('Qatar', [['fill', 'M'], ['box', 'W', 0, 0, 3, 8], ['dots', 'W', '3,1 3,3 3,5 3,7']]),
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
        },
        // The go-kart class. Young, invented, always in a closed helmet and a full suit: no face is ever drawn.
        {
            id: 'k-milo', name: 'Milo Rask', country: 'DK', nick: 'Full Tank', skill: 0.95, aggression: 0.1, consistency: 0.9, color: 1, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'See you at the finish!',
            traitText: '', trait: {}, look: { helmet: 'band' }
        },
        {
            id: 'k-luz', name: 'Luz Campos', country: 'PT', nick: 'Sunday', skill: 0.8, aggression: 0.1, consistency: 0.9, color: 2, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'My brother built the engine. I hope it holds.',
            traitText: '', trait: {}, look: { helmet: 'leaf' }
        },
        {
            id: 'k-tilda', name: 'Tilda Ek', country: 'SE', nick: 'Fast Lane', skill: 0.72, aggression: 0.1, consistency: 0.9, color: 5, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'I polished it. Now I have to drive it dirty.',
            traitText: '', trait: {}, look: { helmet: 'sun' }
        },
        {
            id: 'k-idris', name: 'Idris Bello', country: 'NG', nick: 'Quick Feet', skill: 0.66, aggression: 0.1, consistency: 0.9, color: 6, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'Nice kart! Want to race?',
            traitText: '', trait: {}, look: { helmet: 'stripes' }
        },
        {
            id: 'k-noor', name: 'Noor Haddad', country: 'LB', nick: 'Spare Key', skill: 0.6, aggression: 0.1, consistency: 0.9, color: 7, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'I found my gloves. Now I am ready.',
            traitText: '', trait: {}, look: { helmet: 'split' }
        },
        {
            id: 'k-pavel', name: 'Pavel Horak', country: 'CZ', nick: 'Glue', skill: 0.52, aggression: 0.1, consistency: 0.9, color: 4, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'It is only a little loose. It is fine.',
            traitText: '', trait: {}, look: { helmet: 'checks' }
        },
        {
            id: 'k-robin', name: 'Robin Fairley', country: 'GB', nick: 'Drizzle', skill: 0.3, aggression: 0.1, consistency: 0.9, color: 3, young: true,
            likes: ['tyres', 'engine', 'gearbox', 'brakes'], arms: [], quote: 'I am not last. I am just behind everybody.',
            traitText: '', trait: {}, look: { helmet: 'umbrella' }
        }
    ];

    // ------------------------------------------------------------------ NAMESAKES
    // The regular rivals of a career. Only the names play with those of famous drivers; everything else is invented, and nothing in the
    // game may sound like a claim about a real person (see `gently` in press.js). Each one takes over the seat of a driver from the list
    // above, with skill, temper, habits and colour, so the races are the same as before.
    // class, id, name, country, nick, seat, helmet (shell and two dyes, f = turned round, see art.js), quote,
    // what they say just behind the player and just ahead (at most 42 letters), 1 = only a guest
    const NAMESAKES = [
        // class 1
        [0, 'blig', 'Stig Boomtwist', 'SE', 'Sideways', 'lv-andris', '1wkcr:crab', 'Straight is only the way to the next bend.', 'You were quick. I was sideways.', 'I came past sideways. Did you see it?'],
        [0, 'mouchele', 'Michelle Mountain', 'FR', 'Full Send', 'gunnel', '4rtaw:rocket', 'I brake when the road ends.', 'A good fight. I want another one.', 'Good race. I still had a gear left.'],
        [0, 'ralter', 'Walter Roar', 'DE', 'The Professor', 'colin', '7bgbw:owl', 'A quiet car is a slow car.', 'You found the good line. Well done.', 'Every corner has one line. I took it.'],
        [0, 'vari', 'Ari Flatoutanen', 'FI', 'Big Jump', 'pekka', '2ykcr:frog', 'If I see the sky, I am on the right road.', 'I jumped far. You drove far.', 'I landed in front of you. Good day.'],
        [0, 'kuha', 'Juha Cannonen', 'FI', 'Coffee Break', 'bosse', '6sraw:mug', 'First coffee, then full speed.', 'You were fast. I had no coffee.', 'Good race. Now I need a coffee.'],
        [0, 'simo', 'Timo Saloon', 'FI', 'Easy Does It', 'sixten', '8cgbw:snail', 'Why hurry? I will be there first.', 'I was relaxed. Maybe too relaxed.', 'I was relaxed all day. It works.'],
        [0, 'biki', 'Miki Occasion', 'IT', 'Espresso', 'moa', '3kycr:moka', 'Small cup, big engine.', 'One more lap, and I catch you.', 'I kept it smooth. That was enough.'],
        [0, 'alkku', 'Markku Allin', 'FI', 'Loud Pedal', 'nz-aroha', '6omaw:drum', 'I have one pedal. It goes down.', 'You were better in the last corner.', 'I pressed the loud pedal. That is all.', 1],
        // class 2
        [1, 'mommi', 'Tommi Mackerel', 'FI', 'Four Laps More', 'viktor', '1vwbk:clover', 'I like winning. I do it again and again.', 'Today it was you. Next time it is me.', 'I found a little more speed than you.'],
        [1, 'grarcus', 'Marcus Greenhome', 'FI', 'Up In The Air', 'is-hekla', '5rtcw:plane', 'Up in the air you cannot brake anyway.', 'My big moment came one lap too late.', 'You were close. I felt it.'],
        [1, 'audier', 'Didier Aerosol', 'FR', 'Late Lights', 'ie-cormac', '7ktaw:lantern', 'I am never late. The finish is early.', 'You had a good rhythm today.', 'My rhythm was good. Yours is coming.'],
        [1, 'hisolde', 'Isolde Holdaroad', 'DE', 'Snow Plan', 'ee-liis', '2cbbw:snowflake', 'I bring a plan and a shovel.', 'My plan was good. Yours was better.', 'I had a plan, and it worked.'],
        [1, 'enneth', 'Kenneth Hairpinsson', 'SE', 'Mud Bath', 'gunnel', '5wock:boar', 'A clean car is a car that stood still.', 'Too little mud for me today.', 'More mud, more speed. Thank you.'],
        [1, 'setter', 'Petter Snowberg', 'NO', 'Showtime', 'pekka', '8bpaw:trumpet', 'Drive fast, and wave when you can.', 'What a show! You were great.', 'What a show! Did you like it?'],
        [1, 'walcolm', 'Malcolm Wheelson', 'GB', 'Tool Box', 'bosse', '3sbbw:toolbox', 'I can fix it. I can also drive it.', 'Good drive. I look at my car now.', 'The car was good. I helped a little.'],
        [1, 'henneth', 'Kenneth Handbrake', 'SE', 'Old Tricks', 'nz-aroha', '6pyck:fox', 'I know all the tricks. I made some of them.', 'I know a trick for the next time.', 'Experience is also horsepower.', 1],
        [1, 'pilles', 'Gilles Panini', 'FR', 'Tarmac Dream', 'ar-lautaro', '1owak:pillow', 'Wake me up when the road is smooth.', 'I dream of a smooth road. You flew.', 'Smooth hands, fast car. That is it.', 1],
        // class 3
        [2, 'himmy', 'Timmy Handstand', 'SE', 'Gap Finder', 'us-wade', '4psbw:mouse', 'I look for gaps. I am good at finding them.', 'You closed the door well. I saw it.', 'I saw a gap, and I took it.'],
        [2, 'hevin', 'Kevin Handlebar', 'SE', 'Next Lap', 'jm-shanelle', '7yrck:stopwatch', 'This lap was fast. The next one is faster.', 'You were faster. I need one more lap.', 'I saved my best lap for the end.'],
        [2, 'griclas', 'Nickel Greenhome', 'FI', 'Quiet Start', 'dolores', '2ctaw:hedgehog', 'I say little. My engine says a lot.', 'Good start from you. I need one, too.', 'My start was good. I liked it.'],
        [2, 'lara', 'Klara Understeersson', 'SE', 'First Row', 'za-lwazi', '5mcbw:bee', 'If there is a gap, I am already in it.', 'One more lap, and we would see.', 'I had fun out there. You, too?'],
        [2, 'schimo', 'Timo Slider', 'DE', 'Long Straight', 'kz-arman', '8vocw:greyhound', 'A good lap starts with a good corner.', 'You had the better corners. Good race.', 'My corners were good today. I like that.'],
        [2, 'manton', 'Anton Mudlund', 'SE', 'Northern Light', 'ph-dante', '3syak:polarbear', 'Up north we brake in spring.', 'You were strong on the last lap.', 'I was strong on the last lap.'],
        [2, 'banis', 'Janis Boomanis', 'LV', 'Buggy Man', 'bosse', '7ombw:beetle', 'Small car, big plans.', 'My car was small. My plans were big.', 'Small car, big smile today.'],
        [2, 'lobin', 'Robin Launchsson', 'SE', 'Launch Button', 'et-selam', '1gccw:robin', 'The first corner is my favourite.', 'The first corner was mine. Then you came.', 'I love the first corner. And the last.', 1],
        // class 4
        [3, 'krohan', 'Johan Kickstartersson', 'SE', 'Trophy Shelf', 'viktor', '4ktaw:trophy', 'My shelf is full. I will buy another one.', 'Good race. You made me work hard.', 'You are getting closer. I like that.'],
        [3, 'ekias', 'Mattias Extreme', 'SE', 'Any Car', 'kr-dohyun', '7wkbr:moose', 'Give me four wheels, and I am happy.', 'You were quick. I take my hat off.', 'New day, new car, same smile.'],
        [3, 'bandreas', 'Andreas Backroad', 'NO', 'Party Mode', 'hu-emese', '2tscw:disco', 'I dance on the pedals.', 'You danced better today.', 'I danced on the pedals. You saw it.'],
        [3, 'hoomas', 'Toomas Highkickinen', 'FI', 'Early Bird', 'nl-femke', '5mgaw:rooster', 'I am on the gas before the light.', 'My start was good. Your race was better.', 'I went early on the gas. It helped.'],
        [3, 'pravis', 'Travis Pastrami', 'US', 'Extra Loud', 'otto', '8pcbw:guitar', 'Fun first. Fast is also fun.', 'I had a great time back there.', 'I had a great time. Let us go again.'],
        [3, 'fanner', 'Tanner Fastest', 'US', 'Camera Car', 'be-joris', '3brcw:camera', 'Drive it like the camera is running.', 'Great move. I hope they filmed it.', 'I hope they filmed that lap.'],
        [3, 'diam', 'Liam Dooran', 'GB', 'Sideways Ltd', 'baptiste', '6ymak:lobster', 'I came to drive sideways.', 'You went straight. That was clever.', 'Sideways can be fast. You saw it.'],
        [3, 'spott', 'Scott Speedbump', 'US', 'Oval Office', 'pt-duarte', '1ctbw:eagle', 'I turn left. I also turn right now.', 'You found some speed there. Nice.', 'I looked for speed, and I found it.', 1],
        // class 5
        [4, 'bjed', 'Ted Birch', 'SE', 'World Tour', 'nkechi', '4vmcw:suitcase', 'I travel light. One bag, one helmet.', 'Good drive. I will study it tonight.', 'I liked that race. It had everything.'],
        [4, 'rydard', 'Rickard Ridewell', 'SE', 'Old School', 'gr-danae', '7rwak:record', 'Smooth in, smooth out, coffee.', 'Smooth drive from you today.', 'Smooth in, smooth out. It still works.'],
        [4, 'dobert', 'Robert Allgreen', 'SE', 'Green Light', 'vn-quang', '2grbw:turtle', 'I start slowly. Only at breakfast.', 'You had the better last sector.', 'I saved my tyres for the end.'],
        [4, 'gichard', 'Richard Gearansson', 'SE', 'Rear Drive', 'otto', '5wrck:beaver', 'I steer with my right foot.', 'My rear tyres wanted a rest. Good race.', 'I steered with my right foot. Fun.'],
        [4, 'kikaela', 'Mikaela Cuttalinsky', 'SE', 'Late Entry', 'pl-kalina', '8traw:alarm', 'Braking point? I passed it.', 'You held your line. Respect.', 'I braked late. It was the plan.'],
        [4, 'kemma', 'Emma Chameleon', 'FI', 'Water Proof', 'gh-kwabena', '3scbw:seal', 'Road, ice or water, I bring speed.', 'You were strong. I had to push.', 'I pushed on every lap. It was worth it.'],
        [4, 'ekdrik', 'Fredrik Eggbloom', 'SE', 'Long Memory', 'cu-yoel', '6ktcw:elephant', 'I know every bump by its first name.', 'I know this road. You know it better.', 'I know every bump here. It helps.'],
        [4, 'rommy', 'Tommy Mustard', 'NO', 'Both Sides', 'lt-milda', '1cpaw:reindeer', 'Asphalt or gravel, I bring both shoes.', 'I had the wrong shoes on today.', 'I had the right shoes on today.', 1],
        // class 6
        [5, 'sash', 'Ash Button', 'GB', 'Last To First', 'jp-akane', '4wrbk:hare', 'I like to start last. More cars to pass.', 'Good job. You left me nobody to pass.', 'I passed a few cars. You were one.'],
        [5, 'plason', 'Jason Playdough', 'GB', 'One More', 'viktor', '7ypck:squirrel', 'One more win. Then maybe one more.', 'You earned that. I want one more race.', 'One more place for me. Thank you.'],
        [5, 'tolin', 'Colin Turbington', 'GB', 'Soft Hands', 'br-jaciara', '3tsaw:swan', 'Be kind to the car, and it is kind to you.', 'You were kind to your car today.', 'I was kind to my car. It was fast.'],
        [5, 'natt', 'Matt Wheel', 'GB', 'Second Helping', 'nkechi', '5spbw:sausage', 'I never race on an empty stomach.', 'You were hungry today. Good race.', 'I had a big breakfast. It helped.'],
        [5, 'shordon', 'Gordon Shredden', 'GB', 'Front Drive', 'ua-taras', '1bpcw:badger', 'The front wheels do all the work.', 'My front tyres say hello. Well done.', 'My front tyres did a great job.'],
        [5, 'hob', 'Rob Huffnpuff', 'GB', 'Hot Plate', 'tr-elif', '3rwak:flame', 'I am best when it gets hot.', 'It got hot out there. Good fight.', 'It got hot. I like it hot.'],
        [5, 'pandy', 'Andy Priority', 'GB', 'Island Life', 'th-malee', '6gsbw:star', 'I grew up on an island. I turn early.', 'I ran out of road. You did not.', 'A short road, a fast car. Lovely.'],
        [5, 'tabriele', 'Gabriele Tarmacini', 'IT', 'Fresh Tyres', 'lb-yasmine', '1kccw:pizza', 'I learn something in every race.', 'Bravo! That was a very good race.', 'New tyres, old tricks. It works.', 1],
        [5, 'myvan', 'Yvan Muffler', 'FR', 'Ice Racer', 'pt-duarte', '4pwak:penguin', 'In winter I race on ice. It is warmer.', 'A clean fight. I enjoyed it.', 'I waited for one gap. It came.', 1],
        // class 7
        [6, 'ralle', 'Kalle Roaringperä', 'FI', 'Too Early', 'iron', '7tobw:wolf', 'I go early. The road can catch up.', 'You were great. I go and practise.', 'It felt easy today. Sorry.'],
        [6, 'obastien', 'Sébastien Ohyeah', 'FR', 'Day Trip', 'np-pasang', '2ogcw:backpack', 'I pack light. One helmet, one plan.', 'You were better today. I come back.', 'A nice day out. I liked the result.'],
        [6, 'lebastien', 'Sébastien Loop', 'FR', 'Again', 'co-valeria', '5kraw:lemon', 'Once more. Then once more again.', 'Good race. I will try it again.', 'I did it again. I like again.'],
        [6, 'soliver', 'Oliver Sunberg', 'SE', 'Fast Forward', 'rocco', '8gybk:falcon', 'I have one speed. It is this one.', 'I gave everything. You gave more.', 'Wow! What a race! Again, please!'],
        [6, 'nierry', 'Thierry Newwheel', 'BE', 'One Tenth', 'ro-horia', '3vgcw:waffle', 'I look for one tenth in every bend.', 'You found one tenth more than me.', 'I found one tenth more than you.'],
        [6, 'tott', 'Ott Tonic', 'EE', 'Few Words', 'ge-levan', '6wvak:raven', 'Yes. Fast.', 'You were faster. That is all.', 'It was okay.'],
        [6, 'evfyn', 'Elfyn Sevens', 'GB', 'Good Notes', 'pe-amaru', '1csbw:dragon', 'I write it down, and then I go flat out.', 'My notes said flat. You were flatter.', 'My notes were right today.'],
        [6, 'tolly', 'Molly Trailer', 'AU', 'Red Road', 'cz-radek', '4skcw:kangaroo', 'If it has dust, I can drive on it.', 'Good on you. That was fast.', 'Good fun. I would do it again now.', 1],
        [6, 'tasser', 'Nasser Al-Attitude', 'QA', 'Sand Glass', 'in-kavya', '7rgaw:camel', 'I know every dune. They keep moving.', 'You drove a clever race today.', 'I took my time, and I was faster.', 1],
        [6, 'katsamoto', 'Takamoto Katapulta', 'JP', 'Snow Shoes', 'et-selam', '2bobw:crane', 'Full speed, then a small bow.', 'You were very fast. I will learn.', 'A good day. My team did great work.', 1],
        // class 8
        [7, 'sakuma', 'Takuma Satnavo', 'JP', 'First Try', 'iron', '5sbcw:koi', 'If I do not try, I do not know.', 'I tried. You were too quick.', 'I tried it, and it worked.'],
        [7, 'ercus', 'Marcus Quicksson', 'SE', 'Milk Run', 'aino', '8vgaw:milk', 'Left, left, left and a glass of milk.', 'You had a good exit there. Nice.', 'I had a good exit. That was it.'],
        [7, 'barrens', 'Rubens Barrelcello', 'BR', 'Sunday Smile', 'viktor', '3ymbk:barrel', 'I still smile on every start line.', 'You made me smile. Great race.', 'I smiled the whole last lap.'],
        [7, 'davard', 'David Coolhard', 'GB', 'Good Evening', 'ca-harper', '6oscw:thistle', 'I drive first. I talk about it later.', 'I will have a lot to say about that.', 'I will talk about this one all evening.'],
        [7, 'keikki', 'Heikki Cobblelane', 'FI', 'Polite Pass', 'is-hekla', '1gvaw:bowler', 'Excuse me, I would like to pass.', 'You passed me nicely. Thank you.', 'I passed you as nicely as I could.'],
        [7, 'catiana', 'Tatiana Cauldron', 'CO', 'High Altitude', 'lv-andris', '4cwbk:balloon', 'I come from high up. I like the top.', 'I was close. I will be closer.', 'I kept calm, and it paid.'],
        [7, 'jofan', 'Stefan Gohansson', 'SE', 'Fine Line', 'moa', '7mocw:brush', 'I draw my line with tyres.', 'A nice line. You were in front of it.', 'I drew a good line today.'],
        [7, 'trarno', 'Jarno Trolley', 'IT', 'Slow Cooking', 'nz-aroha', '2psaw:soup', 'A good lap needs time, like soup.', 'I had one very good lap. You had more.', 'One fast lap, then one more.', 1],
        [7, 'berhard', 'Gearhard Berger', 'AT', 'Good Joke', 'lb-yasmine', '5kybr:duck', 'A good joke is worth one tenth.', 'I laughed too long on the last lap.', 'I told a joke on the last lap. It worked.', 1],
        // class 9
        [8, 'vebastian', 'Sebastian Kettle', 'DE', 'Name Tag', 'iron', '8kmcw:kettle', 'I name my cars. This one is Karin.', 'Karin and I will be back.', 'Karin was very fast today.'],
        [8, 'raimi', 'Kimi Räikköno', 'FI', 'Hello', 'aino', '3obaw:icecream', 'Yes. No. Can I go now?', 'It was okay. You were faster.', 'It was okay. Can I go now?'],
        [8, 'hika', 'Mika Häkkisaw', 'FI', 'Flying Start', 'viktor', '6rybk:saw', 'I think about it. Then I do it.', 'I thought too long about that pass.', 'I waited, and then I went.'],
        [8, 'wark', 'Mark Cobwebber', 'AU', 'Straight Talk', 'at-severin', '1wock:web', 'Say it straight, drive it straight.', 'Fair and square, mate. Good race.', 'Not bad. I will take that one.'],
        [8, 'rico', 'Nico Frostberg', 'DE', 'Home Work', 'ch-seraina', '4mraw:apple', 'I did my homework twice.', 'You did better homework than me.', 'I did my homework. It helped.'],
        [8, 'benson', 'Jenson Zipper', 'GB', 'Smooth Butter', 'mei', '7cwbk:zipper', 'Slowly turn the wheel, quickly go home.', 'Very smooth. I liked watching it.', 'I hardly turned the wheel. Lovely.'],
        [8, 'muan', 'Juan Pablo Motoroil', 'CO', 'Hot Sauce', 'pekka', '2gccw:chili', 'I add hot sauce to everything.', 'You had more hot sauce today.', 'I passed where nobody passes. Fun.'],
        [8, 'melipe', 'Felipe Masstarta', 'BR', 'Full Heart', 'cz-radek', '5tcaw:parrot', 'Every lap is a small party.', 'A great fight. My heart is still fast.', 'My heart is still fast. What a race!', 1],
        [8, 'chamie', 'Jamie Candlewick', 'GB', 'Triple Knot', 'id-ayu', '8ptbw:cactus', 'I tie my shoes, and then I win.', 'I was close. I will look at the data.', 'A clean race. I am happy with it.', 1],
        // class 10
        [9, 'vax', 'Wax Van Tappen', 'NL', 'No Lifting', 'zahra', '1xxcw:', 'Is this the fast line? Good. I made it.', 'You had more speed. I want it back.', 'Simply decent.'],
        [9, 'nando', 'Landon Doris', 'GB', 'Last Laugh', 'sa-faris', '8udaw:laugh', 'If I laugh on the grid, I am ready.', 'That was good. I have to say it.', 'I am as surprised as you. Great day!'],
        [9, 'hewis', 'Louis Hammertone', 'GB', 'Later Still', 'ke-akinyi', '1enbk:hammer', 'I brake later. Then a little later.', 'What a drive. You worked for that.', 'My team did a great job today.'],
        [9, 'vance', 'Vance Boll', 'CA', 'Scenic Route', 'cl-rayen', '2kicr:umbrella', 'I think P8 suits me.', 'I saw every corner today. Some twice.', 'A lovely day. The plan is working.'],
        [9, 'alernando', 'Fernando Alfonso', 'ES', 'Chess Clock', 'viktor', '3duaw:pawn', 'I had a plan for your plan.', 'All part of my plan for next time.', 'I planned this on lap one.'],
        [9, 'poscar', 'Oskar Pastry', 'AU', 'Low Pulse', 'mn-sarnai', '7nebk:croissant', 'I am very excited. You cannot see it.', 'Good race. I am not angry. Look at me.', 'I am very happy. This is my happy face.'],
        [9, 'baltteri', 'Walter E. Bottles', 'FI', 'Cool Bell', 'au-angus', '6mocw:bottles', 'I ring my bell before I pass.', 'You were quick. I rang my bell.', 'I rang my bell, and I passed.'],
        [9, 'sarlos', 'Carlo Signs', 'ES', 'Silk Road', 'mx-mateo', '2twak:signpost', 'Smooth hands, loud engine.', 'You were smoother than me today.', 'Smooth from start to finish.', 1],
        [9, 'percio', 'Sergio Pears', 'MX', 'Tyre Whisper', 'sn-awa', '5rwbk:pears', 'I talk to my tyres. They listen.', 'My tyres told me to let you go.', 'My tyres liked this race.', 1],
        [9, 'hico', 'Miko Hulkburger', 'DE', 'On Call', 'eg-tarek', '4syck:burger', 'Call me. I can be there in one hour.', 'You drove well. I will call you.', 'I had the phone off and drove.', 1],
        [9, 'gierre', 'Peter Gassy', 'FR', 'Sunday Suit', 'sn-awa', '8woak:bowtie', 'A good race needs good shoes.', 'I was close. My shoes were perfect.', 'Good race, good shoes, good day.', 1],
        [9, 'larles', 'Sharl Eclair', 'MC', 'High Note', 'eg-tarek', '4lqbk:eclair', 'Listen to the tyres. They sing.', 'I gave everything. You were great.', 'I hit every note today.', 1],
        [9, 'alexander', 'Alex Albatross', 'TH', 'Smooth Mango', 'mx-mateo', '1pmcw:albatross', 'I wait, I smile, and then I pass.', 'Good fight! You had the better lap.', 'A nice, calm drive. I liked that.', 1],
        [9, 'arvid', 'Arvid Windblow', 'GB', 'New Kid', 'mx-mateo', '3omaw:windsock', 'I learn a corner once. Then I go.', 'I learned a lot behind you today.', 'One more lesson done. That was fun.', 1],
        [9, 'boliver', 'Oliver Bearhug', 'GB', 'Bear Hug', 'sn-awa', '6wrbk:bear', 'I hug the kerbs, not the walls.', 'You were strong. I will be back.', 'A big hug for my whole team!', 1],
        [9, 'reorge', 'Jorge Rustle', 'GB', 'Chart Two', 'eg-tarek', '5qlck:chart', 'I have a chart that explains it.', 'The chart says you were faster. Hm.', 'As the chart said. Page two.', 1],
        [9, 'kandrea', 'Kimi Antipasti', 'IT', 'After You', 'eg-tarek', '7twak:olives', 'I pass, and then I say thank you.', 'That was a nice pass. Thank you.', 'Sorry. I had to pass. Good race!', 1],
        [9, 'hisack', 'Isaac Hatchback', 'FR', 'Engine Talk', 'mx-mateo', '5srbw:hatch', 'I shout at my car. It is a good car.', 'I had a long talk with my car.', 'The car and I are friends again.', 1],
        [9, 'canco', 'Franco Cola-Pronto', 'AR', 'Loud Corner', 'sn-awa', '4mbcw:megaphone', 'Listen! That is only my first lap.', 'Did you hear the fans? I did.', 'The fans were loud. I was quick, too.', 1],
        [9, 'liam', 'Liam Lawsome', 'NZ', 'Elbow Room', 'eg-tarek', '2okaw:kiwi', 'I smile. I do not move over.', 'Good fight. My elbows are tired.', 'A close one! I smiled the whole way.', 1],
        [9, 'babriel', 'Gabriel Tortellini', 'BR', 'Last Lap', 'mx-mateo', '1gybk:tortellini', 'Ask me on the last lap.', 'I had one more lap in me.', 'I was quiet. Then I was in front.', 1],
        [9, 'osteban', 'Esteban Icon', 'FR', 'Same Garage', 'sn-awa', '6pkcw:compass', 'I race everybody. My teammate twice.', 'You were hard to pass. Like a teammate.', 'I raced you like my own teammate.', 1]
    ];
    NAMESAKES.forEach(function (row) {
        const seat = RTG.DRIVERS.find(function (driver) { return driver.id === row[5]; });
        RTG.DRIVERS.push({
            id: row[1], name: row[2], country: row[3], nick: row[4], skill: seat.skill, aggression: seat.aggression, consistency: seat.consistency,
            color: seat.color, likes: seat.likes, arms: seat.arms, quote: row[7], traitText: seat.traitText, trait: seat.trait,
            look: { pic: row[1], helmet: row[6] }, talk: [row[8], row[9]], seat: seat.id, namesake: row[0], guest: row[10] === 1
        });
    });
    // How the drivers of the large top class drive, where the seat does not say it.
    const HABITS = {
        reorge: { aggression: 0.35, consistency: 0.9, traitText: 'Has a chart for every corner', trait: { surface: { asphalt: 1.02 }, clean: 1.04 } },
        kandrea: { aggression: 0.3, consistency: 0.7, traitText: 'Quick, and polite after every pass', trait: { surface: { asphalt: 1.02 }, corner: 1.03, clean: 0.98 } },
        hisack: { aggression: 0.55, consistency: 0.6, traitText: 'Talks to the car, loudly', trait: { surface: { asphalt: 1.02 }, corner: 1.03, clean: 0.96 } },
        canco: { aggression: 0.5, consistency: 0.6, traitText: 'The loudest fans of all', trait: { surface: { asphalt: 1.02 }, late: 0.99 } },
        liam: { aggression: 0.85, consistency: 0.6, traitText: 'Elbows out, big smile', trait: { surface: { asphalt: 1.02 }, clean: 0.97 } },
        babriel: { aggression: 0.3, consistency: 0.8, traitText: 'Quiet until the last lap', trait: { surface: { asphalt: 1.02 }, late: 1.04 } },
        osteban: { aggression: 0.7, consistency: 0.75, traitText: 'Races the teammate hardest', trait: { surface: { asphalt: 1.02 }, late: 1.02 } }
    };
    RTG.DRIVERS.forEach(function (driver) { Object.assign(driver, HABITS[driver.id]); });
    RTG.DRIVERS.find(function (driver) { return driver.id === 'vax'; }).number = 69;    // painted on the helmet, too: nobody else on that grid has it
    // The top class. teams: two drivers each. mates: one of them is chosen by the player. wildcards: one more car, another driver every
    // championship; the mates who were not chosen are wildcards, too.
    // RTG.opponents(..., { grid: 11, mate: id }) gives ten rivals: the four teams, the mate and a wildcard. Without grid it stays at seven.
    RTG.fieldSize = function (classId) { return classId === RTG.TEAMS.classId ? RTG.TEAMS.grid : 8; };
    RTG.TEAMS = {
        classId: 9, grid: 11,
        list: [
            { id: 'obsidian', name: 'Obsidian', drivers: ['vax', 'vance'], colors: ['#1b1c22', '#d6e6f4'] },
            { id: 'voltara', name: 'Voltara', drivers: ['hewis', 'poscar'], colors: ['#166eff', '#d4ee22'] },
            { id: 'copperhead', name: 'Copperhead', drivers: ['nando', 'alernando'], colors: ['#c86c38', '#125236'] },
            { id: 'velvet', name: 'Velvet Hammer', drivers: ['reorge', 'larles'], colors: ['#4c2278', '#c4cad4'] }
        ],
        mates: ['baltteri', 'sarlos', 'percio'],
        // What the player reads, and what is behind it: aggression against others, pay = times the normal share, form = speed on the day.
        mateInfo: {
            baltteri: { words: ['STEADY', 'LEAVES YOU ROOM IN EVERY CORNER.'], aggression: 0.05 },
            sarlos: { words: ['CLEVER', 'EARNS DOUBLE MONEY FOR THE TEAM.'], pay: 2 },
            percio: { words: ['FAST', 'THE QUICKEST OF THE THREE. RACES YOU, TOO.'], form: 0.18, aggression: 0.7 }
        },
        mateShare: 0.15,    // of the prize for the place of the second car
        wildcards: ['gierre', 'alexander', 'boliver', 'hico', 'arvid', 'kandrea', 'hisack', 'canco', 'liam', 'babriel', 'osteban']
    };

    // Vance Boll, the one everybody beats (team/race/BOLL.md): always last, always proud, always liked. Brakes early, runs wide and spins.
    // slow: the most this driver ever gets of what the grid place would give (clumsy: the least), late: s asleep at the lights.
    // Only driving and results are ever joked about: nothing about body, brains, health, family, money or the seat.
    // record: what the driver card shows. Every race of the career counts; a win in the rain makes it two, once.
    // lines, at most 42 letters each: last (8th), lapped, spin, rain, ahead (in front of somebody at last), start (on the grid).
    RTG.BOLL = {
        id: 'vance', races: 100, wins: 1, why: 'It rained.',
        lines: {
            last: ['Top {size} again.', 'I think P{last} suits me.', 'I had the best view of everybody.', 'Nobody was behind me. Very calm.', 'I saved the car for next time.'],
            lapped: ['I had the leaders behind me.', 'We all met twice. Nice people.', 'I waved. Two of them waved back.', 'My race is shorter. I save fuel.'],
            spin: ['I wanted to see the whole track.', 'The corner was there. I was not.', 'A full turn. Not many do that.', 'I had to check what was behind me.', 'The grass is very well kept here.'],
            rain: ['Is it raining? Then I have a plan.', 'I like rain. It likes me. Once.', 'I brought my umbrella. Just in case.'],
            wet: ['I told you about the umbrella.', 'The rain found me again.', 'Everybody else was so careful today.'],   // after a race in rain, with a good place
            ahead: ['Did you see that? Please say yes.', 'I need a bigger shelf at home.', 'I called everybody. Twice.', 'I will frame these gloves.'],
            start: ['Every car has a place. I am ready.', 'I like the start. We are all together.']
        },
        // What the teammate says about it: about driving and results, never cruel.
        mate: { id: 'vax', lines: ['We share a garage. Not a pace.', 'The cars are the same. The laps are not.', 'I see {who} twice in a race. That is nice.', 'I test the asphalt. {who} tests the grass.',
            '{who} brakes early. I have time to wave.', 'I read the data. It was a long lap.', 'First and last. We see the whole race.', 'When it rains, I ask {who}.'], wet: ['It will be dry next week.', 'It rains again soon, they say.'] },
        // A reporter who cannot believe it, and the line for the grid screen of a wet race.
        surprised: 'I cleaned my glasses twice.', grid: 'RAIN. {WHO} IS SMILING.'
    };
    // The driver card. races: how many races this career has seen, won: has Boll won one of them?
    // The name always comes from the list of drivers.
    (function (boll) {
        const last = RTG.DRIVERS.find(function (driver) { return driver.id === boll.id; }).name.split(' ');
        const named = function (text) { return text.replace('{who}', last[0]).replace('{WHO}', last.slice(1).join(' ').toUpperCase()); };
        boll.mate.lines = boll.mate.lines.map(named);
        boll.grid = named(boll.grid);
    })(RTG.BOLL);
    RTG.bollRecord = function (races, won) { return { races: RTG.BOLL.races + Math.max(0, Math.floor(Number(races) || 0)), wins: RTG.BOLL.wins + (won ? 1 : 0), why: RTG.BOLL.why }; };
    // One line of a kind. The same number gives the same line, so that a reload changes nothing.
    // cars: how many are in the race.
    RTG.bollSays = function (kind, n, cars) {
        const list = RTG.BOLL.lines[kind] || RTG.BOLL.lines.last;
        return list[Math.abs(Math.floor(Number(n) || 0)) % list.length].replace('{size}', cars === 11 ? 'eleven' : 'eight').replace('{last}', String(cars === 11 ? 11 : 8));
    };
    RTG.bollMate = function (n, wet) { const list = wet ? RTG.BOLL.mate.wet : RTG.BOLL.mate.lines; return list[Math.abs(Math.floor(Number(n) || 0)) % list.length]; };
    Object.assign(RTG.DRIVERS.find(function (driver) { return driver.id === RTG.BOLL.id; }), {
        skill: 0.2, aggression: 0.1, consistency: 0.1, traitText: 'Knows every run-off area',
        trait: { surface: {}, weather: { rain: 1.05 } },
        slow: { skill: 0.2, pace: 0.8, clumsy: 0.3, match: 0.8, late: 0.9 }
    });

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
        ['zahra', 'sa-faris', 'ke-akinyi', 'cl-rayen', 'viktor', 'mn-sarnai', 'au-angus'],
        ['k-milo', 'k-luz', 'k-tilda', 'k-idris', 'k-noor', 'k-pavel', 'k-robin'], // young, and only ever seen in a helmet
        ['k-milo', 'k-luz', 'k-tilda', 'k-idris', 'k-noor', 'k-pavel', 'k-robin']
    ];
    // When a cup is run again, one midfield seat goes to a guest, so that a retry is not quite the same race.
    const GUESTS = [
        ['lt-milda', 'nz-aroha'], ['ar-lautaro', 'nz-aroha'], ['ar-lautaro', 'et-selam'], ['in-kavya', 'pt-duarte', 'cz-radek'],
        ['mx-mateo', 'lt-milda', 'sn-awa'], ['id-ayu', 'lb-yasmine', 'pt-duarte'], ['et-selam', 'cz-radek', 'in-kavya'],
        ['lb-yasmine', 'nz-aroha'], ['id-ayu', 'cz-radek'], ['eg-tarek', 'mx-mateo', 'sn-awa']
    ];
    // Today's careers: the namesakes of the class in the same seats, and guests from both lists, each as strong as the guest above.
    const STARS = CASTS.map(function (cast, classId) {
        return cast.map(function (id) {
            return (RTG.DRIVERS.find(function (driver) { return driver.namesake === classId && !driver.guest && driver.seat === id; }) || { id: id }).id; // the karts keep their young drivers
        });
    });
    const STAR_GUESTS = [
        ['lt-milda', 'alkku'],
        ['ar-lautaro', 'henneth', 'pilles', 'nz-aroha'],
        ['ar-lautaro', 'lobin'],
        ['in-kavya', 'spott', 'cz-radek'],
        ['mx-mateo', 'rommy', 'sn-awa'],
        ['id-ayu', 'tabriele', 'myvan'],
        ['katsamoto', 'tolly', 'tasser', 'et-selam', 'cz-radek', 'in-kavya'],
        ['lb-yasmine', 'trarno', 'berhard', 'nz-aroha'],
        ['id-ayu', 'melipe', 'chamie', 'cz-radek'],
        ['larles', 'sarlos', 'percio', 'hico', 'alexander', 'gierre', 'reorge', 'arvid', 'boliver', 'kandrea', 'hisack', 'canco', 'liam', 'babriel', 'osteban']
    ];
    // Was this championship (its table, by driver id) begun before the namesakes came? Then its drivers stay to the end of it.
    // A table of today has one guest at most without a namesake's name.
    RTG.oldField = function (cup) {
        return Object.keys(cup || {}).filter(function (id) { return DRIVER_BY_ID[id] && !DRIVER_BY_ID[id].seat; }).length > 1;
    };

    // What the tracks of each class are made of, as shares. Drivers who are at home there do a little better.
    const GROUND = [
        { gravel: 0.8, dirt: 0.2 }, { dirt: 0.45, gravel: 0.35, mud: 0.2 }, { dirt: 0.8, gravel: 0.2 }, { asphalt: 0.45, gravel: 0.55 },
        { asphalt: 1 }, { asphalt: 0.5, gravel: 0.4, dirt: 0.1 }, { asphalt: 1 }, { snow: 0.55, gravel: 0.35, ice: 0.1 },
        { snow: 0.5, asphalt: 0.35, ice: 0.15 }, { rock: 0.55, sand: 0.45 }, { asphalt: 1 }, { asphalt: 1 }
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

    // The seven rivals of a career cup, or seven drawn from the whole world when a number is given for that: four namesakes of the
    // class and three others. old: the cast from before the namesakes.
    function pickCast(classId, attempt, worldSeed, old) {
        if (worldSeed !== undefined && worldSeed !== null) {
            const seed = Math.floor(Number(worldSeed)) || 0;
            const drawn = RTG.DRIVERS.map(function (driver, index) {
                // Mostly luck, with a better chance on home ground.
                return { driver: driver, draw: noise(seed, index + 1000) + (homeGround(driver, classId) - 1) * 6 };
            }).sort(function (a, b) { return b.draw - a.draw; }).map(function (row) { return row.driver; });
            if (RTG.isKart(classId)) return drawn.filter(function (driver) { return driver.young; }).slice(0, 7); // young drivers race karts only, and nobody else does
            return drawn.filter(function (driver) { return driver.namesake === classId; }).slice(0, 4)
                .concat(drawn.filter(function (driver) { return !driver.seat && !driver.young; }).slice(0, 3));
        }
        const cast = (old || RTG.isKart(classId) ? CASTS : STARS)[classId].map(function (id) { return DRIVER_BY_ID[id]; });
        if (attempt >= 2 && !RTG.isKart(classId)) {
            const guests = (old ? GUESTS : STAR_GUESTS)[classId];
            const seat = cast.slice().sort(function (a, b) { return b.skill - a.skill; })[4];
            cast[cast.indexOf(seat)] = DRIVER_BY_ID[guests[(attempt - 2) % guests.length]];
        }
        return cast;
    }

    // The ten rivals of the top class: four teams, the mate (with two players the second one has that seat) and a wildcard.
    function pickTeams(attempt, humans, mate) {
        const T = RTG.TEAMS, chosen = T.mates.indexOf(mate) >= 0 ? mate : T.mates[0];
        const wild = T.wildcards.concat(T.mates.filter(function (id) { return id !== chosen; }));
        const ids = T.list.reduce(function (all, team) { return all.concat(team.drivers); }, humans === 2 ? [] : [chosen]);
        return ids.concat(wild[(attempt - 1) % wild.length]).map(function (id) { return DRIVER_BY_ID[id]; });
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
            // More cars than colours: they come round again. The cars of a team have its paint anyway, see RTG.TEAMS.
            const free = RTG.COLORS.slice(0, RTG.PAINTS).find(function (color) { return !used[color.id]; }) || RTG.COLORS[cast.indexOf(driver) % RTG.PAINTS];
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
    const CAR_PACES = TUNING.match.length; // the two places after these belong to the karts, see TUNING.karts.pace
    RTG.cleanPaces = function (paces) {
        return Array.from({ length: CAR_PACES + 2 }, function (_, i) {
            const value = Array.isArray(paces) ? Number(paces[i]) : 0;
            return value > 0 ? Math.max(0.3, Math.min(1.2, value)) : 0;
        });
    };
    // Careers saved before 28 December 2026 kept the karts' pace in the places of classes 7 and 8. Before those classes it can only be that.
    RTG.oldPaces = function (paces, raceIndex) {
        const list = RTG.cleanPaces(paces), classId = RTG.classOf(raceIndex);
        if ((classId < 7 || TUNING.karts[classId]) && !list[CAR_PACES] && !list[CAR_PACES + 1]) list.splice(CAR_PACES, 2, list[7], list[8]);
        if (classId < 7 || TUNING.karts[classId]) list[7] = list[8] = 0;
        return list;
    };
    RTG.learnPace = function (paces, raceIndex, laps) {
        const list = RTG.cleanPaces(paces), kart = TUNING.karts[RTG.classOf(raceIndex)];
        const classId = kart ? kart.pace : RTG.classOf(raceIndex), par = kart ? kart.par[RTG.raceInCup(raceIndex)] : TUNING.learn.par[raceIndex];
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
        if (TUNING.karts[classId]) return list[TUNING.karts[classId].pace] || (classId === RTG.SENIOR_KART ? list[TUNING.karts[RTG.JUNIOR_KART].pace] : 0);
        for (let c = classId; c >= 0 && classId < CAR_PACES; c--) if (list[c]) return list[c] - (classId - c) * TUNING.learn.fade;
        // Nothing shown in a car yet: the karts tell. A beginner is at 0.86 of an expert there, but at 0.64 in a car.
        const kart = list[CAR_PACES + 1] || list[CAR_PACES];
        return kart && classId < CAR_PACES ? Math.max(0.5, Math.min(1, 0.64 + (kart - 0.86) * 2.2)) - classId * TUNING.learn.fade : 0;
    }

    // humanColors is optional; players normally drive colour 0 and 1.
    // attempt (1 = first) is how many times this cup has been started; from the 2nd on, a guest joins.
    // worldSeed (VS and tournament only): draws the field from all drivers. The same number gives the same field, so keep
    // it through a tournament.
    // options: { difficulty: 0 easy | 1 normal | 2 hard, ease: see RTG.nextEase, paces: see RTG.learnPace, old: see RTG.oldField, weather: of the track }. Apart from old, they change how the rivals drive and what
    // sits on their cars, never who they are.
    RTG.opponents = function (raceIndex, humanCount, humanColors, attempt, worldSeed, options) {
        const classId = RTG.classOf(raceIndex), race = RTG.raceInCup(raceIndex), kart = TUNING.karts[classId] || null;
        const humans = humanCount === 2 ? 2 : 1;
        const tries = Math.max(1, Math.floor(Number(attempt)) || 1);
        const world = worldSeed !== undefined && worldSeed !== null;
        const large = Boolean(options && options.grid === RTG.TEAMS.grid && classId === RTG.TEAMS.classId && !options.old && !world);
        const cast = large ? pickTeams(tries, humans, options.mate) : pickCast(classId, tries, worldSeed, options && options.old);
        // A second player replaces a midfield rival: the aces stay to beat, the slowest stays to pass.
        const byStanding = cast.slice().sort(function (a, b) { return b.skill - a.skill; });
        const dropped = humans === 2 && !large ? byStanding[4] : null;
        const field = byStanding.filter(function (driver) { return driver !== dropped; });
        const colors = castColors(field, (humanColors || [0, 1]).slice(0, humans));
        if (large) field.forEach(function (driver) {
            const team = RTG.TEAMS.list.findIndex(function (t) { return t.drivers.indexOf(driver.id) >= 0; });
            colors[driver.id] = team >= 0 ? 8 + team : RTG.TEAMS.mates.indexOf(driver.id) >= 0 && humans === 1 && driver.id === (options.mate || RTG.TEAMS.mates[0]) ? RTG.MATE_COLOR + ((humanColors || [0])[0] || 0) : 12;
        });

        const form = {};
        field.forEach(function (driver) {
            const swing = noise(raceIndex, RTG.DRIVERS.indexOf(world ? driver : DRIVER_BY_ID[driver.seat] || driver)) * 2 - 1;
            form[driver.id] = driver.skill + swing * (kart ? 0.02 : TUNING.form) + (homeGround(driver, classId) - 1) * TUNING.homeForm + (large && driver.id === options.mate && RTG.TEAMS.mateInfo[driver.id].form || 0);
        });
        field.sort(function (a, b) { return form[b.id] - form[a.id]; });

        const level = TUNING.difficulty[options && options.difficulty] || TUNING.difficulty[1];
        let ace = kart ? kart.aceSkill + (level.skill || 0) : TUNING.aceSkill[classId];
        let tail = kart ? kart.tailSkill + (level.skill || 0) : TUNING.tailSkill[classId];
        // A career asks with paces. Nobody on that grid has parts while the player cannot buy any.
        const career = !!(options && options.paces), stock = career && classId < (RTG.PARTS_FROM || 0);
        let aceLevels = kart ? 0 : TUNING.aceLevels[classId][race];
        const hard = level.hard && !kart; // the karts follow the player's own pace on every level, on hard they are just quicker
        const mercy = RTG.cleanEase(options && options.ease) * level.ease, ease = TUNING.ease;
        const shown = hard ? 0 : expectedPace(options && options.paces, classId);
        const mix = function (from, to, share) { return from + (to - from) * share; };
        const more = career && !kart && TUNING.quick[classId] || null;
        const speedy = !more || hard ? 0 : Math.max(0, Math.min(1, (shown - more.from) / (more.to - more.from)));
        if (more) { ace += more.ace * speedy; tail += more.tail * speedy; aceLevels += more.levels[race] * speedy; }
        const keen = Math.max(0, Math.min(1, ((shown || TUNING.learn.first) - TUNING.keen[0]) / (TUNING.keen[1] - TUNING.keen[0])));
        const round3 = function (value) { return Math.round(value * 1000) / 1000; };
        // Whoever is slow by nature has the last place of the list, whatever the day's form says. In rain it is the first one, with all
        // that the fastest rival gets; the others move down one place, so the field as a whole is as strong as ever.
        const wet = Boolean(options && options.weather === 'rain');
        field.sort(function (a, b) { return ((a.slow ? 1 : 0) - (b.slow ? 1 : 0)) * (wet ? -1 : 1); });
        // The tables have seven places. A larger field is spread evenly over them, so slot may lie between two.
        const at = function (table, slot) { const low = Math.floor(slot), next = Math.min(table.length - 1, low + 1); return mix(table[low], table[next], slot - low); };
        return field.map(function (driver, index) {
            const slow = wet ? null : driver.slow, slot = large ? index * 6 / (field.length - 1) : humans === 2 && index >= 4 ? index + 1 : index;
            const share = at(TUNING.slotSpread, slot);
            const levels = stock || kart ? 0 : Math.max(0, Math.round((aceLevels + (!hard && TUNING.aceLift[classId] ? TUNING.aceLift[classId][race] : 0)) * at(TUNING.slotLevels, slot) - ease.levels * mercy));
            const shots = kart ? 0 : Math.max(0, Math.round(driver.aggression * TUNING.rivalShots[classId] - ease.shots * mercy));
            const match = hard ? 0 : kart ? at(kart.match, slot) + kart.race[race] + level.match - ease.match * mercy : TUNING.match[classId] ? mix(at(TUNING.gentle[classId] || TUNING.match[classId], slot), at(TUNING.match[classId], slot), keen) + (more && more.match || 0) * speedy + (raceIndex === 0 ? TUNING.opener : 0) + level.match - ease.match * mercy : 0;
            const pace = kart ? mix(kart.acePace, kart.tailPace, at(TUNING.paceSpread, slot)) + level.pace : hard ? (stock ? TUNING.hardStock[classId] : 1) : mix(TUNING.acePace[classId] + (more ? more.acePace * speedy : 0), TUNING.tailPace[classId] + (more ? more.tailPace * speedy : 0), at(TUNING.paceSpread, slot)) + TUNING.cupPace[race] + level.pace;
            const clumsy = hard ? 0 : (kart ? kart.clumsy : TUNING.clumsy[classId]) * mix(0.25, 1, share) * level.clumsy;
            const band = hard ? 0 : (kart ? kart.band : TUNING.band[classId]) * level.band;
            return {
                driverId: driver.id,
                name: driver.name,
                country: driver.country,
                trait: driver.trait,
                skill: round3(slow ? Math.min(slow.skill, mix(ace, tail, share)) : mix(ace, tail, share)),
                pace: round3(Math.max(0.5, Math.min(slow ? slow.pace : 1, pace) - ease.pace * mercy)),
                clumsy: round3(slow ? Math.max(slow.clumsy, clumsy) : clumsy),
                band: round3(Math.min(0.4, band + ease.band * mercy)),
                match: round3(slow ? Math.min(slow.match, match) : match),
                expect: round3(TUNING.learn.tempo * Math.pow(shown || (kart ? kart.first : TUNING.learn.first), 1.1)),
                floor: at(TUNING.floor, slot),
                limit: match ? at(TUNING.limit, slot) : 0,
                hold: match && slot < 3 ? TUNING.hold : 0,
                slow: slow ? slow.late : 0,
                aggression: large && driver.id === options.mate && RTG.TEAMS.mateInfo[driver.id].aggression || driver.aggression,
                consistency: wet && driver.slow ? 0.95 : driver.consistency,
                upgrades: rivalUpgrades(driver, classId, slot, levels),
                weapons: rivalWeapons(driver, classId, shots),
                colorId: colors[driver.id]
            };
        });
    };
})(typeof window !== 'undefined' ? window : globalThis);
