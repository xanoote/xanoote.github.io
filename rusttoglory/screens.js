// RUST TO GLORY - every screen around the race. A screen has draw(G, ctx, dt) and press(G, buttonId), and may have
// enter, update, key (returns true when it used the key itself) and say (text for screen readers).
// Buttons are registered while drawing; game.js moves the focus between them for keys, pads and pointers.
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const INK = '#eeeedd';
    const DIM = '#9999aa';
    const GOLD = '#ffcc33';
    const GOOD = '#66dd55';
    const BAD = '#ff6655';
    const RUST = '#ff8833';
    const NTH = ['', '1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH', '10TH', '11TH'];
    const METALS = { gold: '#ffcc33', silver: '#ccccdd', bronze: '#cc8844' };

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // For narrow places: $73.5K.
    const shortMoney = v => v < 10000 ? money(v) : '$' + (Math.round(v / 100) / 10) + 'K';
    const money = v => '$' + String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ',');
    const raceTime = t => {
        if (!(t > 0)) return '--';
        const cents = Math.round(t * 100);
        const s = Math.floor(cents / 100) % 60;
        return Math.floor(cents / 6000) + ':' + String(s).padStart(2, '0') + '.' + String(cents % 100).padStart(2, '0');
    };
    const timeOr = t => t > 0 ? raceTime(t) : '';
    const driverOf = id => RTG.DRIVERS.find(d => String(d.id) === String(id));
    const color = id => RTG.COLORS[id] || RTG.COLORS[0];

    // ------------------------------------------------------------------ everything people say, in one place
    // Dry, cocky, a little black. One sentence per screen at most, and never something the picture already shows.

    const TALK = {
        dealer: {
            name: 'Bengt Bolts', nick: 'No Refunds',
            look: { skin: '#c97', hair: '#444', hairStyle: 'mohawk', head: 'none', face: 'scar', eyes: 'patch', mood: 'smirk', accent: '#b73', suit: '#322',
                build: { yaw: -0.62, tilt: 0.12, age: 1, thin: 1, bent: 0.06, oil: true, jaw: 1.04, neck: 1.15, brow: 1.3, ink: 1, rings: 2, beard: 0.06, stubble: 1, open: 0.035 } },
            first: ['THE CAR RUNS. SLOW DOWN BEFORE THE CORNER, NOT IN IT.'],
            parts: ['CAR PARTS ARE FOR SALE NOW. START WITH THE TYRES.'],
            tip: ['I CAME LAST ONCE, TOO. UPGRADE THE {PART} FIRST.', 'THE CAR LET YOU DOWN, NOT YOU. TRY THE {PART}.', 'I LOST RACES TOO. START WITH THE {PART}.'],
            fix: ['THE CAR LET YOU DOWN, NOT YOU. FIX IT FIRST.', 'A BENT CAR IS SLOW. FIX IT FIRST.'],
            warm: ['HEAD UP. NEW RACE, NEW CHANCE.', 'I LIKE DRIVERS WHO COME BACK. GO AGAIN.', 'YOU KNOW THE CAR BETTER NOW. GO AGAIN.'],
            hello: ['LOOK AHEAD. THE NEXT CORNER COMES FAST.', 'SLOW DOWN BEFORE THE CORNER. GAS ON THE WAY OUT.', 'KEEP IT ON THE ROAD. REPAIRS COST MONEY.'],
            // About the next race: the weather first, then what most of the road is made of.
            road: {
                RAIN: 'RAIN IN THE NEXT RACE. LIGHTS ON.', SNOW: 'SNOW IN THE NEXT RACE. SLOW IN, FAST OUT.', DUST: 'DUST IN THE NEXT RACE. WATCH THE MAP.',
                NIGHT: 'THE NEXT RACE IS AT NIGHT. WATCH THE MAP.', ICE: 'ICE ON THE ROAD. STEER GENTLY.', GRAVEL: 'GRAVEL IN THE NEXT RACE. THE CAR WILL SLIDE.',
                DIRT: 'DIRT ROAD NEXT. TURN IN EARLY, IT SLIDES.', MUD: 'MUD IN THE NEXT RACE. IT SLOWS YOU DOWN.', SAND: 'SAND IN THE NEXT RACE. BRAKE EARLY.',
                ROCK: 'ROCKY ROAD NEXT. MIND THE EDGES.', ASPHALT: 'ASPHALT IN THE NEXT RACE. GOOD GRIP.'
            },
            bought: ['BOLTED ON. TRY IT IN THE NEXT RACE.', 'GOOD CHOICE. THE CAR IS BETTER NOW.', 'DONE. NOW GO AND USE IT.'],
            armed: ['LOADED. WAIT UNTIL THEY ARE CLOSE.', 'SAVE IT FOR THE LAST LAP.', 'THE OTHERS ARE ARMED TOO. WATCH OUT.'],
            broke: ['NOT ENOUGH MONEY. EVERY PLACE PAYS.', 'TOO EXPENSIVE TODAY. RACE FIRST.'],
            later: ['YOU DO NOT NEED THAT YET. SAVE YOUR MONEY.'],
            full: ['THAT IS THE MAXIMUM. PICK SOMETHING ELSE.'],
            patched: ['I FIXED THE WORST FOR FREE. THE REST COSTS.'],
            repaired: ['ALL FIXED. TRY TO KEEP IT THAT WAY.', 'STRAIGHT AGAIN. ALMOST AS GOOD AS NEW.'],
            joker: ['TAKE THE ORANGE ROAD ON THE MAP ONCE. MISS IT: +8 SECONDS.'],
            signed: ['THEY PAY EVERY RACE. THEIR GOAL PAYS EXTRA.']
        },
        // The coach of the go-karts. One thing at a time: a word about the last race, then what to try in the next one.
        coach: {
            name: 'Greta Grip', nick: 'One More Lap',
            hello: ['I AM GRETA, YOUR COACH. WE LEARN ONE THING AT A TIME.'],
            again: ['I LOST MANY RACES BEFORE I WON ONE. GO AGAIN.', 'GOOD THAT YOU CAME BACK. YOU KNOW THE ROAD NOW.'],
            won: ['FIRST! THAT WAS CLEAN AND FAST.', 'FIRST! I STOPPED THE WATCH AND SMILED.'],
            good: ['GOOD RACE. YOU DROVE WITH YOUR HEAD.', 'WELL DRIVEN. KEEP THAT RHYTHM.'],
            goodWide: ['GOOD PLACE. GET CLOSER TO THE INSIDE OF THE TURNS, AND YOU WIN.'],
            crashed: ['BUMPS COST YOU TIME. LEAVE THE OTHERS A LITTLE ROOM.', 'TOO MANY BUMPS. WAIT FOR A GAP, THEN PASS.'],
            off: ['THE GRASS IS SLOW. TAP DRIFT A LITTLE EARLIER.'],
            line: ['YOU WERE TOO WIDE IN THE TURNS. GET CLOSE TO THE INSIDE.'],
            poor: ['A HARD RACE. I HAD MANY OF THEM. HEAD UP.', 'YOU ARE LEARNING. IT TAKES A FEW LAPS.'],
            left: ['YOU STOPPED EARLY. NO PROBLEM. TRY AGAIN.'],
            steer: ['STEER GENTLY AND FOLLOW THE WHITE LINE. IT IS THE FAST WAY AROUND.'],
            lift: ['TAP DRIFT AS YOU TURN IN. KEEP IT SHORT. A LONG SLIDE IS SLOW.'],
            up: ['YOU ARE READY FOR CARS. THEY ARE ROUGHER, BUT THE LINE IS THE SAME.'],
            upWon: ['CHAMPION! NOW THE CARS. THEY ARE ROUGHER, BUT THE LINE IS THE SAME.']
        },
        // What became of the car, by the class that was left behind.
        oldCar: [
            'YOUR OLD CAR IS A COFFEE TABLE NOW. IT NEVER LOOKED BETTER.',
            'A MAN BOUGHT YOUR OLD CAR AND PAID FOR IT IN COINS.',
            'SOMEBODY STOLE YOUR OLD CAR. THE POLICE COULD NOT CATCH IT.',
            'THE CLUB PUT YOUR OLD CAR AT THE GATE AS A WARNING.',
            'YOUR OLD CAR WAS SOLD IN PARTS BEFORE THE ENGINE WAS COLD.',
            'THE INSURANCE MAN SAW YOUR OLD CAR AND CHANGED HIS JOB.',
            'YOUR OLD CAR IS STILL ON THE MOUNTAIN. IT LIKES THE VIEW.',
            'YOUR OLD CAR HANGS UNDER THE ROOF NOW. THE GUESTS LOVE IT.',
            'YOUR OLD CAR BURNED AT THE PARTY. IT WAS A GOOD PARTY.'
        ],
        stay: ['It was not enough this time. You will get there.', 'The car was too slow today. You were not.', 'You get another chance now. Use it.', 'Trying again? Good. It is boring without you.'],
        fall: ['You lost your place up here. Come and take it back.', 'Come back soon. It is boring up here without you.', 'I dropped a class once, too. You can come back from this.'],
        taunts: ['You can look at the back of my car again next time.', 'I brake very late. My mechanic closes his eyes.', 'Thank you for the race. I enjoyed first place.', 'I won, but it was hard work.', 'I was nervous the whole race. Do not tell my sponsor.'],
        grumbles: ['Enjoy it today. Next time I will win.', 'That was really fast. I did not expect it.', 'My brakes stopped working, but I did not.', 'Next time I will bring my good engine.', 'That was only luck. I say that every time I lose.'],
        credits: ['IT ALL STARTED WITH A CAR THAT NOBODY WANTED TO STEAL.', 'IT ENDED IN VEGAS, WITH OUR NAME IN LIGHTS.', 'NO RIVALS WERE HURT. THEIR CARS WERE.', 'THE SPONSORS SAY THEY KNOW NOTHING ABOUT IT.', 'THIS GAME WAS BUILT WITH OLD PARTS AND BORROWED TOOLS.',
            'ORIGINAL GAME MUSIC. INSPIRED BY LITHIUM WAVES.', 'STAY LOUD, BRAKE LATE AND ALWAYS CHECK THE PRICE.', 'RUST TO GLORY', 'THANK YOU FOR PLAYING!'],
        disk: ['PLEASE INSERT DISK 2 OF 11', 'ONLY A JOKE. YOU DO NOT NEED A DISK.'],
        teams: ['RUSTY RAZORS', 'BLACK EXHAUST', 'CHAIN REACTION', 'GRAVEL PUNKS', 'NO BRAKES INC.', 'SCRAP CARTEL', 'OIL AND THUNDER', 'THE LAST GASKET', 'SIDEWAYS MOB', 'RIVET RIOT', 'DEAD BATTERIES',
            'BURNT CLUTCH', 'BOLT CUTTERS', 'HUBCAP HOOLIGANS'],
        drivers: ['TOVE TORQUE', 'SVEN TORCH', 'LINA LIFTOFF', 'MAX MAYHEM', 'ELLA EXHAUST', 'KURT KNUCKLE', 'ÅSA ASPHALT', 'NILS NITRO', 'RITA RIOT', 'GUS GASKET', 'DORIS DIESEL', 'BJÖRN BLAST']
    };

    // ------------------------------------------------------------------ lettering: our own letters, drawn as strokes
    //
    // One skeleton per letter, used three ways: thin and round for reading (`small`), narrow, heavy and cut through like a
    // stencil for signs (`plate` on buttons, `big` for headlines), and bent out of glass tube for neon.
    // A skeleton is a list of lines in a box from 0,0 (top left) to 1,1 (foot of a capital). `r` after a point rounds that
    // corner, `z` closes the line. First come the widths: for reading (capitals 7 high), then for signs (capitals 11 high).
    // `!` cuts slanted ends off level with the line. `c` and `s` are the bridges of the stencil: in the centre, at the stem.

    const SKELETON = {
        A: '4.9 7.4 !c -.05,1.12 .4,0 .6,0 1.05,1.12|.18,.7 .82,.7',
        B: '4.6 7.2 s 0,0 .94,0r .94,.48r 0,.48|0,.48 1,.48r 1,1r 0,1|0,0 0,1',
        C: '4.5 7 c 1,.24 1,0r 0,0r 0,1r 1,1r 1,.76',
        D: '4.7 7.2 s 0,0 1,0r 1,1r 0,1 z',
        E: '4 6.2 s 1,0 0,0 0,1 1,1|0,.49 .86,.49',
        F: '3.9 6.2 s 1,0 0,0 0,1|0,.51 .84,.51',
        G: '4.7 7.2 - 1,.14 1,0r 0,0r 0,1r 1,1r 1,.56 .6,.56',
        H: '4.7 7.2 c 0,0 0,1|1,0 1,1|0,.49 1,.49',
        I: '1.2 2.4 - .5,0 .5,1',
        J: '3.8 6.4 - 1,0 1,1r 0,1r 0,.74',
        K: '4.7 7.4 !s 0,0 0,1|1.06,-.12 .06,.6|.34,.36 1.06,1.12',
        L: '3.8 6 s 0,0 0,1 1,1',
        M: '5.8 9.4 ! 0,1 0,0 .5,.66 1,0 1,1',
        N: '4.8 7.4 ! 0,1 0,0 1,1 1,0',
        O: '4.8 7.2 c .5,0 1,0r 1,1r 0,1r 0,0r z',
        P: '4.6 7.1 s 0,1 0,0 1,0r 1,.55r 0,.55',
        Q: '4.9 7.3 !c .5,0 1,0r 1,1r 0,1r 0,0r z|.58,.66 1.06,1.1',
        R: '4.7 7.2 !s 0,1 0,0 1,0r 1,.54r 0,.54|.5,.54 1.04,1.12',
        S: '4.5 7 - 1,.17 1,0r 0,0r 0,.49r 1,.49r 1,1r 0,1r 0,.83',
        T: '4.4 6.8 - 0,0 1,0|.5,0 .5,1',
        U: '4.7 7.2 c 0,0 0,1r 1,1r 1,0',
        V: '4.8 7.4 ! -.05,-.12 .42,1 .58,1 1.05,-.12',
        W: '6.6 10.4 ! -.03,-.12 .22,1 .5,.1 .78,1 1.03,-.12',
        X: '4.8 7.4 ! -.07,-.12 1.07,1.12|1.07,-.12 -.07,1.12',
        Y: '4.8 7.4 ! -.07,-.12 .5,.56 1.07,-.12|.5,.56 .5,1',
        Z: '4.5 6.8 - 0,0 1,0 0,1 1,1',
        a: '4.2 0 - .06,.29 1,.29r 1,1|1,.62 0,.62r 0,1r 1,1',
        b: '4.3 0 - 0,0 0,1 1,1r 1,.29r 0,.29',
        c: '3.9 0 - 1,.45 1,.29r 0,.29r 0,1r 1,1r 1,.84',
        d: '4.3 0 - 1,0 1,1 0,1r 0,.29r 1,.29',
        e: '4.3 0 - 0,.65 1,.65 1,.29r 0,.29r 0,1r .96,1',
        f: '2.9 0 - .35,1 .35,0r 1,0|0,.29 .92,.29',
        g: '4.3 0 - 1,1 0,1r 0,.29r 1,.29 1,1.3r .06,1.3',
        h: '4.3 0 - 0,0 0,1|0,.29 1,.29r 1,1',
        i: '1.2 0 - .5,.29 .5,1|.5,-.02 .5,.01',
        j: '2.3 0 - 1,.29 1,1.3r 0,1.3|1,-.02 1,.01',
        k: '4 0 - 0,0 0,1|.94,.31 .06,.72|.36,.6 .96,1',
        l: '2.1 0 - 0,0 0,1r 1,1',
        m: '6.4 0 - 0,1 0,.29 .5,.29r .5,1|.4,.29 1,.29r 1,1',
        n: '4.3 0 - 0,1 0,.29 1,.29r 1,1',
        o: '4.3 0 - .5,.29 1,.29r 1,1r 0,1r 0,.29r z',
        p: '4.3 0 - 0,1.3 0,.29 1,.29r 1,1r 0,1',
        q: '4.3 0 - 1,1.3 1,.29 0,.29r 0,1r 1,1',
        r: '3.1 0 - 0,1 0,.29 1,.29',
        s: '3.9 0 - .96,.29 0,.29r 0,.645r 1,.645r 1,1r .04,1',
        t: '3 0 - .35,.03 .35,1r 1,1|0,.29 .95,.29',
        u: '4.3 0 - 0,.29 0,1r 1,1|1,.29 1,1',
        v: '4.2 0 - 0,.29 .5,1 1,.29',
        w: '5.8 0 - 0,.29 .25,1 .5,.4 .75,1 1,.29',
        x: '4.2 0 - .02,.29 .98,1|.98,.29 .02,1',
        y: '4.3 0 - 0,.29 0,1r 1,1|1,.29 1,1.3r .06,1.3',
        z: '3.9 0 - 0,.29 1,.29 0,1 1,1',
        0: '4.6 7.2 c .5,0 1,0r 1,1r 0,1r 0,0r z',
        1: '4.6 7.2 - .12,.2 .56,0 .56,1|.12,1 1,1',
        2: '4.6 7.2 - 0,.24 0,0r 1,0r 1,.46r 0,1 1,1',
        3: '4.6 7.2 - 0,.22 0,0r 1,0r 1,.48r .4,.48|.4,.48 1,.48r 1,1r 0,1r 0,.78',
        4: '4.6 7.2 ! 1,.74 0,.74 .72,-.06|.76,.3 .76,1',
        5: '4.6 7.2 - .96,0 .04,0 .04,.42 1,.42r 1,1r 0,1r 0,.8',
        6: '4.6 7.2 c 1,.2 1,0r 0,0r 0,1r 1,1r 1,.45r 0,.45',
        7: '4.6 7.2 ! 0,0 1,0 .36,1.12',
        8: '4.6 7.2 c .5,0 .96,0r .96,.47r .04,.47r .04,0r z|.5,.47 1,.47r 1,1r 0,1r 0,.47r z',
        9: '4.6 7.2 c 0,.8 0,1r 1,1r 1,0r 0,0r 0,.55r 1,.55',
        '.': '1.3 2.4 - .5,.98 .5,1',
        ',': '1.7 2.8 - .9,.98 .3,1.2',
        ':': '1.3 2.4 - .5,.4 .5,.42|.5,.98 .5,1',
        ';': '1.7 2.8 - .9,.4 .9,.42|.9,.98 .3,1.2',
        '!': '1.3 2.9 w .5,0 .5,.66|.5,.98 .5,1',
        '?': '4.2 6.6 - 0,.22 0,0r 1,0r 1,.44r .5,.44r .5,.53|.5,.98 .5,1',
        '\'': '1.2 2.4 - .5,0 .5,.22',
        '"': '2.9 5.4 - 0,0 0,.22|1,0 1,.22',
        '(': '2 3.8 - 1,-.06 0,.2r 0,.84r 1,1.1',
        ')': '2 3.8 - 0,-.06 1,.2r 1,.84r 0,1.1',
        '[': '2 3.8 - 1,-.04 0,-.04 0,1.08 1,1.08',
        ']': '2 3.8 - 0,-.04 1,-.04 1,1.08 0,1.08',
        '-': '2.9 4.6 - 0,.54 1,.54',
        '+': '4.4 6.8 - 0,.54 1,.54|.5,.22 .5,.86',
        '=': '4.2 6.6 - 0,.38 1,.38|0,.7 1,.7',
        '/': '3.8 6 - 1,-.03 0,1.05',
        '\\': '3.8 6 - 0,-.03 1,1.05',
        '_': '4.4 7 - 0,1.16 1,1.16',
        '%': '6 9.6 - .9,0 .1,1|.12,0 .3,0r .3,.34r 0,.34r 0,0r z|.85,.66 1,.66r 1,1r .7,1r .7,.66r z',
        '#': '5 7.8 - .34,0 .2,1|.84,0 .7,1|0,.32 1,.32|0,.68 1,.68',
        '&': '5 7.8 - 1,1 .14,.3 .14,0r .74,0r .74,.32r 0,.62r 0,1r .72,1r .98,.62',
        '*': '4 6 - .5,.12 .5,.7|0,.26 1,.56|1,.26 0,.56',
        '$': '4.6 7.2 - 1,.22 1,.06r 0,.06r 0,.49r 1,.49r 1,.94r 0,.94r 0,.78|.5,-.1 .5,1.1',
        '<': '3.8 6 - 1,.2 0,.54 1,.88',
        '>': '3.8 6 - 0,.2 1,.54 0,.88',
        '|': '1.2 2.4 - .5,-.05 .5,1.1',
        '~': '4.4 7 - 0,.62 .28,.44r .7,.64r 1,.46',
        '^': '3.8 6 - 0,.3 .5,0 1,.3',
        '@': '6 9.6 - .72,.7 .72,.36r .3,.36r .3,.7r 1,.7r 1,0r 0,0r 0,1r .84,1',
        '{': '2.4 4 - 1,-.04 .45,-.04r .45,.52 0,.52|.45,.52 .45,1.08r 1,1.08',
        '}': '2.4 4 - 0,-.04 .55,-.04r .55,.52 1,.52|.55,.52 .55,1.08r 0,1.08',
        '\u00b0': '2.6 4.4 - .5,0 1,0r 1,.3r 0,.3r 0,0r z',
        '\u00b7': '1.3 2.4 - .5,.5 .5,.52',
        '\u00d7': '3.8 6 - 0,.3 1,.82|1,.3 0,.82',
        '\u20ac': '4.8 7.4 - 1,.2 1,0r .2,0r .2,1r 1,1r 1,.8|0,.38 .76,.38|0,.62 .76,.62',
        '\u00a3': '4.6 7.2 - 1,.22 1,0r .25,0r .25,1|0,1 1,1|0,.52 .75,.52',
        '\u00c6': '6.6 10.4 ! -.04,1.12 .42,0 1,0|.55,0 .55,1 1,1|.55,.49 .92,.49|.2,.7 .55,.7',
        '\u00e6': '6.6 0 - .04,.29 .5,.29r .5,1|.5,.65 0,.65r 0,1r .96,1|.5,.65 1,.65 1,.29r .5,.29r',
        '\u0152': '6.8 10.6 - 1,0 0,0r 0,1r 1,1|.52,0 .52,1|.52,.49 .92,.49',
        '\u0153': '6.8 0 - .5,.29 0,.29r 0,1r .96,1|.5,.29 .5,1|.5,.65 1,.65 1,.29r .5,.29',
        '\u00df': '4.5 0 - 0,1 0,0r .85,0r .85,.44r .5,.44|.5,.44 1,.44r 1,1r .4,1',
        '\u0141': '4.2 6.4 - .2,0 .2,1 1,1|0,.62 .62,.38',
        '\u0142': '2.6 0 - .5,0 .5,1|0,.64 1,.36',
        '\u00d8': '4.9 7.4 - .5,0 1,0r 1,1r 0,1r 0,0r z|.08,.94 .92,.06',
        '\u00f8': '4.4 0 - .5,.29 1,.29r 1,1r 0,1r 0,.29r z|.05,1 .95,.29',
        '\u0110': '5 7.6 - .15,0 1,0r 1,1r .15,1 z|0,.49 .55,.49',
        '\u0111': '4.6 0 - .85,0 .85,1 0,1r 0,.29r .85,.29|.45,.13 1,.13',
        '\u00de': '4.5 7 - 0,0 0,1|0,.24 1,.24r 1,.76r 0,.76',
        '\u00fe': '4.3 0 - 0,0 0,1.3|0,.29 1,.29r 1,1r 0,1',
        '\u00f0': '4.3 0 - .5,.36 1,.36r 1,1r 0,1r 0,.36r z|1,.6 1,.3r .3,0|.3,.24 .9,.04',
        '\u0131': '1.2 0 - .5,.29 .5,1'
    };
    SKELETON['\u00d0'] = SKELETON['\u0110'];
    const SAME_AS = { '\u2019': '\'', '\u2018': '\'', '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2022': '\u00b7', '\u00a0': ' ', '`': '\'' };

    // Marks over and under letters, measured in capital heights from the middle of the letter and from its top.
    // They follow the combining characters of Unicode, so every letter of Europe comes out of a few lines.
    const MARKS = {
        '\u0300': '-.12,-.38 .06,-.2', '\u0301': '.12,-.38 -.06,-.2', '\u0302': '-.18,-.2 0,-.37 .18,-.2', '\u0303': '-.22,-.2 -.1,-.34r .1,-.2r .22,-.34',
        '\u0304': '-.2,-.27 .2,-.27', '\u0306': '-.2,-.38 -.2,-.2r .2,-.2r .2,-.38', '\u0307': '0,-.28 0,-.26', '\u0308': '-.18,-.28 -.18,-.26|.18,-.28 .18,-.26',
        '\u030a': '0,-.44 .13,-.44r .13,-.2r -.13,-.2r -.13,-.44r z', '\u030b': '-.02,-.38 -.16,-.2|.22,-.38 .08,-.2', '\u030c': '-.18,-.37 0,-.2 .18,-.37',
        '\u0327': '.02,1 .06,1.2r -.14,1.24', '\u0328': '.22,1 .06,1.22r .24,1.24', '\u0326': '.04,1.16 -.06,1.32'
    };

    // height = capitals, line = distance between two lines, round = largest corner radius, gap and space between letters and words
    const TYPE = {
        small: { height: 7, stroke: 1.12, gap: 1.1, space: 2.9, line: 10, round: 2.2, wide: 0 },
        plate: { height: 8.5, stroke: 1.95, gap: 1.05, space: 3, line: 11, round: 1.9, wide: 1, scale: 8.5 / 11 },
        big: { height: 11, stroke: 2.5, gap: 1.35, space: 4, line: 15, round: 2.5, wide: 1, scale: 1 }
    };

    const letters = new Map();
    const strokes = str => str.split('|').map(part => {
        const points = part.trim().split(' ');
        const closed = points[points.length - 1] === 'z';
        if (closed) points.pop();
        return { closed, points: points.map(p => ({ x: parseFloat(p), y: parseFloat(p.split(',')[1]), r: p.endsWith('r') })) };
    });
    function letterOf(ch, heavy) {
        const key = ch + (heavy ? 1 : 0);
        let g = letters.get(key);
        if (g) return g;
        let base = SAME_AS[ch] || ch;
        if (heavy) base = base.toUpperCase()[0];
        const marks = [];
        if (!SKELETON[base]) {
            const parts = [...base.normalize('NFD')];
            base = SKELETON[parts[0]] ? parts[0] : '?';
            parts.slice(1).forEach(m => { if (MARKS[m]) marks.push(...strokes(MARKS[m]).map(l => ({ ...l, low: m >= '\u0326' && m <= '\u0328' }))); });
        }
        const top = /[a-zæœøđðþß]/.test(base) && !/[bdfhklt]/.test(base) ? 0.29 : 0;
        // A dot gives way to an accent.
        const said = SKELETON[marks.some(m => !m.low) && base === 'i' ? '\u0131' : base].split(' ');
        g = { w: Number(said[heavy ? 1 : 0]) || Number(said[0]) * 1.5, how: said[2], lines: strokes(said.slice(3).join(' ')), marks, top };
        letters.set(key, g);
        return g;
    }

    // Adds the lines of one letter to the path. The skeleton lies half a stroke inside the box, so the ink fills it exactly.
    function trace(c, g, x, y, w, height, stroke, round) {
        const px = v => x + stroke / 2 + v * (w - stroke);
        const py = v => y + stroke / 2 + v * (height - stroke);
        const run = (list, fx, fy) => list.forEach(({ closed, points }) => {
            points.forEach((p, i) => {
                const next = points[(i + 1) % points.length];
                if (i === 0) c.moveTo(fx(p.x), fy(p.y));
                else if (p.r && (closed || i < points.length - 1)) {
                    const before = points[i - 1];
                    // Two round corners share the line between them.
                    const reach = q => Math.hypot(fx(q.x) - fx(p.x), fy(q.y) - fy(p.y)) * (q.r ? 0.5 : 1);
                    c.arcTo(fx(p.x), fy(p.y), fx(next.x), fy(next.y), Math.min(round, reach(before), reach(next)));
                } else c.lineTo(fx(p.x), fy(p.y));
            });
            if (closed) c.closePath();
        });
        run(g.lines, px, py);
        const mid = x + w / 2;
        run(g.marks.filter(m => !m.low), v => mid + v * height, v => y + (g.top + v) * height);
        run(g.marks.filter(m => m.low), v => mid + v * height, v => y + v * height);
    }

    const typeOf = o => TYPE[o && o.font] || TYPE.small;
    // In a very small window one pixel is all there is, and then letters made for whole pixels are the sharpest.
    const coarse = o => RTG.screens.density < 2 && typeOf(o) === TYPE.small;

    const widths = new Map();
    function width(str, o) {
        if (coarse(o)) return RTG.art.textWidth(str, o || {});
        const f = typeOf(o);
        const key = f.height + '|' + str;
        let w = widths.get(key);
        if (w === undefined) {
            w = 0;
            for (const ch of String(str)) w += ch === ' ' ? f.space : letterOf(ch, f.wide).w * (f.wide ? f.scale : 1) + f.gap;
            w = Math.max(0, w - f.gap);
            if (widths.size > 3000) widths.clear();
            widths.set(key, w);
        }
        return Math.ceil(w * (o && o.scale || 1));
    }

    const PAINT = {
        chrome: ['#f2eee2', '#cfc8b8', '#8d8576'], steel: ['#f2eee2', '#cfc8b8', '#8d8576'], gold: ['#ffeeaa', '#f2b530', '#a5640f'],
        silver: ['#f4f4f8', '#bfc2cc', '#6f7484'], bronze: ['#f6d2a4', '#c57f3c', '#6e3a14'], fire: ['#ffe890', '#ff8a1c', '#b2200c']
    };

    // A drawn line of text. Every line is kept as a picture in the pixels of the screen; the oldest ones go first.
    const written = new Map();
    const EDGE = 5; // room around the letters for marks, shadow and dirt
    function lettering(str, o) {
        const f = typeOf(o);
        const d = RTG.screens.density * (o.scale || 1);
        const key = [f.height, d, o.color, o.gradient, o.shadow, o.raw, str].join('|');
        let img = written.get(key);
        if (img) {
            written.delete(key);
            written.set(key, img);
            return img;
        }
        const w = width(str, { font: o.font }) + 2 * EDGE;
        const h = f.height + 2 * EDGE;
        img = document.createElement('canvas');
        img.width = Math.ceil(w * d);
        img.height = Math.ceil(h * d);
        img.hd = d;
        const c = img.getContext('2d');
        c.scale(d, d);
        c.lineJoin = 'miter';
        c.miterLimit = 3;
        c.lineCap = 'square';
        c.lineWidth = f.stroke;
        // Headlines lean into the corner.
        const bold = f === TYPE.big;
        if (bold) c.transform(1, 0, -0.16, 1, 0.16 * (EDGE + f.height * 0.5), 0);
        const paint = PAINT[o.gradient] || (Array.isArray(o.gradient) ? o.gradient : null);
        c.strokeStyle = o.color || '#ffffff';
        if (paint) {
            const fill = c.createLinearGradient(0, EDGE, 0, EDGE + f.height);
            paint.forEach((stop, i) => fill.addColorStop(i / Math.max(1, paint.length - 1), stop));
            c.strokeStyle = fill;
        }
        const each = visit => {
            let x = EDGE;
            for (const ch of str) {
                if (ch === ' ') { x += f.space; continue; }
                const g = letterOf(ch, f.wide);
                const gw = g.w * (f.wide ? f.scale : 1);
                visit(g, x, gw);
                x += gw + f.gap;
            }
        };
        each((g, x, gw) => {
            const level = g.how.includes('!');
            if (level) {
                const over = g.marks.length ? 4 : 0;
                c.save();
                c.beginPath();
                c.rect(x - 2, EDGE - over, gw + 4, f.height + over);
                c.clip();
            }
            c.beginPath();
            if (g.how.includes('w') && f.wide) {
                // A heavy exclamation mark is a wedge well clear of its dot, or it would read as an I.
                const mid = x + gw / 2;
                const half = f.stroke / 2;
                const foot = EDGE + f.height;
                [[-half * 1.12, EDGE], [half * 1.12, EDGE], [half * 0.5, foot - f.stroke * 1.75], [-half * 0.5, foot - f.stroke * 1.75]].forEach(([dx, y], i) => c[i ? 'lineTo' : 'moveTo'](mid + dx, y));
                c.closePath();
                c.rect(mid - half * 0.9, foot - f.stroke * 0.92, half * 1.8, f.stroke * 0.92);
                c.fillStyle = c.strokeStyle;
                c.fill();
                return;
            }
            trace(c, g, x, EDGE, gw, f.height, f.stroke, f.round);
            c.stroke();
            if (level) c.restore();
        });
        if (f.wide && o.raw !== true) {
            // The bridges that hold a stencil together. Then paint that has been outside: worn off in spots.
            const slot = f.stroke * 0.27;
            each((g, x, gw) => {
                if (g.how.includes('c')) c.clearRect(x + (gw - slot) / 2, EDGE - 0.5, slot, f.height + 1);
                if (g.how.includes('s')) c.clearRect(x + f.stroke - slot * 0.2, EDGE - 0.5, slot, f.height + 1);
            });
            c.globalCompositeOperation = 'destination-out';
            c.globalAlpha = 0.75;
            grit(c, 'chips', w, h, str.length * 7 + str.charCodeAt(0), Math.max(4, d));
            c.globalAlpha = 1;
        }
        if (o.shadow !== false) {
            // Under the letters: a tight dark edge and a softer shadow down to the right. This keeps them readable on any picture.
            const ink = document.createElement('canvas');
            ink.width = img.width;
            ink.height = img.height;
            const under = ink.getContext('2d');
            if (bold) {
                // Cut out of thick plate: the side of the letters, darker further back.
                for (let k = 1.5; k > 0; k -= Math.max(0.09, 1.4 / d)) {
                    under.shadowColor = k > 1.15 ? '#120605' : k > 0.45 ? '#3d150a' : '#6d2a10';
                    under.shadowOffsetX = k * d;
                    under.shadowOffsetY = k * 1.2 * d;
                    under.drawImage(img, 0, 0);
                }
            }
            under.shadowColor = typeof o.shadow === 'string' ? o.shadow : '#000008';
            under.globalCompositeOperation = 'destination-over';
            for (const [blur, dx, dy] of [[0.35, 0.3, 0.45], [f.wide ? 1.6 : 1, 0.6, 0.9], [f.wide ? 1.6 : 0.8, 0, 0]]) {
                under.shadowBlur = blur * d;
                under.shadowOffsetX = dx * d;
                under.shadowOffsetY = dy * d;
                under.drawImage(img, 0, 0);
            }
            c.setTransform(d, 0, 0, d, 0, 0);
            c.globalCompositeOperation = 'destination-over';
            c.drawImage(ink, 0, 0, img.width / d, img.height / d);
        }
        if (written.size > 500) written.delete(written.keys().next().value);
        written.set(key, img);
        return img;
    }

    // y is the top of the capitals. A line break starts a new line.
    function text(ctx, str, x, y, o = {}) {
        o = { color: INK, shadow: true, ...o };
        if (coarse(o)) { RTG.art.text(ctx, str, Math.round(x), Math.round(y), o); return; }
        const f = typeOf(o);
        const scale = o.scale || 1;
        const smooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        String(str).split('\n').forEach((line, i) => {
            if (!line.trim()) return;
            const w = width(line, o);
            const left = Math.round(o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x);
            const img = lettering(line, o);
            ctx.drawImage(img, crisp(left - EDGE * scale), crisp(Math.round(y) + (i * f.line - EDGE) * scale), img.width / img.hd * scale, img.height / img.hd * scale);
        });
        ctx.imageSmoothingEnabled = smooth;
    }

    // ------------------------------------------------------------------ dirt: large pictures of wear that everything is cut from

    // Always the same "random" numbers, so that nothing flickers and every start looks alike.
    function dice(seed) {
        let s = Math.abs(Math.round(seed * 7919 + 17)) % 2147483648;
        return () => {
            s = (Math.imul(s, 1103515245) + 12345) & 2147483647;
            return (s >>> 8) / 8388608;
        };
    }

    const GRIT = 512;
    const grits = {};
    function makeGrits() {
        // Soft random hills, smooth over `sx` by `sy` pixels, that repeat at the edges.
        const hills = (sx, sy, seed) => {
            const cols = Math.max(1, Math.round(GRIT / sx));
            const rows = Math.max(1, Math.round(GRIT / sy));
            const grid = Float32Array.from({ length: cols * rows }, dice(seed));
            const ease = v => v * v * (3 - 2 * v);
            return (x, y) => {
                const gx = x * cols / GRIT;
                const gy = y * rows / GRIT;
                const x0 = Math.floor(gx);
                const y0 = Math.floor(gy);
                const fx = ease(gx - x0);
                const fy = ease(gy - y0);
                const upper = (y0 % rows) * cols;
                const lower = ((y0 + 1) % rows) * cols;
                const left = x0 % cols;
                const right = (x0 + 1) % cols;
                return (grid[upper + left] * (1 - fx) + grid[upper + right] * fx) * (1 - fy) + (grid[lower + left] * (1 - fx) + grid[lower + right] * fx) * fy;
            };
        };
        const make = (name, pixel) => {
            const img = document.createElement('canvas');
            img.width = img.height = GRIT;
            const c = img.getContext('2d');
            const data = c.createImageData(GRIT, GRIT);
            for (let y = 0, i = 0; y < GRIT; y++) for (let x = 0; x < GRIT; x++, i += 4) pixel(x, y).forEach((v, k) => { data.data[i + k] = v; });
            c.putImageData(data, 0, 0);
            grits[name] = img;
            return c;
        };
        const broad = hills(170, 128, 3);
        const patch = hills(57, 43, 5);
        const small = hills(20, 17, 7);
        const fine = hills(6, 5, 11);
        const dust = hills(2, 2, 13);
        const brush = hills(128, 2, 17);
        const long = hills(256, 5, 19);
        // Brushed steel: light and dark on a transparent ground, for any colour below.
        const steel = make('steel', (x, y) => {
            const v = (brush(x, y) - 0.5) * 0.5 + (long(x, y) - 0.5) * 0.4 + (patch(x, y) - 0.5) * 0.7 + (broad(x, y) - 0.5) * 0.5 + (dust(x, y) - 0.5) * 0.22;
            return v > 0 ? [190, 196, 214, v * 210] : [0, 0, 8, -v * 520];
        });
        const roll = dice(23);
        for (let i = 0; i < 90; i++) {
            const x = roll() * GRIT;
            const y = roll() * GRIT;
            const far = 14 + roll() * 90;
            const turn = (roll() - 0.5) * 0.7;
            for (const [shift, tint] of [[0, 'rgba(205,210,225,' + (0.12 + roll() * 0.3) + ')'], [1, 'rgba(0,0,6,0.4)']]) {
                steel.strokeStyle = tint;
                steel.lineWidth = 0.7;
                steel.beginPath();
                steel.moveTo(x, y + shift);
                steel.lineTo(x + far, y + shift + far * turn);
                steel.stroke();
            }
        }
        // Rust: thick in the middle of a patch, freckled round it.
        make('rust', (x, y) => {
            const v = broad(x, y) * 0.35 + patch(y, x) * 0.35 + small(x, y) * 0.3 + (fine(x, y) - 0.5) * 0.3 + (dust(x, y) - 0.5) * 0.2;
            const a = clamp((v - 0.5) * 7, 0, 1);
            const deep = clamp((v - 0.56) * 5, 0, 1);
            const grain = 0.75 + dust(y, x) * 0.5;
            return [(150 - deep * 82) * grain, (76 - deep * 46) * grain, (34 - deep * 20) * grain, a * 235];
        });
        // Where paint has come off: small sharp flakes and freckles.
        make('chips', (x, y) => {
            const v = small(y, x) * 0.5 + fine(x, y) * 0.35 + patch(x, y) * 0.3 + (dust(x, y) - 0.5) * 0.12;
            return [0, 0, 0, clamp((v - 0.77) * 14, 0, 1) * 255];
        });
        // Soot and oil: large and soft.
        make('soot', (x, y) => {
            const v = broad(y, x) * 0.5 + patch(x, y) * 0.35 + small(x, y) * 0.15;
            return [3, 3, 8, clamp((v - 0.42) * 2.6, 0, 1) * 225];
        });
        // Chalk and old paint on a rough ground.
        make('worn', (x, y) => {
            const v = fine(x, y) * 0.5 + dust(x, y) * 0.35 + small(y, x) * 0.3;
            return [0, 0, 0, clamp((v - 0.5) * 3.4, 0, 1) * 235];
        });
    }
    // Lays a cut of one of those pictures over w by h, from a place that depends on `seed`. `size` = its pixels per layout pixel.
    function grit(c, name, w, h, seed, size = 4) {
        if (!grits.steel) makeGrits();
        const step = GRIT / size;
        const from = -((seed * 53) % step);
        const above = -((seed * 31) % step);
        const smooth = c.imageSmoothingEnabled;
        c.imageSmoothingEnabled = true;
        for (let y = above; y < h; y += step) for (let x = from; x < w; x += step) c.drawImage(grits[name], x, y, step, step);
        c.imageSmoothingEnabled = smooth;
    }

    // Paints a dirt picture only near the edges of a w by h plate, about `deep` pixels in, where weather gets at metal first.
    function gritEdge(c, name, w, h, seed, deep, alpha = 1) {
        const d = RTG.screens.density;
        const img = document.createElement('canvas');
        img.width = Math.ceil(w * d);
        img.height = Math.ceil(h * d);
        const e = img.getContext('2d');
        e.scale(d, d);
        grit(e, name, w, h, seed);
        e.globalCompositeOperation = 'destination-out';
        // Only the soft shadow of a box outside the picture falls into it.
        e.shadowColor = '#000';
        e.shadowBlur = deep * d * 1.5;
        e.shadowOffsetX = 4000;
        e.fillRect(deep - 4000 / d, deep * 0.8, w - 2 * deep, h - 1.8 * deep);
        c.save();
        c.globalAlpha = alpha;
        c.drawImage(img, 0, 0, img.width / d, img.height / d);
        c.restore();
    }

    // ------------------------------------------------------------------ drawing kit

    // Shortens a text to what fits, so long names can never run into the next column.
    function fit(str, max, o) {
        str = String(str);
        if (width(str, o) <= max) return str;
        while (str.length > 1 && width(str + '.', o) > max) str = str.slice(0, -1).trimEnd();
        return str + '.';
    }

    function wrap(str, max, lines, o) {
        const out = [];
        let line = '';
        for (const word of String(str).split(' ')) {
            const longer = line ? line + ' ' + word : word;
            if (line && width(longer, o) > max) { out.push(line); line = word; } else line = longer;
        }
        out.push(line);
        if (lines && out.length > lines) out.splice(lines - 1, out.length, fit(out.slice(lines - 1).join(' '), max, o));
        return out.map(l => fit(l, max, o));
    }

    // Big text at the largest size that fits.
    function headline(ctx, str, x, y, max, o = {}) {
        const big = { font: 'big', align: 'center', gradient: ['#fff2cf', '#f0b04a', '#b5501a'], ...o };
        for (let scale = o.scale || 2; scale >= 1; scale--) {
            if (width(str, { ...big, scale }) <= max) { text(ctx, str, x, y, { ...big, scale }); return; }
        }
        text(ctx, fit(str, max, { align: 'center' }), x, y + 3, { align: 'center', color: GOLD });
    }


    // Pictures come in different densities: `hd` pixels per pixel of our layout (1 when missing). Everything here counts
    // in layout pixels, so sizes are always asked for with these two.
    const wide = img => img.width / (img.hd || 1);
    const high = img => img.height / (img.hd || 1);
    function put(ctx, img, x, y, w = wide(img), h = high(img)) {
        const natural = w === wide(img) && h === high(img);
        if (RTG.blit && natural && RTG.screens.density === RTG.HD) { RTG.blit(ctx, img, x, y); return; }
        // In a small window, or for a picture at another size, a fine picture has to be smoothed.
        ctx.imageSmoothingEnabled = (img.hd || 1) > 1;
        ctx.drawImage(img, x, y, w, h);
        ctx.imageSmoothingEnabled = false;
    }

    // A car beside the settings: in the middle of `room` pixels, made smaller if it is longer than that.
    function park(ctx, img, x, floor, room) {
        const scale = Math.min(1, room / wide(img));
        put(ctx, img, Math.round(x + (room - wide(img) * scale) / 2), Math.round(floor - high(img) * scale), wide(img) * scale, high(img) * scale);
    }

    function hot(G, id, x, y, w, h, label, main) {
        G.hots.push({ id, x, y, w, h, label, main });
        return G.focus === id;
    }

    const blink = (G, rate = 2) => G.reducedMotion() || Math.floor(G.time * rate * 2) % 2 === 0;


    // All colours sit on the Amiga's 12-bit grid (#rgb), like the artwork.
    const METAL = {
        ink: '#001', well: '#112', wellLow: '#223',
        // hi = lit edge (top, left), lo = shaded edge (bottom, right), lip = thick lower edge, face = bands from top to bottom
        // Steel in a dark room: near black, and only the edges catch some light. The marked plate glows like hot iron.
        steel: { hi: '#667', lo: '#001', lip: '#112', face: ['#334', '#2a2a38', '#223', '#1b1b28'] },
        lit: { hi: '#fd8', lo: '#400', lip: '#610', face: ['#e72', '#d50', '#b40', '#830'] },
        cell: { hi: '#445', lo: '#001', lip: '#112', face: ['#223', '#223', '#1a1a26', '#112'] },
        off: { hi: '#334', lo: '#001', lip: '#001', face: ['#112', '#112', '#112', '#112'] },
        up: { hi: '#5b4', lo: '#010', lip: '#021', face: ['#183', '#172', '#061', '#051'] },
        down: { hi: '#d65', lo: '#200', lip: '#300', face: ['#a22', '#911', '#711', '#600'] }
    };

    // Lighter (k > 0) or darker (k < 0) version of a colour, snapped to 12 bits.
    function tone(hex, k) {
        if (hex.length === 4) hex = '#' + [...hex.slice(1)].map(d => d + d).join('');
        const to = k > 0 ? 255 : 0;
        return '#' + [1, 3, 5].map(i => {
            const v = parseInt(hex.slice(i, i + 2), 16);
            return Math.round((v + (to - v) * Math.abs(k)) / 17).toString(16);
        }).join('');
    }

    // Finished plates, signs and frames, kept in the pixels of the screen. The oldest ones go first when they take too much room.
    const plates = new Map();
    let platePixels = 0;
    function kept(key, w, h, paint) {
        const d = RTG.screens.density;
        key += '@' + d;
        let img = plates.get(key);
        if (img) {
            plates.delete(key);
            plates.set(key, img);
            return img;
        }
        img = document.createElement('canvas');
        img.width = Math.max(1, Math.round(w * d));
        img.height = Math.max(1, Math.round(h * d));
        img.hd = d;
        const c = img.getContext('2d');
        c.scale(d, d);
        paint((fill, x, y, bw = 1, bh = 1) => { c.fillStyle = fill; c.fillRect(x, y, bw, bh); }, c);
        platePixels += img.width * img.height;
        for (const [old, was] of plates) {
            if (platePixels < 18e6) break;
            platePixels -= was.width * was.height;
            plates.delete(old);
        }
        plates.set(key, img);
        return img;
    }
    // Puts a finished piece in its place, on whole pixels of the screen. With `whole` the picture is that long and only its first `w` show.
    const crisp = v => Math.round(v * RTG.screens.density) / RTG.screens.density;
    const lay = (ctx, key, x, y, w, h, paint, whole = 0) => {
        const img = kept(key, whole || w, h, paint);
        if (whole) ctx.drawImage(img, 0, 0, w * img.hd, img.height, crisp(x), crisp(y), w, img.height / img.hd);
        else ctx.drawImage(img, crisp(x), crisp(y), img.width / img.hd, img.height / img.hd);
    };

    // A sheet cut by hand: the corners are taken off, none of them alike.
    function sheet(c, w, h, inset, seed) {
        const roll = dice(seed + 5);
        const cut = Math.min(2.2, h * 0.14);
        const [a, b, e, f] = [0, 0, 0, 0].map(() => cut * (0.45 + roll() * 0.75));
        const [l, t, r, u] = [inset, inset, w - inset, h - inset];
        c.beginPath();
        c.moveTo(l + a, t);
        c.lineTo(r - b, t);
        c.lineTo(r, t + b);
        c.lineTo(r, u - e);
        c.lineTo(r - e, u);
        c.lineTo(l + f, u);
        c.lineTo(l, u - f);
        c.lineTo(l, t + a);
        c.closePath();
    }

    // A domed rivet with its own shadow, and the rust that has run down from it.
    function rivet(c, x, y, r = 1.1, seed = 1) {
        const run = c.createLinearGradient(0, y, 0, y + r * 6);
        run.addColorStop(0, 'rgba(120,58,22,0.6)');
        run.addColorStop(1, 'rgba(90,40,16,0)');
        c.fillStyle = run;
        c.fillRect(x - r * 0.7, y, r * (1 + seed % 3 * 0.25), r * (3 + seed % 4));
        c.fillStyle = 'rgba(0,0,6,0.75)';
        c.beginPath();
        c.arc(x + r * 0.3, y + r * 0.4, r * 1.25, 0, 7);
        c.fill();
        const dome = c.createRadialGradient(x - r * 0.4, y - r * 0.5, 0, x, y, r);
        dome.addColorStop(0, '#c9c6c4');
        dome.addColorStop(0.4, '#77747a');
        dome.addColorStop(1, '#25242c');
        c.fillStyle = dome;
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.fill();
    }

    // Enamel knocked off the steel: a dark hole with a pale broken edge, rusty in the middle.
    function chip(c, x, y, size, roll) {
        const points = Array.from({ length: 7 }, (_, i) => {
            const a = i / 7 * Math.PI * 2;
            const far = size * (0.45 + roll() * 0.75);
            return [x + Math.cos(a) * far * 1.5, y + Math.sin(a) * far];
        });
        const shape = (dx, dy, k) => {
            c.beginPath();
            points.forEach(([px, py], i) => c[i ? 'lineTo' : 'moveTo'](x + (px - x) * k + dx, y + (py - y) * k + dy));
            c.closePath();
            c.fill();
        };
        c.fillStyle = 'rgba(255,214,170,0.55)';
        shape(0.12, 0.22, 1.16);
        c.fillStyle = '#17151a';
        shape(0, 0, 1);
        c.fillStyle = 'rgba(112,52,22,0.75)';
        shape(0.1, 0.12, 0.6);
    }

    // A small signal lamp behind ribbed glass, lit or dead.
    function lamp(ctx, x, y, w, h, fill) {
        lay(ctx, ['lamp', w, h, fill].join(), x - 2, y - 2, w + 4, h + 4, (box, c) => {
            c.translate(2, 2);
            const dead = !fill;
            box('#000005', -0.4, -0.4, w + 0.8, h + 0.8);
            if (!dead) {
                c.shadowColor = fill;
                c.shadowBlur = 2 * RTG.screens.density;
            }
            box(dead ? '#1d1b22' : fill, 0.2, 0.2, w - 0.4, h - 0.4);
            c.shadowBlur = 0;
            const shine = c.createLinearGradient(0, 0, 0, h);
            shine.addColorStop(0, dead ? 'rgba(180,180,200,0.22)' : 'rgba(255,255,240,0.65)');
            shine.addColorStop(0.45, 'rgba(255,255,255,0)');
            shine.addColorStop(1, 'rgba(0,0,6,0.5)');
            c.fillStyle = shine;
            c.fillRect(0.2, 0.2, w - 0.4, h - 0.4);
        });
    }

    // Yellow and black, only where something is final or dangerous.
    function hazard(ctx, x, y, w) {
        lay(ctx, 'hazard' + w, x, y, w, 4, (box, c) => {
            box('#16140f', 0, 0, w, 4);
            c.fillStyle = '#d99a12';
            for (let i = -4; i < w; i += 8) {
                c.beginPath();
                c.moveTo(i, 4);
                c.lineTo(i + 4, 0);
                c.lineTo(i + 8, 0);
                c.lineTo(i + 4, 4);
                c.fill();
            }
            grit(c, 'soot', w, 4, w);
            c.globalCompositeOperation = 'source-atop';
            c.globalAlpha = 0.8;
            grit(c, 'chips', w, 4, w + 3);
        });
    }

    // Pressure gauge in worn brass, r = 7 to 12, value 0..1. The red zone starts at `zone`; `ghost` is a second, green
    // needle: where the first one will stand after buying.
    function gauge(ctx, x, y, r, value, ghost = null, zone = 0.8) {
        const size = 2 * r + 4;
        lay(ctx, ['gauge', r, zone].join(), x - r - 1.5, y - r - 1.5, size, size, (box, c) => {
            const mid = r + 2;
            const disc = (fill, radius, dx = 0, dy = 0) => {
                c.fillStyle = fill;
                c.beginPath();
                c.arc(mid + dx, mid + dy, radius, 0, 7);
                c.fill();
            };
            disc('rgba(0,0,6,0.7)', r + 0.6, 0.8, 1.1);
            const brass = c.createLinearGradient(mid - r, mid - r, mid + r, mid + r);
            [[0, '#e8bf74'], [0.3, '#9a6a2c'], [0.6, '#4c2e12'], [1, '#8a5c26']].forEach(([at, fill]) => brass.addColorStop(at, fill));
            disc(brass, r + 0.4);
            disc('#0a0705', r - 1.7);
            const paper = c.createRadialGradient(mid - r * 0.3, mid - r * 0.4, 0, mid, mid, r);
            paper.addColorStop(0, '#d9cda8');
            paper.addColorStop(0.7, '#a8956c');
            paper.addColorStop(1, '#5c4a2e');
            disc(paper, r - 2.1);
            const angle = v => (v * 270 - 225) / 180 * Math.PI;
            c.strokeStyle = '#a81e12';
            c.lineWidth = 1.5;
            c.beginPath();
            c.arc(mid, mid, r - 3.1, angle(zone), angle(1));
            c.stroke();
            c.strokeStyle = '#1c130a';
            for (let i = 0; i <= 16; i++) {
                const a = angle(i / 16);
                const inner = r - (i % 2 ? 3.6 : 4.7);
                c.lineWidth = i % 2 ? 0.25 : 0.5;
                c.beginPath();
                c.moveTo(mid + Math.cos(a) * inner, mid + Math.sin(a) * inner);
                c.lineTo(mid + Math.cos(a) * (r - 2.5), mid + Math.sin(a) * (r - 2.5));
                c.stroke();
            }
            c.globalCompositeOperation = 'source-atop';
            c.globalAlpha = 0.65;
            grit(c, 'soot', size, size, r);
            gritEdge(c, 'rust', size, size, r, 3, 0.8);
            // Half a moon of light on the glass.
            c.globalAlpha = 0.2;
            c.fillStyle = '#ffffff';
            c.beginPath();
            c.ellipse(mid - r * 0.2, mid - r * 0.42, r * 0.52, r * 0.26, -0.45, 0, 7);
            c.fill();
        });
        const needle = (at, fill, thick) => {
            const a = (clamp(at, 0, 1) * 270 - 225) / 180 * Math.PI;
            const far = r - 3;
            for (const [dx, dy, paint] of [[0.4, 0.7, 'rgba(0,0,0,0.4)'], [0, 0, fill]]) {
                ctx.fillStyle = paint;
                ctx.beginPath();
                ctx.moveTo(x + 0.5 + dx + Math.cos(a) * far, y + 0.5 + dy + Math.sin(a) * far);
                ctx.lineTo(x + 0.5 + dx + Math.cos(a + 1.9) * thick * 1.6, y + 0.5 + dy + Math.sin(a + 1.9) * thick * 1.6);
                ctx.lineTo(x + 0.5 + dx - Math.cos(a) * 2.6, y + 0.5 + dy - Math.sin(a) * 2.6);
                ctx.lineTo(x + 0.5 + dx + Math.cos(a - 1.9) * thick * 1.6, y + 0.5 + dy + Math.sin(a - 1.9) * thick * 1.6);
                ctx.fill();
            }
        };
        if (ghost !== null) needle(ghost, '#1c7a30', 0.7);
        needle(value, '#8e1409', 0.8);
        ctx.fillStyle = '#20150c';
        ctx.beginPath();
        ctx.arc(x + 0.5, y + 0.5, 1.5, 0, 7);
        ctx.fill();
        ctx.fillStyle = '#c08c42';
        ctx.beginPath();
        ctx.arc(x + 0.3, y + 0.3, 0.8, 0, 7);
        ctx.fill();
    }

    // Steam: soft puffs that shoot out of a valve, slow down, rise and thin out.
    let puffs = [];
    function hiss(G, x, y, side, n = 7, force = 1) {
        if (G.reducedMotion()) return;
        for (let i = 0; i < n; i++) puffs.push({ x, y, vx: side * (30 + Math.random() * 130) * force, vy: (Math.random() * 40 - 34) * force, r: 5 + Math.random() * 8, seed: i, side, from: G.time + i * 0.025, life: 0.5 + Math.random() * 0.5 });
    }
    // The artist's ragged smoke; the seed picks one of its shapes.
    function puff(ctx, x, y, r, alpha, seed, fill, turn) {
        if (RTG.art.smoke) RTG.art.smoke(ctx, x, y, r, alpha, seed, fill, turn);
    }
    function steam(G) {
        if (!puffs.length) return;
        const { ctx } = G;
        puffs = puffs.filter(q => G.time < q.from + q.life);
        ctx.imageSmoothingEnabled = true;
        for (const q of puffs) {
            const age = (G.time - q.from) / q.life;
            if (age < 0) continue;
            const slow = 1 - Math.pow(1 - age, 2.4);
            const r = q.r * (0.7 + slow * 2.2);
            puff(ctx, q.x + q.vx * slow * 0.55, q.y + q.vy * slow * 0.5 - age * age * 26, r * 1.3, (G.params.show ? 0.22 : 0.36) * (1 - age), q.seed, G.params.show ? '#3a2526' : '#6f6a72', age * 0.7 * q.side);
        }
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = false;
    }
    // The shutter is driven by steam: two valves blow off at its foot when it goes up. Not over a race.
    function changed(G) {
        puffs = [];
        if (G.state === 'race' || G.state === 'loading') return;
        hiss(G, -4, G.H - 26, 1, 9);
        hiss(G, G.W + 4, G.H - 26, -1, 9);
    }

    // Big letters sprayed through a stencil on black steel, one per screen.
    function stencil(ctx, str, mid, y, max) {
        const scale = width(str, { font: 'big', scale: 2 }) <= max ? 2 : 1;
        text(ctx, str, mid, y, { font: 'big', scale, color: '#d2c4b0', align: 'center' });
    }

    // Everything made of steel hangs a little in front of the picture and throws a soft shadow down to the right.
    function shadow(ctx, x, y, w, h) {
        lay(ctx, ['shadow', w, h].join(), x - 3, y - 2, w + 10, h + 10, (box, c) => {
            const d = RTG.screens.density;
            c.shadowColor = 'rgba(0,0,6,0.8)';
            c.shadowBlur = 3 * d;
            c.shadowOffsetX = 4000;
            c.fillRect(4.2 - 4000 / d, 3.6, w, h);
        });
    }

    // The light of the room (fire, neon, a lamp) on the upper edge of a plate. It flickers a little, as they do.
    function rim(G, x, y, w) {
        if (!room.tint) return;
        const { ctx } = G;
        const flicker = G.reducedMotion() ? 0 : Math.sin(G.time * 9 + x) * 0.08 + Math.sin(G.time * 23) * 0.06;
        const before = ctx.globalAlpha;
        const { color: fill } = room.tint;
        const at = Math.round(room.tint.x);
        // One long picture of the fading light, of which every plate shows its own part.
        const glow = kept(['rim', fill, G.W].join(), 2 * G.W, 5, (box, c) => {
            for (let px = 0; px < 2 * G.W; px += 2) {
                c.globalAlpha = clamp(1 - Math.abs(px - G.W) / (G.W * 0.55), 0.05, 1);
                box(fill, px, 0, 2, 0.6);
                c.globalAlpha *= 0.3;
                box(fill, px, 0.6, 2, 0.8);
                c.globalAlpha *= 0.55;
                box(fill, px, 1.4, 2, 3);
            }
        });
        const from = clamp(x + 2, 0, G.W);
        const wideness = clamp(x + w - 2, 0, G.W) - from;
        ctx.globalAlpha = before * (0.8 + flicker);
        ctx.drawImage(glow, (from - at + G.W) * glow.hd, 0, wideness * glow.hd, 5 * glow.hd, from, y + 0.5, wideness, 5);
        ctx.globalAlpha = before;
    }

    // Now and then a reflection runs over the marked plate.
    function gleam(G, x, y, w, h) {
        if (G.reducedMotion()) return;
        const { ctx } = G;
        const at = x + (G.time % 2.6) * 260 - 20;
        if (at > x + w) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 1, y + 1, w - 2, h - 2);
        ctx.clip();
        ctx.fillStyle = 'rgba(255,245,220,0.22)';
        for (const [off, thick] of [[0, 7], [10, 2]]) {
            ctx.beginPath();
            ctx.moveTo(at + off, y);
            ctx.lineTo(at + off + thick, y);
            ctx.lineTo(at + off + thick - h * 0.5, y + h);
            ctx.lineTo(at + off - h * 0.5, y + h);
            ctx.fill();
        }
        ctx.restore();
    }

    // A sheet of metal, bent at the edges and riveted. kind = a METAL name: bare steel, or enamel over it.
    function plate(ctx, x, y, w, h, kind = 'steel', pressed = false) {
        if (!pressed) shadow(ctx, x, y, w, h);
        // Four variants by position, so that neighbours differ and nothing flickers.
        const seed = 1 + (Math.round(x) * 5 + Math.round(y) * 3 & 3) + Math.round(w);
        lay(ctx, ['plate', w, h, kind, pressed, seed].join(), x, y, w, h, (box, c) => {
            const m = METAL[kind];
            const enamel = kind === 'lit' || kind === 'up' || kind === 'down';
            const roll = dice(seed + h);
            sheet(c, w, h, 0, seed);
            c.fillStyle = '#000006';
            c.fill();
            sheet(c, w, h, 0.45, seed);
            c.save();
            c.clip();
            const face = c.createLinearGradient(0, pressed ? h : 0, 0, pressed ? 0 : h);
            m.face.forEach((fill, i) => face.addColorStop(i / (m.face.length - 1), fill));
            c.fillStyle = face;
            c.fillRect(0, 0, w, h);
            c.globalAlpha = enamel ? 0.42 : 0.9;
            grit(c, 'steel', w, h, seed);
            c.globalAlpha = 1;
            if (enamel) {
                // The shine of enamel ends in a soft line above the middle.
                const shine = c.createLinearGradient(0, 0, 0, h * 0.5);
                shine.addColorStop(0, 'rgba(255,240,215,0.3)');
                shine.addColorStop(0.8, 'rgba(255,240,215,0.07)');
                shine.addColorStop(1, 'rgba(255,240,215,0)');
                c.fillStyle = shine;
                c.fillRect(0, 0, w, h * 0.5);
                c.globalAlpha = 0.5;
                grit(c, 'soot', w, h, seed + 2);
                c.globalAlpha = 1;
                gritEdge(c, 'rust', w, h, seed, Math.min(4, h * 0.22), 0.9);
            } else gritEdge(c, 'rust', w, h, seed, Math.min(5, h * 0.3), kind === 'steel' ? 0.85 : 0.5);
            // Soot gathers at the foot.
            const foot = c.createLinearGradient(0, h * 0.4, 0, h);
            foot.addColorStop(0, 'rgba(0,0,6,0)');
            foot.addColorStop(1, 'rgba(0,0,6,0.55)');
            c.fillStyle = foot;
            c.fillRect(0, 0, w, h);
            if (h >= 14 && w >= 50 && (kind === 'steel' || enamel)) {
                if (enamel) for (let i = 0; i < 5 + w / 28; i++) {
                    const side = roll();
                    const cx = side < 0.36 ? roll() * 5 : side < 0.72 ? w - roll() * 5 : roll() * w;
                    const cy = side < 0.72 ? roll() * h : roll() < 0.5 ? 0.6 : h - 0.8;
                    chip(c, cx, cy, 0.5 + roll() * roll() * 1.9, roll);
                }
                const r = h >= 30 ? 1.35 : 1.05;
                for (const px of [3.4, w - 3.4]) for (const py of h >= 34 ? [3.6, h - 4] : [h / 2 - 0.3]) rivet(c, px, py, r, seed);
            }
            c.restore();
            // The bent edges: light on top and left, dark at the foot. Worn, so the light is broken.
            const edge = (fill, thick, list) => {
                c.strokeStyle = fill;
                c.lineWidth = thick;
                c.beginPath();
                list.forEach(([px, py], i) => c[i ? 'lineTo' : 'moveTo'](px, py));
                c.stroke();
            };
            const top = c.createLinearGradient(0, 0, w, 0);
            for (let i = 0; i <= 8; i++) top.addColorStop(i / 8, tone(m.hi, -0.1 - roll() * 0.55));
            edge(pressed ? m.lo : top, 0.5, [[1.8, 0.8], [w - 1.8, 0.8]]);
            edge(pressed ? m.lo : tone(m.hi, -0.45), 0.4, [[0.75, 1.8], [0.75, h - 2]]);
            edge(m.lip, 1.1, [[1.6, h - 1.1], [w - 1.6, h - 1.1]]);
            edge(tone(m.hi, -0.55), 0.3, [[1.6, h - 1.8], [w - 1.6, h - 1.8]]);
            edge(m.lo, 0.5, [[w - 0.75, 1.8], [w - 0.75, h - 2]]);
        });
    }

    // A recess cut into metal: dark on top and left, light on the lower and right rim. Values, bars and prices live in these.
    function well(ctx, x, y, w, h, fill = METAL.well) {
        lay(ctx, ['well', w, h, fill].join(), x, y, w, h, (box, c) => {
            box('#000005', 0, 0, w, h);
            box(fill, 0.5, 0.5, w - 1, h - 1);
            c.globalAlpha = 0.45;
            grit(c, 'steel', w, h, w + h);
            c.globalAlpha = 1;
            const deep = c.createLinearGradient(0, 0, 0, h);
            deep.addColorStop(0, 'rgba(0,0,5,0.85)');
            deep.addColorStop(Math.min(0.9, 3 / h), 'rgba(0,0,5,0.15)');
            deep.addColorStop(1, 'rgba(0,0,5,0)');
            c.fillStyle = deep;
            c.fillRect(0, 0, w, h);
            box('rgba(0,0,5,0.5)', 0.5, 0, 0.8, h);
            box('rgba(150,150,170,0.5)', 0.6, h - 0.4, w - 0.6, 0.4);
            box('rgba(150,150,170,0.28)', w - 0.4, 0.6, 0.4, h - 0.6);
        });
    }

    // Text area: a steel frame, 3 px in all, round a dark plate. `edge` paints the frame in enamel (team colour, gold, rust).
    // Bigger panels are held by corner plates; they end before x + 6, y + 6, where the text starts.
    function panel(ctx, x, y, w, h, fill = '#0c0c18', edge = '#445') {
        shadow(ctx, x, y, w, h);
        lay(ctx, ['panel', w, h, fill, edge].join(), x, y, w, h, (box, c) => {
            const seed = Math.round(w * 3 + h);
            sheet(c, w, h, 0, seed);
            c.fillStyle = '#000006';
            c.fill();
            c.save();
            sheet(c, w, h, 0.4, seed);
            c.clip();
            const frame = c.createLinearGradient(0, 0, w * 0.3, h);
            frame.addColorStop(0, tone(edge, 0.22));
            frame.addColorStop(0.35, tone(edge, -0.12));
            frame.addColorStop(1, tone(edge, -0.6));
            c.fillStyle = frame;
            c.fillRect(0, 0, w, h);
            grit(c, 'steel', w, h, seed);
            gritEdge(c, 'rust', w, h, seed, 3, 0.95);
            c.restore();
            box('#000006', 2, 2, w - 4, h - 4);
            c.save();
            c.beginPath();
            c.rect(2.5, 2.5, w - 5, h - 5);
            c.clip();
            box(fill, 0, 0, w, h);
            c.globalAlpha = 0.34;
            grit(c, 'steel', w, h, seed + 9);
            c.globalAlpha = 1;
            gritEdge(c, 'rust', w, h, seed + 4, 7, 0.3);
            const deep = c.createLinearGradient(0, 2, 0, 9);
            deep.addColorStop(0, 'rgba(0,0,5,0.7)');
            deep.addColorStop(1, 'rgba(0,0,5,0)');
            c.fillStyle = deep;
            c.fillRect(2, 2, w, 8);
            c.restore();
            box(tone(edge, 0.35), 2, 0.6, w - 4, 0.35);
            box(tone(edge, -0.2), 2.5, h - 2.4, w - 5, 0.35);
            if (w >= 100 && h >= 40) {
                [[3, 3, 1, 1], [w - 3, 3, -1, 1], [3, h - 3, 1, -1], [w - 3, h - 3, -1, -1]].forEach(([px, py, sx, sy], i) => {
                    // Three-cornered brackets, each with one rivet.
                    const corner = (fill, near, far) => {
                        c.fillStyle = fill;
                        c.beginPath();
                        c.moveTo(px - near * sx, py - near * sy);
                        c.lineTo(px + far * sx, py - near * sy);
                        c.lineTo(px - near * sx, py + far * sy);
                        c.fill();
                    };
                    corner('#000006', 2.6, 4.4);
                    corner(['#5b5a63', '#4a4850', '#3c3a42', '#33313a'][i], 2.2, 3.5);
                    rivet(c, px - 0.5 * sx, py - 0.5 * sy, 0.95, i);
                });
            }
        });
    }

    // game.js may set G.pressed = id for about 80 ms after a choice; without it buttons simply never look pushed in.
    function button(G, id, label, x, y, w, h = 18, o = {}) {
        const ctx = G.ctx;
        const on = hot(G, id, x, y, w, h, label, o.main);
        const down = G.pressed === id;
        plate(ctx, x, y, w, h, on ? 'lit' : 'steel', down);
        rim(G, x, y + (down ? 1 : 0), w);
        if (on) gleam(G, x, y, w, h);
        // Signs in heavy stencil letters. A long line on a narrow plate is written in the small ones instead.
        const font = h >= 14 && width(label, { font: 'plate' }) <= w - 22 ? 'plate' : 'small';
        const ty = y + Math.round((h - TYPE[font].height) / 2) + (down ? 1 : 0);
        text(ctx, fit(label, w - 18, { font }), x + (w >> 1), ty, { font, align: 'center', color: on ? '#fff6e6' : '#d8d4c8' });
        // Two lamps show the choice without colour as well. They blink only when motion is allowed.
        if (on && w > 60) {
            const lamp = blink(G) ? '#ffffff' : '#ffbb66';
            arrow(ctx, x + 7, y + (h >> 1) - 4, 1, lamp);
            arrow(ctx, x + w - 11, y + (h >> 1) - 4, -1, lamp);
        }
    }

    // Sunken figure display for money, race number and the like. `right` is its right edge. Returns its width.
    function readout(ctx, str, right, y, fill = '#ffdd66') {
        const w = width(str) + 8;
        well(ctx, right - w, y, w, 11, '#0a0a10');
        text(ctx, str, right - 4, y + 2, { align: 'right', color: fill });
        return w;
    }

    function titleBar(G, left, right) {
        const c = column(G);
        const ctx = G.ctx;
        lay(ctx, 'bar' + G.W, 0, 0, G.W, 20, (box, p) => {
            const face = p.createLinearGradient(0, 0, 0, 14);
            face.addColorStop(0, '#3a3942');
            face.addColorStop(0.5, '#25242c');
            face.addColorStop(1, '#121118');
            p.save();
            p.beginPath();
            p.rect(0, 0, G.W, 14);
            p.clip();
            p.fillStyle = face;
            p.fillRect(0, 0, G.W, 14);
            grit(p, 'steel', G.W, 14, 3);
            gritEdge(p, 'rust', G.W, 15, 5, 4, 0.9);
            for (let x = 4; x < G.W; x += 34) rivet(p, x, 11.6, 0.8, x);
            p.restore();
            box('rgba(190,190,205,0.35)', 0, 13.2, G.W, 0.3);
            box('#000006', 0, 13.6, G.W, 0.5);
            // A lip of enamel below, most of it gone.
            p.save();
            p.beginPath();
            p.rect(0, 14, G.W, 1.8);
            p.clip();
            box('#8f3a12', 0, 14, G.W, 1.8);
            box('rgba(255,190,120,0.35)', 0, 14, G.W, 0.35);
            grit(p, 'rust', G.W, 16, 9);
            grit(p, 'soot', G.W, 16, 4);
            p.restore();
            box('#000006', 0, 15.8, G.W, 0.7);
            const fall = p.createLinearGradient(0, 16, 0, 20);
            fall.addColorStop(0, 'rgba(0,0,6,0.6)');
            fall.addColorStop(1, 'rgba(0,0,6,0)');
            p.fillStyle = fall;
            p.fillRect(0, 16.5, G.W, 3.5);
        });
        rim(G, 0, 14, G.W);
        const rw = right ? readout(ctx, right, c.r + 3, 1) : 0;
        const room = c.w - rw - 10;
        const font = width(left, { font: 'plate' }) <= room ? 'plate' : 'small';
        const name = fit(left, room, { font });
        text(ctx, name, c.x, font === 'plate' ? 3 : 4, { font, color: '#f0ece0' });
        // Louvres fill the gap, so that the bar reads as one pressed piece of metal.
        const from = c.x + width(name, { font }) + 10;
        const to = c.r - rw - 6;
        for (let x = from; x < to - 3; x += 5) {
            lay(ctx, 'louvre', x, 3, 4, 9, (box, p) => {
                p.fillStyle = '#000006';
                p.beginPath();
                p.ellipse(1.4, 4.4, 1, 4, 0, 0, 7);
                p.fill();
                p.strokeStyle = 'rgba(170,170,188,0.5)';
                p.lineWidth = 0.35;
                p.beginPath();
                p.ellipse(1.4, 4.4, 1.2, 4.1, 0, -1.2, 1.4);
                p.stroke();
            });
        }
    }

    // The machine behind the menus: on a wide screen pipes, valves and gauges fill the edges outside the columns.
    function plumbing(G) {
        const c = column(G);
        const room = c.x - 6;
        if (room < 22) return;
        const { ctx } = G;
        const pipe = (p, x, y0, y1, r) => {
            const round = p.createLinearGradient(x - r, 0, x + r, 0);
            [[0, '#08070a'], [0.25, '#6d6870'], [0.42, '#3a363e'], [0.8, '#141217'], [1, '#050407']].forEach(([at, fill]) => round.addColorStop(at, fill));
            p.fillStyle = round;
            p.fillRect(x - r, y0, 2 * r, y1 - y0);
        };
        const joint = (p, x, y, r) => {
            pipe(p, x, y - 3.4, y + 3.4, r + 1.6);
            p.fillStyle = '#000006';
            p.fillRect(x - r - 1.6, y + 3.4, 2 * r + 3.2, 0.7);
            for (const dx of [-r - 0.2, r + 0.2]) rivet(p, x + dx, y, 0.7, Math.round(y));
        };
        [0, 1].forEach(side => {
            const x = side ? G.W - room : 0;
            lay(ctx, ['plumbing', side, room].join(), x, 17, room, G.H - 17, (box, p) => {
                if (side) { p.translate(room, 0); p.scale(-1, 1); }
                const h = G.H - 17;
                p.save();
                p.shadowColor = '#000006';
                p.shadowBlur = 12;
                p.shadowOffsetX = side ? -8 : 8;
                p.shadowOffsetY = 6;
                pipe(p, 8, 0, h, 3.6);
                pipe(p, 19, side ? 70 : 0, h, 2.4);
                p.restore();
                [22, 104, 188].forEach(y => joint(p, 8, y + side * 9, 3.6));
                [side ? 71 : 60, 150].forEach(y => joint(p, 19, y, 2.4));
                p.globalCompositeOperation = 'source-atop';
                p.globalAlpha = 0.5;
                grit(p, 'rust', room, h, side * 3 + 2, 1.6);
                p.globalAlpha = 1;
                grit(p, 'soot', room, h, side + 6);
                p.globalCompositeOperation = 'source-over';
                // A rubber hose hangs in front, held by a clamp.
                for (const [thick, fill] of [[4.4, '#000004'], [3.4, '#1c1a1f'], [1, 'rgba(150,145,160,0.35)']]) {
                    p.strokeStyle = fill;
                    p.lineWidth = thick;
                    p.beginPath();
                    p.moveTo(2, 118 - thick * 0.1);
                    p.bezierCurveTo(room + 4, 126, room - 2, 172, 4, 206);
                    p.stroke();
                }
                // A valve wheel, red once.
                p.translate(19, side ? 176 : 86);
                p.strokeStyle = '#000006';
                p.lineWidth = 3.2;
                const wheel = () => {
                    p.beginPath();
                    p.arc(0, 0, 6.4, 0, 7);
                    for (let i = 0; i < 5; i++) {
                        p.moveTo(0, 0);
                        p.lineTo(Math.cos(i * 1.257 + 0.3) * 6.4, Math.sin(i * 1.257 + 0.3) * 6.4);
                    }
                    p.stroke();
                };
                wheel();
                p.strokeStyle = '#7e1f12';
                p.lineWidth = 1.7;
                wheel();
                p.strokeStyle = 'rgba(255,190,150,0.4)';
                p.lineWidth = 0.4;
                p.beginPath();
                p.arc(-0.2, -0.4, 6.8, 3.3, 5.4);
                p.stroke();
                rivet(p, 0, 0, 1.5, 2);
            });
            // Under pressure: the needles tremble near the red.
            const shake = G.reducedMotion() ? 0 : Math.sin(G.time * 31 + side) * 0.012 + Math.sin(G.time * 2.3 + side * 2) * 0.05;
            const gx = side ? G.W - 16 : 15;
            gauge(ctx, gx, side ? 66 : 214, 12, 0.79 + shake, null, 0.8);
            if (!side) gauge(ctx, gx + 1, 52, 9, 0.55 - shake, null, 0.8);
        });
    }

    // One line of a form: steel strip with the label, sunken window with the value.
    function formRow(G, id, label, value, x, y, w, h, mid, country) {
        const ctx = G.ctx;
        const on = hot(G, id, x, y, w, h, label + ' ' + value);
        G.hots[G.hots.length - 1].pivot = mid;
        const ty = y + ((h - 7) >> 1);
        const half = x + w - 8 - mid;
        plate(ctx, x, y, w, h, on ? 'lit' : 'steel');
        well(ctx, mid - half - 4, y + 2, half * 2 + 9, h - 4, on ? '#310' : METAL.well);
        text(ctx, label, x + 6, ty, { color: on ? '#ffffff' : '#ddddee' });
        const word = fit(value, half * 2 - (country ? 30 : 12));
        // Holding the mouse or a finger down runs through a long list.
        if (country) G.hots[G.hots.length - 1].repeat = true;
        const pole = country ? flag(ctx, country, mid - ((width(word) + 16) >> 1), ty - 1) : 0;
        text(ctx, word, mid + (pole >> 1), ty, { align: 'center', color: on ? '#ffee99' : INK });
        arrow(ctx, mid - half, ty, -1, on ? '#ffffff' : DIM);
        arrow(ctx, mid + half - 4, ty, 1, on ? '#ffffff' : DIM);
    }

    function portrait(ctx, who, x, y, edge = '#99b', size) {
        const img = faceArt(who, size);
        const [w, h] = faceBox(img, size);
        shadow(ctx, x - 2, y - 2, w + 4, h + 4);
        lay(ctx, ['portrait', w, h, edge].join(), x - 2, y - 2, w + 4, h + 4, (box, c) => {
            box('#000006', 0, 0, w + 4, h + 4);
            const frame = c.createLinearGradient(0, 0, w, h);
            frame.addColorStop(0, tone(edge, 0.1));
            frame.addColorStop(0.4, tone(edge, -0.4));
            frame.addColorStop(1, tone(edge, -0.65));
            c.fillStyle = frame;
            c.fillRect(0.4, 0.4, w + 3.2, h + 3.2);
            grit(c, 'steel', w + 4, h + 4, w);
            c.globalAlpha = 0.8;
            grit(c, 'chips', w + 4, h + 4, h);
            c.globalAlpha = 1;
            box('#000006', 1.5, 1.5, w + 1, h + 1);
        });
        if (img) put(ctx, img, x, y);
        else {
            ctx.fillStyle = METAL.well;
            ctx.fillRect(x, y, w, h);
        }
        return { width: w, height: h };
    }

    // Soot behind a single line of text, so that it stands out from the picture. It ends softly.
    function strip(ctx, x, y, w, h) {
        lay(ctx, ['strip', w, h].join(), x, y, w, h, (box, c) => {
            const soot = c.createLinearGradient(0, 0, w, 0);
            [[0, 0], [0.12, 0.82], [0.88, 0.82], [1, 0]].forEach(([at, a]) => soot.addColorStop(at, 'rgba(4,4,9,' + a + ')'));
            c.fillStyle = soot;
            c.fillRect(0, 0, w, h);
        });
    }

    // Speech from a rival.
    function quote(G, driverId, line, x, y, w) {
        const ctx = G.ctx;
        const d = driverOf(driverId);
        if (!d) return;
        const left = portrait(ctx, d.id, x + 2, y + 1).width + 9;
        panel(ctx, x + left, y, w - left, 34);
        for (const [size, fill] of [[4.6, METAL.ink], [3.6, '#565464']]) {
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.moveTo(x + left + 2, y + 15.5 - size);
            ctx.lineTo(x + left + 2 - size, y + 15.5);
            ctx.lineTo(x + left + 2, y + 15.5 + size);
            ctx.fill();
        }
        const pole = flag(ctx, d.country, x + left + 7, y + 3);
        text(ctx, fit(d.name + ' "' + d.nick + '"', w - left - 13 - pole), x + left + 7 + pole, y + 4, { color: GOLD });
        wrap(line, w - left - 13, 2).forEach((l, i) => text(ctx, l, x + left + 7, y + 14 + i * 9));
    }

    // One line of a table, 13 px high: a slat of sheet metal. zone = 'up' | 'down' | null colours its left end.
    function listRow(ctx, x, y, w, human, odd, dab, zone) {
        const seed = (Math.round(y) * 7) % 5;
        lay(ctx, ['row', w, human, odd, zone, seed].join(), x, y, w, 13, (box, c) => {
            const face = c.createLinearGradient(0, 0, 0, 12.4);
            (human ? ['#a4541a', '#7d3a10', '#431c08'] : odd ? ['#201f27', '#17161d', '#0e0d13'] : ['#312f38', '#24232b', '#17161d']).forEach((fill, i) => face.addColorStop(i / 2, fill));
            c.save();
            c.beginPath();
            c.rect(0, 0, w, 12.4);
            c.clip();
            c.fillStyle = face;
            c.fillRect(0, 0, w, 12.4);
            c.globalAlpha = 0.6;
            grit(c, 'steel', w, 13, seed * 11 + 2);
            c.globalAlpha = 1;
            gritEdge(c, 'rust', w, 13, seed * 5 + (human ? 2 : 0), 2.4, human ? 0.9 : 0.6);
            if (human) {
                const roll = dice(seed + 3);
                for (let i = 0; i < 9; i++) chip(c, roll() < 0.6 ? w - roll() * 4 : roll() * w, roll() < 0.5 ? 0.4 : 12, 0.4 + roll() * 0.9, roll);
            }
            c.restore();
            box(human ? 'rgba(255,180,100,0.7)' : 'rgba(170,170,190,0.28)', 0, 0, w, 0.4);
            box('#000006', 0, 12.4, w, 0.6);
            if (zone) {
                box(METAL[zone].face[0], 0, 0.4, 2.6, 12);
                box(METAL[zone].hi, 0, 0.4, 0.6, 12);
            }
        });
        // The colour of the car, as a dab of paint.
        lay(ctx, 'dab' + dab, x + 23, y + 0.5, 14, 12, (box, c) => {
            const roll = dice(parseInt(dab.slice(1, 4), 16));
            c.fillStyle = dab;
            c.beginPath();
            for (let i = 0; i < 17; i++) {
                const a = i / 17 * Math.PI * 2;
                const far = i % 2 ? 2.6 + roll() * 0.9 : 3.3 + roll() * roll() * 3;
                c.quadraticCurveTo(7 + Math.cos(a - 0.18) * 2.7, 6 + Math.sin(a - 0.18) * 2.7, 7 + Math.cos(a) * far * 1.1, 6 + Math.sin(a) * far);
            }
            c.fill();
            for (let i = 0; i < 6; i++) {
                const a = roll() * 7;
                c.beginPath();
                c.arc(7 + Math.cos(a) * (4 + roll() * 2), 6 + Math.sin(a) * (3.6 + roll() * 1.6), 0.25 + roll() * 0.4, 0, 7);
                c.fill();
            }
            c.fillRect(7.6, 8, 0.6, 2.6);
            c.globalCompositeOperation = 'source-atop';
            c.globalAlpha = 0.6;
            grit(c, 'soot', 14, 12, 3, 7);
        });
    }

    // The line in the championship table: green with arrows up, red with arrows down. Arrows and words carry it without colour. 11 px high.
    function zoneBand(ctx, x, y, w, way, label) {
        plate(ctx, x, y, w, 11, way);
        const mid = x + (w >> 1);
        const reach = (width(label) >> 1) + 12;
        for (const side of [-1, 1]) {
            for (let k = 0; k < 3; k++) {
                const ax = mid + side * (reach + k * 10);
                const [tip, foot] = way === 'up' ? [y + 2.8, y + 7.2] : [y + 7.6, y + 3.2];
                ctx.fillStyle = k === 0 ? '#ffffff' : METAL[way].hi;
                ctx.beginPath();
                ctx.moveTo(ax, tip);
                ctx.lineTo(ax + 3.6, foot);
                ctx.lineTo(ax - 3.6, foot);
                ctx.fill();
            }
        }
        text(ctx, label, mid, y + 2, { align: 'center', color: '#ffffff' });
    }

    // Pictures of people come in several sizes; the frame and everything next to it follow the picture.
    // `size` is only a wish ('bust' for the dealer, 'press' for a journalist): art.js answers with what it has.
    // A face takes a while to paint the first time, so at most one is painted per frame: faceArt returns null until
    // it is there, and faceSoon asks for one before the screen that needs it.
    const faces = new Map();
    const wanted = [];
    const faceKey = (who, size) => (typeof who === 'object' ? JSON.stringify(who) : who) + '/' + (size || '');
    const FACE_BOX = { bust: [64, 72], press: [48, 56] };
    const faceBox = (img, size) => img ? [Math.round(wide(img)), Math.round(high(img))] : FACE_BOX[size] || [32, 36];

    function faceArt(who, size) {
        const img = faces.get(faceKey(who, size));
        if (!img) faceSoon(who, size, true);
        return img || null;
    }

    function faceSoon(who, size, now) {
        const key = faceKey(who, size);
        if (faces.has(key)) return;
        const at = wanted.findIndex(q => q.key === key);
        if (at >= 0 && !now) return;
        const item = at >= 0 ? wanted.splice(at, 1)[0] : { key, who, size };
        // What is on the screen right now goes first.
        if (now) wanted.unshift(item);
        else wanted.push(item);
    }

    function paintFace() {
        const item = wanted.shift();
        if (!item) return;
        if (faces.size > 80) faces.clear();
        faces.set(item.key, item.size ? RTG.art.portrait(item.who, item.size) : RTG.art.portrait(item.who));
    }

    // The man behind the counter, standing on the edge `floor` in the lower right of the room.
    // He speaks for a few seconds after an event; `line` = null leaves him silent. The plate lies on the floor, below the car.
    function dealer(G, line, c, floor) {
        const ctx = G.ctx;
        const bust = faceArt(TALK.dealer.look, 'bust');
        if (!bust) return;
        const [bw, bh] = faceBox(bust, 'bust');
        const left = c.r - bw;
        // The picture ends at his chest: there he sinks into the shadow of the room instead of stopping at a straight edge.
        lay(ctx, 'dealer', left, floor - bh, bw, bh, (box, c) => {
            c.imageSmoothingQuality = 'high';
            c.drawImage(bust, 0, 0, bw, bh);
            c.globalCompositeOperation = 'source-atop';
            const dark = c.createLinearGradient(0, bh * 0.55, 0, bh);
            dark.addColorStop(0, 'rgba(6,4,8,0)');
            dark.addColorStop(1, 'rgba(6,4,8,0.85)');
            c.fillStyle = dark;
            c.fillRect(0, 0, bw, bh);
            c.globalCompositeOperation = 'destination-out';
            const fade = (x0, y0, x1, y1) => {
                const g = c.createLinearGradient(x0, y0, x1, y1);
                g.addColorStop(0, 'rgba(0,0,0,1)');
                g.addColorStop(1, 'rgba(0,0,0,0)');
                c.fillStyle = g;
                c.fillRect(0, 0, bw, bh);
            };
            fade(0, bh, 0, bh - 13);
            fade(bw, bh * 0.8, bw - 9, bh * 0.8 - 3);
            fade(0, bh, 7, bh - 5);
        });
        if (!line) return;
        const lines = wrap(line, Math.min(176, left - c.x - 22), 2);
        bubble(ctx, lines, left - 6, floor - lines.length * 9 - 9);
    }

    // What somebody says, on a paper plate that ends at `right`, with its point towards the speaker there.
    function bubble(ctx, lines, right, by) {
        const w = Math.max(...lines.map(l => width(l))) + 14;
        const h = lines.length * 9 + 6;
        const x = right - w;
        const mouth = by + (h >> 1);
        panel(ctx, x, by, w, h, '#cb9', '#865');
        for (const [size, fill] of [[4.6, METAL.ink], [3.6, '#c4b38f']]) {
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.moveTo(x + w - 1.6, mouth - size);
            ctx.lineTo(x + w - 1.6 + size, mouth);
            ctx.lineTo(x + w - 1.6, mouth + size);
            ctx.fill();
        }
        lines.forEach((l, i) => text(ctx, l, x + 7, by + 4 + i * 9, { color: '#221122', shadow: false }));
    }

    // Smoked glass in a thin frame: for text that lies over one of the big pictures.
    function glass(ctx, x, y, w, h, edge = room.tint ? room.tint.edge : '#889') {
        shadow(ctx, x, y, w, h);
        lay(ctx, ['glass', w, h, edge].join(), x, y, w, h, (box, c) => {
            sheet(c, w, h, 0.3, Math.round(w + h));
            c.save();
            c.clip();
            box('rgba(7,8,14,0.8)', 0, 0, w, h);
            c.globalAlpha = 0.35;
            grit(c, 'steel', w, h, Math.round(w));
            c.globalAlpha = 0.6;
            gritEdge(c, 'rust', w, h, Math.round(h), 4, 0.6);
            c.restore();
            c.strokeStyle = edge;
            c.lineWidth = 0.6;
            c.stroke();
        });
    }

    // News on a screen that is already there: a sticker, slapped on a little crooked, with one corner peeling off.
    function sticker(ctx, str, mid, y) {
        const w = width(str) + 24;
        const tilt = -Math.min(0.05, 7 / w);
        ctx.save();
        ctx.translate(mid, y + 9);
        ctx.rotate(tilt);
        ctx.imageSmoothingEnabled = true;
        lay(ctx, 'sticker' + str, -w / 2, -9, w, 18, (box, c) => {
            // Torn off a roll: ragged at both ends, one corner has let go.
            const roll = dice(str.length);
            const tear = (dx, dy) => {
                c.beginPath();
                c.moveTo(2 + dx, 1 + dy);
                c.lineTo(w - 6 + dx, 1 + dy);
                c.lineTo(w - 2 + dx, 5 + dy);
                for (let i = 1; i < 5; i++) c.lineTo(w - 1 - roll() * 2.4 + dx, 5 + i * 2.7 + dy);
                c.lineTo(2 + dx, 16.4 + dy);
                for (let i = 5; i > 0; i--) c.lineTo(roll() * 2.4 + dx, 1 + i * 2.7 + dy);
                c.closePath();
                c.fill();
            };
            c.fillStyle = 'rgba(0,0,6,0.6)';
            tear(0.8, 1.1);
            c.fillStyle = '#d9cbb0';
            tear(0, 0);
            c.globalCompositeOperation = 'source-atop';
            const red = c.createLinearGradient(0, 2, 0, 16);
            red.addColorStop(0, '#b52a18');
            red.addColorStop(1, '#6d120c');
            c.fillStyle = red;
            c.fillRect(0, 2.1, w, 13.2);
            grit(c, 'soot', w, 18, str.length);
            c.fillStyle = '#efe4cc';
            c.beginPath();
            c.moveTo(w - 6, 1);
            c.lineTo(w - 2, 5);
            c.lineTo(w - 6.4, 5.4);
            c.fill();
        });
        text(ctx, str, 0, -4, { align: 'center', color: '#fff4e0' });
        ctx.restore();
        ctx.imageSmoothingEnabled = false;
    }

    function stamp(G, str, mid, y, age) {
        sticker(G.ctx, str, mid, y - (G.reducedMotion() ? 0 : Math.round(Math.pow(clamp(1 - age * 5, 0, 1), 2) * 24)));
    }

    // Demo-scene sine scroller in our big letters, for the finale. Calm = text stands still and turns pages instead.
    // The line is drawn once into a strip; two-pixel columns ride the wave.
    function scroller(G, line, y, t, wave = 6) {
        const o = { font: 'big', gradient: 'chrome' };
        const len = width(line, o);
        if (G.reducedMotion()) {
            // Small letters, moved right, so that a page holds a phrase and clears the portrait on the left.
            const pages = wrap(line, G.W - 124);
            text(G.ctx, pages[Math.floor(t / 4) % pages.length], (G.W >> 1) + 34, y + 2, { align: 'center' });
            return;
        }
        const strip = kept('scroll' + line, len + 8, 24, (box, c) => text(c, line, 2, 6, o));
        const d = strip.hd;
        const at = Math.floor(t * 72) % (len + G.W);
        for (let x = 0; x < G.W; x += 2) {
            const from = x + at - G.W;
            if (from < 0 || from >= len + 6) continue;
            G.ctx.drawImage(strip, from * d, 0, 2 * d, 24 * d, x, y - 6 + Math.round(Math.sin(x * 0.03 + t * 3) * wave), 2, 24);
        }
    }

    // The disk-swap joke: shown once per career, on the way into class 6. Any key skips it; it goes away by itself after 4 s.
    function diskJoke(G, t) {
        const ctx = G.ctx;
        const mid = G.W >> 1;
        ctx.fillStyle = '#050409';
        ctx.fillRect(0, 0, G.W, G.H);
        const drop = G.reducedMotion() ? 0 : -Math.round(Math.max(0, 1 - t * 2) * 90);
        shadow(ctx, mid - 32, 70 + drop, 64, 64);
        // A disk that has lived in a toolbox.
        lay(ctx, 'floppy', mid - 32, 70 + drop, 64, 64, (box, c) => {
            c.beginPath();
            [[1, 1], [59, 1], [63, 5], [63, 63], [1, 63]].forEach(([x, y], k) => c[k ? 'lineTo' : 'moveTo'](x, y));
            c.closePath();
            c.save();
            c.clip();
            const shell = c.createLinearGradient(0, 0, 40, 64);
            shell.addColorStop(0, '#2f4b74');
            shell.addColorStop(1, '#101a2c');
            c.fillStyle = shell;
            c.fillRect(0, 0, 64, 64);
            box('#0a0e18', 15, 0, 36, 21);
            const door = c.createLinearGradient(16, 0, 46, 0);
            [[0, '#8d8d96'], [0.3, '#c9c8cc'], [0.6, '#77767f'], [1, '#55545c']].forEach(([at, fill]) => door.addColorStop(at, fill));
            c.fillStyle = door;
            c.fillRect(16, 0, 30, 20);
            box('#0a0a10', 35, 4, 7, 13);
            box('#d6cbae', 9, 28, 46, 32);
            box('#a2331d', 9, 28, 46, 5);
            box('rgba(60,50,50,0.5)', 13, 49, 38, 0.6);
            box('rgba(60,50,50,0.5)', 13, 55, 38, 0.6);
            grit(c, 'steel', 64, 64, 3);
            gritEdge(c, 'soot', 64, 64, 5, 12, 1);
            c.globalAlpha = 0.5;
            grit(c, 'soot', 64, 64, 8, 5);
            c.restore();
            c.strokeStyle = 'rgba(160,190,230,0.4)';
            c.lineWidth = 0.5;
            c.stroke();
        });
        text(ctx, 'DISK 2', mid, 106 + drop, { align: 'center', color: '#221122', shadow: false });
        text(ctx, TALK.disk[t < 2 ? 0 : 1], mid, 150, { align: 'center', color: t < 2 ? '#ffffff' : GOLD });
        well(ctx, mid - 60, 166, 120, 8);
        ctx.fillStyle = '#f71';
        ctx.fillRect(mid - 58, 168, Math.min(116, Math.floor(t * 4) * 8), 4);
    }

    function arrow(ctx, x, y, dir, fill = '#ffffff') {
        const [foot, tip] = dir > 0 ? [x, x + 4] : [x + 4, x];
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(foot, y);
        ctx.lineTo(tip, y + 3.5);
        ctx.lineTo(foot, y + 7);
        ctx.fill();
    }

    // The player's colour, brightened so that dark cars still give a readable label.
    const bright = id => color(id).light;

    // Paints a scene and its moving parts. `amount` darkens it where a lot of text sits on top.
    // ---- a room for the screens that have no painted picture of their own yet

    // The painted garage nearest to a class.
    function paintedRoom(G, classId) {
        for (let d = 0; d < 10; d++) {
            for (const id of [classId - d, classId + d]) {
                if (id >= 0 && id <= 9 && RTG.PICS && RTG.PICS['garage' + id]) return 'garage' + id;
            }
        }
        return null;
    }

    // The same garage out of focus and with the lamps turned down, so that tables and settings stay readable in front of it.
    // lights = [{ x: 0..1, color: 'r,g,b' }]: neon outside the picture, falling on the walls and shining back from the wet floor.
    // As soon as art.js has a painted picture called `name`, that one is shown instead.
    let den = {};
    function scene(G, name, classId, lights = [], amount = 0) {
        const { ctx } = G;
        const from = paintedRoom(G, classId);
        if (!from || (RTG.PICS && RTG.PICS[name])) {
            backdrop(G, name, amount);
            return;
        }
        const key = [name, from, G.W].join();
        if (den.key !== key) {
            const source = RTG.art.background(from, G.W);
            const half = document.createElement('canvas');
            half.width = Math.round(G.W * 0.8);
            half.height = 205;
            const h = half.getContext('2d');
            h.imageSmoothingQuality = 'high';
            h.drawImage(source, 0, 0, half.width, half.height);
            const img = document.createElement('canvas');
            img.width = G.W * 3;
            img.height = G.H * 3;
            const c = img.getContext('2d');
            c.scale(3, 3);
            c.imageSmoothingQuality = 'high';
            // A few shifted copies on top of each other: a blur that every browser can do.
            [[0, 0, 1], [1.6, 0.6, 0.5], [-1.4, 1, 0.33], [0.5, -1.5, 0.25], [-0.8, -0.9, 0.2]].forEach(([dx, dy, a]) => {
                c.globalAlpha = a;
                c.drawImage(half, dx, dy, G.W, G.H);
            });
            c.globalAlpha = 1;
            c.fillStyle = 'rgba(4,4,12,0.26)';
            c.fillRect(0, 0, G.W, G.H);
            c.globalCompositeOperation = 'lighter';
            lights.forEach(({ x, color: rgb }) => {
                const mid = x * G.W;
                const wall = c.createRadialGradient(mid, 70, 4, mid, 70, 150);
                wall.addColorStop(0, 'rgba(' + rgb + ',0.34)');
                wall.addColorStop(1, 'rgba(' + rgb + ',0)');
                c.fillStyle = wall;
                c.fillRect(0, 0, G.W, 170);
                // Broken into short strokes by the ripples in the puddles.
                for (let i = 0; i < 150; i++) {
                    const y = 170 + (i * 37) % 86;
                    const wide = 6 + (i * 13) % 26;
                    const off = ((i * 71) % 100 - 50) * (0.5 + (y - 170) / 110);
                    c.fillStyle = 'rgba(' + rgb + ',' + (0.13 * (1 - Math.abs(off) / 120)).toFixed(3) + ')';
                    c.fillRect(mid + off - wide / 2, y, wide, 0.7);
                }
            });
            c.globalCompositeOperation = 'source-over';
            const edge = c.createRadialGradient(G.W / 2, 118, 60, G.W / 2, 128, G.W * 0.62);
            edge.addColorStop(0, 'rgba(2,2,8,0)');
            edge.addColorStop(1, 'rgba(2,2,8,0.7)');
            c.fillStyle = edge;
            c.fillRect(0, 0, G.W, G.H);
            img.hd = 3;
            const lit = lights[0] && { color: 'rgb(' + lights[0].color + ')', edge: 'rgb(' + lights[0].color.split(',').map(v => Math.round(v * 0.45 + 60)).join() + ')', x: lights[0].x * G.W };
            den = { key, art: img, tint: lit || lightOf(source, G.W) };
        }
        room = den;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(den.art, 0, 0, G.W, G.H);
        // Haze drifts through the light.
        const t = G.reducedMotion() ? 0 : G.time;
        for (let i = 0; i < 6; i++) {
            const x = ((i * 97 + t * (4 + i)) % (G.W + 200)) - 100;
            const size = 90 + i * 14;
            puff(ctx, x, 112 + (i * 53) % 110, size, 0.13, i, '#77727f', t * 0.02 * (i % 2 ? 1 : -1));
        }
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = false;
        if (amount) shade(G, amount);
    }

    // Bent glass tubes: one piece per stroke, on clips, with blacked-out joints, a cable, and light on the wall and the wet floor.
    const signs = new Map();
    // `only` and `skip` are places in the word, so that one letter can have a life of its own.
    function neonSign(str, rgb, scale, { only = null, skip = null, floor: wet = true } = {}) {
        const fine = Math.max(2, RTG.screens.density);
        const height = 11 * scale;
        const tube = 1.15 * Math.sqrt(scale) * (scale > 3 ? 1.3 : 1);
        const space = 2.6 * scale;
        const sizes = [...str].map(ch => ch === ' ' ? 5 * scale : letterOf(ch, 1).w * 0.98 * scale);
        const full = sizes.reduce((sum, w) => sum + w + space, -space);
        const PAD = 46;
        const w = Math.ceil(full + 2 * PAD);
        const h = Math.ceil(height + 2 * PAD);
        const key = [str, rgb, fine, scale, only, skip, wet].join();
        let sign = signs.get(key);
        if (!sign) {
            const layer = paint => {
                const img = document.createElement('canvas');
                img.width = w * fine;
                img.height = h * fine;
                const c = img.getContext('2d');
                c.scale(fine, fine);
                c.lineCap = c.lineJoin = 'round';
                paint(c);
                return img;
            };
            const each = visit => {
                let x = PAD;
                [...str].forEach((ch, i) => {
                    if (ch !== ' ' && i !== skip && (only === null || i === only)) {
                        // Without the slanted overlaps of the printed letters: a tube ends where the letter ends.
                        const g = letterOf(ch, 1);
                        const neat = g.lines.map(l => ({ ...l, points: l.points.map(p => ({ ...p, x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) })) }));
                        visit({ ...g, lines: neat }, x, sizes[i], i);
                    }
                    x += sizes[i] + space;
                });
            };
            const tubes = (c, thick, fill, dx = 0, dy = 0) => {
                c.lineWidth = thick;
                c.strokeStyle = fill;
                each((g, x, gw) => {
                    c.beginPath();
                    trace(c, g, x + dx, PAD + dy, gw, height, tube, 2.6 * scale);
                    c.stroke();
                });
            };
            const ends = visit => each((g, x, gw) => g.lines.forEach(l => {
                const at = p => [x + tube / 2 + p.x * (gw - tube), PAD + tube / 2 + p.y * (height - tube)];
                visit(at(l.points[0]), at(l.points[1]), at(l.points[l.points.length - 1]), l.closed);
            }));
            // What hangs there when the current is off: cable, clips, grey glass, all with a shadow on the wall.
            const cold = layer(c => {
                c.strokeStyle = only === null && wet ? 'rgba(0,0,4,0.85)' : 'transparent';
                c.lineWidth = 0.9;
                c.beginPath();
                c.moveTo(PAD, PAD + height + 1);
                each((g, x, gw, i) => c.quadraticCurveTo(x + gw * 0.5, PAD + height + 5 + i * 5 % 4, x + gw + space * 0.5, PAD + height + 1));
                c.moveTo(PAD + full - 3, PAD + height + 1);
                c.bezierCurveTo(PAD + full + 14, PAD + height + 16, PAD + full + 10, PAD + 6, PAD + full + 26, 0);
                c.moveTo(PAD + 4, PAD);
                c.bezierCurveTo(PAD - 6, PAD - 14, PAD + 8, PAD - 24, PAD + 2, 0);
                c.stroke();
                tubes(c, tube * 1.5, 'rgba(0,0,5,0.6)', 1.3, 2);
                ends((from, next, to) => {
                    for (const [px, py] of [from, to]) {
                        c.fillStyle = '#050509';
                        c.fillRect(px - 1.5, py - 1.1, 3.4, 2.8);
                        c.fillStyle = '#5c5a66';
                        c.fillRect(px - 1.4, py - 1.2, 2.8, 0.5);
                    }
                });
                tubes(c, tube * 1.25, '#1d1a22');
                tubes(c, tube * 0.9, 'rgba(120,112,128,0.75)');
            });
            const hotLayer = layer(c => {
                const core = layer(t => {
                    tubes(t, tube, 'rgb(' + rgb + ')');
                    // Black paint where two tubes meet and where one goes back into the wall.
                    t.globalCompositeOperation = 'destination-out';
                    t.lineWidth = tube * 1.8;
                    t.lineCap = 'butt';
                    ends((from, next, to, closed) => {
                        const far = Math.hypot(next[0] - from[0], next[1] - from[1]) || 1;
                        const ux = (next[0] - from[0]) / far * tube;
                        const uy = (next[1] - from[1]) / far * tube;
                        const step = closed ? 0 : 1.1;
                        t.beginPath();
                        t.moveTo(from[0] + ux * (step - 0.5), from[1] + uy * (step - 0.5));
                        t.lineTo(from[0] + ux * (step + 0.5), from[1] + uy * (step + 0.5));
                        t.stroke();
                    });
                });
                c.shadowColor = 'rgb(' + rgb + ')';
                for (const [blur, alpha] of [[26, 0.75], [12, 0.8], [4.5, 0.9]]) {
                    c.shadowBlur = blur * fine;
                    c.globalAlpha = alpha;
                    c.drawImage(core, 0, 0, w, h);
                }
                c.globalAlpha = 1;
                // The gas glows white in the middle of the tube and coloured at the glass.
                const white = layer(t => {
                    tubes(t, tube * 0.5, 'rgba(255,250,248,0.95)');
                    t.globalCompositeOperation = 'destination-in';
                    t.drawImage(core, 0, 0, w, h);
                });
                c.shadowColor = 'rgba(255,255,255,0.8)';
                c.shadowBlur = tube * 0.5 * fine;
                c.drawImage(white, 0, 0, w, h);
            });
            // On the floor: upside down, out of focus, pulled long by the water and torn by its ripples.
            const blurred = document.createElement('canvas');
            blurred.width = Math.ceil(w * 0.9);
            blurred.height = Math.ceil(h * 0.9);
            const soft = blurred.getContext('2d');
            soft.imageSmoothingQuality = 'high';
            soft.drawImage(hotLayer, 0, 0, blurred.width, blurred.height);
            const floor = layer(c => {
                const roll = dice(str.length);
                c.imageSmoothingQuality = 'high';
                let drift = 0;
                for (let row = 0; row < h - 2; row += 0.8) {
                    drift += (roll() - 0.5) * 2.4 - drift * 0.2;
                    c.globalAlpha = 0.35 + roll() * 0.4 + Math.sin(row * 0.9) * 0.2;
                    c.drawImage(blurred, 0, Math.max(0, h - row - 1.6) * 0.9, blurred.width, 1.4, drift, row, w, 1.1);
                }
            });
            sign = { cold, hot: hotLayer, floor };
            if (signs.size > 6) signs.clear();
            signs.set(key, sign);
        }
        return { sign, w, h, pad: PAD };
    }

    function neon(G, str, mid, y, rgb, scale = 2, o = {}) {
        const { ctx } = G;
        const { sign, w, h, pad: PAD } = neonSign(str, rgb, scale, o);
        // Now and then the current fails for a moment.
        const t = G.time;
        const power = o.power !== undefined ? o.power : G.reducedMotion() ? 1 : Math.sin(t * 1.7 + mid) > 0.985 && Math.sin(t * 61) > -0.3 ? 0.18 : 0.93 + Math.sin(t * 40) * 0.05;
        const x = Math.round(mid - w / 2);
        const before = ctx.globalAlpha;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(sign.cold, x, y - PAD, w, h);
        if (o.floor !== false) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = before * power * 0.5;
            ctx.drawImage(sign.floor, x - w * 0.06, 178 - PAD * 0.5, w * 1.12, h * 1.1);
            ctx.globalCompositeOperation = 'source-over';
        }
        ctx.globalAlpha = before * power;
        ctx.drawImage(sign.hot, x, y - PAD, w, h);
        ctx.globalAlpha = before;
        ctx.imageSmoothingEnabled = false;
    }

    const MAGENTA = '255,60,150';
    const GREEN = '70,255,140';
    const CYAN = '60,190,255';
    const REDDISH = '255,60,50';

    let room = {};
    // The strongest coloured light in a picture: its colour, and where it hangs.
    function lightOf(art, W) {
        const c = document.createElement('canvas');
        c.width = 24;
        c.height = 14;
        const pen = c.getContext('2d', { willReadFrequently: true });
        pen.drawImage(art, 0, 0, 24, 14);
        const { data } = pen.getImageData(0, 0, 24, 10); // not the floor
        let best = 0;
        let at = -1;
        for (let i = 0; i < data.length; i += 4) {
            const top = Math.max(data[i], data[i + 1], data[i + 2]);
            const vivid = top * (top - Math.min(data[i], data[i + 1], data[i + 2]));
            if (vivid > best) { best = vivid; at = i; }
        }
        if (at < 0) return null;
        const rgb = [data[at], data[at + 1], data[at + 2]];
        const gain = 255 / Math.max(...rgb);
        const paint = share => 'rgb(' + rgb.map(v => Math.round(v * gain * share + 130 * (1 - share))).join() + ')';
        return { color: paint(1), edge: paint(0.45), x: (at / 4 % 24 + 0.5) * W / 24 };
    }
    let small = null; // the canvas behind room.img
    function backdrop(G, name, amount) {
        const art = RTG.art.background(name, G.W);
        const fine = RTG.screens.density;
        if (room.art !== art) room = { art, tint: lightOf(art, G.W) };
        if ((art.hd || 1) === 1 || art.hd === fine) put(G.ctx, art, 0, 0);
        else {
            // Resizing the whole room in every frame is dear, so the last one is kept at the size of this window.
            if (room.fine !== fine) {
                if (small) small.width = 0; // the last one: phones count it until it is empty
                const img = document.createElement('canvas');
                img.width = G.W * fine;
                img.height = G.H * fine;
                const c = img.getContext('2d');
                c.imageSmoothingQuality = 'high';
                c.drawImage(art, 0, 0, Math.round(wide(art) * fine), Math.round(high(art) * fine));
                img.hd = fine;
                room.fine = fine;
                room.img = small = img;
            }
            G.ctx.drawImage(room.img, 0, 0, G.W, G.H);
        }
        if (RTG.art.animate) RTG.art.animate(name, G.ctx, G.time, G.W, { reduced: G.reducedMotion() });
        if (amount) shade(G, amount);
    }

    // Screens lay themselves out in a centred column that grows a little on wide windows.
    function column(G) {
        const w = Math.min(G.W, 384);
        const x = (G.W - w) >> 1;
        return { x: x + 6, w: w - 12, mid: G.W >> 1, r: x + w - 6 };
    }


    function carSide(G, classId, player, x, y, upgrades) {
        // A stock car ({}) has not met its main sponsor yet.
        const stock = upgrades && !Object.keys(upgrades).length;
        const badge = isCareer(G) && !stock ? G.session.badge : null;
        const img = RTG.art.carSide(classId, player.colorId, upgrades || { ...player.upgrades, weapons: shots(player) > 0 }, player.team.number, ...(badge ? [badge] : []));
        const { ctx } = G;
        const w = wide(img);
        // It weighs something: black under the belly, softer further out.
        ctx.fillStyle = 'rgba(0,0,6,0.34)';
        // (The painted cars bring their own shadow.)
        if (!img.hd) [[0.5, 5], [0.46, 3.4], [0.4, 2]].forEach(([rx, ry]) => {
            ctx.beginPath();
            ctx.ellipse(x + 3, y - 1, w * rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
        });
        // A part that lands makes the springs give.
        const jolt = G.params.flash > 0 && !G.reducedMotion() ? Math.round(Math.sin((0.6 - G.params.flash) * 26) * G.params.flash * 4) : 0;
        put(ctx, img, Math.round(x - w / 2), Math.round(y - high(img)) + jolt);
        // A battered engine smokes until somebody pays for it.
        if (player.damage > 0.4 && !stock && !G.reducedMotion()) {
            ctx.imageSmoothingEnabled = true;
            for (let i = 0; i < 9; i++) {
                const age = (G.time * 0.4 + i / 9) % 1;
                const r = 4 + age * 13;
                puff(ctx, x + w * 0.3 + Math.sin(i * 2.4 + age * 4) * 5 - age * 16, y - high(img) * 0.5 - age * 50, r * 1.2, 0.7 * (1 - age) * Math.min(1, age * 6), i, '#2c2a30', age);
            }
            ctx.globalAlpha = 1;
            ctx.imageSmoothingEnabled = false;
        }
        return img;
    }


    // Humans keep their helmet on: the face behind the visor is whoever is playing.
    function helmet(ctx, colorId, number, x, y) {
        const c = color(colorId);
        const box = (fill, bx, by, bw, bh) => { ctx.fillStyle = fill; ctx.fillRect(x + bx, y + by, bw, bh); };
        box(GOLD, -1, -1, 34, 34);
        box('#223355', 0, 0, 32, 32);
        box('#111122', 7, 27, 18, 5);
        box('#111122', 5, 6, 22, 20);
        box('#111122', 8, 3, 16, 25);
        box(c.main, 6, 7, 20, 18);
        box(c.main, 9, 4, 14, 23);
        box(c.light, 9, 5, 5, 3);
        box(c.light, 7, 8, 2, 5);
        box(c.dark, 22, 8, 4, 17);
        box(c.dark, 9, 25, 14, 2);
        box('#111122', 8, 12, 19, 8);
        box('#88ccee', 10, 13, 16, 5);
        box('#ffffff', 11, 14, 5, 1);
        box('#ffffff', 11, 15, 3, 1);
        text(ctx, String(number), x + 17, y + 4, { align: 'center', color: '#ffffff', shadow: false });
    }


    function icon(ctx, id, x, y) {
        put(ctx, RTG.art.icon(id), Math.round(x), Math.round(y));
    }

    const KEY_LIGHT = '#cfc6b4';
    function keycap(ctx, label, x, y, fill = KEY_LIGHT, wide = 0) {
        const w = wide || width(label) + 8;
        lay(ctx, ['cap', w, fill].join(), x, y, w, 13, (box, c) => {
            const block = (paint, l, t, r, u, round) => {
                c.fillStyle = paint;
                c.beginPath();
                c.moveTo(l + round, t);
                c.arcTo(r, t, r, u, round);
                c.arcTo(r, u, l, u, round);
                c.arcTo(l, u, l, t, round);
                c.arcTo(l, t, r, t, round);
                c.fill();
            };
            block('#000006', 0, 0, w, 13, 2);
            block(tone(fill, -0.55), 0.6, 0.6, w - 0.6, 12.4, 1.7);
            block(fill, 1.2, 0.8, w - 1.2, 10.4, 1.6);
            c.globalCompositeOperation = 'source-atop';
            c.globalAlpha = 0.6;
            grit(c, 'soot', w, 13, w);
        });
        text(ctx, label, x + 4, y + 2, { color: '#0a0a10', shadow: false });
        return w;
    }

    function keyArrow(ctx, direction, x, y) {
        keycap(ctx, ' ', x, y, KEY_LIGHT, 13);
        const turn = { right: 0, down: 1, left: 2, up: 3 }[direction] * Math.PI / 2;
        ctx.fillStyle = '#141018';
        ctx.beginPath();
        [[2.6, 0], [-1.7, -2.7], [-1.7, 2.7]].forEach(([dx, dy], i) => ctx[i ? 'lineTo' : 'moveTo'](x + 6.5 + dx * Math.cos(turn) - dy * Math.sin(turn), y + 5.6 + dx * Math.sin(turn) + dy * Math.cos(turn)));
        ctx.fill();
    }

    // Four arrow or letter keys in the usual upside-down T.
    function keyCross(ctx, labels, x, y) {
        const cap = (l, kx, ky) => {
            if (!l.startsWith('Key')) { keyArrow(ctx, l, kx, ky); return; }
            keycap(ctx, ' ', kx, ky, KEY_LIGHT, 13);
            text(ctx, keyLabel(l), kx + 7, ky + 2, { align: 'center', color: '#111122', shadow: false });
        };
        cap(labels[0], x + 14, y);
        cap(labels[1], x, y + 14);
        cap(labels[2], x + 14, y + 14);
        cap(labels[3], x + 28, y + 14);
    }
    const ARROWS = ['up', 'left', 'down', 'right'];
    // Driving keys by position; game.js holds the same codes.
    const SOLO_KEYS = { cross: ARROWS, nitro: 'SPACE', fire: 'KeyQ', drop: 'KeyW', cycle: 'KeyE', horn: 'KeyA', drift: 'KeyS', map: 'KeyD' };
    const DUO_KEYS = [
        { cross: ARROWS, nitro: 'ENTER', fire: 'Slash', drop: 'Period', cycle: 'Comma', drift: 'Semicolon' },
        { cross: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], nitro: 'SPACE', fire: 'KeyQ', drop: 'KeyE', cycle: 'KeyR', drift: 'KeyF' }
    ];

    // What is printed on a key: asked from the browser where it knows, else as on an English keyboard.
    let printed = null;
    if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
        navigator.keyboard.getLayoutMap().then(map => { printed = map; }).catch(() => {});
    }
    const ENGLISH = { Slash: '/', Period: '.', Comma: ',', Semicolon: ';' };
    function keyLabel(code) {
        const own = printed && printed.get(code);
        if (own && /^[a-zåäö0-9.,;:/+'-]$/i.test(own)) return own.toUpperCase();
        return ENGLISH[code] || code.replace('Key', '');
    }

    // One colour and one word per action, on the keys and next to them.
    const ACTION = {
        nitro: ['#88ddff', 'NITRO'], fire: ['#ff8877', 'FIRE'], drop: ['#ffbb66', 'DROP'], cycle: ['#ccbbff', 'SWITCH'],
        horn: ['#ffee77', 'HORN'], drift: ['#99ee88', 'DRIFT'], map: ['#ddddee', 'BIG MAP']
    };

    function keyFor(ctx, set, id, x, y) {
        const [fill, word] = ACTION[id];
        text(ctx, word, x + 3 + keycap(ctx, keyLabel(set[id]), x, y, fill), y + 3, { color: fill });
    }

    // For the very first race: only what is needed to get round. 176 wide, 13 high.
    function keyStart(ctx, x, y) {
        const word = (str, at) => text(ctx, str, at, y + 3);
        keyArrow(ctx, 'up', x, y);
        word('GAS', x + 17);
        keyArrow(ctx, 'left', x + 48, y);
        keyArrow(ctx, 'right', x + 62, y);
        word('STEER', x + 79);
        keycap(ctx, keyLabel(SOLO_KEYS.drift), x + 122, y, ACTION.drift[0]);
        word('DRIFT', x + 139);
    }

    // Driving keys at a glance: the cross, then what matters most. 146 wide, 28 high.
    function keyHelp(ctx, set, x, y, armed, bottles = 1) {
        keyCross(ctx, set.cross, x, y);
        if (!bottles && !armed) {
            keyFor(ctx, set, 'drift', x + 47, y + 7);
            return;
        }
        if (bottles) keyFor(ctx, set, 'nitro', x + 47, y);
        if (armed) {
            keyFor(ctx, set, 'fire', x + 47, y + 15);
            keyFor(ctx, set, 'drop', x + 95, y + 15);
        } else keyFor(ctx, set, 'drift', x + 47, y + 15);
    }

    // ------------------------------------------------------------------ weapons

    const armory = classId => RTG.weaponsFor ? RTG.weaponsFor(classId) : [];
    const firstSponsor = classId => Boolean(RTG.sponsorSlots) && classId > 0 && RTG.sponsorSlots(classId) > 0 && !RTG.sponsorSlots(classId - 1);
    const newWeapons = classId => (RTG.WEAPONS || []).filter(w => w.unlockClass === classId);
    // New is what a career driver has never been offered: in the first race of the first try in the class that sells it.
    const isNews = (G, weapon) => isCareer(G) && weapon.unlockClass === G.classId() && RTG.raceInCup(G.session.raceIndex) === 0 && G.session.attempt === 1;
    const shots = player => Object.values(player.ammo || {}).reduce((a, b) => a + b, 0);

    // ------------------------------------------------------------------ team identity

    // Faces to choose from, in the same terms as the rivals in data.js.
    const LOOKS = [
        ['#ffccaa', '#884422', 'short', 'none', 'stubble', 'normal', 'smirk', '#ffcc33'],
        ['#eebb99', '#eecc66', 'long', 'none', 'scar', 'normal', 'smirk', '#77ddff'],
        ['#774422', '#221111', 'curly', 'headband', 'none', 'normal', 'frown', '#ff5544'],
        ['#cc8855', '#221122', 'short', 'cap', 'stubble', 'shades', 'smirk', '#66dd55'],
        ['#ffddbb', '#cc4422', 'spiky', 'none', 'scar', 'goggles', 'calm', '#ffffff'],
        ['#eecc99', '#111122', 'mohawk', 'none', 'none', 'goggles', 'wild', '#ff8833'],
        ['#ffccaa', '#cccccc', 'bald', 'none', 'beard', 'normal', 'frown', '#ddaa33'],
        ['#aa6633', '#332211', 'long', 'beanie', 'scar', 'normal', 'smirk', '#cc88ff'],
        ['#ee9977', '#ff66aa', 'mohawk', 'none', 'scar', 'normal', 'wild', '#ffee88'],
        ['#ffddcc', '#553322', 'short', 'none', 'moustache', 'patch', 'frown', '#bbccdd'],
        ['#885533', '#111111', 'long', 'none', 'none', 'shades', 'smirk', '#ff7766'],
        ['#eebb99', '#775533', 'bald', 'headband', 'beard', 'shades', 'frown', '#88ccee']
    ].map(([skin, hair, hairStyle, head, face, eyes, mood, accent]) => ({ skin, hair, hairStyle, head, face, eyes, mood, accent }));

    // The artist's looks when there are any. Saves keep only the number, which stays valid as long as there are as many.
    const looks = () => RTG.art && Array.isArray(RTG.art.looks) && RTG.art.looks.length ? RTG.art.looks : LOOKS;

    // All countries by name. `landFrom` steps through them, or jumps to the next one that begins with a letter.
    const LANDS = Object.keys(RTG.COUNTRIES).sort((a, b) => RTG.COUNTRIES[a].name < RTG.COUNTRIES[b].name ? -1 : 1);
    const landName = code => RTG.COUNTRIES[code].name.toUpperCase();
    const landFrom = (code, dir) => LANDS[cycle(LANDS.indexOf(code), dir, LANDS.length)];
    function landWith(code, letter) {
        const from = LANDS.indexOf(code) + 1;
        return LANDS.slice(from).concat(LANDS.slice(0, from)).find(q => landName(q).startsWith(letter.toUpperCase())) || null;
    }

    const anyOf = list => list[Math.floor(Math.random() * list.length)];
    const intIn = (v, lo, hi, other) => Number.isInteger(v) && v >= lo && v <= hi ? v : other;

    // Names come from people and from saves: capitals, digits and a few signs only, never too long, never empty.
    const typeable = str => String(str).normalize('NFC').toUpperCase().replace(/[^A-ZÅÄÖ0-9 .&!'-]/g, '');
    const cleanName = (str, max, other) => (typeof str === 'string' ? typeable(str).replace(/ +/g, ' ').trim().slice(0, max).trim() : '') || other;

    const HER_FACES = [1, 2, 4, 8, 13, 14]; // places in art.looks
    const HER_NAMES = ['TOVE TORQUE', 'LINA LIFTOFF', 'ELLA EXHAUST', 'ÅSA ASPHALT', 'RITA RIOT', 'DORIS DIESEL'];

    const teamKit = {
        TEAM_MAX: 16,
        // Start numbers nobody gets by chance, because extremists use them as a code.
        avoided: [14, 18, 28, 74, 88],
        DRIVER_MAX: 12,
        random: () => {
            const count = looks().length;
            const look = Math.floor(Math.random() * count);
            // With the painted faces the name suits the face.
            const names = looks()[look].pic ? TALK.drivers.filter(name => HER_NAMES.includes(name) === HER_FACES.includes(look)) : TALK.drivers;
            const numbers = Array.from({ length: 99 }, (_, i) => i + 1).filter(n => !teamKit.avoided.includes(n));
            return {
                teamName: anyOf(TALK.teams), driverName: anyOf(names), colorId: Math.floor(Math.random() * RTG.PAINTS),
                number: anyOf(numbers), emblem: Math.floor(Math.random() * 8), look, country: RTG.homeCountry()
            };
        },
        clean(raw, playerIndex) {
            raw = raw && typeof raw === 'object' ? raw : {};
            return {
                teamName: cleanName(raw.teamName, teamKit.TEAM_MAX, TALK.teams[playerIndex]),
                driverName: cleanName(raw.driverName, teamKit.DRIVER_MAX, 'PLAYER ' + (playerIndex + 1)),
                colorId: intIn(raw.colorId, 0, RTG.PAINTS - 1, playerIndex),
                number: intIn(raw.number, 1, 99, playerIndex + 1),
                emblem: intIn(raw.emblem, 0, 7, playerIndex),
                look: intIn(raw.look, 0, 99, playerIndex) % looks().length,
                // Teams from before there were countries get the one of the browser.
                country: LANDS.includes(raw.country) ? raw.country : RTG.homeCountry()
            };
        }
    };
    RTG.teamKit = teamKit;

    const faceOf = team => ({ ...looks()[team.look % looks().length], suit: color(team.colorId).main });
    const isCareer = G => G.session.mode === 'career';

    // The career driver has the chosen face. In the other modes both players get one of their own and a number tag.
    function humanFace(G, i, x, y) {
        const team = G.session.players[i].team;
        if (RTG.isKart(G.classId())) { portrait(G.ctx, { kart: team.colorId }, x, y, GOLD); return; }
        if (isCareer(G)) { portrait(G.ctx, faceOf(team), x, y, GOLD); return; }
        const box = portrait(G.ctx, looks()[i ? 8 : 9], x, y, color(team.colorId).light);
        // The player's number on a small chipped enamel plate in the team colour.
        lay(G.ctx, 'tag' + team.colorId, x + box.width - 10, y + box.height - 11, 11, 12, (fill, c) => {
            fill('rgba(0,0,6,0.7)', 0.6, 0.8, 10, 11);
            fill('#0c0b12', 0, 0, 10, 11);
            c.fillStyle = color(team.colorId).main;
            c.fillRect(0.6, 0.6, 8.8, 9.8);
            const shade = c.createLinearGradient(0, 0, 0, 11);
            shade.addColorStop(0, 'rgba(255,255,255,0.25)');
            shade.addColorStop(0.3, 'rgba(0,0,6,0.1)');
            shade.addColorStop(1, 'rgba(0,0,6,0.6)');
            c.fillStyle = shade;
            c.fillRect(0.6, 0.6, 8.8, 9.8);
            grit(c, 'chips', 10, 11, 3);
        });
        text(G.ctx, String(i + 1), x + box.width - 4, y + box.height - 9, { align: 'center', color: '#ffffff' });
    }

    function emblem(ctx, team, x, y) {
        put(ctx, RTG.art.emblem(team.emblem, team.colorId), Math.round(x), Math.round(y));
    }

    // ------------------------------------------------------------------ typing or picking a name

    const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ0123456789-&.!';

    // Opened on top of a screen as G.params.edit. Keyboards simply type; pads and fingers pick letters.
    const nameEditor = {
        open(G, label, value, max, done) {
            G.params.edit = { label, text: value, max, done, fresh: true };
            G.focus = null;
            G.sfx('select');
        },
        close(G, keep) {
            const e = G.params.edit;
            G.params.edit = null;
            G.focus = null;
            G.sfx(keep ? 'select' : 'back');
            if (keep) e.done(e.text);
        },
        type(G, ch) {
            const e = G.params.edit;
            if (ch === 'delete') e.text = e.text.slice(0, -1);
            else {
                // The first letter replaces the suggestion, like typing over selected text.
                const letter = typeable(ch);
                const next = (e.fresh ? '' : e.text) + letter;
                if (!letter || next.length > e.max || next === ' ') { G.sfx('denied'); return true; }
                e.text = next;
            }
            e.fresh = false;
            // Whoever types wants Enter to mean "done", not the letter that has the focus.
            G.focus = 'kdone';
            G.sfx('move');
            return true;
        },
        draw(G) {
            const ctx = G.ctx;
            const e = G.params.edit;
            const mid = G.W >> 1;
            const big = { font: 'big' };
            G.hots = [];
            shade(G, 0.8);
            panel(ctx, mid - 152, 30, 304, 196, '#112', GOLD);
            text(ctx, e.label, mid, 37, { align: 'center', color: GOLD });
            ctx.fillStyle = '#001';
            ctx.fillRect(mid - 120, 50, 240, 22);
            const w = width(e.text, big);
            if (e.fresh && e.text) {
                ctx.fillStyle = '#334a88';
                ctx.fillRect(mid - (w >> 1) - 3, 52, w + 6, 18);
            }
            if (e.text.trim()) text(ctx, e.text, mid, 56, { ...big, align: 'center', color: '#ffffff' });
            if (blink(G)) {
                ctx.fillStyle = GOLD;
                ctx.fillRect(mid + (w >> 1) + 3, 54, 2, 14);
            }
            text(ctx, G.touched || G.padSeen ? 'PICK LETTERS, THEN DONE' : 'TYPE A NAME, THEN PRESS ENTER', mid, 77, { align: 'center', color: DIM });
            [...LETTERS].forEach((ch, i) => {
                const x = mid - 143 + (i % 11) * 26;
                const y = 90 + Math.floor(i / 11) * 25;
                const on = hot(G, 'k' + ch, x, y, 25, 24, ch);
                plate(ctx, x, y, 25, 24, on ? 'lit' : 'steel');
                text(ctx, ch, x + 12, y + 9, { align: 'center', color: '#ffffff' });
            });
            button(G, 'kspace', 'SPACE', mid - 143, 194, 80, 26);
            button(G, 'kdelete', 'DELETE', mid - 59, 194, 80, 26);
            button(G, 'kdone', 'DONE', mid + 25, 194, 117, 26, { main: true });
        },
        press(G, id) {
            if (id === 'kdone') { nameEditor.close(G, true); return; }
            nameEditor.type(G, id === 'kspace' ? ' ' : id === 'kdelete' ? 'delete' : id.slice(1));
            G.focus = id;
        },
        key(G, act) {
            if (act !== 'back') return false;
            nameEditor.close(G, false);
            return true;
        }
    };

    // ------------------------------------------------------------------ the championship: who moves up

    const goalWord = G => isCareer(G) ? RTG.classAbove(G.classId()) === null ? 'MAKES YOU A LEGEND' : 'MOVES YOU UP' : 'WINS A TROPHY';

    // Said instead of the way up when the class itself is at stake: in the last two places, or before the last race
    // when a bad finish could still end there and the top is out of reach.
    function dangerLine(o) {
        const risk = o.risk;
        if (!risk || !o.racesLeft) return null;
        if (!risk.low && !(o.racesLeft === 1 && risk.sure < o.field && !o.sure)) return null;
        if (o.racesLeft > 1) return risk.sure ? 'DANGER ZONE! ' + (risk.sure === 1 ? 'A WIN' : NTH[risk.sure] + ' OR BETTER') + ' GETS YOU OUT' : 'DANGER ZONE! TWO RACES TO GET OUT';
        if (risk.sure) return (risk.sure === 1 ? 'ONLY A WIN' : NTH[risk.sure] + ' OR BETTER') + ' KEEPS YOU UP';
        if (risk.maybe) return (risk.maybe === 1 ? 'A WIN' : NTH[risk.maybe] + ' OR BETTER') + ' COULD STILL KEEP YOU UP';
        return 'EVERY PLACE PAYS: GO AND GET ONE';
    }

    // What the next race must bring. `sure` holds whatever the rivals do, so it is a promise; `maybe` is only a hope.
    function needLine(G, o) {
        if (o.racesLeft === 0) return o.inside ? (isCareer(G) ? o.place > o.limit ? 'ALL PODIUMS: YOU MOVE UP!' : RTG.classAbove(G.classId()) === null ? 'YOU ARE A LEGEND!' : 'YOU MOVE UP!' : 'ON THE PODIUM!') : o.risk && o.risk.low ? 'YOU DROP ONE CLASS' : isCareer(G) ? 'YOU STAY IN THIS CLASS' : 'OUTSIDE THE TOP ' + o.limit;
        const warning = dangerLine(o);
        if (warning) return warning;
        const kart = RTG.isKart(G.classId());
        const count = n => ['NO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'][n] || String(n);
        if (o.racesLeft === 1) {
            if (o.sure === o.field) return 'TOP ' + o.limit + ' IS SAFE! ' + (kart ? 'ENJOY THE LAST ONE' : 'RACE FOR THE MONEY');
            if (o.sure === 1) return 'A WIN ' + goalWord(G) + ' FOR SURE';
            if (o.sure > 1) return NTH[o.sure] + ' OR BETTER ' + goalWord(G) + ' FOR SURE';
            if (o.maybe > 0) return (o.maybe === 1 ? 'A WIN' : NTH[o.maybe] + ' OR BETTER') + ' WILL DO IF THE RIVALS SLIP';
            return kart ? 'DRIVE YOUR BEST LINE' : 'EVERY PLACE PAYS: GO AND GET ONE';
        }
        if (!o.racesRun) return 'TOP ' + o.limit + ' AFTER ' + o.racesLeft + (isCareer(G) ? RTG.classAbove(G.classId()) === null ? ' RACES: LEGENDS' : ' RACES MOVES UP' : ' RACES: THE PODIUM');
        if (o.sure === o.field) return 'ANY FINISH KEEPS YOU IN THE TOP ' + o.limit;
        const verb = o.racesRun && o.inside ? ' KEEPS' : ' PUTS';
        if (o.sure > 0) return (o.sure === 1 ? 'A WIN' : NTH[o.sure] + ' OR BETTER') + verb + ' YOU IN THE TOP ' + o.limit;
        return 'CLOSE THE GAP - ' + count(o.racesLeft) + ' RACES LEFT';
    }

    function needColor(o) {
        if (o.racesLeft === 0) return o.inside ? GOOD : o.risk && o.risk.low ? BAD : GOLD;
        if (dangerLine(o)) return BAD;
        return o.sure === o.field ? GOOD : o.sure ? GOLD : o.maybe || o.racesLeft > 1 ? BAD : DIM;
    }

    // Place and goal in one line, with the gap when there is room for it.
    function goalLine(G, o, max) {
        const aim = o.racesLeft ? G.goal() : null;
        if (aim) {
            // Always a step within reach: nobody is told that the race cannot be won.
            const pay = ': +' + money(aim.pay);
            // Said as an order for what comes, so that nobody takes it for praise or money just won.
            const words = aim.first ? 'BEAT ' + NTH[aim.place + 1] + pay : (aim.place === 1 ? 'WIN' : NTH[aim.place] + ' OR BETTER') + pay;
            const next = G.state === 'race' ? words : 'NEXT RACE: ' + words.replace(': +', ', +');
            return width(next) <= max ? next : words;
        }
        const need = needLine(G, o);
        if (!o.racesRun) return need;
        const gap = o.gap && !dangerLine(o) ? ' (' + o.gap + (o.inside ? ' ABOVE ' + NTH[o.limit + 1] : ' BEHIND ' + NTH[o.limit]) + ')' : '';
        const full = NTH[o.place] + gap + ': ' + need;
        return width(full) <= max ? full : NTH[o.place] + ': ' + need;
    }

    // ------------------------------------------------------------------ particles: confetti and sparks

    let bits = [];

    // With `floor` the bits bounce there, as sparks do.
    // Mostly sparks, some ash, and torn paper in the colours asked for.
    function burst(x, y, n, colors, speed = 90, up = 60, floor = 999) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const v = speed * (0.3 + Math.random());
            const kind = i % 5 === 4 ? 'paper' : i % 5 === 3 ? 'ash' : 'spark';
            const slow = kind === 'spark' ? 1.4 : 0.6;
            bits.push({ kind, x, y, vx: Math.cos(a) * v * slow, vy: (Math.sin(a) * v - up) * slow, life: 0.5 + Math.random() * 0.8, fill: colors[i % colors.length], g: kind === 'spark' ? 210 : 60, floor, size: kind === 'spark' ? 0.4 + Math.random() : 0.6 + Math.random() * 1.5, turn: Math.random() * 6 });
        }
    }

    // What rains on a winner: ash, torn paper and glowing sparks.
    function confetti(G, share = 0.3) {
        if (G.reducedMotion() || bits.length > 110 || Math.random() > share) return;
        // Near ones are large and fast, far ones small and slow.
        const near = Math.random();
        const kind = Math.random() < 0.65 ? 'ash' : 'paper';
        bits.push({ kind, x: Math.random() * G.W, y: -4, vx: Math.random() * 24 - 12, vy: 14 + near * 40, life: 9, g: 0, size: 0.4 + near * near * 1.7, turn: Math.random() * 6,
            fill: ['#8d836c', '#5e2a22', '#77715f', '#a59a80'][Math.floor(Math.random() * 4)] });
        if (Math.random() < 0.6) bits.push({ kind: 'spark', x: Math.random() * G.W, y: 230, vx: Math.random() * 30 - 15, vy: -40 - near * 80, life: 1.8, g: -6, size: 0.35 + near * 0.6, turn: 0, fill: '' });
    }

    function moveBits(dt) {
        for (const b of bits) {
            b.life -= dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.vy += b.g * dt;
            if (b.y > b.floor && b.vy > 0) {
                b.y = b.floor;
                b.vy *= -0.45;
                b.vx *= 0.7;
            }
        }
        bits = bits.filter(b => b.life > 0 && b.y < 260);
    }

    function drawBits(ctx) {
        for (const b of bits) {
            const spin = b.turn + b.life * 4;
            ctx.save();
            ctx.translate(b.x, b.y);
            if (b.kind === 'spark') {
                ctx.globalCompositeOperation = 'lighter';
                ctx.rotate(Math.atan2(b.vy, b.vx));
                const far = Math.min(9, 1.2 + Math.hypot(b.vx, b.vy) * 0.035) * b.size;
                const thick = Math.min(1, b.size);
                ctx.globalAlpha = Math.min(1, b.life * 2.4);
                ctx.fillStyle = 'rgba(255,110,20,0.55)';
                ctx.beginPath();
                ctx.moveTo(-far * 1.3, 0);
                ctx.lineTo(0.4, -0.6 * thick);
                ctx.lineTo(0.4, 0.6 * thick);
                ctx.fill();
                ctx.fillStyle = '#ffe7ae';
                ctx.beginPath();
                ctx.moveTo(-far * 0.7, 0);
                ctx.lineTo(0.4, -0.3 * thick);
                ctx.lineTo(0.4, 0.3 * thick);
                ctx.fill();
            } else {
                // Seen from the edge every now and then, as flat things are when they tumble.
                ctx.rotate(spin * 0.7);
                ctx.scale(1, 0.25 + 0.75 * Math.abs(Math.sin(spin)));
                ctx.globalAlpha = Math.min(1, b.life * 2);
                ctx.fillStyle = b.kind === 'ash' ? '#4a464c' : b.fill;
                ctx.beginPath();
                ctx.moveTo(-b.size, -b.size * 0.6);
                ctx.lineTo(b.size * 0.3, -b.size * 0.9);
                ctx.lineTo(b.size, b.size * 0.1);
                ctx.lineTo(b.size * 0.2, b.size * 0.5);
                ctx.lineTo(-b.size * 0.7, b.size * 0.8);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    // ------------------------------------------------------------------ while the pictures are being unpacked

    const loading = {
        enter(G, p) { p.shown = 0; },
        say: () => 'Loading.',
        update(G) {
            const p = G.params;
            p.shown += (clamp(G.loaded(), 0, 1) - p.shown) * 0.15;
        },
        draw(G, ctx) {
            const { shown } = G.params;
            const mid = G.W >> 1;
            ctx.fillStyle = '#0a0a12';
            ctx.fillRect(0, 0, G.W, G.H);
            stencil(ctx, 'RUST TO GLORY', mid, 88, G.W - 20);
            // A fuse of hazard tape burns towards the right.
            const w = 200;
            const x = mid - (w >> 1);
            well(ctx, x - 3, 131, w + 6, 10, METAL.ink);
            const at = Math.round(w * shown);
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, 131, at, 10);
            ctx.clip();
            hazard(ctx, x, 134, w);
            ctx.restore();
            ctx.fillStyle = '#ff8833';
            ctx.fillRect(x + at - 1, 133, 3, 6);
            ctx.fillStyle = '#ffffff';
            for (let i = 0; i < 4 && !G.reducedMotion(); i++) ctx.fillRect(x + at + 2 + Math.floor(Math.random() * 6), 131 + Math.floor(Math.random() * 9), 1, 1);
            if (!G.params.ready) text(ctx, 'LOADING THE GAME', mid, 150, { align: 'center', color: DIM });
            else if (G.reducedMotion() || performance.now() % 1000 < 700) text(ctx, G.touched || root.matchMedia && root.matchMedia('(pointer: coarse)').matches ? 'TAP TO START' : 'PRESS ANY KEY', mid, 150, { align: 'center', color: GOLD });
        },
        press() {},
        key(G, act) {
            if (G.params.ready && act !== 'back') G.go('title'); // Esc does not open the sound of a browser
            return true;
        }
    };

    // ------------------------------------------------------------------ title

    const TITLE_SHOW = 2.2; // seconds the picture has for itself before the menu slides in
    let titleSeen = false;

    // ---- the name of the game as a sign: rusted plate letters bolted to a girder, a stencilled TO, and GLORY in neon below

    // Letters cut from thick, rusty plate. Every one is riveted, one sits crooked. Kept as one picture, `size` = height of a letter.
    function ironWord(str, size) {
        const scale = size / 11;
        const stroke = 3 * scale;
        const gap = 1.2 * scale;
        const sizes = [...str].map(ch => letterOf(ch, 1).w * 1.12 * scale);
        const w = Math.ceil(sizes.reduce((sum, v) => sum + v + gap, 16));
        const h = Math.ceil(size + 26);
        return kept(['iron', str, size].join(), w, h, (box, c) => {
            const d = RTG.screens.density;
            const layer = paint => {
                const img = document.createElement('canvas');
                img.width = Math.round(w * d);
                img.height = Math.round(h * d);
                const p = img.getContext('2d');
                p.scale(d, d);
                paint(p);
                return img;
            };
            const each = visit => {
                let x = 6;
                [...str].forEach((ch, i) => {
                    visit(letterOf(ch, 1), x, sizes[i], i);
                    x += sizes[i] + gap;
                });
            };
            const shape = layer(p => {
                each((g, x, gw, i) => {
                    p.save();
                    p.translate(x + gw / 2, 6 + size / 2);
                    p.rotate([0.012, -0.018, 0.05, -0.01][i % 4]);
                    p.translate(-gw / 2, -size / 2);
                    p.beginPath();
                    p.rect(-3, 0, gw + 6, size);
                    p.clip();
                    p.lineWidth = stroke;
                    p.lineCap = 'square';
                    p.beginPath();
                    trace(p, g, 0, 0, gw, size, stroke, 2.6 * scale);
                    p.stroke();
                    p.restore();
                });
                // Bites that rust has taken out of the edges.
                const bites = layer(q => {
                    grit(q, 'chips', w, h, 3, 2.6);
                    q.globalCompositeOperation = 'destination-in';
                    q.beginPath();
                    for (let i = 0; i < 9; i++) q.rect((i * 61) % w, i % 2 ? 4 : size - 6, 12, 12);
                    q.fill();
                });
                p.globalCompositeOperation = 'destination-out';
                p.drawImage(bites, 0, 0, w, h);
            });
            const tinted = fill => layer(p => {
                p.drawImage(shape, 0, 0, w, h);
                p.globalCompositeOperation = 'source-in';
                p.fillStyle = fill;
                p.fillRect(0, 0, w, h);
            });
            // Thickness: seen a little from below.
            const flank = tinted('#1a0b06');
            for (let k = 3.4; k > 0; k -= 0.3) c.drawImage(flank, k * 0.45, k, w, h);
            c.drawImage(tinted('#4a2010'), 0.3, 0.7, w, h);
            const face = layer(p => {
                p.drawImage(shape, 0, 0, w, h);
                p.globalCompositeOperation = 'source-atop';
                const iron = p.createLinearGradient(0, 6, 0, 6 + size);
                [[0, '#a39a92'], [0.3, '#77675c'], [0.62, '#5c3a26'], [1, '#2c150c']].forEach(([at, fill]) => iron.addColorStop(at, fill));
                p.fillStyle = iron;
                p.fillRect(0, 0, w, h);
                grit(p, 'steel', w, h, 5);
                grit(p, 'rust', w, h, 12);
                p.globalAlpha = 0.75;
                grit(p, 'rust', w, h, 31, 2.4);
                p.globalAlpha = 0.8;
                grit(p, 'soot', w, h, 7);
                p.globalAlpha = 1;
                // Light on the upper edges, shade on the lower ones: the letter minus itself, moved a little.
                const edge = (fill, dx, dy) => layer(q => {
                    q.drawImage(tinted(fill), 0, 0, w, h);
                    q.globalCompositeOperation = 'destination-out';
                    q.drawImage(shape, dx, dy, w, h);
                });
                p.drawImage(edge('rgba(255,226,196,0.85)', 0.35, 0.55), 0, 0, w, h);
                p.drawImage(edge('rgba(0,0,6,0.7)', -0.6, -0.9), 0, 0, w, h);
                // The neon below colours the feet of the letters.
                const glow = p.createLinearGradient(0, 6 + size * 0.55, 0, 6 + size);
                glow.addColorStop(0, 'rgba(255,60,150,0)');
                glow.addColorStop(1, 'rgba(255,60,150,0.55)');
                p.fillStyle = glow;
                p.fillRect(0, 0, w, h);
            });
            c.drawImage(face, 0, 0, w, h);
            // Rivets at the ends and the corners of every stroke. Some have fallen out.
            let count = 0;
            each((g, x, gw) => {
                const seen = [];
                g.lines.forEach(({ points }) => points.forEach(q => {
                    const px = x + stroke / 2 + clamp(q.x, 0, 1) * (gw - stroke);
                    const py = 6 + stroke / 2 + clamp(q.y, 0, 1) * (size - stroke);
                    if (seen.some(([a, b]) => Math.hypot(a - px, b - py) < stroke * 0.8)) return;
                    seen.push([px, py]);
                    if (count++ % 7 === 4) {
                        c.fillStyle = '#050305';
                        c.beginPath();
                        c.arc(px, py, stroke * 0.12, 0, 7);
                        c.fill();
                    } else rivet(c, px, py, stroke * 0.135, count);
                }));
            });
        });
    }

    const GLORY = 3.4; // size of the neon word

    // GLORY again, in the puddles of the road. Left of the car only, which stands in front of it.
    function titleRoad(G, mid) {
        const { ctx } = G;
        const { sign } = neonSign('GLORY', MAGENTA, GLORY, { skip: 3 });
        // The sky steps back, so that the sign is the brightest thing in it.
        const dusk = ctx.createLinearGradient(0, 0, 0, 170);
        [[0, 'rgba(5,4,12,0.5)'], [0.7, 'rgba(6,4,14,0.36)'], [1, 'rgba(6,4,14,0)']].forEach(([at, fill]) => dusk.addColorStop(at, fill));
        ctx.fillStyle = dusk;
        ctx.fillRect(0, 0, G.W, 170);
        const rw = 104;
        const rh = 52;
        const wet = kept('titleroad', rw, rh, (box, c) => {
            const roll = dice(8);
            c.imageSmoothingQuality = 'high';
            // Row by row: each ripple bends the light its own way, and between them the road stays dark.
            for (let y = 0; y < rh; y += 0.5) {
                const near = y / rh;
                const gap = Math.sin(y * 2.3) + Math.sin(y * 1.1 + 2) * 0.8 + roll() * 0.9;
                if (gap < 0.05) continue;
                c.globalAlpha = Math.min(1, gap * 0.8);
                c.drawImage(sign.floor, 0, near * sign.floor.height * 0.9, sign.floor.width, Math.max(1, sign.floor.height * 0.02), Math.sin(y * 0.9) * 2 + (roll() - 0.5) * 3 * (0.4 + near), y, rw, 0.6);
            }
            c.globalAlpha = 1;
            // Only on the wet road: it comes from the lights in the upper left and widens towards us.
            const road = document.createElement('canvas');
            road.width = c.canvas.width;
            road.height = c.canvas.height;
            const r = road.getContext('2d');
            const d = RTG.screens.density;
            r.shadowColor = '#000000';
            r.shadowBlur = 8 * d;
            r.shadowOffsetX = road.width * 2; // the shape itself stays outside, only its soft shadow is used
            r.scale(d, d);
            r.beginPath();
            [[10, 6], [38, 4], [84, 24], [90, 46], [48, 48], [30, 28]].forEach(([x, y], i) => r[i ? 'lineTo' : 'moveTo'](x - rw * 2, y));
            r.fill();
            c.globalCompositeOperation = 'destination-in';
            c.drawImage(road, 0, 0, rw, rh);
        });
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = 0.6;
        ctx.drawImage(wet, mid - 120, 182, rw, rh);
        ctx.restore();
        ctx.imageSmoothingEnabled = false;
    }

    // Everything that hangs in the sky.
    function titleSign(G, mid) {
        const { ctx } = G;
        const beam = 61;
        const half = 104;
        const calm = G.reducedMotion();
        const t = calm ? 0 : G.time;
        // The smoke around the sign takes its colour.
        const glow = kept('titleglow', 200, 100, (box, c) => {
            c.scale(1, 0.5);
            const g = c.createRadialGradient(100, 100, 0, 100, 100, 100);
            [[0, 'rgba(255,50,140,0.42)'], [0.4, 'rgba(230,40,130,0.17)'], [1, 'rgba(200,30,120,0)']].forEach(([at, fill]) => g.addColorStop(at, fill));
            c.fillStyle = g;
            c.fillRect(0, 0, 200, 200);
        });
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(glow, mid - 210, 0, 420, 190);
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 7; i++) {
            const far = (i * 53 + t * (5 + i % 3 * 2)) % 340;
            puff(ctx, mid - 170 + far, 104 + i * 17 % 26, 34 + i * 5 % 17, 0.16 * Math.sin(far / 340 * Math.PI), i, i % 2 ? '#7a3158' : '#5a3a5c', t * 0.03 * (i % 2 ? 1 : -1));
        }
        lay(ctx, 'girder', mid - half - 10, 0, 2 * half + 20, 112, (box, c) => {
            const w = 2 * half + 20;
            // Chains from somewhere above.
            for (const x of [22, w - 22]) for (let y = -2, i = 0; y < beam - 2; y += 4.4, i++) {
                for (const [thick, fill] of [[1.7, '#000004'], [0.9, '#5a5058'], [0.3, '#a89a98']]) {
                    c.strokeStyle = fill;
                    c.lineWidth = thick;
                    c.beginPath();
                    c.ellipse(x, y + 2, i % 2 ? 0.5 : 1.7, 2.7, 0, 0, 7);
                    c.stroke();
                }
            }
            // Struts that carry the neon.
            for (const x of [34, w - 34]) {
                box('#000004', x - 1.6, beam, 3.6, 46);
                box('#3b3038', x - 1.2, beam, 2.2, 45.4);
                box('rgba(255,90,160,0.35)', x - 1.2, beam + 6, 0.5, 38);
            }
            box('#000004', 28, beam + 25, w - 56, 2.6);
            box('#33282f', 28, beam + 25.4, w - 56, 1.5);
            // The girder with its holes.
            box('#000005', 0, beam - 4.4, w, 10);
            const steel = c.createLinearGradient(0, beam - 4, 0, beam + 5);
            [[0, '#8b7c76'], [0.16, '#4b4044'], [0.2, '#2a2329'], [0.8, '#332329'], [0.84, '#8a3f5c'], [1, '#3a1826']].forEach(([at, fill]) => steel.addColorStop(at, fill));
            c.save();
            c.beginPath();
            c.rect(0.5, beam - 4, w - 1, 9);
            c.clip();
            c.fillStyle = steel;
            c.fillRect(0, beam - 4, w, 9);
            c.fillStyle = '#060408';
            for (let x = 16; x < w - 8; x += 17) {
                c.beginPath();
                c.ellipse(x, beam + 0.6, 4.4, 1.7, 0, 0, 7);
                c.fill();
            }
            c.translate(0, beam - 5);
            grit(c, 'rust', w, 12, 9);
            grit(c, 'soot', w, 12, 3);
            c.restore();
            for (let x = 7; x < w; x += 34) rivet(c, x, beam + 0.4, 0.9, x);
        });
        const rust = ironWord('RUST', 44);
        const rw = wide(rust);
        ctx.drawImage(rust, mid - half + 4, 5, rw, high(rust));
        // TO: a small plate on two rivets, sprayed in a hurry.
        ctx.save();
        ctx.translate(mid - half + rw + 24, 36);
        ctx.rotate(0.06);
        plate(ctx, -19, -14, 38, 28);
        text(ctx, 'TO', 0, -8.5, { font: 'plate', scale: 2, align: 'center', color: '#e0562c' });
        ctx.restore();
        // GLORY: the R has a bad contact.
        const bad = calm || Math.sin(G.time * 0.9) < 0.62 ? 0.96 : Math.sin(G.time * 47) * Math.sin(G.time * 13) > -0.15 ? 0.85 : 0.08;
        neon(G, 'GLORY', mid, 72, MAGENTA, GLORY, { skip: 3, power: 0.97, floor: false });
        neon(G, 'GLORY', mid, 72, MAGENTA, GLORY, { only: 3, power: bad, floor: false });
        ctx.restore();
        ctx.imageSmoothingEnabled = false;
    }

    const title = {
        enter(G, p) {
            G.music('title');
            bits = [];
            p.t = titleSeen || G.reducedMotion() ? TITLE_SHOW + 1 : 0;
            faceSoon(TALK.dealer.look, 'bust');
            if (G.save.career) faceSoon(faceOf(G.save.career.players[0].team));
            p.from = performance.now() - p.t * 1000;
            titleSeen = true;
        },
        say: () => 'Rust to Glory. Title menu.',
        update(G, dt) {
            // By the clock on the wall: game time nearly stands still in a covered window, and the menu must come all the same.
            G.params.t = Math.max(G.params.t + dt, (performance.now() - G.params.from) / 1000);
        },
        draw(G, ctx) {
            backdrop(G, 'title');
            const mid = G.W >> 1;
            const items = [['career', 'CAREER'], ['versus', 'VS RACE'], ['tournament', 'TOURNAMENT'], ['options', 'OPTIONS'], ['controls', 'CONTROLS']];
            titleRoad(G, mid);
            titleSign(G, mid);
            if (G.params.t < TITLE_SHOW) {
                hot(G, 'skip', 0, 0, G.W, G.H, 'Menu');
                // Nobody should have to guess that a key brings the menu at once.
                const label = G.touched ? 'TAP TO START' : G.padSeen ? 'PRESS A BUTTON' : 'PRESS ENTER';
                const w = width(label, { font: 'plate' }) + 40;
                plate(ctx, mid - (w >> 1), 236, w, 18, 'lit');
                rim(G, mid - (w >> 1), 236, w);
                text(ctx, label, mid, 241, { font: 'plate', align: 'center', color: '#fff6e6' });
                return;
            }
            // One slim row along the bottom edge, so that the big car keeps the stage.
            const slide = Math.round(Math.pow(clamp(1 - (G.params.t - TITLE_SHOW) * 3, 0, 1), 2) * 24);
            const o = { font: items.reduce((sum, [, label]) => sum + width(label, { font: 'plate' }) + 20, 0) < Math.min(G.W, 384) ? 'plate' : 'small' };
            const spare = Math.min(G.W, 384) - 6 - items.reduce((sum, [, label]) => sum + width(label, o) + 2, 0);
            const pad = Math.floor(spare / items.length);
            let x = mid - (items.reduce((sum, [, label]) => sum + width(label, o) + pad + 2, -2) >> 1);
            items.forEach(([id, label], i) => {
                const w = width(label, o) + pad;
                const on = hot(G, id, x, 236, w, 18, label, i === 0);
                plate(ctx, x, 236 + slide, w, 18, on ? 'lit' : 'steel');
                rim(G, x, 236 + slide, w);
                text(ctx, label, x + (w >> 1), 241 + slide, { ...o, align: 'center', color: on ? '#fff6e6' : '#d8d4c8' });
                x += w + 2;
            });
        },
        // Any key or tap skips the show.
        key(G, act) {
            if (G.params.t >= TITLE_SHOW) {
                // The menu is a row; up and down walk along it too.
                if (act !== 'up' && act !== 'down') return act === 'back';
                const at = G.hots.findIndex(h => h.id === G.focus) + (act === 'up' ? -1 : 1);
                if (G.hots[at]) { G.focus = G.hots[at].id; G.sfx('move'); }
                return true;
            }
            title.skip(G);
            return true;
        },
        skip(G) {
            G.params.t = TITLE_SHOW;
            G.focus = null;
        },
        press(G, id) {
            if (id === 'skip') { title.skip(G); return; }
            G.sfx('select');
            if (id === 'career') G.go(G.save.career ? 'slot' : 'team');
            else if (id === 'versus' || id === 'tournament') G.go('event', { mode: id });
            else G.go(id);
        }
    };

    // Shown when there is a career to continue.
    const slot = {
        draw(G, ctx) {
            backdrop(G, 'title', 0.6);
            const c = G.save.career;
            const player = c.players[0];
            const mid = G.W >> 1;
            const cls = RTG.CLASSES[RTG.classOf(c.raceIndex)], young = RTG.isKart(cls.id);
            headline(ctx, 'YOUR CAREER', mid, 24, 300);
            panel(ctx, mid - 140, 56, 280, 62, '#112', color(player.colorId).main);
            portrait(ctx, young ? { kart: player.colorId } : faceOf(player.team), mid - 130, 71);
            if (!young) emblem(ctx, player.team, mid + 108, 75);
            text(ctx, young ? 'CLASS ' + RTG.rankOf(cls.id) + ' OF ' + RTG.LADDER.length : player.team.teamName, mid, 63, { align: 'center', color: color(player.colorId).light });
            text(ctx, player.team.driverName, mid, 76, { align: 'center' });
            text(ctx, fit(cls.name.toUpperCase() + ' - RACE ' + (RTG.raceInCup(c.raceIndex) + 1) + '/' + RTG.raceCount(cls.id), 196), mid, 89, { align: 'center', color: GOLD });
            if (!young) text(ctx, 'BANK ' + money(player.money), mid, 102, { align: 'center' });
            // Careers from before there were countries got one by guess, so it can be put right here.
            const { country } = player.team;
            formRow(G, 'country', 'COUNTRY', landName(country), mid - 140, 121, 280, 14, mid + 34, country);
            button(G, 'continue', 'CONTINUE', mid - 84, 141, 168, 22, { main: true });
            if (G.params.sure) hazard(ctx, mid - 84, 164, 168);
            button(G, 'new', G.params.sure ? 'SURE? THIS ERASES IT' : 'NEW CAREER', mid - 84, 168, 168, 22);
            button(G, 'back', 'BACK', mid - 84, 195, 168, 22);
        },
        change(G, dir) {
            const { team: mine } = G.save.career.players[0];
            mine.country = landFrom(mine.country, dir);
            G.writeSave();
            G.sfx('move');
        },
        press(G, id) {
            if (id === 'country') { slot.change(G, stepOf(G)); return; }
            G.sfx(id === 'back' ? 'back' : 'select');
            if (id === 'continue') G.resumeCareer();
            else if (id === 'back') G.go('title');
            else if (G.params.sure) G.go('team');
            else G.params.sure = true;
        },
        key(G, act) {
            if (G.focus === 'country' && (act === 'left' || act === 'right')) {
                slot.change(G, act === 'left' ? -1 : 1);
                return true;
            }
            return goBack(G, act, 'title');
        }
    };

    function goBack(G, act, state, params) {
        if (act !== 'back') return false;
        G.sfx('back');
        G.go(state, params);
        return true;
    }

    // One line of a form: label on the left, a value with arrows on the right. `mid` is where the value is centred.

    // Clicking or tapping a form row: left of the value steps back, right of it steps on.
    function stepOf(G) {
        const h = G.hots.find(q => q.id === G.focus);
        return G.pointerX && h && G.pointerX < h.pivot ? -1 : 1;
    }

    const cycle = (v, dir, n) => (v + dir + n) % n;

    // ------------------------------------------------------------------ create your team (career)

    const FIELDS = [['teamName', 'TEAM NAME'], ['driverName', 'DRIVER'], ['country', 'COUNTRY'], ['colorId', 'COLOUR'], ['number', 'NUMBER'], ['emblem', 'EMBLEM'], ['look', 'FACE'], ['difficulty', 'DIFFICULTY'], ['karts', 'BEGIN IN']];
    // A young driver needs a name, a country and a colour. Team, emblem and face come with the first car.
    const YOUNG = ['driverName', 'country', 'colorId', 'number', 'difficulty', 'karts'];
    const fieldsOf = G => FIELDS.filter(f => !G.params.karts || YOUNG.includes(f[0]));
    const isName = id => id === 'teamName' || id === 'driverName';

    const team = {
        enter(G, p) {
            G.music('garage');
            p.team = teamKit.random();
            p.karts = true;
            p.difficulty = G.save.options.difficulty;
            bits = [];
            looks().forEach((_, look) => faceSoon(faceOf({ ...p.team, look })));
        },
        say: () => 'Create your team. Everything is filled in already: change what you like, or start at once.',
        update: (G, dt) => moveBits(dt),
        draw(G, ctx) {
            const t = G.params.team;
            const c = column(G);
            const col = color(t.colorId);
            scene(G, 'creator', 0, [{ x: 0.3, color: MAGENTA }]);
            // The car stands on a steel beam above the form.
            plate(ctx, -4, 93, G.W + 8, 7);
            rim(G, 0, 93, G.W);
            plumbing(G);
            const { karts } = G.params;
            titleBar(G, karts ? 'A YOUNG DRIVER' : 'CREATE YOUR TEAM', 'CAREER MODE');
            const img = RTG.art.carSide(karts ? RTG.LADDER[0] : 0, t.colorId, {}, t.number);
            park(ctx, img, c.x, 94, 152);
            const ix = c.x + 164;
            panel(ctx, ix - 5, 18, c.r - ix + 5, 74, '#112', col.main);
            portrait(ctx, karts ? { kart: t.colorId } : faceOf(t), ix + 1, 24, col.light);
            if (!karts) emblem(ctx, t, ix + 44, 28);
            text(ctx, String(t.number), ix + 76, 35, { font: 'big', color: '#ffffff' });
            const skull = RTG.art.mark && RTG.art.mark('player', 34);
            if (skull && !karts && ix + 102 + 34 <= c.r - 3) put(ctx, skull, ix + 102, 23);
            text(ctx, karts ? RTG.CLASSES[RTG.LADDER[0]].name.toUpperCase() : t.teamName, ix, 65, { color: col.light });
            text(ctx, t.driverName, ix + flag(ctx, t.country, ix, 77), 78);
            const mid = c.x + 90 + ((c.w - 98) >> 1);
            const list = fieldsOf(G), pitch = karts ? 18 : 13;
            list.forEach(([id, label], i) => {
                const y = 101 + i * pitch;
                if (isName(id)) {
                    const on = hot(G, id, c.x, y, c.w, pitch - 1, label + ' ' + t[id]);
                    plate(ctx, c.x, y, c.w, pitch - 1, on ? 'lit' : 'steel');
                    well(ctx, c.x + 86, y + 2, c.w - 89, pitch - 5, on ? '#310' : METAL.well);
                    text(ctx, label, c.x + 6, y + 3, { color: on ? '#ffffff' : '#ddddee' });
                    text(ctx, t[id], mid, y + 3, { align: 'center' });
                    if (on) text(ctx, G.touched ? 'EDIT' : 'TYPE', c.r - 6, y + 3, { align: 'right', color: GOLD });
                    return;
                }
                const value = { country: landName(t.country), colorId: col.name.toUpperCase(), number: String(t.number), emblem: (t.emblem + 1) + ' OF 8', look: (t.look + 1) + ' OF ' + looks().length, difficulty: STRENGTH[G.params.difficulty], karts: karts ? 'GO-KARTS, LEARN TO RACE' : 'CARS, SKIP THE KARTS' }[id];
                formRow(G, id, label, value, c.x, y, c.w, pitch - 1, mid, id === 'country' ? t.country : null);
            });
            if (G.touched && G.focus !== 'difficulty') text(ctx, karts ? 'LEFT THUMB STEERS, RIGHT THUMB GAS' : 'PADS STEER, THE GAS IS AUTOMATIC', c.mid, 245, { align: 'center' });
            else text(ctx, HONEST[G.params.difficulty], c.mid, 245, { align: 'center', color: GOLD });
            drawBits(ctx);
            button(G, 'start', 'START CAREER', c.x + 160, 218, c.w - 160, 24, { main: true });
            button(G, 'random', 'SURPRISE ME', c.x + 60, 218, 96, 24);
            button(G, 'back', 'BACK', c.x, 218, 56, 24);
            if (G.params.edit) nameEditor.draw(G);
        },
        change(G, id, dir) {
            const t = G.params.team;
            if (id === 'difficulty') G.params.difficulty = cycle(G.params.difficulty, dir, 3);
            else if (id === 'karts') G.params.karts = !G.params.karts;
            else if (id === 'number') t.number = cycle(t.number - 1, dir, 99) + 1;
            else if (id === 'country') t.country = landFrom(t.country, dir);
            else t[id] = cycle(t[id], dir, id === 'colorId' ? RTG.PAINTS : id === 'emblem' ? 8 : looks().length);
            G.sfx('move');
        },
        edit(G, id) {
            const max = id === 'teamName' ? teamKit.TEAM_MAX : teamKit.DRIVER_MAX;
            const t = G.params.team;
            nameEditor.open(G, FIELDS.find(f => f[0] === id)[1], t[id], max, value => {
                t[id] = cleanName(value, max, t[id]);
                G.focus = id;
            });
        },
        press(G, id) {
            if (G.params.edit) nameEditor.press(G, id);
            else if (id === 'back') goBack(G, 'back', 'title');
            else if (id === 'random') {
                // Where somebody comes from is not a matter of luck.
                G.params.team = { ...teamKit.random(), country: G.params.team.country };
                const col = color(G.params.team.colorId);
                G.sfx('buy');
                if (!G.reducedMotion()) burst(column(G).x + 80, 70, 26, ['#ffffff', col.light, col.main]);
            } else if (id === 'start') {
                G.sfx('select');
                G.save.options.difficulty = G.params.difficulty;
                G.newCareer(G.params.team, G.params.difficulty, !G.params.karts);
            } else if (isName(id)) team.edit(G, id);
            else team.change(G, id, stepOf(G));
        },
        // Typing on a name field starts editing it at once; on the country it jumps to that letter.
        typing: G => Boolean(G.params.edit) || isName(G.focus) || G.focus === 'country',
        type(G, ch) {
            if (!G.params.edit && G.focus === 'country') {
                const next = /^[a-z]$/i.test(ch) && landWith(G.params.team.country, ch);
                if (!next) return false;
                G.params.team.country = next;
                G.sfx('move');
                return true;
            }
            if (!G.params.edit) {
                if (ch === ' ' || ch === 'delete' || !typeable(ch)) return false;
                team.edit(G, G.focus);
            }
            return nameEditor.type(G, ch);
        },
        key(G, act) {
            if (G.params.edit) return nameEditor.key(G, act);
            if (act === 'back') return goBack(G, act, 'title');
            if ((act === 'left' || act === 'right') && FIELDS.some(f => f[0] === G.focus)) {
                if (!isName(G.focus)) team.change(G, G.focus, act === 'left' ? -1 : 1);
                return true;
            }
            return false;
        }
    };

    // ------------------------------------------------------------------ set up a versus race or a tournament

    // Kept while the page is open, so the next race of the evening is two presses away.
    const chosen = { players: 2, classId: 0, track: 0, laps: 0, rivals: 2, strength: 1, tuning: 0, weapons: true };
    const RIVALS = [[0, 'NONE'], [4, 'FOUR'], [7, 'FULL FIELD']];
    const STRENGTH = ['EASY', 'NORMAL', 'HARD'];
    // What the choice really does; must agree with TUNING.difficulty in data.js.
    const HONEST = ['RIVALS GO EASY ON YOU', 'RIVALS EASE OFF WHEN YOU STRUGGLE', 'RIVALS SHOW NO MERCY'];
    const TUNING = ['STOCK', 'TUNED', 'FULL'];
    const MAX_LAPS = 9;

    const event = {
        enter(G) {
            G.music('garage');
            chosen.light = Math.floor(Math.random() * 1e6);
            if (G.touched) chosen.players = 1; // the pads on the screen are for one
        },
        say: G => G.params.mode === 'versus' ? 'Set up a versus race.' : 'Choose a tournament.',
        track: i => RTG.getTrack(RTG.firstRace(chosen.classId) + i, chosen.light * 31 + 1), // day or night as in the race itself
        rows(G) {
            const rows = [['players', 'PLAYERS', chosen.players === 1 ? 'ONE' : 'TWO'], ['classId', 'CLASS', RTG.CLASSES[chosen.classId].name.toUpperCase()]];
            const armed = ['weapons', 'WEAPONS', !armory(chosen.classId).length ? 'FROM CLASS ' + RTG.rankOf(Math.min(...RTG.WEAPONS.map(w => w.unlockClass))) : chosen.weapons ? 'ON' : 'OFF'];
            const kart = RTG.isKart(chosen.classId);
            if (G.params.mode === 'tournament') return kart ? rows : rows.concat([armed]);
            const track = event.track(chosen.track);
            return rows.concat([
                ['track', 'TRACK', track.name.toUpperCase()], ['laps', 'LAPS', String(chosen.laps || track.laps)],
                ['rivals', 'RIVALS', RIVALS[chosen.rivals][1]], ['strength', 'STRENGTH', STRENGTH[chosen.strength]]
            ], kart ? [] : [['tuning', 'TUNING', TUNING[chosen.tuning]], armed]);
        },
        draw(G, ctx) {
            const versus = G.params.mode === 'versus';
            const c = column(G);
            const races = RTG.raceCount(chosen.classId), kart = RTG.isKart(chosen.classId);
            if (versus) {
                scene(G, 'versus', 3, [{ x: 0.2, color: REDDISH }, { x: 0.8, color: CYAN }]);
                neon(G, 'VERSUS', G.W >> 1, 44, REDDISH, 3);
            } else {
                scene(G, 'lobby', 3, [{ x: 0.5, color: GREEN }, { x: 0.05, color: MAGENTA }]);
                neon(G, (races === 2 ? 'TWO' : 'THREE') + ' RACES', G.W >> 1, 34, GREEN);
                neon(G, 'ONE CUP', (G.W >> 1) + 54, 74, MAGENTA); // beside the cup, not on it
            }
            plumbing(G);
            titleBar(G, versus ? 'VS RACE' : 'TOURNAMENT', G.touched && chosen.players === 2 ? 'TWO NEED KEYS OR GAMEPADS' : versus ? 'SAME ' + (kart ? 'KART' : 'CAR') + ' FOR EVERYBODY' : races + ' RACES' + (kart ? '' : ', BUDGET ' + money(G.budget(chosen.classId))));
            // The scene owns the upper half. The car stands on its round stage, everything to choose is beside it.
            const w = Math.min(190, c.w - 142);
            const x = c.r - w;
            const rows = event.rows(G);
            const pitch = versus ? 14 : 16;
            const y0 = 226 - rows.length * pitch - (versus ? 0 : 44);
            rows.forEach(([id, label, value], i) => {
                // Arrows line up below each other; only a very long value moves its own.
                const left = width(value) > w - 96 ? x + 14 + width(label) : x + 64;
                formRow(G, id, label, value, x, y0 + i * pitch, w, pitch - 1, (left + x + w - 8) >> 1);
            });
            const small = (track, mx, my, mw, mh, margin) => {
                panel(ctx, mx, my, mw, mh, '#141318');
                trackMap(G, track, mx, my, mw, mh, margin);
            };
            if (versus) {
                const track = event.track(chosen.track);
                small(track, c.x, 96, 74, 44);
                [surfacesOf(track)[0], track.night && 'NIGHT', track.weather && track.weather.toUpperCase()].filter(Boolean)
                    .forEach((l, i) => text(ctx, fit(l, 56), c.x + 79, 101 + i * 12, { color: i ? INK : GOLD }));
            } else {
                const mw = Math.floor((w - 2 * (races - 1)) / races);
                for (let i = 0; i < races; i++) small(event.track(i), x + i * (mw + 2), 183, mw, 43, races > 3 ? 7 : 16);
            }
            // The hall of the tournament belongs to the cup; only the duel shows the car.
            if (versus) park(ctx, RTG.art.carSide(chosen.classId, lastColors[0], {}, 1), c.x - 2, 222, c.w - w);
            button(G, 'back', 'BACK', c.x, 230, 90, 21);
            button(G, 'next', kart ? 'KARTS' : 'CARS', c.x + 96, 230, c.w - 96, 21, { main: true });
        },
        change(G, id, dir) {
            if (id === 'players') chosen.players = 3 - chosen.players;
            else if (id === 'weapons') {
                if (!armory(chosen.classId).length) { G.sfx('denied'); return; }
                chosen.weapons = !chosen.weapons;
            } else if (id === 'laps') chosen.laps = cycle((chosen.laps || event.track(chosen.track).laps) - 1, dir, MAX_LAPS) + 1;
            else {
                // Classes in the order of the career: karts first.
                if (id === 'classId') chosen.classId = RTG.LADDER[cycle(RTG.rankOf(chosen.classId) - 1, dir, RTG.LADDER.length)];
                else chosen[id] = cycle(chosen[id], dir, id === 'track' ? RTG.raceCount(chosen.classId) : 3);
                chosen.track = Math.min(chosen.track, RTG.raceCount(chosen.classId) - 1);
                // Another road, another distance: go back to what suits it.
                if (id === 'classId' || id === 'track') chosen.laps = 0;
            }
            G.sfx('move');
        },
        press(G, id) {
            if (id === 'back') goBack(G, 'back', 'title');
            else if (id === 'next') {
                G.sfx('select');
                G.go('setup', { mode: G.params.mode, humans: chosen.players });
            } else event.change(G, id, stepOf(G));
        },
        key(G, act) {
            if (act === 'back') return goBack(G, act, 'title');
            if ((act === 'left' || act === 'right') && G.focus !== 'back' && G.focus !== 'next') {
                event.change(G, G.focus, act === 'left' ? -1 : 1);
                return true;
            }
            return false;
        },
        start(G, teams) {
            const { classId, track, strength, tuning, weapons } = chosen;
            if (G.params.mode === 'tournament') G.newTournament({ classId, weapons }, teams);
            else G.newVersus({ classId, track, laps: chosen.laps || event.track(track).laps, rivals: RIVALS[chosen.rivals][0], strength, tuning, weapons }, teams, chosen.light);
        }
    };

    // ------------------------------------------------------------------ name, colour and controls for versus and tournament

    const lastNames = ['PLAYER 1', 'PLAYER 2'];
    const lastColors = [0, 1];
    const lastLands = [null, null];

    const setup = {
        enter(G, p) {
            p.ready = Array(p.humans).fill(false);
            p.row = [0, 0]; // what left and right change for each player: 0 the colour, 1 the country
            const { career } = G.save;
            lastLands[0] = lastLands[0] || (career ? career.players[0].team.country : RTG.homeCountry());
            lastLands[1] = lastLands[1] || RTG.homeCountry();
            if (p.humans === 2 && lastColors[0] === lastColors[1]) lastColors[1] = cycle(lastColors[1], 1, RTG.PAINTS);
        },
        say: () => 'Choose colours with left and right, change the name with up, go to the country with down, then confirm.',
        change(G, i, dir) {
            const p = G.params;
            if (p.ready[i]) return;
            if (p.row[i]) lastLands[i] = landFrom(lastLands[i], dir);
            else do lastColors[i] = cycle(lastColors[i], dir, RTG.PAINTS);
            while (p.humans === 2 && lastColors[0] === lastColors[1]);
            G.sfx('move');
        },
        confirm(G, i) {
            const p = G.params;
            p.ready[i] = !p.ready[i];
            G.sfx('select');
            if (p.ready.every(Boolean)) event.start(G, p.ready.map((_, k) => ({ colorId: lastColors[k], driverName: lastNames[k], number: k + 1, country: lastLands[k] })));
        },
        rename(G, i) {
            if (G.params.ready[i]) return;
            nameEditor.open(G, 'NAME OF PLAYER ' + (i + 1), lastNames[i], teamKit.DRIVER_MAX, value => {
                const name = cleanName(value, teamKit.DRIVER_MAX, lastNames[i]);
                // Two drivers with one name would make the table impossible to read.
                if (name === lastNames[1 - i]) G.sfx('denied');
                else lastNames[i] = name;
            });
        },
        draw(G, ctx) {
            const p = G.params;
            const two = p.humans === 2;
            if (p.mode === 'versus') scene(G, 'versus', 3, [{ x: 0.2, color: CYAN }, { x: 0.8, color: REDDISH }], 0.15);
            else scene(G, 'lobby', 3, [{ x: 0.5, color: GREEN }, { x: 0.05, color: MAGENTA }], 0.15);
            titleBar(G, two ? 'WHO IS RACING?' : RTG.isKart(chosen.classId) ? 'YOUR KART' : 'YOUR CAR', G.touched ? '' : 'UP: RENAME, DOWN: COUNTRY');
            const c = column(G);
            const w = (c.w - 6) >> 1;
            for (let i = 0; i < p.humans; i++) {
                // Player 2 sits on the WASD side, so its half is on the left here and in the race.
                const x = two ? c.x + (1 - i) * (w + 6) : c.r - w;
                const mid = x + (w >> 1);
                const col = color(lastColors[i]);
                const img = RTG.art.carSide(chosen.classId, lastColors[i], {}, i + 1);
                // Alone, the car keeps its place on the round stage of the screen before.
                if (two) park(ctx, img, mid - 76, 142, 152);
                else park(ctx, img, c.x - 2, 222, 144);
                panel(ctx, x, 142, w, 94, p.ready[i] ? '#021' : '#112', col.main);
                button(G, 'name' + i, lastNames[i], x + 4, 145, w - 8, 14);
                if (!p.ready[i] && !G.touched) well(ctx, x + 32, 160 + p.row[i] * 15, w - 64, 14, '#310');
                button(G, 'prev' + i, '<', x + 4, 160, 26, 14);
                text(ctx, col.name.toUpperCase(), mid, 164, { align: 'center', color: col.light });
                button(G, 'next' + i, '>', x + w - 30, 160, 26, 14);
                const land = fit(landName(lastLands[i]), w - 82);
                button(G, 'landprev' + i, '<', x + 4, 175, 26, 14);
                G.hots[G.hots.length - 1].repeat = true;
                const pole = flag(ctx, lastLands[i], mid - ((width(land) + 16) >> 1), 178);
                text(ctx, land, mid + (pole >> 1), 179, { align: 'center' });
                button(G, 'landnext' + i, '>', x + w - 30, 175, 26, 14);
                G.hots[G.hots.length - 1].repeat = true;
                if (G.touched && !two) {
                    (RTG.isKart(chosen.classId) ? ['LEFT THUMB STEERS, RIGHT', 'DRIFTS. GAS IS AUTOMATIC!'] : ['PADS STEER AND BRAKE.', 'GAS IS AUTOMATIC!']).forEach((l, k) => text(ctx, l, mid, 192 + k * 12, { align: 'center', color: k ? GOLD : INK }));
                } else if (RTG.isKart(chosen.classId)) {
                    keyCross(ctx, (two ? DUO_KEYS[i] : SOLO_KEYS).cross, x + 4, 190);
                    text(ctx, 'GAS AND STEER', x + 53, 194);
                    keycap(ctx, keyLabel((two ? DUO_KEYS[i] : SOLO_KEYS).drift), x + 53, 203, ACTION.drift[0]);
                    text(ctx, 'DRIFT', x + 70, 206);
                } else keyHelp(ctx, two ? DUO_KEYS[i] : SOLO_KEYS, x + 4, 190, chosen.weapons && armory(chosen.classId).length > 0);
                button(G, 'ready' + i, p.ready[i] ? 'READY!' : two ? 'READY: ' + DUO_KEYS[i].nitro : 'LET US RACE', x + 4, 219, w - 8, 15, { main: i === 0 });
            }
            button(G, 'back', 'BACK', c.mid - 40, 238, 80, 16);
            if (p.edit) nameEditor.draw(G);
        },
        press(G, id) {
            if (G.params.edit) { nameEditor.press(G, id); return; }
            const i = Number(id.slice(-1)) || 0;
            if (id === 'back') goBack(G, 'back', 'event', { mode: G.params.mode });
            else if (/^(land)?(prev|next)/.test(id)) {
                G.params.row[i] = id.startsWith('land') ? 1 : 0;
                setup.change(G, i, id.includes('prev') ? -1 : 1);
            }
            else if (id.startsWith('name')) setup.rename(G, i);
            else setup.confirm(G, i);
        },
        typing: G => Boolean(G.params.edit),
        type: (G, ch) => nameEditor.type(G, ch),
        // Two players choose at the same time, each on their own keys.
        key(G, act, player) {
            if (G.params.edit) return nameEditor.key(G, act);
            if (act === 'back') return goBack(G, act, 'event', { mode: G.params.mode });
            const i = G.params.humans === 2 && player === 2 ? 1 : 0;
            if (act === 'left' || act === 'right') setup.change(G, i, act === 'left' ? -1 : 1);
            else if (act === 'down' || act === 'up' && G.params.row[i]) {
                if (!G.params.ready[i]) G.params.row[i] = act === 'down' ? 1 : 0;
                G.sfx('move');
            } else if (act === 'up') setup.rename(G, i);
            else if (act === 'ok') setup.confirm(G, i);
            return true;
        }
    };

    // ------------------------------------------------------------------ how to play, options

    const controls = {
        draw(G, ctx) {
            backdrop(G, 'garage', 0.65);
            titleBar(G, 'CONTROLS');
            const c = column(G);
            // One player: the keyboard as the hands find it, left hand on the action keys, right hand on the arrows.
            panel(ctx, c.x, 18, c.w, 68, '#112', GOLD);
            text(ctx, 'ONE PLAYER', c.x + 6, 22, { color: GOLD });
            [['fire', 'drop', 'cycle'], ['horn', 'drift', 'map']].forEach((row, j) => {
                row.forEach((id, i) => keyFor(ctx, SOLO_KEYS, id, c.x + 8 + j * 5 + i * 72, 35 + j * 16));
            });
            keyFor(ctx, SOLO_KEYS, 'nitro', c.x + 40, 68);
            keyCross(ctx, ARROWS, c.r - 52, 38);
            text(ctx, 'DRIVE', c.r - 31, 70, { align: 'center' });
            // Two players share the keyboard, on the same sides as their halves of the screen.
            const w = (c.w - 4) >> 1;
            DUO_KEYS.forEach((set, i) => {
                const x = c.x + (1 - i) * (w + 4);
                panel(ctx, x, 89, w, 71, '#112', color(i).main);
                text(ctx, 'PLAYER ' + (i + 1), x + 5, 94, { color: color(i).light });
                keyCross(ctx, set.cross, x + 5, 112);
                ['nitro', 'fire', 'drop', 'cycle', 'drift'].forEach((id, k) => keyFor(ctx, set, id, x + 60, 91 + k * 13.5 | 0));
            });
            panel(ctx, c.x, 162, c.w, 68);
            (G.touched ? [
                ['TOUCH', 'ARROWS STEER. GAS IS AUTOMATIC'],
                ['DRIFT', 'HOLD IT IN TIGHT CORNERS'],
                ['BRAKE', 'FROM CLASS ' + RTG.rankOf(RTG.BRAKE_FROM) + ', BEFORE THE CORNER'],
                ['NITRO', 'FROM CLASS ' + RTG.rankOf(RTG.PARTS_FROM) + ', IF YOU BUY IT'],
                ['FIRE, DROP', 'FROM CLASS ' + RTG.rankOf(Math.min(...RTG.WEAPONS.map(w => w.unlockClass))) + ', IF YOU BUY THEM'],
                ['MAP, II', 'BIG MAP, PAUSE'],
                ['CORNERS', 'CUTTING CORNERS COSTS TIME']
            ] : [
                ['GAMEPAD', 'STICK + TRIGGERS DRIVE, A: NITRO'],
                ['', 'X: FIRE, B: DROP, Y: SWITCH WEAPON'],
                ['', 'RB: DRIFT, LB: HORN, SELECT: MAP'],
                ['ALWAYS', 'ESC OR P: PAUSE, M: SOUND ON/OFF'],
                ['PLAYER 1', '3 KEYS RIGHT OF M, 1 RIGHT OF L'],
                ['CORNERS', 'OFF THE GAS, TURN IN, FULL GAS'],
                ['', 'CUTTING CORNERS COSTS TIME']
            ]).forEach(([head, body], i) => {
                text(ctx, head, c.x + 6, 165 + i * 9, { color: GOLD });
                text(ctx, fit(body, c.w - (G.touched ? 86 : 66)), c.x + (G.touched ? 80 : 60), 165 + i * 9);
            });
            button(G, 'back', 'GOT IT', c.mid - 50, 232, 100, 18);
        },
        press: G => goBack(G, 'back', 'title'),
        key: (G, act) => goBack(G, act, 'title')
    };

    const options = {
        draw(G, ctx) {
            if (G.race) { G.drawRace(); shade(G, 0.7); } else backdrop(G, 'garage', 0.6);
            const mid = G.W >> 1;
            headline(ctx, 'OPTIONS', mid, 22, 300);
            const o = G.save.options;
            const row = (id, label, value, y) => {
                const x = mid - 120;
                const on = hot(G, id, x, y, 240, 26, label + ' ' + value);
                plate(ctx, x, y, 240, 26, on ? 'lit' : 'steel');
                well(ctx, x + 86, y + 4, 148, 17, on ? '#310' : METAL.well);
                text(ctx, label, x + 10, y + 9, { color: on ? '#ffffff' : INK });
                for (let i = 0; i < 10; i++) {
                    lamp(ctx, x + 100 + i * 12, y + 18 - i, 9, i + 3, i < value ? (o.muted ? '#77707a' : i > 7 ? '#d8321c' : RUST) : null);
                }
                arrow(ctx, x + 90, y + 10, -1, on ? '#ffffff' : DIM);
                arrow(ctx, x + 226, y + 10, 1, on ? '#ffffff' : DIM);
            };
            row('music', 'MUSIC', o.music, 50);
            row('sfx', 'EFFECTS', o.sfx, 78);
            // It belongs to the career; a race that is already running keeps its rivals.
            const { career } = G.save;
            if (!G.race || isCareer(G)) {
                const level = career ? career.difficulty : o.difficulty;
                button(G, 'difficulty', 'DIFFICULTY: ' + STRENGTH[level] + (G.race ? ' FROM THE NEXT RACE' : ''), mid - 120, 106, 240, 20);
                text(ctx, HONEST[level], mid, 128, { align: 'center', color: GOLD });
            }
            button(G, 'mute', o.muted ? 'SOUND IS OFF' : 'SOUND IS ON', mid - 120, 139, 240, 20);
            button(G, 'crt', 'OLD TUBE SCREEN: ' + (o.tube > 0.5 ? 'STRONG' : o.tube ? 'FAINT' : 'OFF'), mid - 120, 161, 240, 20);
            if (G.canFullscreen()) button(G, 'full', 'FULL SCREEN', mid - 120, 183, 240, 20);
            button(G, 'back', 'BACK', mid - 60, 207, 120, 20);
            text(ctx, fit(songLine() || 'ORIGINAL GAME MUSIC. INSPIRED BY LITHIUM WAVES', G.W - 20), mid, 232, { align: 'center', color: GOLD });
        },
        adjust(G, id, dir) {
            const o = G.save.options;
            o[id] = clamp(o[id] + dir, 0, 10);
            G.applyOptions();
            G.writeSave();
            G.sfx('select');
        },
        press(G, id) {
            if (id === 'back') { options.leave(G); return; }
            if (id === 'full') G.toggleFullscreen();
            else if (id === 'difficulty') {
                const { career, options: o } = G.save;
                o.difficulty = cycle(career ? career.difficulty : o.difficulty, 1, 3);
                if (career) career.difficulty = o.difficulty;
                G.writeSave();
                G.sfx('select');
            }
            else if (id === 'mute') {
                G.save.options.muted = !G.save.options.muted;
                G.applyOptions();
                G.writeSave();
            } else if (id === 'crt') {
                G.save.options.tube = G.save.options.tube > 0.5 ? 0 : G.save.options.tube ? 0.7 : 0.35;
                G.applyOptions();
                G.writeSave();
                G.sfx('select');
            } else if (G.pointerX) options.adjust(G, id, G.pointerX < (G.W >> 1) + 40 ? -1 : 1);
            else options.adjust(G, id, 1);
        },
        leave(G) {
            G.sfx('back');
            if (G.race) G.go('pause');
            else G.go('title');
        },
        key(G, act) {
            if (act === 'back') { options.leave(G); return true; }
            if ((act === 'left' || act === 'right') && (G.focus === 'music' || G.focus === 'sfx')) {
                options.adjust(G, G.focus, act === 'left' ? -1 : 1);
                return true;
            }
            return false;
        }
    };

    function shade(G, amount) {
        G.ctx.fillStyle = 'rgba(8,8,20,' + amount + ')';
        G.ctx.fillRect(0, 0, G.W, G.H);
    }

    // A garage has signs on its wall: this dark steel band keeps them from showing through between the letters.
    function headBand(G) {
        G.ctx.globalAlpha = 0.86;
        lay(G.ctx, 'band' + G.W, 0, 17, G.W, 33, (box, c) => {
            const face = c.createLinearGradient(0, 0, 0, 33);
            face.addColorStop(0, '#26242c');
            face.addColorStop(1, '#0c0b10');
            c.fillStyle = face;
            c.fillRect(0, 0, G.W, 33);
            grit(c, 'steel', G.W, 33, 8);
            grit(c, 'soot', G.W, 33, 2);
            gritEdge(c, 'rust', G.W, 33, 4, 6, 0.8);
            box('rgba(180,180,200,0.4)', 0, 30.6, G.W, 0.4);
            box('#000006', 0, 31.4, G.W, 1.6);
        });
        G.ctx.globalAlpha = 1;
    }

    // ------------------------------------------------------------------ track maps

    // The road, drawn with chalk on a dirty plate. The way of the joker lap is orange.
    function trackMap(G, track, x, y, w, h, margin = 16) {
        const ctx = G.ctx;
        const cells = track.path.concat(track.joker ? track.joker.path : []);
        const minC = Math.min(...cells.map(p => p.c));
        const maxC = Math.max(...cells.map(p => p.c));
        const minR = Math.min(...cells.map(p => p.r));
        const maxR = Math.max(...cells.map(p => p.r));
        const s = Math.min((w - margin) / (maxC - minC + 1), (h - margin) / (maxR - minR + 1), 22);
        const at = p => ({ x: (w - s * (maxC - minC)) / 2 + (p.c - minC) * s, y: (h - s * (maxR - minR)) / 2 + (p.r - minR) * s });
        const n = track.path.length;
        const key = [track.name, w, h, margin].join();
        lay(ctx, 'map' + key, x, y, w, h, (box, c) => {
            const chalk = kept('chalk' + key, w, h, (none, p) => {
                const joker = track.joker ? [track.path[track.joker.from], ...track.joker.path, track.path[track.joker.to]] : [];
                const draw = (list, closed, fill, thick) => {
                    p.strokeStyle = fill;
                    p.lineWidth = thick;
                    p.lineCap = 'round';
                    p.lineJoin = 'round';
                    p.beginPath();
                    // The long bends of a race circuit are drawn point by point.
                    const points = list.flatMap(q => !q.arc ? [at(q)] : [1, 2, 3, 4].map(k => {
                        const b = RTG.track.arcPoint(q.arc, (q.part + k / 4) / q.arc.m, 0);
                        return Object.assign(at({ c: b.x / RTG.TILE - 0.5, r: b.y / RTG.TILE - 0.5 }), { bent: true });
                    }));
                    // A lap starts in the middle between two corners, so that every corner can be round.
                    const last = points[points.length - 1];
                    if (closed) p.moveTo((last.x + points[0].x) / 2, (last.y + points[0].y) / 2);
                    else p.moveTo(points[0].x, points[0].y);
                    points.forEach((q, i) => {
                        const next = points[(i + 1) % points.length];
                        if (q.bent || !closed && (i === 0 || i === points.length - 1)) p.lineTo(q.x, q.y);
                        else p.arcTo(q.x, q.y, next.x, next.y, s * 0.45);
                    });
                    if (closed) p.closePath();
                    p.stroke();
                };
                const road = clamp(s * 0.42, 2, 6);
                if (joker.length) draw(joker, false, '#ff8a3c', road + 1.1);
                draw(track.path, true, '#ddd8ca', road + 1.1);
                // Between the two edges the chalk was only rubbed on with the flat side.
                p.globalCompositeOperation = 'destination-out';
                p.globalAlpha = 0.62;
                draw(track.path, true, '#000', road - 0.5);
                if (joker.length) draw(joker, false, '#000', road - 0.5);
                p.globalAlpha = 0.6;
                grit(p, 'worn', w, h, n, 3);
            });
            c.globalAlpha = 0.35;
            c.drawImage(chalk, 0.5, 0.7, w, h);
            c.globalAlpha = 1;
            c.drawImage(chalk, 0, 0, w, h);
            // The start: a strip of squares across the road.
            const start = at(track.path[track.start.index]);
            c.translate(start.x, start.y);
            c.rotate(track.start.angle);
            for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) box((i + j) & 1 ? '#0b0a0e' : '#fffaf0', j * 1.1 - 1.1, i * 1.25 - 3.75, 1.1, 1.25);
        });
        // A lamp runs a lap to show the direction.
        const d = (track.start.index + (G.reducedMotion() ? 0.6 : G.time * 4)) % n;
        const a = at(track.path[Math.floor(d)]);
        const b = at(track.path[(Math.floor(d) + 1) % n]);
        const f = d - Math.floor(d);
        const px = x + a.x + (b.x - a.x) * f;
        const py = y + a.y + (b.y - a.y) * f;
        for (const [r, fill] of [[4.5, 'rgba(255,50,20,0.25)'], [2.8, 'rgba(255,50,20,0.45)'], [1.7, '#ff4422'], [0.7, '#ffe0c0']]) {
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, 7);
            ctx.fill();
        }
    }

    function surfacesOf(track) {
        const count = {};
        for (const cell of track.grid) if (cell) count[cell.surface] = (count[cell.surface] || 0) + 1;
        return Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 3).map(s => s.toUpperCase());
    }

    // ------------------------------------------------------------------ garage

    // Who made the recorded song that is playing; empty for the tunes the game makes itself.
    const songLine = () => {
        const now = RTG.audio.nowPlaying && RTG.audio.nowPlaying();
        return now && now.file && now.title ? (now.title + (now.artist ? ' BY ' + now.artist : '')).toUpperCase() : '';
    };

    const isTool = id => id === 'repair' || (typeof id === 'string' && id.startsWith('w:')) || RTG.UPGRADES.some(u => u.id === id);

    // Short names under the dials.
    const DIALS = { top: 'SPEED', accel: 'ACCEL', grip: 'GRIP', brake: 'BRAKE', armor: 'ARMOR', nitro: 'NITRO' };
    const STATS = [['top', 'TOP SPEED'], ['accel', 'ACCEL'], ['grip', 'GRIP'], ['brake', 'BRAKES'], ['armor', 'ARMOR'], ['nitro', 'NITRO']];
    const MAXED = { engine: 3, gearbox: 3, tyres: 3, brakes: 3, armor: 3, nitro: 3 };

    // The room is the show. It has the screen to itself for a moment (any key goes on at once), then a slim row of tools
    // slides in along the lower edge. Names, prices and effects appear only for the one that is marked.
    const ROOM = 0.9;
    const FLOOR = { car: 176, desk: 200, row: 201 };
    const garage = {
        enter(G, p) {
            G.music('garage');
            p.player = 0;
            p.t = G.reducedMotion() ? ROOM + 1 : 0;
            p.look = null;
            p.deal = null;
            if (G.needsSponsor()) {
                p.deal = { signed: [], slots: RTG.sponsorSlots(G.classId()), offers: [] };
                garage.ask(G);
            }
            p.shown = G.session.players.map(q => q.money);
            p.starts = G.session.players.map((q, i) => G.startPlace(i));
            p.bars = null;
            p.flash = 0;
            p.note = null;
            p.patched = G.patched;
            p.bad = garage.badDay(G);
            p.tip = p.bad ? garage.bestPart(G) : null;
            G.patched = false;
            bits = [];
            if (isCareer(G)) {
                // For the press and for whatever the final table brings.
                faceSoon(faceOf(G.session.players[0].team), 'bust');
                faceSoon(G.rivals()[0].driverId);
            }
        },
        say: G => 'Garage. ' + (G.params.deal ? garage.sayOffers(G) : '') + (G.session.humans === 2 ? G.playerName(0) + ' goes first. ' : '') + 'You have ' + money(G.session.players[0].money),
        update(G, dt) {
            const p = G.params;
            const player = G.session.players[p.player];
            p.t += dt;
            p.flash = Math.max(0, p.flash - dt);
            // Once the wipe is over nobody notices the moment it takes to build the track.
            if (p.t > 0.5) G.warmUp();
            // Money and bars run towards their new values.
            const gap = player.money - p.shown[p.player];
            p.shown[p.player] = Math.abs(gap) < 2 ? player.money : p.shown[p.player] + gap * 0.14;
            const now = garage.fractions(G.classId(), player.upgrades);
            if (!p.bars) p.bars = now;
            else p.bars = p.bars.map((v, i) => Math.abs(now[i] - v) < 0.004 ? now[i] : v + (now[i] - v) * 0.12);
            moveBits(dt);
        },
        // Was the last career race one to forget?
        badDay(G) {
            const { session, lastRace } = G;
            if (!isCareer(G) || !session.starts) return false;
            const row = lastRace && lastRace.table && lastRace.rows.find(r => r.entry.human);
            const place = row ? row.position : RTG.raceInCup(session.raceIndex) ? session.players[0].places[session.raceIndex - 1] : 0;
            return place >= 6;
        },
        // The one thing that helps most and can be paid for, or null.
        bestPart(G) {
            const player = G.session.players[0];
            const classId = G.classId();
            const cost = G.repairCost(player);
            if (player.damage > 0.4 && cost <= player.money) return 'repair';
            if (!G.partsOpen()) return null;
            if (RTG.bestUpgrade) return RTG.bestUpgrade(classId, player.upgrades, player.money);
            return ['engine', 'tyres', 'gearbox', 'brakes'].filter(id => player.upgrades[id] < 3 && RTG.upgradeCost(classId, id, player.upgrades[id] + 1) <= player.money)
                .sort((a, b) => player.upgrades[a] - player.upgrades[b])[0] || null;
        },
        // Bars run from "stock" to "everything bought" within the class: that is the choice being made here.
        fractions(classId, upgrades) {
            const stock = RTG.carStats(classId, {});
            const best = RTG.carStats(classId, MAXED);
            const now = RTG.carStats(classId, upgrades);
            return STATS.map(([id]) => {
                const low = id === 'armor' || id === 'nitro' ? 0 : 0.3;
                return low + (1 - low) * clamp((now[id] - stock[id]) / ((best[id] - stock[id]) || 1), 0, 1);
            });
        },
        draw(G, ctx) {
            const p = G.params;
            const career = G.session;
            const c = column(G);
            const two = career.humans === 2;
            const player = career.players[p.player];
            const mine = color(player.colorId);
            const classId = G.classId();
            const cls = RTG.CLASSES[classId];
            backdrop(G, 'garage' + classId);
            if (two) {
                // Name tabs: the one whose turn it is wears the car colour, and so does the whole frame.
                ctx.fillStyle = '#112';
                ctx.fillRect(0, 0, G.W, 16);
                career.players.forEach((q, i) => {
                    const on = i === p.player;
                    const x = c.x + i * ((c.w + 4) >> 1);
                    const w = (c.w - 4) >> 1;
                    hot(G, 'tab' + i, x, 0, w, 15, 'Player ' + (i + 1));
                    if (on) panel(ctx, x, 0, w, 16, color(q.colorId).main, color(q.colorId).main);
                    else plate(ctx, x, 0, w, 16, G.focus === 'tab' + i ? 'lit' : 'steel');
                    const cash = money(on ? p.shown[i] : q.money);
                    text(ctx, fit(q.team.driverName, w - 20 - width(cash)), x + 6, 4, { color: '#ffffff' });
                    text(ctx, cash, x + w - 6, 4, { align: 'right', color: '#ffffff' });
                });
                ctx.fillStyle = mine.main;
                ctx.fillRect(0, 15, G.W, 2);
                ctx.fillRect(0, 15, 2, G.H);
                ctx.fillRect(G.W - 2, 15, 2, G.H);
                ctx.fillRect(0, G.H - 2, G.W, 2);
            } else titleBar(G, isCareer(G) ? player.team.teamName : 'GARAGE', money(p.shown[0]));

            if (!p.deal) carSide(G, classId, player, c.x + 78, FLOOR.car);
            if (p.flash > 0.25 && !G.reducedMotion()) {
                ctx.fillStyle = 'rgba(255,255,220,' + (p.flash - 0.25) + ')';
                ctx.fillRect(c.x, FLOOR.car - 76, 156, 76);
            }
            const media = isCareer(G) ? G.session.media : null;
            if (media) {
                const right = c.r - width(money(p.shown[0])) - 9;
                const w = readout(ctx, String(media.fans), right, 1, '#ffaabb');
                heart(ctx, right - w - 10, 3);
            }
            const slide = Math.round(Math.pow(clamp(1 - (p.t - ROOM) * 4, 0, 1), 2) * 150);
            if (p.deal) {
                ctx.save();
                ctx.translate(0, slide);
                garage.drawOffers(G, c);
                ctx.restore();
                drawBits(ctx);
                return;
            }
            const busy = isTool(G.focus);
            const track = G.track();
            // A new rule comes before comfort: the first championship with a joker road explains it before every race.
            const fresh = p.note ? p.note.mood : garage.firstParts(G) ? 'parts' : track.joker && career.attempt === 1 && G.classId() === 3 ? 'joker' : p.bad ? p.tip === 'repair' ? 'fix' : p.tip ? 'tip' : 'warm' : p.patched ? 'patched' : career.raceIndex === 0 && career.attempt === 1 && isCareer(G) ? 'first' : track.joker ? 'joker' : 'hello';
            const said = fresh === 'hello' ? garage.advice(track) : TALK.dealer[fresh];
            const since = p.t - (p.note ? p.note.at : ROOM);
            const words = said[(career.raceIndex + career.attempt + (p.note ? Math.floor(p.note.at) : 0)) % said.length];
            // Good advice stays a little longer than a joke.
            const line = since < (p.bad && !p.note ? 12 : 4) ? words.replace('{PART}', String(p.tip).toUpperCase()) : null;
            // While a part is marked its plate lies where his words would be, so they are printed on the plate instead.
            if (p.t > ROOM) garage.drawWall(G, c, track, player, media);
            ctx.save();
            ctx.translate(0, slide);
            dealer(G, busy ? null : line, c, FLOOR.desk);
            garage.drawTools(G, c, player, line);
            ctx.restore();
            drawBits(ctx);
        },

        // The shop has just opened for this career.
        firstParts: G => isCareer(G) && G.classId() === RTG.PARTS_FROM && RTG.raceInCup(G.session.raceIndex) === 0 && G.session.attempt === 1,

        // Every other word is about the road that comes next.
        advice(track) {
            const { hello, road } = TALK.dealer;
            const about = [track.weather && track.weather.toUpperCase(), track.night && 'NIGHT', surfacesOf(track)[0]].map(k => road[k]).filter(Boolean);
            return hello.flatMap((l, i) => [about[i % about.length], l]).filter(Boolean);
        },

        // High up, where the pictures have only roof: who drives, who pays, and where the next race is.
        drawWall(G, c, track, player, media) {
            const ctx = G.ctx;
            if (media) emblem(ctx, player.team, c.x + 2, 20);
            const left = c.x + (media ? 31 : 4);
            text(ctx, fit(RTG.CLASSES[G.classId()].carName.toUpperCase(), 150), left, 22);
            if (media) media.sponsors.forEach((q, i) => sponsorBoard(ctx, q.sponsorId, left + i * 44, 33));
            glass(ctx, c.r - 74, 19, 74, 66);
            trackMap(G, track, c.r - 74, 19, 74, 36, 7);
            text(ctx, fit(track.laps + (track.laps === 1 ? ' LAP' : ' LAPS') + (track.weather || track.night ? ', ' + (track.weather || 'NIGHT').toUpperCase() : ''), 70), c.r - 37, 54, { align: 'center' });
            text(ctx, track.joker ? 'JOKER LAP' : surfacesOf(track)[0], c.r - 37, 64, { align: 'center', color: track.joker ? RUST : GOLD });
            text(ctx, 'YOU START ' + NTH[G.params.starts[G.params.player]], c.r - 37, 74, { align: 'center' });
        },

        // ---- the sponsors' offers: on the table before the first race of a championship

        // New offers for the next free place; nobody signs twice. press.js must see what is signed already, because
        // the main sponsor's place pays more than the others.
        ask(G) {
            const { deal } = G.params;
            const seed = G.session.starts * 31 + G.classId() * 7 + deal.signed.length * 101;
            deal.offers = deal.signed.length < deal.slots
                ? RTG.sponsorOffers(RTG.signSponsors(G.session.media, deal.signed), G.classId(), seed).filter(o => !deal.signed.some(q => q.sponsorId === o.sponsorId)).slice(0, 3) : [];
            G.focus = null;
        },
        sayOffers: G => G.params.deal.offers.map(o => sponsorOf(o.sponsorId).name + ' pays ' + money(o.basePay) + ' per race, and ' + money(o.bonusPay) + ' for: ' + o.goal.text).join('. ') + '. ',
        drawOffers(G, c) {
            const ctx = G.ctx;
            const { deal } = G.params;
            const { media } = G.session;
            const main = !deal.signed.length && G.classId() >= G.mainSponsorFrom;
            fanMeter(G, c.x, 108, c.w, media.fans);
            const w = Math.floor((c.w - 8) / 3);
            const x0 = c.mid - ((deal.offers.length * (w + 4) - 4) >> 1);
            deal.offers.forEach((o, i) => {
                const sponsor = sponsorOf(o.sponsorId);
                const x = x0 + i * (w + 4);
                const y = 126;
                const mid = x + (w >> 1);
                const on = hot(G, 'o' + i, x, y, w, 91, sponsor.name, i === 0);
                plate(ctx, x, y, w, 91, on ? 'lit' : 'steel', G.pressed === 'o' + i);
                well(ctx, x + 4, y + 4, w - 8, 82);
                put(ctx, RTG.art.sponsorLogo(o.sponsorId), x + 8, y + 7);
                const loyal = media.loyalty && media.loyalty[o.sponsorId] || 0;
                if (loyal) for (let k = 0; k < 3; k++) heart(ctx, x + w - 36 + k * 9, y + 12, k < loyal ? '#ff5566' : '#445');
                const names = wrap(sponsor.name.toUpperCase(), w - 12, 2);
                names.forEach((l, k) => text(ctx, l, mid, y + (names.length > 1 ? 24 : 28) + k * 9, { align: 'center', color: GOLD }));
                text(ctx, money(o.basePay) + ' A RACE', mid, y + 42, { align: 'center' });
                text(ctx, '+' + money(o.bonusPay) + ' FOR:', mid, y + 51, { align: 'center', color: GOOD });
                wrap(o.goal.text.toUpperCase(), w - 12, 3).forEach((l, k) => text(ctx, l, mid, y + 60 + k * 8, { align: 'center' }));
            });
            // What the marked one does not want to see.
            const at = deal.offers[Number(String(G.touched && G.params.look || G.focus)[1])];
            const sponsor = at ? sponsorOf(at.sponsorId) : null;
            const hates = at ? dislikes(at, sponsor) : '';
            glass(ctx, c.x, 219, c.w, 15);
            text(ctx, fit(hates ? 'HATES ' + hates : sponsor ? '"' + sponsor.slogan + '"' : '', c.w - 12), c.x + 6, 223, { color: hates ? '#ff9977' : INK });
            button(G, 'quit', 'SAVE & QUIT', c.x, 237, 86, 17);
            const label = main ? 'SIGN MAIN SPONSOR' : 'SIGN SPONSOR';
            button(G, 'auto', deal.slots > 1 ? label + ' ' + (deal.signed.length + 1) + '/' + deal.slots : label, c.x + 90, 237, c.w - 90, 17);
        },
        sign(G, index, rest) {
            const p = G.params;
            const { deal } = p;
            deal.signed.push(deal.offers[index]);
            garage.ask(G);
            while (rest && deal.offers.length) {
                deal.signed.push(deal.offers[0]);
                garage.ask(G);
            }
            G.sfx('cash');
            if (deal.offers.length) return;
            G.sfx('signed');
            G.signSponsors(deal.signed);
            p.deal = null;
            p.t = ROOM;
            p.look = null;
            p.note = { id: 'deal', mood: garage.firstParts(G) ? 'parts' : G.track().joker ? 'joker' : 'signed', at: ROOM };
        },

        // ---- the workshop

        // One tool: a picture above a dark strip for its lamps or count. Too dear or pointless = dimmed.
        // `later`: not for sale yet, so it stays in the shade even when it is marked.
        cell(G, id, x, w, label, can, picture, later) {
            const ctx = G.ctx;
            const y = FLOOR.row;
            const on = hot(G, id, x, y, w, 25, label);
            plate(ctx, x, y, w, 25, on ? 'lit' : can ? 'steel' : 'cell', G.pressed === id);
            rim(G, x, y, w);
            if (on) gleam(G, x, y, w, 17);
            if (G.params.tip === id && !on) G.params.glow = [x, w];
            ctx.fillStyle = METAL.ink;
            ctx.fillRect(x + 2, y + 17, w - 4, 6);
            ctx.globalAlpha = later ? 0.36 : can || on ? 1 : 0.45;
            picture(x + ((w - 16) >> 1), y + 1);
            ctx.globalAlpha = 1;
            return on;
        },
        drawTools(G, c, player, line) {
            const ctx = G.ctx;
            const p = G.params;
            const two = G.session.humans === 2;
            const classId = G.classId();
            const y = FLOOR.row;
            const open = RTG.WEAPONS.filter(w => G.weapons().includes(w.id));
            const ace = G.rivals()[0];
            const n = RTG.UPGRADES.length + open.length + (isCareer(G) ? 1 : 0);
            const w = Math.min(46, Math.floor((c.w - (n - 1) * 2) / n));
            let x = c.mid - ((n * (w + 2) - 2) >> 1);
            const next = () => { const at = x; x += w + 2; return at; };

            if (isCareer(G)) {
                const at = next();
                const left = Math.round((1 - player.damage) * 100);
                const cost = G.repairCost(player);
                garage.cell(G, 'repair', at, w, 'Repair, car at ' + left + ' percent, ' + money(cost), cost > 0 && cost <= player.money, (ix, iy) => icon(ctx, 'repair', ix, iy));
                // How much car there is left: green, orange below 60, red below 40.
                const [state, high, low] = left > 60 ? ['good', '#7fe05f', '#2a7a2a'] : left > 40 ? ['worn', '#f0a04a', '#8a3f10'] : ['bad', '#ff6a50', '#7a1712'];
                lay(ctx, ['health', state, w].join(), at + 3, y + 18, Math.max(1, (w - 6) * left / 100), 4, (box, c) => {
                    const fill = c.createLinearGradient(0, 0, 0, 4);
                    fill.addColorStop(0, high);
                    fill.addColorStop(1, low);
                    c.fillStyle = fill;
                    c.fillRect(0, 0, w - 6, 4);
                    grit(c, 'soot', w, 4, 5);
                }, w - 6);
            }
            RTG.UPGRADES.forEach(u => {
                const at = next();
                const have = player.upgrades[u.id];
                const cost = have < 3 ? RTG.upgradeCost(classId, u.id, have + 1) : 0;
                const later = !G.partsOpen();
                const can = !later && have < 3 && cost <= player.money;
                const on = garage.cell(G, u.id, at, w, u.name + (later ? ', not for sale before class ' + RTG.rankOf(RTG.PARTS_FROM) : ', level ' + have + (have < 3 ? ', ' + money(cost) : ', full')), can || !later && have >= 3, (px, py) => icon(ctx, u.id, px, py), later);
                if (later && !have) return;
                const lx = at + ((w - 20) >> 1);
                for (let k = 0; k < 3; k++) {
                    lamp(ctx, lx + k * 7, y + 18, 6, 3, k < have ? GOOD : k === have && on && can && blink(G) ? '#ffaa33' : null);
                    // The level of the fastest rival, underlined.
                    if (ace && ace.upgrades[u.id] === k + 1) {
                        ctx.fillStyle = '#ff5533';
                        ctx.fillRect(lx + k * 7, y + 21, 6, 1);
                    }
                }
            });
            if (!G.partsOpen()) {
                // One plate across the shaded shelf: a goal instead of six dead boxes.
                const from = x - RTG.UPGRADES.length * (w + 2);
                const sign = (armory(G.classId()).length ? 'MORE PARTS OPEN IN CLASS ' + RTG.rankOf(RTG.PARTS_FROM) : 'WEAPONS IN CLASS ' + RTG.rankOf(Math.min(...RTG.WEAPONS.map(w => w.unlockClass))) + ', PARTS IN CLASS ' + RTG.rankOf(RTG.PARTS_FROM)) + '.';
                const wd = width(sign) + 16;
                const sx = from + ((RTG.UPGRADES.length * (w + 2) - 2 - wd) >> 1);
                plate(ctx, sx, y + 5, wd, 15, 'steel');
                text(ctx, sign, sx + (wd >> 1), y + 9, { align: 'center', color: GOLD });
            }
            open.forEach(q => {
                const at = next();
                const have = player.ammo[q.id] || 0;
                const cost = RTG.weaponCost(classId, q.id);
                garage.cell(G, 'w:' + q.id, at, w, q.name + ', ' + have + ' of ' + q.max + ', ' + money(cost), have >= q.max || cost <= player.money, (px, py) => icon(ctx, q.id, px, py));
                const lx = at + ((w - q.max * 7 + 1) >> 1);
                for (let k = 0; k < q.max; k++) {
                    lamp(ctx, lx + k * 7, y + 18, 6, 4, k < have ? '#ffbb33' : null);
                }
                if (isNews(G, q) && !have && !isTool(G.focus)) {
                    ctx.fillStyle = '#a21';
                    ctx.fillRect(at + (w >> 1) - 11, y - 6, 22, 9);
                    text(ctx, 'NEW', at + (w >> 1), y - 5, { align: 'center', color: '#ffffff', shadow: false });
                }
            });
            if (p.glow) {
                // The part he talks about glows like a stove until something is bought. On top of its neighbours, or they hide it.
                const [gx, gw] = p.glow;
                p.glow = null;
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = G.reducedMotion() ? 0.9 : 0.8 + 0.2 * Math.sin(G.time * 5);
                lay(ctx, 'glow' + gw, gx - 9, y - 9, gw + 18, 43, (box, q) => {
                    const heat = q.createRadialGradient(9 + gw / 2, 30, 2, 9 + gw / 2, 24, gw * 0.62);
                    heat.addColorStop(0, 'rgba(255,130,30,0.5)');
                    heat.addColorStop(1, 'rgba(255,90,10,0)');
                    q.fillStyle = heat;
                    q.fillRect(9, 9, gw, 25);
                    q.shadowColor = '#ff7a12';
                    q.shadowBlur = 8 * RTG.screens.density;
                    q.strokeStyle = '#ffb347';
                    q.lineWidth = 1.6;
                    for (let k = 0; k < 3; k++) q.strokeRect(9, 9, gw, 25);
                });
                ctx.restore();
            }
            if (isTool(G.focus)) garage.drawMarked(G, c, player, line, ace);

            // The championship in one line.
            const outlook = G.outlook(p.player);
            strip(ctx, c.x, 225, c.w, 11);
            goalAndPromise(G, room => goalLine(G, outlook, room), c.mid, 227, c.w - 8, isCareer(G) && G.goal() ? GOLD : needColor(outlook));
            const race = 'RACE ' + (RTG.raceInCup(G.session.raceIndex) + 1) + '/' + RTG.raceCount(classId) + ': ' + G.track().name.toUpperCase();
            button(G, 'quit', isCareer(G) ? 'SAVE & QUIT' : p.sure ? 'SURE?' : 'QUIT', c.x, 237, 86, 17);
            button(G, 'done', two && p.player === 0 ? 'DONE - ' + G.playerName(1) + ' NEXT' : race, c.x + 90, 237, c.w - 90, 17, { main: true });
        },
        // What the marked tool is, costs and changes.
        drawMarked(G, c, player, line, ace) {
            const ctx = G.ctx;
            const p = G.params;
            const id = G.focus;
            const classId = G.classId();
            const y = FLOOR.row - 34;
            const tx = c.x + 6;
            const bx = c.r - 118;
            glass(ctx, c.x, y, c.w, 33);
            const upgrade = RTG.UPGRADES.find(u => u.id === id);
            const weapon = RTG.WEAPONS.find(w => 'w:' + w.id === id);
            const part = upgrade || weapon || { name: 'Repair', blurb: player.damage ? 'From 40% damage it costs you speed.' : 'There is no damage. Nothing to repair.' };
            const later = upgrade && !G.partsOpen();
            const level = upgrade ? player.upgrades[id] : 0;
            const full = later ? false : upgrade ? level >= 3 : weapon ? (player.ammo[weapon.id] || 0) >= weapon.max : !player.damage;
            const cost = full || later ? 0 : upgrade ? RTG.upgradeCost(classId, id, level + 1) : weapon ? RTG.weaponCost(classId, weapon.id) : G.repairCost(player);
            text(ctx, part.name.toUpperCase(), tx, y + 4, { color: GOLD });
            if (later) {
                text(ctx, 'FROM CLASS ' + RTG.rankOf(RTG.PARTS_FROM), c.r - 8, y + 4, { align: 'right', color: DIM });
                text(ctx, 'NOT NEEDED YET. SAVE YOUR MONEY.', tx, y + 18, { color: INK });
                return;
            }
            text(ctx, full ? upgrade || weapon ? 'FULL' : 'OK' : money(cost), bx - 8, y + 4, { align: 'right', color: full ? GOOD : cost <= player.money ? INK : '#ff7766' });
            const note = p.note && p.note.id === id ? p.note : null;
            const spoken = note && note.mood !== 'broke' && line;
            wrap(spoken ? '"' + line + '"' : note ? note.text : (part.blurb + (weapon ? ' Yours until Formula, and refilled for every race.' : '')).toUpperCase(), bx - 10 - tx, 2)
                .forEach((l, i) => text(ctx, l, tx, y + 14 + i * 9, { color: spoken ? '#ffee99' : note ? note.color : INK }));
            if (upgrade) {
                const rows = garage.drawBars(G, player, id, level, bx, y + 4);
                if (rows < 3 && ace) {
                    // How far the fastest rival has taken this part.
                    text(ctx, 'RIVAL', bx + 14 + rows * 38, y + 6, { align: 'center', color: '#ff9977' });
                    text(ctx, ace.upgrades[id] + '/3', bx + 14 + rows * 38, y + 17, { align: 'center', color: '#ff9977' });
                }
            } else if (weapon) {
                const front = weapon.slot === 'front';
                const action = front ? 'fire' : 'drop';
                text(ctx, front ? 'FIRES AHEAD' : 'DROPS BEHIND', bx, y + 5, { color: ACTION[action][0] });
                if (G.touched) text(ctx, action.toUpperCase() + ' PAD', bx, y + 18);
                else keyFor(ctx, G.session.humans === 2 ? DUO_KEYS[p.player] : SOLO_KEYS, action, bx, y + 16);
            } else {
                gauge(ctx, bx + 14, y + 16, 12, player.damage, null, 0.4); // in the red it costs speed
                text(ctx, 'DAMAGE', bx + 33, y + 7, { color: INK });
                text(ctx, Math.round(player.damage * 100) + '%', bx + 33, y + 18, { color: player.damage > 0.4 ? BAD : GOOD });
            }
        },
        // Before and after, only for what this part changes. A full part shows what its last level brought.
        drawBars(G, player, id, level, x, top) {
            const ctx = G.ctx;
            const classId = G.classId();
            const at = n => garage.fractions(classId, { ...player.upgrades, [id]: n });
            const from = at(Math.min(level, 2));
            const to = at(Math.min(level, 2) + 1);
            const now = G.params.bars || at(level);
            const moved = STATS.map((stat, i) => i).filter(i => to[i] > from[i] + 0.01).slice(0, 3);
            // One pressure gauge each: red needle now, green one after buying.
            moved.forEach((i, n) => {
                const mid = x + 14 + n * 38;
                gauge(ctx, mid, top + 8, 11, now[i], level < 3 ? to[i] : null, 0.86);
                text(ctx, DIALS[STATS[i][0]] || STATS[i][1], mid, top + 20, { align: 'center', color: GOOD });
            });
            return moved.length;
        },
        turn(G, i) {
            const p = G.params;
            p.player = i;
            p.bars = null;
            p.note = null;
            G.focus = null;
        },
        press(G, id) {
            const p = G.params;
            const two = G.session.humans === 2;
            p.t = Math.max(p.t, ROOM + 0.25);
            if (id === 'quit') {
                G.sfx('back');
                // A tournament is not saved, so leaving it asks first.
                if (isCareer(G) || p.sure) G.quitToTitle();
                else p.sure = true;
                return;
            }
            if (id.startsWith('tab')) {
                const i = Number(id[3]);
                if (i !== p.player) { G.sfx('select'); garage.turn(G, i); }
                return;
            }
            if (id === 'done') {
                G.sfx('select');
                if (two && p.player === 0) garage.turn(G, 1);
                else G.startRace();
                return;
            }
            if (p.deal) {
                // A finger marks a sponsor first, so that what they hate is read before signing. The button signs the marked one.
                if (G.touched && id !== 'auto' && p.look !== id) {
                    p.look = id;
                    G.sfx('move');
                    return;
                }
                const marked = id === 'auto' && G.touched && p.look && p.look[0] === 'o' ? p.look : id;
                p.look = null;
                garage.sign(G, marked === 'auto' ? 0 : Number(marked[1]), false);
                return;
            }
            // The price shows only for the marked tool, so a finger marks first and buys with the second tap.
            if (G.touched && p.look !== id) {
                p.look = id;
                G.sfx('move');
                return;
            }
            const weapon = id.startsWith('w:') ? RTG.WEAPONS.find(w => 'w:' + w.id === id) : null;
            const part = weapon || RTG.UPGRADES.find(u => u.id === id);
            const result = id === 'repair' ? G.repair(p.player) : weapon ? G.buyWeapon(p.player, weapon.id) : G.buyUpgrade(p.player, id);
            if (result.ok) {
                G.sfx('buy');
                G.sfx('wrench', { vol: 0.8 });
                p.flash = 0.6;
                p.tip = null;
                p.note = { id, text: '', color: GOOD, mood: weapon ? 'armed' : part ? 'bought' : 'repaired', at: p.t };
                const c = column(G);
                hiss(G, c.x + 112, FLOOR.car - 34, 1, 6, 0.5);
                if (!G.reducedMotion()) burst(c.x + (id === 'tyres' ? 40 : 108), FLOOR.car - 26, 46, ['#ffffff', '#ffee88', '#ffaa33', '#ff7722'], 120, 50, FLOOR.car);
            } else {
                G.sfx('denied');
                p.note = { id, text: result.reason === 'max' || result.reason === 'later' ? '' : 'YOU NEED ' + money(result.missing) + ' MORE', color: BAD, mood: result.reason === 'max' ? 'full' : result.reason === 'later' ? 'later' : 'broke', at: p.t };
            }
        },
        key(G, act) {
            G.params.t = Math.max(G.params.t, ROOM + 0.25);
            if (act !== 'back') return false;
            // Esc takes the first offers without a second look; in the workshop it goes to the way out.
            if (G.params.deal) {
                garage.sign(G, 0, true);
                return true;
            }
            G.focus = 'quit';
            G.sfx('move');
            return true;
        }
    };

    // ------------------------------------------------------------------ fans, sponsors and the press

    // A heart sprayed on a wall. Only lost fans crack it.
    function heart(ctx, x, y, fill = '#c0303a', broken = false) {
        lay(ctx, 'heart' + fill + broken, x - 1, y - 1, 9, 10, (box, c) => {
            c.translate(1, 1);
            c.beginPath();
            c.moveTo(3.4, 7);
            c.lineTo(0.2, 3.3);
            c.quadraticCurveTo(-0.4, 0.4, 1.7, 0);
            c.quadraticCurveTo(3, 0, 3.5, 1.5);
            c.quadraticCurveTo(4.3, -0.2, 5.6, 0.1);
            c.quadraticCurveTo(7.5, 0.7, 6.8, 3.2);
            c.closePath();
            c.lineWidth = 0.9;
            c.strokeStyle = 'rgba(0,0,6,0.75)';
            c.stroke();
            c.fillStyle = fill;
            c.fill();
            if (broken) {
                c.strokeStyle = '#14060a';
                c.lineWidth = 0.55;
                c.beginPath();
                c.moveTo(3.7, 0.9);
                c.lineTo(2.9, 2.6);
                c.lineTo(4.2, 3.7);
                c.lineTo(3.3, 5.6);
                c.stroke();
            }
            c.globalCompositeOperation = 'source-atop';
            c.globalAlpha = 0.6;
            grit(c, 'soot', 9, 10, 2, 8);
        });
    }

    // A seal of red wax: something was promised to the press.
    function seal(ctx, x, y) {
        lay(ctx, 'seal', x - 1, y - 1, 11, 12, (box, c) => {
            c.translate(1, 1);
            c.fillStyle = '#7d1a1c';
            [[[2, 6], [1, 10], [3, 9], [4.2, 10], [4.4, 6]], [[4.8, 6], [5, 10], [6.2, 9], [8.2, 10], [7, 6]]].forEach(tail => {
                c.beginPath();
                tail.forEach(([a, b], i) => c[i ? 'lineTo' : 'moveTo'](a, b));
                c.fill();
            });
            const wax = c.createRadialGradient(3.4, 2.8, 0.4, 4.6, 4, 4.4);
            [[0, '#ff7a62'], [0.45, '#d23a30'], [1, '#7a1216']].forEach(([at, fill]) => wax.addColorStop(at, fill));
            c.fillStyle = wax;
            c.beginPath();
            for (let i = 0; i <= 18; i++) {
                const a = i / 18 * Math.PI * 2;
                const far = 3.9 + (i % 18 % 3 ? 0.35 : -0.25);
                c[i ? 'lineTo' : 'moveTo'](4.6 + Math.cos(a) * far, 4 + Math.sin(a) * far);
            }
            c.fill();
            c.strokeStyle = 'rgba(60,4,8,0.8)';
            c.lineWidth = 0.6;
            c.beginPath();
            c.arc(4.6, 4, 2.3, 0, Math.PI * 2);
            c.stroke();
        });
    }

    const stake = q => 'FANS +' + Math.abs(q.win || 0) + (q.lose ? ' / -' + Math.abs(q.lose) : '');

    // The goal and, beside it, what was promised to the press. When both do not fit on the line they take turns.
    function goalAndPromise(G, words, mid, y, max, fill) {
        const { ctx } = G;
        const q = G.promise() || G.feud();
        if (!q) { text(ctx, fit(words(max), max), mid, y, { align: 'center', color: fill }); return; }
        const label = (G.promise() ? 'PROMISE: ' : 'FEUD: ') + q.label;
        const wide = width(label) + 12;
        const goal = words(max - wide - 12);
        const both = width(goal) + 12 + wide <= max;
        const turn = Math.floor(G.time / 3) % 2;
        if (!both && !turn) { text(ctx, fit(words(max), max), mid, y, { align: 'center', color: fill }); return; }
        const left = mid - ((both ? width(goal) + 12 + wide : wide) >> 1);
        if (both) text(ctx, goal, left, y, { color: fill });
        const x = both ? left + width(goal) + 12 : left;
        seal(ctx, x, y - 1);
        text(ctx, label, x + 12, y, { color: INK });
    }

    function tick(ctx, x, y) {
        for (const [dy, thick, fill] of [[0.6, 2.6, 'rgba(0,0,6,0.7)'], [0, 1.7, GOOD]]) {
            ctx.strokeStyle = fill;
            ctx.lineWidth = thick;
            ctx.beginPath();
            ctx.moveTo(x + 0.5, y + 5 + dy);
            ctx.lineTo(x + 3, y + 8 + dy);
            ctx.lineTo(x + 8.5, y + 1.5 + dy);
            ctx.stroke();
        }
    }

    // A sponsor's logo on a little board with feet.
    function sponsorBoard(ctx, id, x, y) {
        ctx.fillStyle = METAL.ink;
        ctx.fillRect(x - 1, y - 1, 42, 18);
        ctx.fillRect(x + 5, y + 17, 2, 2);
        ctx.fillRect(x + 33, y + 17, 2, 2);
        put(ctx, RTG.art.sponsorLogo(id), x, y);
    }

    // Level name, a bar that fills up towards the next level, and the number of fans.
    function fanMeter(G, x, y, w, fans) {
        const ctx = G.ctx;
        const level = RTG.fanLevel(Math.round(fans));
        const name = level.name.toUpperCase();
        const left = x + 17 + width(name);
        const number = String(Math.round(fans));
        const right = x + w - 11 - width(number);
        panel(ctx, x, y, w, 15);
        heart(ctx, x + 6, y + 5);
        text(ctx, name, x + 16, y + 4, { color: '#ffccdd' });
        text(ctx, number, x + w - 6, y + 4, { align: 'right' });
        const room = right - left - 6;
        if (room < 24) return;
        // The bar runs from the level's first fan to the next level's.
        let from = Math.round(fans);
        while (from > 0 && RTG.fanLevel(from - 1).index === level.index) from--;
        const next = level.next === null ? 100 : typeof level.next === 'number' ? level.next : nextLevelAt(level.index);
        // A steam pipe with a sight glass, and the gauge that belongs to it: full means the next level.
        const share = clamp((fans - from) / Math.max(1, next - from), 0.02, 1);
        gauge(ctx, left + 14, y + 7, 9, share, null, 0.85);
        const tube = room - 24;
        if (tube < 20) return;
        well(ctx, left + 28, y + 5, tube, 6, '#0a0709');
        const full = Math.max(1, (tube - 1) * share);
        lay(ctx, 'steampipe', left + 28.5, y + 5.5, full, 5, (box, c) => {
            const hot = c.createLinearGradient(0, 0, 0, 5);
            [[0, '#5a1210'], [0.35, '#d0542a'], [0.6, '#8c2416'], [1, '#2c0808']].forEach(([at, fill]) => hot.addColorStop(at, fill));
            c.fillStyle = hot;
            c.fillRect(0, 0, 400, 5);
            grit(c, 'soot', 400, 5, 6);
        }, 400);
        for (let k = 0; k <= 4; k++) {
            ctx.fillStyle = 'rgba(0,0,6,0.8)';
            ctx.fillRect(left + 28 + (tube - 1.5) * k / 4, y + 4, 1.5, 8);
        }
    }

    function nextLevelAt(index) {
        for (let n = 0; n <= 100; n++) if (RTG.fanLevel(n).index > index) return n;
        return 100;
    }

    // ---- magazine covers: printed on the worn paper of the artist (RTG.art.paper) in our own letters, 120 x 150
    //
    // Each kind of magazine has a sheet colour, a masthead and a place for the photo; the headline comes when the answer is given.

    const COVER = {
        newsletter: { sheet: null, head: '#1b1715', line: '#4a423c', word: '#15110f', rule: true },
        paper: { sheet: null, head: '#1b1715', line: '#4a423c', word: '#15110f', rule: true },
        club: { sheet: null, band: 0, head: '#f0e2c4', line: '#2a211b', word: '#15110f' },
        tabloid: { sheet: 1, band: 0, slant: true, head: '#fff4e0', line: '#241a1c', word: '#fff0b0', box: '#17121a' },
        tech: { sheet: '#14283f', head: '#e6eef2', line: '#8fc3d2', word: '#ffffff', grid: true, box: '#0a1522' },
        glossy: { sheet: '#15171f', band: 0, head: '#f2f0ea', line: '#c9c4bc', word: '#ffffff', box: '#0b0c12' },
        world: { sheet: '#121015', head: '#e2b65a', line: '#b98f45', word: '#f2d89a', frame: '#a57a34' }
    };

    function cover(magazineId) {
        const m = magazineOf(magazineId);
        const look = COVER[m.style.kind] || COVER.club;
        const inks = m.style.colors;
        const pick = v => typeof v === 'number' ? inks[v] : v;
        const paper = RTG.art.paper && RTG.art.paper();
        const photo = { x: 7, y: 48, w: 106, h: 56 };
        const img = kept(['cover', magazineId, Boolean(paper)].join(), 120, 150, (box, c) => {
            const roll = dice(m.name.length * 7 + 3);
            box(pick(look.sheet) || '#c9bea4', 0, 0, 120, 150);
            if (look.grid) for (let i = 0; i < 30; i++) {
                box('rgba(120,180,220,0.13)', i * 5, 0, i % 4 ? 0.2 : 0.5, 150);
                box('rgba(120,180,220,0.13)', 0, i * 5, 120, i % 4 ? 0.2 : 0.5);
            }
            if (look.band !== undefined) {
                c.fillStyle = pick(look.band);
                c.beginPath();
                (look.slant ? [[0, 4], [120, 0], [120, 34], [0, 39]] : [[0, 0], [120, 0], [120, 36], [0, 36]]).forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x, y));
                c.fill();
            }
            // The masthead: as large as the name allows, on two lines if that makes it larger.
            const words = m.name.toUpperCase().split(' ');
            const cut = words.length < 2 ? 1 : words.length > 2 ? words.length - 1 : 1;
            const split = words.length > 1 ? [words.slice(0, cut).join(' '), words.slice(cut).join(' ')] : [m.name.toUpperCase()];
            const sizeOf = (lines, room) => Math.min(room, ...lines.map(l => 108 / width(l, { font: 'big' })));
            const lines = sizeOf([words.join(' ')], 2) >= sizeOf(split, 1.35) ? [words.join(' ')] : split;
            const size = sizeOf(lines, lines.length > 1 ? 1.35 : 2);
            const pitch = 11 * size + 2;
            let y = 19 - (pitch * lines.length - 2) / 2;
            lines.forEach(l => {
                const word = lettering(l, { font: 'big', scale: size, color: look.head, shadow: false });
                const k = size / word.hd;
                c.drawImage(word, 60 - word.width * k / 2, y - EDGE * size, word.width * k, word.height * k);
                y += pitch;
            });
            if (look.rule) for (const at of [4.5, 34.5]) box(look.line, 6, at, 108, 0.7);
            const slogan = m.tagline.toUpperCase();
            const small = Math.min(0.85, 106 / width(slogan));
            const under = lettering(slogan, { font: 'small', scale: small, color: look.line, shadow: false });
            const u = small / under.hd;
            c.drawImage(under, 60 - under.width * u / 2, 42.4 - 3.5 * small - EDGE * small, under.width * u, under.height * u);
            // The photo: a dark pit lane, out of focus. The driver is put into it later.
            c.save();
            c.beginPath();
            c.rect(photo.x, photo.y, photo.w, photo.h);
            c.clip();
            const dusk = c.createLinearGradient(0, photo.y, 0, photo.y + photo.h);
            [[0, '#241d26'], [0.55, '#4a3530'], [1, '#120d10']].forEach(([at, fill]) => dusk.addColorStop(at, fill));
            c.fillStyle = dusk;
            c.fillRect(photo.x, photo.y, photo.w, photo.h);
            for (let i = 0; i < 9; i++) {
                const [x, at, r] = [photo.x + roll() * photo.w, photo.y + roll() * photo.h * 0.6, 3 + roll() * 7];
                const lamp = c.createRadialGradient(x, at, 0, x, at, r);
                lamp.addColorStop(0, i % 3 ? 'rgba(255,170,90,0.34)' : 'rgba(255,90,140,0.3)');
                lamp.addColorStop(1, 'rgba(255,140,70,0)');
                c.fillStyle = lamp;
                c.fillRect(x - r, at - r, 2 * r, 2 * r);
            }
            c.restore();
            c.strokeStyle = look.frame || '#0c090b';
            c.lineWidth = 0.9;
            c.strokeRect(photo.x, photo.y, photo.w, photo.h);
            if (look.box) box(look.box, 6, 108, 108, 32);
            if (look.frame) {
                c.lineWidth = 1.4;
                c.strokeRect(2, 2, 116, 146);
            }
            box(look.line, 6, 143, 60, 0.6);
            box(look.line, 6, 145, 44, 0.6);
            // Wear lies over the print: the artist's paper if it is there, else creases and coffee of our own.
            if (paper) {
                // That paper is dark: laid on at half strength, or nobody can read what is printed.
                c.globalCompositeOperation = 'multiply';
                c.globalAlpha = 0.5;
                c.drawImage(paper, 0, 0, 120, 150);
                c.globalCompositeOperation = 'source-over';
            }
            c.globalAlpha = 0.28;
            if (!paper) grit(c, 'soot', 120, 150, 5, 7);
            gritEdge(c, 'soot', 120, 150, 9, 12, 0.9);
            c.globalAlpha = 1;
            for (const [x0, y0, x1, y1] of [[0, 76, 120, 73], [83, 0, 79, 150]]) for (const [shift, fill] of [[0, 'rgba(20,12,10,0.4)'], [0.5, 'rgba(255,248,230,0.22)']]) {
                c.strokeStyle = fill;
                c.lineWidth = 0.4;
                c.beginPath();
                c.moveTo(x0 + shift, y0 + shift);
                c.lineTo(x1 + shift, y1 + shift);
                c.stroke();
            }
            c.strokeStyle = 'rgba(90,50,20,0.3)';
            c.lineWidth = 0.9;
            c.beginPath();
            c.ellipse(100, 132, 11, 10, 0.3, 0.4, 5.6);
            c.stroke();
        });
        return { img, photo, headline: { x: 7, y: 109, w: 106, h: 30, color: look.word } };
    }

    // The fans themselves, as many as the number says. They jump when there is something to jump about.
    function crowd(G, y, fans, wild) {
        fansDark(G, 'press' + (y > 205 ? 1 : 0), [{ foot: y + 17, tall: 36, count: 3 + Math.round(fans * G.W / 9 / 100), parts: 2 }], wild);
    }

    // A new fan level is celebrated where the player already is.
    function cheer(G) {
        G.sfx('crowd');
        G.sfx('fanlevel');
        if (!G.reducedMotion()) burst(G.W >> 1, 170, 50, ['#ffffff', '#ffcc33', '#ff5566', color(G.session.players[0].colorId).light]);
    }

    const magazineOf = id => (RTG.MAGAZINES || []).find(m => m.id === id) || { name: 'The Racing Paper', tagline: '', journalist: { name: 'A reporter', look: looks()[0] } };
    const sponsorOf = id => (RTG.SPONSORS || []).find(q => q.id === id) || { name: 'Private sponsor', slogan: '' };

    // Who else may be waiting after a race, by RTG.encounter's kind.
    const VISIT = { police: 'THE LAW', inspector: 'INSPECTION', boss: 'YOUR SPONSOR', rival: 'A RIVAL', debt: 'DEBT COLLECTOR' };

    // Faces from the crowd for visitors who have no portrait of their own yet in art.js; the second one if the player
    // wears the first. art.js answers with player13 for anybody it does not know.
    const STAND_INS = {
        batong: ['player16', 'player10'], tolk: ['mechanic2'], slant: ['player10', 'player11'], kvitto: ['mechanic3'], nilsson: ['player7', 'player12'],
        falk: ['official'], kaliber: ['mechanic1'], krona: ['player14', 'player5'], ranta: ['player15', 'player5']
    };
    const visitorFaces = new Map();
    function visitorFace(G, who) {
        const other = STAND_INS[who.id];
        if (!other) return who.look || who.id;
        if (!visitorFaces.has(who.id)) visitorFaces.set(who.id, RTG.art.portrait(who.id, 'bust') !== RTG.art.portrait('player13', 'bust'));
        if (visitorFaces.get(who.id)) return who.id;
        const mine = faceOf(G.session.players[0].team);
        return other.find(pic => pic !== (mine && mine.pic)) || other[0];
    }

    const LIKED = { humble: 'HONESTY', bold: 'BIG TALK', funny: 'JOKES', spicy: 'SHARP WORDS' };

    const press = {
        enter(G, p) {
            G.music('garage');
            p.t = 0;
            p.answer = null;
            p.fans = G.session.media.fans;
        },
        say(G) {
            const { who, magazineId, text: asked } = G.lastRace.press.question;
            return (who ? who.name : magazineOf(magazineId).name) + ': ' + asked;
        },
        update(G, dt) {
            const p = G.params;
            p.t += dt;
            const gap = G.session.media.fans - p.fans;
            p.fans = Math.abs(gap) < 0.1 ? G.session.media.fans : p.fans + gap * 0.08;
            moveBits(dt);
        },
        draw(G, ctx) {
            const p = G.params;
            const c = column(G);
            const question = G.lastRace.press.question;
            const magazine = magazineOf(question.magazineId);
            const team = G.session.players[0].team;
            const who = question.who;
            scene(G, 'results', G.classId(), [], 0.1);
            // Who is asking is plain to see; the bar says what about: the race that was just driven.
            const where = RTG.getTrack(G.lastRace.raceIndex).name.toUpperCase();
            titleBar(G, who ? VISIT[question.kind] || 'A VISITOR' : where, who ? where : press.outcome(G.lastRace, question.facts));
            if (who) press.drawVisitor(G, c, question, p.answer);
            else {
                // The cover, with the driver on it and room for whatever comes of this.
                const page = cover(question.magazineId);
                shadow(ctx, c.x, 20, 120, 150);
                ctx.drawImage(page.img, c.x, 20, 120, 150);
                const { photo } = page;
                ctx.save();
                ctx.beginPath();
                ctx.rect(c.x + photo.x, 20 + photo.y, photo.w, photo.h);
                ctx.clip();
                const shot = faceArt(faceOf(team), 'bust');
                if (shot) {
                    // Head and shoulders: the frame cuts him off at the chest.
                    const z = photo.h / high(shot) * 1.3;
                    put(ctx, shot, Math.round(c.x + photo.x + (photo.w - wide(shot) * z) / 2), 20 + photo.y + 2, Math.round(wide(shot) * z), Math.round(high(shot) * z));
                }
                ctx.restore();
                const area = page.headline;
                if (p.answer) {
                    const lines = wrap(p.answer.headline.toUpperCase(), area.w - 2, 3);
                    lines.forEach((l, i) => text(ctx, l, c.x + area.x + (area.w >> 1), 20 + area.y + ((area.h - lines.length * 9) >> 1) + 1 + i * 9, { align: 'center', color: area.color, shadow: false }));
                }
            }
            const x = c.x + 128;
            const w = c.r - x;
            // A journalist has a small picture here; a visitor fills the frame on the left instead.
            const face = who ? null : portrait(ctx, magazine.journalist.look, x + 2, 22, GOLD, 'press');
            const nx = face ? x + face.width + 10 : x + 2;
            text(ctx, fit(who ? who.name : magazine.journalist.name, c.r - nx), nx, 24, { color: GOLD });
            if (!who) wrap(magazine.name.toUpperCase(), c.r - nx, 2).forEach((l, i) => text(ctx, l, nx, 36 + i * 9));
            const top = 28 + (face ? Math.max(56, face.height) : 56);
            panel(ctx, x, top, w, 150 - top);
            const taste = !who && !p.answer && 'READERS LIKE ' + magazine.likes.map(tone => LIKED[tone]).join(' AND ');
            wrap(p.answer ? p.answer.reaction : question.text, w - 14, Math.floor(((taste ? 128 : 140) - top) / 9)).forEach((l, i) => text(ctx, l, x + 7, top + 6 + i * 9));
            // Said before the answer, so that nobody has to guess blindly.
            if (taste) text(ctx, fit(taste, w - 14), x + 7, 138, { color: GOLD });
            const level = p.answer && p.answer.newLevel;
            fanMeter(G, x, 154, w, p.fans);
            if (p.answer) {
                const change = p.answer.fansChange;
                const paid = p.answer.moneyChange || 0;
                const up = G.reducedMotion() ? 0 : Math.round(clamp(1 - (p.t - p.at) * 4, 0, 1) * 10);
                text(ctx, (change > 0 ? '+' : '') + change, nx, 60 + up, { font: 'big', color: change > 0 ? '#ff99aa' : change < 0 ? '#ff7766' : '#ccccdd' });
                heart(ctx, nx + width((change > 0 ? '+' : '') + change, { font: 'big' }) + 5, 66 + up, undefined, change < 0);
                if (paid) text(ctx, (paid > 0 ? '+' : '-') + money(Math.abs(paid)), c.r - 4, 64, { align: 'right', color: paid > 0 ? GOOD : BAD });
                else gauge(ctx, c.r - 14, 67, 11, p.fans / 100);
                if (!level) crowd(G, 200, p.fans * 0.8, change > 0);
                crowd(G, 212, p.fans, change > 0);
                if (level) stamp(G, 'NEW FAN LEVEL: ' + level.name.toUpperCase(), c.mid, 174, p.t - p.at);
                else if (p.answer.friend) {
                    strip(ctx, c.x, 176, c.w, 11);
                    text(ctx, 'NEW FRIEND: ' + p.answer.friend.toUpperCase(), c.mid, 178, { align: 'center', color: GOOD });
                } else [G.promise(), G.feud()].filter(Boolean).forEach((q, i) => {
                    const label = (q === G.promise() ? 'PROMISE: ' : 'FEUD: ') + q.label + ', ' + stake(q);
                    const left = c.mid - ((width(label) + 12) >> 1);
                    strip(ctx, c.x, 176 + i * 12, c.w, 11);
                    seal(ctx, left, 177 + i * 12);
                    text(ctx, label, left + 12, 178 + i * 12, { color: GOLD });
                });
                if (level && level.line) text(ctx, fit(level.line, c.w), c.mid, 197, { align: 'center', color: '#ffccdd' });
                button(G, 'next', 'GO ON', c.mid - 84, 234, 168, 18);
            } else {
                button(G, 'skip', who ? 'WALK AWAY' : 'NO COMMENT', nx, 60, c.r - nx, 17);
                question.answers.forEach((a, i) => {
                    const y = 175 + i * 27;
                    const tag = press.tag(a);
                    const on = hot(G, 'a' + i, c.x, y, c.w, 25, a.text + (tag ? ' ' + tag[0] + ': ' + tag[1] : ''), i === 0);
                    const down = G.pressed === 'a' + i ? 1 : 0;
                    plate(ctx, c.x, y, c.w, 25, on ? 'lit' : 'steel', Boolean(down));
                    // What an answer leads to stands at the end of its button.
                    const bet = tag ? Math.max(width(tag[0]) + (tag[3] ? 12 : 0), width(tag[1])) : 0;
                    if (tag) {
                        if (tag[3]) seal(ctx, c.r - 8 - bet, y + 3 + down);
                        text(ctx, tag[0], c.r - 8, y + 4 + down, { align: 'right', color: tag[2] });
                        text(ctx, tag[1], c.r - 8, y + 13 + down, { align: 'right', color: '#ffaabb' });
                    }
                    const lines = wrap(a.text, c.w - 24 - (bet ? bet + 8 : 0), 2);
                    lines.forEach((l, k) => text(ctx, l, c.x + 14, y + (lines.length > 1 ? 4 : 9) + k * 9 + down, { color: '#ffffff' }));
                    if (on) arrow(ctx, c.x + 5, y + 9, 1, blink(G) ? '#ffffff' : '#ffbb66');
                });
            }
            drawBits(ctx);
        },
        // What follows from an answer: [word, what is at stake, colour, with a seal], or null. A button has two lines: if a sponsor
        // gets angry as well, the stake moves up beside the word.
        tag(a) {
            const first = a.promise ? 'PROMISE' : a.feud ? 'FEUD' : '';
            if (first && a.upsets) return [first + ', ' + stake(a.promise || a.feud), a.upsets.toUpperCase() + ' ANGRY', a.promise ? GOLD : BAD, true];
            if (a.promise) return ['PROMISE', stake(a.promise), GOLD, true];
            if (a.feud) return ['FEUD', stake(a.feud), BAD, true];
            if (a.friend && a.upsets) return ['NEW FRIEND', a.upsets.toUpperCase() + ' ANGRY', GOOD, false];
            if (a.upsets) return ['SPONSOR ANGRY', a.upsets.toUpperCase(), RUST, false];
            return a.friend ? ['NEW FRIEND', a.friend.first.toUpperCase(), GOOD, false] : null;
        },
        press(G, id) {
            const p = G.params;
            if (id === 'skip' || id === 'next') {
                G.sfx('select');
                if (id === 'skip') G.answerPress(-1); // press.js remembers whom we turned down
                G.leavePress();
                return;
            }
            const index = Number(id.slice(1));
            const { friend } = G.lastRace.press.question.answers[index];
            p.answer = G.answerPress(index);
            if (friend) p.answer.friend = friend.name;
            p.at = p.t;
            G.focus = null;
            if (p.answer.newLevel) cheer(G);
            if (p.answer.moneyChange) G.sfx(p.answer.moneyChange > 0 ? 'cash' : 'denied');
            else G.sfx(p.answer.fansChange > 0 ? 'crowd' : p.answer.fansChange < 0 ? 'denied' : 'select');
        },
        key(G, act) {
            if (act !== 'back') return false;
            press.press(G, G.params.answer ? 'next' : 'skip');
            return true;
        },
        // The race in a few words: "6TH, 0.2 S BEHIND 5TH". `told` names the facts the question already has in it;
        // then the line adds another one instead of saying it twice.
        outcome(lastRace, told) {
            const { context: k } = lastRace.press;
            const place = NTH[k.position];
            if (k.retired) return place + ', DNF';
            const first = k.position === 1;
            const gap = first ? 'gapBehind' : 'gapAhead';
            const by = k[gap] !== null && k[gap].toFixed(1) + ' S ' + (first ? 'AHEAD OF 2ND' : 'BEHIND ' + NTH[k.position - 1]);
            const lines = [
                by && [['position', gap], place + ', ' + by],
                by && [[gap], by],
                [['position'], place + ' OF ' + lastRace.rows.length],
                [['startPosition'], 'STARTED ' + NTH[k.startPosition]],
                k.bestLap && [['bestLap', 'fastestLap'], 'BEST LAP ' + raceTime(k.bestLap)]
            ].filter(Boolean);
            const used = Array.isArray(told) ? told : [];
            return (lines.find(([facts]) => !facts.some(f => used.includes(f))) || lines[0])[1];
        },
        // Somebody who is not from a magazine: a large picture in a riveted frame, and what came of it on a tag below.
        drawVisitor(G, c, question, answer) {
            const ctx = G.ctx;
            panel(ctx, c.x, 20, 120, 150, '#0a0a12', '#a82');
            const shot = faceArt(visitorFace(G, question.who), 'bust');
            if (shot) {
                const z = Math.min(shot.hd ? 9 : 2, 112 / wide(shot), 112 / high(shot));
                put(ctx, shot, Math.round(c.x + 60 - wide(shot) * z / 2), Math.round(136 - high(shot) * z), Math.round(wide(shot) * z), Math.round(high(shot) * z));
            }
            panel(ctx, c.x + 3, 137, 114, 30, '#221', '#a82');
            const lines = wrap((answer ? answer.headline : question.who.title).toUpperCase(), 104, 3);
            const step = lines.length > 2 ? 9 : 10;
            lines.forEach((l, i) => text(ctx, l, c.x + 60, 153 - lines.length * step / 2 + i * step, { align: 'center', color: answer ? '#ffee99' : '#ddccaa' }));
        }
    };

    function dislikes(offer, sponsor) {
        const list = offer.dislikes || sponsor.dislikes || [];
        return (Array.isArray(list) ? list.map(q => typeof q === 'object' ? q.text || q.type || '' : q).join(', ') : String(list)).toUpperCase();
    }

    // ------------------------------------------------------------------ results and cup table

    // ---- the biggest moment of the game: a place on the podium
    //
    // 1st: the car comes home smoking between red flares, the word is burnt into a plate of steel and cools down, and the
    // prize money is thrown on the bench. 2nd and 3rd get less of it: paint instead of fire. Any key goes on to the table.

    const victory = {
        // Seconds: the word lands, the money lands, the counter stops, the table comes.
        times: place => place === 1 ? { word: 0.22, money: 0.62, full: 1.6, end: 2.6 } : { word: 0.18, money: 0.45, full: 1, end: 1.7 },
        start(G, best) {
            const humans = G.lastRace.rows.filter(r => r.entry.human);
            if (RTG.isKart(G.lastRace.classId)) return null; // straight to the table
            if (best > 3 || G.leftRace || G.lastRace.rows.find(r => r.position === best).retired) return null;
            const news = G.lastRace.press;
            const first = humans.find(r => r.position === best);
            const words = [['WINNER', 'VICTORY', 'FIRST'][G.lastRace.raceIndex % 3], 'SECOND', 'THIRD'];
            return {
                t: 0, place: best, done: 0, player: G.session.players[first.entry.human - 1],
                word: humans.length === 2 && best === 1 ? 'P' + first.entry.human + ' WINS' : words[best - 1],
                prize: G.session.mode === 'versus' ? 0 : first.prize + (first.cashWon || 0) + (first.goalPaid || 0) + (news ? news.total : 0)
            };
        },
        update(G, show, dt) {
            show.t += dt;
            const at = victory.times(show.place);
            const once = (n, when, what) => { if (show.done === n && show.t >= when) { show.done++; what(); } };
            const calm = G.reducedMotion();
            const win = show.place === 1;
            once(0, at.word, () => {
                G.sfx('crash', { vol: win ? 0.9 : 0.4 });
                G.sfx(win ? 'roar' : 'cheer', { classId: G.classId(), vol: win ? 0.8 : 0.6 });
                if (!calm) for (const side of [0.3, 0.5, 0.7]) burst(G.W * side, 58, win ? 11 : 4, ['#a99c80'], 120, 20, 214);
            });
            once(1, at.money, () => {
                if (!show.prize) return;
                G.sfx('parts', { vol: 0.7 });
                G.sfx('cash');
                if (!calm) burst(G.W * 0.5 - 60, 222, 5, ['#a99c80'], 60, 50, 250);
            });
            if (win) confetti(G, 0.16);
            moveBits(dt);
            return show.t < at.end;
        },
        draw(G, ctx, show) {
            const at = victory.times(show.place);
            const { t } = show;
            const calm = G.reducedMotion();
            const mid = G.W >> 1;
            const win = show.place === 1;
            const hit = t - at.word;
            hot(G, 'skip', 0, 0, G.W, G.H, NTH[show.place]);
            ctx.save();
            if (!calm && hit > 0 && hit < 0.38) {
                const force = (1 - hit / 0.38) * (win ? 5 : 2);
                ctx.translate(Math.sin(hit * 95) * force, Math.cos(hit * 78) * force);
            }
            victory.place(G, ctx, show, mid, win, calm);
            victory.sign(ctx, show, mid, win, calm, hit);
            if (show.prize) victory.money(ctx, show, at, mid, win, calm);
            drawBits(ctx);
            ctx.restore();
        },
        // Night, wet ground, the crowd against the light, and the car that did it.
        place(G, ctx, show, mid, win, calm) {
            const { t } = show;
            scene(G, 'podium', G.classId(), [{ x: 0.5, color: '255,60,30' }], win ? 0.5 : 0.62);
            const flares = win ? [-1, 1] : [-1];
            const breath = calm ? 1 : 0.88 + Math.sin(t * 19) * 0.06 + Math.sin(t * 7.3) * 0.06;
            const glow = kept('flare', 160, 160, (box, c) => {
                const g = c.createRadialGradient(80, 80, 0, 80, 80, 80);
                [[0, 'rgba(255,225,190,0.95)'], [0.03, 'rgba(255,120,60,0.8)'], [0.12, 'rgba(255,50,24,0.4)'], [0.45, 'rgba(210,20,10,0.14)'], [1, 'rgba(160,10,6,0)']].forEach(([stop, fill]) => g.addColorStop(stop, fill));
                c.fillStyle = g;
                c.fillRect(0, 0, 160, 160);
            });
            // The team's skull, large in the smoke.
            const skull = RTG.art.mark && RTG.art.mark('player', 85);
            for (let i = 0; i < 9; i++) {
                const age = (t * 0.16 + i / 9) % 1;
                puff(ctx, mid + (i * 67 % 260 - 130), 170 - age * 110, 34 + age * 40, 0.34 * Math.sin(age * Math.PI), i, i % 2 ? '#5c2018' : '#2f262a', age * (i % 2 ? 1 : -1));
            }
            ctx.imageSmoothingEnabled = true;
            if (skull) {
                ctx.globalAlpha = (win ? 0.3 : 0.16) * clamp(t * 2, 0, 1);
                ctx.globalCompositeOperation = 'lighter';
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, 0, G.W, 180);
                ctx.clip();
                ctx.drawImage(skull, mid - 72, 50, 144, 144);
                ctx.restore();
                ctx.globalCompositeOperation = 'source-over';
                ctx.globalAlpha = 1;
            }
            // The ground: black, wet, and red where the flares burn.
            const wetness = kept('wet' + G.W + win, G.W, 90, (box, c) => {
                const dark = c.createLinearGradient(0, 0, 0, 90);
                dark.addColorStop(0, 'rgba(4,3,7,0)');
                dark.addColorStop(0.2, 'rgba(4,3,7,0.72)');
                dark.addColorStop(1, 'rgba(3,2,6,0.94)');
                c.fillStyle = dark;
                c.fillRect(0, 0, G.W, 90);
                c.globalCompositeOperation = 'lighter';
                const roll = dice(4);
                for (const side of flares) for (let i = 0; i < 130; i++) {
                    const y = 24 + roll() * 62;
                    const off = (roll() + roll() - 1) * (14 + (y - 24) * 0.9);
                    const wide = 2 + roll() * 15;
                    c.fillStyle = 'rgba(255,' + Math.round(40 + roll() * 50) + ',24,' + (0.05 + roll() * 0.2 * (1 - (y - 24) / 80)) + ')';
                    c.beginPath();
                    c.ellipse(mid + side * 128 + off, y, wide, 0.35 + roll() * 0.5, 0, 0, 7);
                    c.fill();
                }
            });
            // Three rows, the nearest almost as big as the car.
            fansDark(G, 'win' + show.place, [
                { foot: 176, tall: 34, count: win ? 46 : 26, parts: 1 },
                { foot: 184, tall: 46, count: win ? 34 : 18, parts: 2 },
                { foot: 198, tall: 63, count: win ? 24 : 10, parts: 2 }
            ], true, win ? show.player.team : null);
            ctx.drawImage(wetness, 0, 166, G.W, 90);
            const lit = side => {
                const x = mid + side * 128;
                for (let i = 0; i < 9; i++) {
                    const age = (t * 0.55 + i / 9) % 1;
                    puff(ctx, x + side * age * 26 + Math.sin(i * 3 + age * 3) * 5, 194 - age * 150, 7 + age * 36, 0.5 * (1 - age) * Math.min(1, age * 5), i, age < 0.3 ? '#a03524' : '#46221f', age * side);
                }
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = breath;
                ctx.drawImage(glow, x - 130, 66, 260, 260);
                ctx.globalAlpha = 1;
                ctx.globalCompositeOperation = 'source-over';
                victory.flare(ctx, x, 199, side, t, calm);
            };
            flares.forEach(lit);
            // It rolls the last metre and dips on its springs.
            const roll = calm ? 0 : Math.pow(clamp(1 - t * 2.2, 0, 1), 2) * 46;
            const grown = 1.2;
            ctx.save();
            ctx.translate(mid - roll, 213);
            ctx.scale(grown, grown);
            const img = carSide(G, G.lastRace.classId, show.player, 0, 0);
            victory.redden(ctx, img, flares, breath);
            ctx.restore();
            if (!calm) for (let i = 0; i < 12; i++) {
                const age = (t * 0.8 + i / 12) % 1;
                const hood = i % 3 < 2;
                puff(ctx, mid - roll + wide(img) * grown * (hood ? 0.28 + i % 4 * 0.03 : -0.44) - age * (hood ? 12 : 26), (hood ? 168 : 196) - age * (hood ? 62 : 20), 4 + age * 19, 0.42 * (1 - age) * Math.min(1, age * 6), i, hood ? '#8d7f80' : '#2a2528', age);
            }
        },
        // A hand flare in the mud: a short tube that leans, a white-hot mouth, and sparks that spit and fall.
        flare(ctx, x, y, side, t, calm) {
            const lean = side * 0.42;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(lean);
            lay(ctx, 'flaretube', -2, -1, 4, 13, (box, c) => {
                const tube = c.createLinearGradient(0.6, 0, 3.4, 0);
                [[0, '#7a1d12'], [0.4, '#d4472a'], [1, '#2a0a08']].forEach(([at, fill]) => tube.addColorStop(at, fill));
                c.fillStyle = tube;
                c.fillRect(0.7, 1, 2.6, 11);
                box('#1a0a08', 0.7, 1, 2.6, 1.6);
                box('#c9b48c', 0.7, 7, 2.6, 1.2);
                grit(c, 'soot', 4, 13, 2, 8);
            });
            ctx.globalCompositeOperation = 'lighter';
            for (let i = 0; i < 5; i++) {
                const lick = calm ? 0.6 : 0.5 + 0.5 * Math.abs(Math.sin(t * (17 + i * 3) + i * 2));
                ctx.fillStyle = ['rgba(255,60,20,0.4)', 'rgba(255,96,40,0.5)', 'rgba(255,170,90,0.6)', 'rgba(255,230,190,0.85)', '#ffffff'][i];
                const r = [3.6, 2.8, 2, 1.4, 0.8][i];
                ctx.beginPath();
                ctx.ellipse(Math.sin(t * 23 + i) * 0.4 * (calm ? 0 : 1), -r * lick * 1.6, r * 0.75, r * (0.8 + lick * 1.5), 0, 0, 7);
                ctx.fill();
            }
            ctx.restore();
            if (calm) return;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.lineCap = 'round';
            for (let i = 0; i < 26; i++) {
                const life = 0.35 + (i * 37 % 10) / 22;
                const turn = Math.floor(t / life + i * 0.173);
                const age = (t / life + i * 0.173) % 1;
                const luck = dice(turn * 31 + i * 7 + 3);
                const vx = (luck() - 0.5) * 78 + side * 20;
                const vy = -34 - luck() * 74;
                const s = age * life;
                const at = q => [x + vx * q, y - 1 + vy * q + 150 * q * q];
                const [px, py] = at(s);
                if (py > 216) continue;
                const [qx, qy] = at(Math.max(0, s - 0.022));
                ctx.strokeStyle = age < 0.3 ? 'rgba(255,240,205,0.95)' : 'rgba(255,' + Math.round(170 - age * 110) + ',50,' + (1 - age * 0.7) + ')';
                ctx.lineWidth = 0.25 + luck() * 0.4;
                ctx.beginPath();
                ctx.moveTo(qx, qy);
                ctx.lineTo(px, py);
                ctx.stroke();
            }
            ctx.restore();
        },
        // The flares paint the ends of the car that face them.
        redden(ctx, img, flares, breath) {
            const lit = victory.lit = victory.lit || document.createElement('canvas');
            if (lit.width !== img.width || lit.height !== img.height) { lit.width = img.width; lit.height = img.height; }
            const c = lit.getContext('2d');
            c.globalCompositeOperation = 'copy';
            c.drawImage(img, 0, 0);
            c.globalCompositeOperation = 'source-in';
            const red = c.createLinearGradient(0, 0, lit.width, 0);
            const left = 'rgba(255,58,22,';
            [[0, 0.95], [0.3, 0.42], [0.5, 0.12], [0.7, flares.length > 1 ? 0.42 : 0.05], [1, flares.length > 1 ? 0.95 : 0]].forEach(([at, a]) => red.addColorStop(at, left + a + ')'));
            c.fillStyle = red;
            c.fillRect(0, 0, lit.width, lit.height);
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            // Twice: once as coloured light on the paint, once as a glow on the edges.
            for (const [how, alpha] of [['soft-light', 0.95], ['lighter', 0.13]]) {
                ctx.globalCompositeOperation = how;
                ctx.globalAlpha = alpha * breath;
                ctx.drawImage(lit, Math.round(-wide(img) / 2), Math.round(-high(img)), wide(img), high(img));
            }
            ctx.restore();
        },
        // The word: cut with a torch when it is a victory, sprayed through a stencil otherwise.
        sign(ctx, show, mid, win, calm, hit) {
            const w = win ? 286 : 190;
            const h = win ? 54 : 38;
            const o = { font: 'big', shadow: false, raw: win };
            let size = win ? 4.1 : 2.4;
            while (size > 1 && width(show.word, { ...o, scale: size }) > w - 26) size -= 0.2;
            const from = hit + 0.16;
            const near = calm ? 1 : 1 + Math.pow(clamp(1 - from / 0.16, 0, 1), 1.5) * 1.6;
            if (from < 0) return;
            ctx.save();
            ctx.translate(mid, win ? 47 : 40);
            ctx.rotate(-0.022);
            ctx.scale(near, near);
            ctx.globalAlpha = clamp(from / 0.08, 0, 1);
            shadow(ctx, -w / 2, -h / 2, w, h);
            const drawn = kept(['verdict', show.word, win, size].join(), w, h, (box, c) => {
                const roll = dice(show.word.length + 3);
                const d = RTG.screens.density;
                sheet(c, w, h, 0.4, 21);
                c.fillStyle = '#000005';
                c.fill();
                c.save();
                c.clip();
                const face = c.createLinearGradient(0, 0, w * 0.4, h);
                [[0, '#5d565a'], [0.4, '#3a353a'], [1, '#1c191d']].forEach(([stop, fill]) => face.addColorStop(stop, fill));
                c.fillStyle = face;
                c.fillRect(0, 0, w, h);
                grit(c, 'steel', w, h, 14);
                gritEdge(c, 'rust', w, h, 6, 9, 1);
                c.globalAlpha = 0.7;
                grit(c, 'soot', w, h, 9, 2);
                c.globalAlpha = 1;
                // Scars: long gouges and dents from other days.
                for (let i = 0; i < 13; i++) {
                    const x = roll() * w;
                    const y = roll() * h;
                    const dx = (roll() - 0.5) * 70;
                    const dy = (roll() - 0.5) * 18;
                    for (const [shift, thick, fill] of [[0, 0.9, 'rgba(0,0,4,0.75)'], [0.5, 0.3, 'rgba(214,204,200,0.5)']]) {
                        c.strokeStyle = fill;
                        c.lineWidth = thick * (0.4 + roll() * 0.8);
                        c.beginPath();
                        c.moveTo(x, y + shift);
                        c.quadraticCurveTo(x + dx * 0.4, y + dy * 0.7 + shift, x + dx, y + dy + shift);
                        c.stroke();
                    }
                }
                const word = lettering(show.word, { ...o, scale: size, color: '#000000' });
                const ww = word.width / d;
                const wh = word.height / d;
                const wx = (w - ww) / 2;
                const wy = (h - wh) / 2;
                if (win) {
                    // Burnt steel round the cut, a black hole, and the thickness of the plate on its lower edges.
                    c.shadowColor = 'rgba(8,3,4,1)';
                    for (const blur of [9, 4, 2]) {
                        c.shadowBlur = blur * d;
                        c.drawImage(word, wx, wy, ww, wh);
                    }
                    c.shadowBlur = 0;
                } else {
                    c.globalAlpha = 0.9;
                    c.drawImage(lettering(show.word, { ...o, scale: size, color: show.place === 2 ? '#b9b8bd' : '#b06a34' }), wx, wy, ww, wh);
                    c.globalAlpha = 1;
                    // Paint that ran before it dried.
                    c.fillStyle = show.place === 2 ? 'rgba(185,184,189,0.75)' : 'rgba(176,106,52,0.75)';
                    for (let i = 0; i < 7; i++) c.fillRect(wx + 14 + roll() * (ww - 28), h / 2 + size * 5, 0.7, 2 + roll() * 6);
                }
                c.restore();
                for (const px of [6, w - 6]) for (const py of [6, h - 6]) rivet(c, px, py, 1.9, px);
            });
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(drawn, -w / 2, -h / 2, w, h);
            if (win && hit > 0) {
                // The edges of the cut: white-hot, orange, dull red, dark.
                const heat = calm ? 0.45 : clamp(1.15 - hit / 1.9, 0.16, 1);
                const edges = kept(['cut', show.word, size].join(), w + 40, h + 40, (box, c) => {
                    const d = RTG.screens.density;
                    const word = lettering(show.word, { ...o, scale: size, color: '#ff7a1c' });
                    const ww = word.width / d;
                    const wh = word.height / d;
                    const wx = (w + 40 - ww) / 2;
                    const wy = (h + 40 - wh) / 2;
                    const line = document.createElement('canvas');
                    line.width = c.canvas.width;
                    line.height = c.canvas.height;
                    const q = line.getContext('2d');
                    q.scale(d, d);
                    // A thin outline: the word a little fatter, minus the word.
                    for (let i = 0; i < 12; i++) q.drawImage(word, wx + Math.cos(i * 0.524) * 0.75, wy + Math.sin(i * 0.524) * 0.75, ww, wh);
                    q.globalCompositeOperation = 'destination-out';
                    q.drawImage(word, wx - 0.1, wy - 0.35, ww, wh);
                    c.shadowColor = '#ff4a0c';
                    for (const [blur, alpha] of [[14, 0.7], [5, 0.9], [1.2, 1]]) {
                        c.shadowBlur = blur * d;
                        c.globalAlpha = alpha;
                        c.drawImage(line, 0, 0, w + 40, h + 40);
                    }
                });
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = heat;
                ctx.drawImage(edges, -w / 2 - 20, -h / 2 - 20, w + 40, h + 40);
                if (heat > 0.6) {
                    ctx.globalAlpha = (heat - 0.6) * 1.6;
                    ctx.drawImage(edges, -w / 2 - 20, -h / 2 - 20, w + 40, h + 40);
                }
                ctx.globalCompositeOperation = 'source-over';
            }
            ctx.restore();
        },
        // One oily bundle and some coins on a dented bench, and a counter with rolling drums.
        money(ctx, show, at, mid, win, calm) {
            const { t } = show;
            const y = 226;
            const left = mid - 108;
            plate(ctx, left, y, 216, 24, 'steel');
            const drop = calm ? 1 : clamp((t - at.money + 0.16) / 0.16, 0, 1);
            const share = calm ? 1 : clamp((t - at.money) / (at.full - at.money), 0, 1);
            const sum = show.prize * (1 - Math.pow(1 - share, 2));
            // The drums: the last one turns fastest, the others follow when it passes nine.
            const digits = Math.max(4, String(show.prize).length);
            const dw = 14;
            const x0 = mid + 98 - digits * dw;
            well(ctx, x0 - 4, y + 2, digits * dw + 7, 20, '#08070a');
            text(ctx, '$', x0 - 14, y + 7, { font: 'plate', color: '#c9b98f' });
            for (let i = 0; i < digits; i++) {
                const unit = Math.pow(10, digits - 1 - i);
                const low = sum % unit / unit;
                const value = Math.floor(sum / unit) % 10 + (i === digits - 1 ? sum % 1 : clamp((low - 0.9) * 10, 0, 1));
                ctx.save();
                ctx.beginPath();
                ctx.rect(x0 + i * dw, y + 4, dw - 2, 16);
                ctx.clip();
                ctx.fillStyle = '#1b191c';
                ctx.fillRect(x0 + i * dw, y + 4, dw - 2, 16);
                const whole = Math.floor(value);
                for (const step of [0, 1]) {
                    const ty = y + 6.5 + (step - (value - whole)) * 16;
                    const img = lettering(String((whole + step) % 10), { font: 'plate', color: '#d9ceb0', shadow: false });
                    ctx.drawImage(img, x0 + i * dw + 3 - EDGE, ty - EDGE + 1, img.width / img.hd, img.height / img.hd);
                }
                ctx.restore();
                lay(ctx, 'drum', x0 + i * dw, y + 4, dw - 2, 16, (box, c) => {
                    const round = c.createLinearGradient(0, 0, 0, 16);
                    [[0, 'rgba(0,0,4,0.9)'], [0.35, 'rgba(0,0,4,0)'], [0.45, 'rgba(255,240,220,0.1)'], [0.65, 'rgba(0,0,4,0)'], [1, 'rgba(0,0,4,0.9)']].forEach(([stop, fill]) => round.addColorStop(stop, fill));
                    c.fillStyle = round;
                    c.fillRect(0, 0, dw - 2, 16);
                    c.globalAlpha = 0.6;
                    grit(c, 'soot', dw, 16, 3);
                });
            }
            if (drop <= 0) return;
            const fall = (1 - drop * drop) * 120;
            const jump = calm || t < at.money ? 0 : Math.abs(Math.sin((t - at.money) * 16)) * Math.exp(-(t - at.money) * 9) * 7;
            bundle(ctx, left + 44, y + 2 - fall - jump, -0.09 + (1 - drop) * 0.9);
            const coins = win ? 7 : 4;
            for (let i = 0; i < coins; i++) {
                const late = calm ? 1 : clamp((t - at.money - i * 0.045) / 0.13, 0, 1);
                if (late <= 0) continue;
                const hop = calm ? 0 : Math.abs(Math.sin((t - at.money) * (13 + i))) * Math.exp(-(t - at.money) * 5) * 9;
                coin(ctx, left + 76 + i * 11 % 34 + i * 1.7, y + 6 + i * 7 % 11 - (1 - late) * 70 - hop, i, calm ? 1 : 0.35 + 0.65 * Math.abs(Math.cos(hop * 1.7)));
            }
        }
    };

    // Crumpled notes held by a rubber band, black with oil. About 62 by 24.
    function bundle(ctx, x, y, turn) {
        const img = kept('notes', 72, 34, (box, c) => {
            const roll = dice(11);
            c.translate(5, 5);
            // Ragged sheets that do not lie on top of each other, the lowest first.
            for (let i = 9; i >= 0; i--) {
                const lean = (roll() - 0.5) * 5;
                const up = i * 1.05;
                const points = [];
                for (let k = 0; k <= 8; k++) points.push([lean + k * 7.2 + roll(), 2 + up + roll() * 1.6 - Math.sin(k / 8 * Math.PI) * 2.2]);
                for (let k = 8; k >= 0; k--) points.push([lean + k * 7.2 + roll() * 1.4 + 1.5, 14 + up + roll() * 1.8 - Math.sin(k / 8 * Math.PI) * 1.4]);
                const path = (dx, dy) => {
                    c.beginPath();
                    points.forEach(([px, py], k) => c[k ? 'lineTo' : 'moveTo'](px + dx, py + dy));
                    c.closePath();
                };
                path(0.4, 1.1);
                c.fillStyle = 'rgba(0,0,4,0.75)';
                c.fill();
                path(0, 0);
                const paper = c.createLinearGradient(0, up, 60, 14 + up);
                const shade = 118 - i * 7;
                paper.addColorStop(0, 'rgb(' + [shade, shade - 6, shade - 34].join() + ')');
                paper.addColorStop(0.5, 'rgb(' + [shade - 26, shade - 24, shade - 44].join() + ')');
                paper.addColorStop(1, 'rgb(' + [shade - 52, shade - 52, shade - 62].join() + ')');
                c.fillStyle = paper;
                c.fill();
                if (i) continue;
                c.save();
                c.clip();
                // Print, folds and oil on the top one.
                c.strokeStyle = 'rgba(38,36,24,0.7)';
                c.lineWidth = 0.45;
                c.strokeRect(5, 3.4, 48, 9);
                c.beginPath();
                c.ellipse(29, 7.6, 6, 3.7, 0.05, 0, 7);
                c.stroke();
                c.beginPath();
                c.ellipse(29, 7.6, 3, 2.6, 0, 0, 7);
                c.fillStyle = 'rgba(38,36,24,0.55)';
                c.fill();
                for (let k = 0; k < 12; k++) {
                    const fx = roll() * 58;
                    c.strokeStyle = k % 2 ? 'rgba(226,218,186,0.4)' : 'rgba(10,8,6,0.55)';
                    c.lineWidth = 0.4;
                    c.beginPath();
                    c.moveTo(fx, 0);
                    c.lineTo(fx + (roll() - 0.5) * 16, 8);
                    c.lineTo(fx + (roll() - 0.5) * 22, 17);
                    c.stroke();
                }
                grit(c, 'soot', 64, 20, 4, 6);
                c.restore();
            }
            c.fillStyle = '#0b090b';
            c.fillRect(20, 0, 2.2, 25);
            c.fillStyle = 'rgba(190,170,160,0.35)';
            c.fillRect(20.3, 0.4, 0.4, 14);
            c.globalCompositeOperation = 'source-atop';
            grit(c, 'soot', 72, 34, 13, 3);
        });
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(turn);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, -36, -17, 72, 34);
        ctx.restore();
    }

    // A worn coin, seen at a slant. `open` = 1 lies flat, less is on its edge.
    function coin(ctx, x, y, i, open) {
        const img = kept('coin' + i % 3, 12, 12, (box, c) => {
            const metal = c.createLinearGradient(1, 1, 10, 11);
            const [light, dark] = [['#a58f62', '#3b2c18'], ['#8e8b8c', '#2c2a2e'], ['#8a5a36', '#2e190e']][i % 3];
            metal.addColorStop(0, light);
            metal.addColorStop(1, dark);
            c.fillStyle = metal;
            c.beginPath();
            c.arc(6, 6, 4.6, 0, 7);
            c.fill();
            c.strokeStyle = 'rgba(10,6,4,0.8)';
            c.lineWidth = 0.5;
            c.beginPath();
            c.arc(6, 6, 3.4, 0, 7);
            c.stroke();
            c.fillStyle = 'rgba(10,6,4,0.6)';
            c.fillRect(5.4, 3.8, 1.2, 4.4);
            c.globalCompositeOperation = 'source-atop';
            grit(c, 'soot', 12, 12, i + 2, 8);
        });
        ctx.imageSmoothingEnabled = true;
        ctx.fillStyle = 'rgba(0,0,4,0.6)';
        ctx.beginPath();
        ctx.ellipse(x + 0.6, y + 1.2, 4.8, 2.6 * open, 0, 0, 7);
        ctx.fill();
        ctx.drawImage(img, x - 6, y - 3.4 * open, 12, 6.8 * open);
    }

    // Race people against the light: nothing but outlines. The rows stand behind each other, the nearest is the biggest.
    // Rules for the outlines: round or flat headgear only, bent arms, and never two of the same pose side by side.
    // rows: [{ foot, tall, count, parts }]; parts = groups that jump out of step. team: its flag flies in the crowd.
    const POSES = ['cheer', 'mug', 'hips', 'phone', 'fist', 'chat', 'spanner', 'hug', 'mug', 'whistle', 'pockets', 'cheer', 'phone', 'scarf', 'chat', 'flag'];
    const HATS = ['cap', 'none', 'beanie', 'pony', 'bobble', 'helmet', 'long', 'capback', 'mohawk', 'curls', 'cap', 'none', 'bun'];

    // One person as a dark shape. (x, foot) = between the feet, u = a seventh and a half of the height. Returns where a flag is held.
    function person(c, x, foot, u, pose, hat, slim, turn, seated) {
        const top = foot - (seated ? 4.4 : 7.5) * u;
        const y = v => top + v * u;
        const limb = (wide, ...points) => {
            c.lineWidth = wide * u;
            c.beginPath();
            points.forEach(([px, py], i) => c[i ? 'lineTo' : 'moveTo'](x + px * u, y(py)));
            c.stroke();
        };
        const blob = (px, py, rx, ry = rx, lean = 0) => {
            c.beginPath();
            c.ellipse(x + px * u, y(py), rx * u, ry * u, lean, 0, 7);
            c.fill();
        };
        const wide = slim ? 0.82 : 1;
        // Legs apart, so that they are legs and not a skirt. Somebody on shoulders lets them hang.
        if (seated) for (const s of [-1, 1]) limb(0.56, [s * 0.35, 3.9], [s * 0.6, 4.6], [s * 0.5, 6]);
        else for (const s of [-1, 1]) limb(0.62, [s * 0.36, 3.9], [s * 0.46, 5.6], [s * 0.5, 7.3]);
        // Shoulders, waist, hips.
        c.beginPath();
        c.moveTo(x - 0.24 * u, y(1.05));
        c.quadraticCurveTo(x - 0.3 * u, y(1.36), x - 0.72 * wide * u, y(1.42));
        c.quadraticCurveTo(x - 1.02 * wide * u, y(1.5), x - 0.98 * wide * u, y(2));
        c.quadraticCurveTo(x - 0.72 * wide * u, y(2.7), x - 0.6 * wide * u, y(3.1));
        c.quadraticCurveTo(x - 0.62 * u, y(3.6), x - 0.72 * u, y(4.1));
        c.lineTo(x + 0.72 * u, y(4.1));
        c.quadraticCurveTo(x + 0.62 * u, y(3.6), x + 0.6 * wide * u, y(3.1));
        c.quadraticCurveTo(x + 0.72 * wide * u, y(2.7), x + 0.98 * wide * u, y(2));
        c.quadraticCurveTo(x + 1.02 * wide * u, y(1.5), x + 0.72 * wide * u, y(1.42));
        c.quadraticCurveTo(x + 0.3 * u, y(1.36), x + 0.24 * u, y(1.05));
        c.fill();
        // Neck and head.
        limb(0.42, [0, 0.7], [0, 1.4]);
        blob(0, 0.52, 0.4, 0.52);
        const t = turn;
        if (hat === 'cap' || hat === 'capback') {
            const s = hat === 'cap' ? t : -t;
            blob(0, 0.3, 0.45, 0.34);
            c.beginPath();
            c.roundRect(x + (s > 0 ? 0.1 : -0.95) * u, y(0.3), 0.85 * u, 0.13 * u, 0.06 * u);
            c.fill();
        } else if (hat === 'beanie' || hat === 'bobble') {
            blob(0, 0.28, 0.46, 0.4);
            c.beginPath();
            c.roundRect(x - 0.48 * u, y(0.28), 0.96 * u, 0.2 * u, 0.08 * u);
            c.fill();
            if (hat === 'bobble') blob(0, -0.2, 0.2);
        } else if (hat === 'helmet') {
            blob(0, 0.46, 0.62, 0.62);
            blob(t * 0.35, 0.72, 0.4, 0.28);
        } else if (hat === 'pony') {
            blob(0, 0.36, 0.44, 0.42);
            limb(0.24, [-t * 0.36, 0.3], [-t * 0.72, 0.42], [-t * 0.78, 1.2]);
        } else if (hat === 'long') {
            blob(0, 0.4, 0.5, 0.46);
            for (const s of [-1, 1]) limb(0.26, [s * 0.38, 0.4], [s * 0.46, 1.5]);
        } else if (hat === 'curls') {
            for (let i = 0; i < 7; i++) blob(Math.cos(i * 0.52 + Math.PI) * 0.44, 0.36 + Math.sin(i * 0.52 + Math.PI) * 0.36, 0.24);
        } else if (hat === 'bun') {
            blob(0, 0.36, 0.43, 0.4);
            blob(-t * 0.36, -0.02, 0.22);
        } else if (hat === 'mohawk') {
            // From the side: a low comb with a blunt, uneven edge from brow to neck.
            for (let i = 0; i < 7; i++) {
                const a = -2.75 + i * 0.36;
                limb(0.16, [Math.cos(a) * 0.36 * t, 0.48 + Math.sin(a) * 0.44], [Math.cos(a) * 0.68 * t, 0.48 + Math.sin(a) * (0.76 + i % 2 * 0.08)]);
            }
        }
        // Arms: always with an elbow. s = the side, points = elbow and hand from the shoulder.
        const arm = (s, ex, ey, hx, hy) => {
            limb(0.38, [s * 0.84 * wide, 1.72], [s * ex, ey], [s * hx, hy]);
            blob(s * hx, hy, 0.24);
        };
        const rest = s => arm(s, 1.22, 2.75, 0.98, 3.75);
        const pocket = s => arm(s, 1.36, 2.8, 0.72, 3.7);
        let held = null;
        // (Hands that meet above the head would close to a pointed outline, so they stay wide apart and uneven.)
        if (pose === 'cheer') { arm(-t, 1.6, 1.6, 1.42, 0.5); arm(t, 1.62, 2, 1.55, 1.05); }
        else if (pose === 'mug') {
            arm(t, 1.5, 1.55, 1.28, 0.42);
            c.beginPath();
            c.roundRect(x + (t * 1.28 - 0.3) * u, y(-0.42), 0.6 * u, 0.72 * u, 0.07 * u);
            c.fill();
            c.lineWidth = 0.13 * u;
            c.beginPath();
            c.arc(x + (t * 1.28 + t * 0.34) * u, y(-0.06), 0.2 * u, 0, 7);
            c.stroke();
            pocket(-t);
        } else if (pose === 'hips') { arm(-1, 1.62, 2.5, 0.72, 3.25); arm(1, 1.62, 2.5, 0.72, 3.25); }
        else if (pose === 'phone') {
            arm(t, 1.34, 1.85, 0.98, 0.62);
            c.save();
            c.translate(x + t * 0.98 * u, y(0.3));
            c.rotate(t * 0.12);
            c.beginPath();
            c.roundRect(-0.2 * u, -0.42 * u, 0.4 * u, 0.74 * u, 0.06 * u);
            c.fill();
            c.restore();
            rest(-t);
        } else if (pose === 'fist') { arm(t, 1.62, 1.72, 1.42, 0.62); arm(-t, 1.34, 2.5, 1.5, 1.6); }
        else if (pose === 'chat') { arm(t, 1.3, 2.62, 1.86, 2.1); rest(-t); }
        else if (pose === 'spanner') {
            arm(t, 1.55, 1.5, 1.36, 0.35);
            limb(0.17, [t * 1.4, 0.55], [t * 1.62, -0.95]);
            c.lineWidth = 0.2 * u;
            c.beginPath();
            c.arc(x + t * 1.66 * u, y(-1.2), 0.24 * u, -0.9, 4);
            c.stroke();
            pocket(-t);
        } else if (pose === 'hug') { arm(t, 1.6, 1.62, 2.45, 1.8); arm(-t, 1.36, 2.6, 0.9, 3.5); }
        else if (pose === 'whistle') { arm(t, 1.3, 2, 0.3, 0.84); pocket(-t); }
        else if (pose === 'pockets') { pocket(-1); pocket(1); }
        else if (pose === 'scarf') {
            // A team scarf stretched out with both hands.
            arm(-1, 1.5, 1.2, 1.2, -0.05);
            arm(1, 1.5, 1.2, 1.2, 0.05);
            c.lineWidth = 0.46 * u;
            c.beginPath();
            c.moveTo(x - 1.55 * u, y(0));
            c.quadraticCurveTo(x, y(0.12), x + 1.55 * u, y(0.1));
            c.stroke();
        } else if (pose === 'flag') { arm(t, 1.4, 2, 1.1, 1.2); rest(-t); held = [x + t * 1.1 * u, y(1.2)]; }
        return held;
    }

    function fansDark(G, id, rows, wild, team = null) {
        const { ctx } = G;
        const calm = G.reducedMotion();
        rows.forEach(({ foot, tall, count, parts }, row) => {
            const room = Math.ceil(tall * 1.75);
            for (let part = 0; part < parts; part++) {
                const hop = wild && !calm ? Math.abs(Math.sin(G.time * (5 + row * 0.6 + part * 0.9) + part * 2 + row)) * tall * 0.05 : 0;
                lay(ctx, ['fans', id, G.W, count, row, part, wild, team && team.emblem].join(), 0, foot - room - hop, G.W, room + 6, (box, c) => {
                    c.lineCap = c.lineJoin = 'round';
                    const again = dice(row * 31 + 7);
                    for (let i = 0; i < count; i++) {
                        const chance = [again(), again(), again(), again(), again(), again()];
                        if (i % parts !== part) continue;
                        const space = Math.max(G.W / count, tall * 0.26);
                        const x = G.W / 2 + (i & 1 ? 1 : -1) * ((i + 1) >> 1) * space + (chance[0] - 0.5) * space * 0.5;
                        if (x < -tall || x > G.W + tall) continue;
                        const u = tall * (0.84 + chance[1] * 0.24) / 7.5;
                        const quiet = ['hips', 'pockets', 'chat', 'phone', 'hug'];
                        const pose = wild ? POSES[(i * 5 + row * 3) % POSES.length] : quiet[(i * 3 + row) % quiet.length];
                        const hat = HATS[(i * 4 + row * 5) % HATS.length];
                        const turn = chance[2] < 0.5 ? -1 : 1;
                        const slim = chance[3] < 0.45;
                        // The light of the nearest flare comes from below the middle left or right.
                        const from = x < G.W * 0.21 || (x > G.W / 2 && x < G.W * 0.79) ? 1 : -1;
                        const mate = wild && row === 1 && i % 11 === 6;
                        const draw = (dx, dy) => {
                            const held = person(c, x + dx, room + dy, u, mate ? 'pockets' : pose, hat, slim, turn, false);
                            if (mate) person(c, x + dx, room - 5.9 * u + dy + 0.4 * u, u * 0.92, 'cheer', 'pony', true, -turn, true);
                            return held;
                        };
                        const edge = Math.min(0.55, u * 0.12);
                        c.fillStyle = c.strokeStyle = ['rgba(150,42,24,0.8)', 'rgba(206,62,32,0.85)', 'rgba(255,86,44,0.9)'][Math.min(2, row + 3 - rows.length)];
                        draw(from * edge, -edge * 0.8);
                        c.fillStyle = c.strokeStyle = ['#150a0d', '#0c0609', '#050307'][Math.min(2, row + 3 - rows.length)];
                        const held = draw(0, 0);
                        if (held) tornFlag(c, held[0], held[1], u, turn, chance[4], row === rows.length - 1 ? team : null);
                    }
                    // Down among the legs there is no light left.
                    c.globalCompositeOperation = 'source-atop';
                    const low = c.createLinearGradient(0, room - tall * 0.62, 0, room - tall * 0.15);
                    low.addColorStop(0, 'rgba(5,3,7,0)');
                    low.addColorStop(1, 'rgba(5,3,7,0.92)');
                    c.fillStyle = low;
                    c.fillRect(0, 0, G.W, room + 6);
                    c.globalCompositeOperation = 'source-over';
                });
            }
        });
    }

    // A rag on a stick, square and full of holes; with the player's skull when it is a flag of the team.
    function tornFlag(c, x, y, u, turn, luck, team) {
        const w = 3.6 * u;
        const h = 2.4 * u;
        const top = y - 4.6 * u;
        c.save();
        c.translate(x, 0);

        c.fillStyle = '#080509';
        c.fillRect(-0.09 * u, top - 0.2 * u, 0.18 * u, y - top + 1.6 * u);
        c.scale(turn, 1);
        const cloth = () => {
            c.beginPath();
            c.moveTo(0, top);
            c.quadraticCurveTo(w * 0.4, top - h * 0.1, w * 0.96, top + h * 0.06);
            [[0.9, 0.2], [1, 0.3], [0.88, 0.42], [0.95, 0.6], [0.84, 0.72], [0.9, 0.92], [0.72, 0.86], [0.6, 1], [0.46, 0.9]].forEach(([fx, fy]) => c.lineTo(w * fx, top + h * (fy + luck * 0.05)));
            c.quadraticCurveTo(w * 0.2, top + h * 0.92, 0, top + h);
            c.closePath();
        };
        cloth();
        c.strokeStyle = 'rgba(230,72,38,0.8)';
        c.lineWidth = 0.12 * u;
        c.stroke();
        c.fillStyle = luck > 0.5 ? '#170a0d' : '#1e0d0e';
        c.fill();
        // Folds.
        c.save();
        c.clip();
        for (const at of [0.22, 0.5, 0.76]) {
            c.fillStyle = 'rgba(190,54,30,0.05)';
            c.fillRect(w * at, top - h, w * 0.09, h * 3);
        }
        const skull = team && RTG.art.mark && RTG.art.mark('player', 34);
        if (skull) {
            c.globalAlpha = 0.6;
            c.scale(turn, 1);
            c.drawImage(skull, turn * w * 0.45 - h * 0.45, top + h * 0.05, h * 0.9, h * 0.9);
        }
        c.restore();
        c.restore();
    }

    const cutLabel = r => '+' + Math.round(r.cutPenalty * 10) / 10;
    // The seconds need a place of their own between the name and the time, but only when somebody has any.
    const cutRoom = rows => Math.max(0, ...rows.filter(r => r.cutPenalty > 0 && !r.retired).map(r => width(cutLabel(r)) + 6));

    const results = {
        enter(G, p) {
            const last = G.lastRace;
            const best = Math.min(...last.rows.filter(r => r.entry.human).map(r => r.position));
            G.music(best <= 3 ? 'win' : 'lose');
            p.t = 0;
            p.show = victory.start(G, best);
            p.paid = false;
            bits = [];
        },
        say(G) {
            return G.lastRace.rows.filter(r => r.entry.human).map(r => r.entry.name + ': ' + NTH[r.position]).join('. ');
        },
        update(G, dt) {
            const p = G.params;
            if (p.show) {
                if (!victory.update(G, p.show, dt)) p.show = null;
                return;
            }
            p.t += dt;
            moveBits(dt);
            if (G.lastRace.lastOfCup && !p.asked) {
                p.asked = true;
                if (!isCareer(G)) G.lastRace.table.slice(0, 3).filter(r => !r.human).forEach(r => faceSoon(r.driverId));
            }
            if (!p.paid && p.t > 0.7) {
                p.paid = true;
                if (!RTG.isKart(G.lastRace.classId)) G.sfx('cash');
                if (G.lastRace.press && G.lastRace.press.newLevel) cheer(G);
            }
            // A cover takes a moment to print the first time, so it is done while the player reads the result.
            const news = G.lastRace.press;
            if (news && news.question && !news.printed && p.t > 0.5) {
                news.printed = true;
                if (news.question.who) faceSoon(visitorFace(G, news.question.who), 'bust');
                else {
                    cover(news.question.magazineId);
                    faceSoon(magazineOf(news.question.magazineId).journalist.look, 'press');
                }
            }
        },
        header(G, c) {
            plate(G.ctx, c.x, 34, c.w, 12);
        },
        row(G, i, human, colorId, y, zone, tall = 13) {
            const ctx = G.ctx;
            const c = column(G);
            if (tall < 13) { // cut off at the foot, so that eleven of them fit
                ctx.save();
                ctx.beginPath();
                ctx.rect(c.x - 4, y, c.w + 8, tall);
                ctx.clip();
            }
            listRow(ctx, c.x, y, c.w, Boolean(human), i & 1, colorId === 8 ? color(8).light : color(colorId).main, zone); // black on black says nothing
            if (tall < 13) ctx.restore();
            text(ctx, NTH[i + 1], c.x + 5, y + 3, { color: i < 3 ? METALS[['gold', 'silver', 'bronze'][i]] : DIM });
        },
        draw(G, ctx) {
            const p = G.params;
            const last = G.lastRace;
            const c = column(G);
            if (p.show) { victory.draw(G, ctx, p.show); return; }
            const kart = RTG.isKart(last.classId);
            if (kart) paddockRoom(G, 0.42);
            else scene(G, 'results', G.classId(), [], 0.1);
            const humans = last.rows.filter(r => r.entry.human).sort((a, b) => a.entry.human - b.entry.human);
            const versus = G.session.mode === 'versus';
            plumbing(G);
            titleBar(G, RTG.getTrack(last.raceIndex).name.toUpperCase(), versus ? 'VS RACE' : last.lastOfCup ? 'FINAL TABLE' : 'RACE ' + (RTG.raceInCup(last.raceIndex) + 1) + ' OF ' + RTG.raceCount(last.classId));
            headline(ctx, G.leftRace ? 'YOU LEFT THE RACE' : humans.length === 1 && humans[0].out ? 'DNF: CAR BROKEN' : humans.length === 1 ? 'YOU FINISHED ' + NTH[humans[0].position] : 'P2 ' + NTH[humans[1].position] + '   P1 ' + NTH[humans[0].position], c.mid, 18, c.w, { scale: 1 });
            results.header(G, c);
            if (versus) results.drawVersus(G, c, last, humans);
            else results.drawCup(G, c, last, humans, p.t);
            drawBits(ctx);
        },
        // Seconds for cut corners, in red just before the time they are part of.
        cutTime(ctx, r, time, right, y) {
            if (r.cutPenalty > 0 && !r.retired) text(ctx, cutLabel(r), right - width(time) - 5, y + 3, { align: 'right', color: BAD });
        },
        drawVersus(G, c, last, humans) {
            const ctx = G.ctx;
            const { wins, config, players } = G.session;
            const timeX = c.x + c.w - 60;
            // Nobody has a time when the race was left before the flag.
            const timed = last.rows.some(r => r.time > 0);
            const spare = cutRoom(last.rows);
            if (timed) text(ctx, 'TIME', timeX, 36, { align: 'right', color: INK });
            if (last.rows.some(r => r.bestLap > 0)) text(ctx, 'BEST LAP', c.r - 4, 36, { align: 'right', color: INK });
            last.rows.forEach((r, i) => {
                const y = 46 + i * 13;
                results.row(G, i, r.entry.human, r.entry.colorId, y);
                const pole = flag(ctx, r.entry.country, c.x + 38, y + 2);
                const name = fit(r.entry.name.toUpperCase(), timeX - 50 - spare - c.x - 38 - pole);
                text(ctx, name, c.x + 38 + pole, y + 3, { color: r.entry.human ? '#ffffff' : INK });
                results.skull(G, ctx, name, r.entry.human, r.entry.driverId, c.x + 38 + pole, timeX - 36 - spare, y);
                results.cutTime(ctx, r, timeOr(r.time), timeX, y);
                text(ctx, r.retired ? 'DNF' : timeOr(r.time), timeX, y + 3, { align: 'right', color: r.penalty ? RUST : INK });
                text(ctx, timeOr(r.bestLap), c.r - 4, y + 3, { align: 'right', color: DIM });
            });
            panel(ctx, c.x, 153, c.w, 30);
            if (humans.length === 2) {
                text(ctx, 'HEAD TO HEAD', c.mid, 157, { align: 'center', color: DIM });
                // Same sides as on the screen and the keyboard: player 2 on the left.
                text(ctx, G.playerName(1) + '  ' + wins[1], c.mid - 8, 170, { align: 'right', color: bright(players[1].colorId) });
                text(ctx, '-', c.mid, 170, { align: 'center' });
                text(ctx, wins[0] + '  ' + G.playerName(0), c.mid + 8, 170, { color: bright(players[0].colorId) });
            } else {
                text(ctx, humans[0].bestLap > 0 ? 'YOUR BEST LAP: ' + raceTime(humans[0].bestLap) : 'NO LAP COMPLETED', c.mid, 157, { align: 'center', color: GOLD });
                text(ctx, config.laps + (config.laps === 1 ? ' LAP' : ' LAPS') + (config.rivals ? ', ' + STRENGTH[config.strength] + ' RIVALS' : ''), c.mid, 170, { align: 'center', color: DIM });
            }
            const jokers = last.rows.some(r => r.penalty);
            const cuts = cutRoom(last.rows) > 0;
            if (jokers || cuts) text(ctx, (jokers ? 'ORANGE TIME = JOKER LAP PENALTY' : '') + (jokers && cuts ? ', ' : '') + (cuts ? 'RED = CUT CORNERS' : ''), c.mid, 186, { align: 'center', color: jokers ? RUST : BAD });
            const rival = last.rows.find(r => !r.entry.human);
            if (rival) quote(G, rival.entry.driverId, (rival.position === 1 ? TALK.taunts : TALK.grumbles)[(last.raceIndex + wins[0]) % 5], c.x, 196, c.w);
            const w = Math.floor((c.w - 8) / 3);
            button(G, 'rematch', 'REMATCH', c.x, 234, w, 19, { main: true });
            button(G, 'change', 'NEW RACE', c.x + w + 4, 234, w, 19);
            button(G, 'menu', 'MENU', c.x + 2 * (w + 4), 234, w, 19);
        },
        // The championship table with this race in it, the lines that decide who moves, and what the race paid.
        drawCup(G, c, last, humans, t) {
            const ctx = G.ctx;
            const news = last.press;
            const at = { race: c.r - 120 - cutRoom(last.rows), time: c.r - 68, points: c.r - 38, total: c.r - 4 };
            text(ctx, 'RACE', at.race, 36, { align: 'right', color: INK });
            if (last.rows.some(r => r.time > 0)) text(ctx, 'TIME', at.time, 36, { align: 'right', color: INK });
            text(ctx, 'TOTAL', at.total, 36, { align: 'right', color: INK });
            const falls = isCareer(G) && G.canDrop(last.classId);
            const large = last.table.length > 8, tall = large ? 10 : 13;
            const low = (RTG.DEMOTE_PLACE || 7) - 1 + (large ? last.table.length - 8 : 0);
            last.table.forEach((r, i) => {
                const y = 46 + i * tall + (i >= 3 ? 11 : 0) + (falls && i >= low ? 11 : 0) - (large ? 1 : 0);
                const run = last.rows.find(q => q.key === r.key);
                results.row(G, i, r.human, r.colorId, y, i < 3 || last.outcome === 'promoted' && r.human ? 'up' : falls && i >= low ? 'down' : null, tall);
                const pole = flag(ctx, r.country, c.x + 38, y + 2);
                const name = fit(r.name.toUpperCase(), at.race - 26 - c.x - 38 - pole);
                text(ctx, name, c.x + 38 + pole, y + 3, { color: r.human ? '#ffffff' : INK });
                results.skull(G, ctx, name, r.human, r.driverId, c.x + 38 + pole, at.race - 20, y);
                text(ctx, NTH[run.position], at.race, y + 3, { align: 'right', color: run.position <= 3 ? METALS[['gold', 'silver', 'bronze'][run.position - 1]] : DIM });
                text(ctx, run.retired ? 'DNF' : timeOr(run.time), at.time, y + 3, { align: 'right', color: run.penalty ? RUST : DIM });
                results.cutTime(ctx, run, timeOr(run.time), at.time, y);
                text(ctx, '+' + run.points, at.points, y + 3, { align: 'right', color: INK });
                text(ctx, String(r.points), at.total, y + 3, { align: 'right', color: i < 3 ? GOOD : INK });
                const was = last.before.indexOf(r.key);
                if (was !== i && RTG.raceInCup(last.raceIndex) > 0) {
                    const up = was > i;
                    ctx.fillStyle = up ? GOOD : BAD;
                    ctx.beginPath();
                    [[-3, 1.8], [0, -1.8], [3, 1.8]].forEach(([dx, dy], k) => ctx[k ? 'lineTo' : 'moveTo'](c.r - 27.5 + dx, y + 6.6 + (up ? dy : -dy)));
                    ctx.fill();
                }
            });
            zoneBand(ctx, c.x, 46 + 3 * tall - (large ? 1 : 0), c.w, 'up', isCareer(G) && RTG.classAbove(last.classId) !== null ? 'TOP 3 MOVE UP' : isCareer(G) ? 'TOP 3 BECOME LEGENDS' : 'TOP 3 TAKE A TROPHY');
            if (falls) zoneBand(ctx, c.x, 46 + low * tall + 11 - (large ? 1 : 0), c.w, 'down', NTH[low + 1] + ' AND ' + NTH[low + 2] + ' DROP A CLASS');

            // The money of the day in one line, counting up into the bank.
            let y = large ? falls ? 178 : 168 : falls ? 175 : 166;
            const kart = RTG.isKart(last.classId); // no money there
            if (!kart) panel(ctx, c.x, y, c.w, humans.length * 12 + 3 + (news ? 16 : 0));
            const f = G.reducedMotion() ? 1 : clamp((t - 0.4) / 0.9, 0, 1);
            if (!kart) humans.forEach((r, i) => {
                const player = G.session.players[r.entry.human - 1];
                const total = r.prize + (r.cashWon || 0) + (r.goalPaid || 0) + (r.mate ? r.mate.pay : 0) + (news ? news.total : 0);
                const bank = 'BANK ' + money(player.money - total * (1 - f));
                text(ctx, bank, c.r - 6, y + 4 + i * 12, { align: 'right', color: GOLD });
                const label = (humans.length === 2 ? 'P' + (i + 1) + ' ' : '') + 'PRIZE ' + money(r.prize + (r.cashWon || 0)) + (news && news.total ? ' + SPONSORS ' + money(news.total) : '') + (r.goalPaid ? ' + GOAL ' + money(r.goalPaid) : '');
                text(ctx, fit(label, c.w - 24 - width(bank)), c.x + 6, y + 4 + i * 12, { color: humans.length === 2 ? bright(player.colorId) : GOOD });
            });
            if (news) {
                // A tick for every sponsor whose goal was met, and what the fans made of the race.
                let x = c.x + 6;
                news.payments.forEach(q => {
                    put(ctx, RTG.art.sponsorLogo(q.sponsorId), x, y + 14);
                    if (q.goalMet) tick(ctx, x + 41, y + 17);
                    x += q.goalMet ? 54 : 46;
                });
                const change = news.fansNow - news.fansBefore;
                const label = (change > 0 ? '+' : '') + change;
                text(ctx, label, c.r - 6, y + 18, { align: 'right', color: change > 0 ? '#ffaabb' : change < 0 ? BAD : DIM });
                heart(ctx, c.r - 16 - width(label), y + 18, undefined, change < 0);
            }
            y += kart ? 10 : humans.length * 12 + 6 + (news ? 16 : 0);
            // What went right or wrong takes turns with what it all means.
            humans.forEach((r, i) => {
                const o = G.outlook(r.entry.human - 1);
                const why = [];
                if (r.penalty) why.push(['MISSED THE JOKER ROAD: +' + r.penalty + ' SECONDS', RUST]);
                if (r.goalPaid) why.push(['GOAL REACHED: +' + money(r.goalPaid), GOOD]);
                if (r.mate) why.push([r.mate.name.toUpperCase() + ' ' + NTH[r.mate.place] + ': +' + money(r.mate.pay) + ' FOR THE TEAM', GOOD]);
                // Seconds in the table are explained at once, beside the goal: a red or orange time must not stand alone.
                if (r.cutPenalty > 0 && !r.retired) why.push(['CUT CORNERS: ' + cutLabel(r) + (r.cutPenalty === 1 ? ' SECOND' : ' SECONDS'), BAD]);
                const kept = news && news.promise;
                if (kept) why.push([(kept.kept ? 'PROMISE KEPT: ' : 'PROMISE BROKEN: ') + kept.label + ', ' + (kept.fansChange > 0 ? '+' : '') + kept.fansChange + ' FANS', kept.kept ? GOOD : BAD]);
                const duel = news && news.feud;
                if (duel) why.push(['FEUD WITH ' + duel.name.toUpperCase() + (duel.won ? ' WON' : ' LOST') + (duel.fansChange ? ', ' + (duel.fansChange > 0 ? '+' : '') + duel.fansChange + ' FANS' : ''), duel.won ? GOOD : BAD]);
                // As many as fit share the line; the rest takes the next turn, and what it all means comes last.
                const who = humans.length === 2 ? 'P' + r.entry.human + ' ' : '';
                const long = parts => parts.reduce((n, [l]) => n + width(l) + 12, width(who) - 12);
                const turns = [];
                why.forEach(part => {
                    const now = turns[turns.length - 1];
                    if (now && long([...now, part]) <= c.w - 8) now.push(part);
                    else turns.push([part]);
                });
                const meaning = [goalLine(G, o, c.w - 24), o.racesLeft && G.goal() ? GOLD : needColor(o)];
                const parts = turns[Math.floor(t / 3.2) % (turns.length + 1)] || [meaning];
                strip(ctx, c.x, y - 1, c.w, 11);
                if (parts.length === 1) text(ctx, fit(who + parts[0][0], c.w - 8), c.mid, y, { align: 'center', color: parts[0][1] });
                else {
                    let x = c.mid - Math.round(long(parts) / 2);
                    if (who) text(ctx, who, x, y, { color: INK });
                    x += width(who);
                    parts.forEach(([l, fill]) => {
                        text(ctx, l, x, y, { color: fill });
                        x += width(l) + 12;
                    });
                }
                y += 12;
            });
            if (news) {
                if (news.newLevel && t > 0.7) stamp(G, 'NEW FAN LEVEL: ' + news.newLevel.name.toUpperCase(), c.mid, large ? y - 5 : y - 1, t - 0.7);
                else fanMeter(G, c.x, y - 1, c.w, news.fansNow);
            }
            button(G, 'next', news && news.question ? news.question.who ? 'SOMEBODY IS WAITING' : 'MEET THE PRESS' : last.lastOfCup ? 'GO ON' : kart ? 'NEXT RACE' : 'GARAGE', c.mid - 84, 235, 168, 17, { main: true });
        },
        // The skull of the team, or of the two favourites, behind a name when there is room.
        skull(G, ctx, name, human, driverId, x, end, y) {
            const run = !human && G.lastRace.rows.find(r => r.entry.driverId === driverId);
            const kind = !RTG.isKart(G.classId()) && (human ? 'player' : run && run.entry.mark);
            const helmet = !human && RTG.art.helmetSign && RTG.art.helmetSign(driverId, 15); // only a driver with a helmet picture of his own has one
            const img = helmet || kind && RTG.art.mark && RTG.art.mark(kind, 12);
            const at = x + width(name) + 3;
            if (img && at + (helmet ? 15 : 12) <= end) put(ctx, img, at, y);
        },
        // Any key ends the show.
        key(G) {
            if (!G.params.show) return false;
            G.params.show = null;
            return true;
        },
        press(G, id) {
            if (G.params.show) { G.params.show = null; return; }
            G.sfx('select');
            if (id === 'next') G.leaveResults();
            else if (id === 'rematch') G.startRace();
            else if (id === 'change') G.go('event', { mode: 'versus' });
            else G.quitToTitle();
        }
    };

    // ------------------------------------------------------------------ qualified, or not yet

    // Rough blocks in floodlight, the winner's in the middle.
    function podiumBlocks(G, table, c, floor) {
        const ctx = G.ctx;
        lay(ctx, 'flood', c.mid - 150, 0, 300, 214, (box, p) => {
            p.globalCompositeOperation = 'lighter';
            for (const from of [18, 282]) {
                const beam = p.createRadialGradient(from, 14, 2, from, 14, 240);
                beam.addColorStop(0, 'rgba(255,236,200,0.42)');
                beam.addColorStop(1, 'rgba(255,220,170,0)');
                p.fillStyle = beam;
                p.beginPath();
                // Drawn outside the picture; only its soft shadow falls into it, so that the light has no hard edge.
                p.shadowColor = '#ffe2b4';
                p.shadowBlur = 9 * RTG.screens.density;
                p.shadowOffsetX = 600 * RTG.screens.density;
                p.save();
                p.translate(-600, 0);
                p.moveTo(from, 14);
                p.lineTo(from < 150 ? 100 : 18, 214);
                p.lineTo(from < 150 ? 282 : 200, 214);
                p.fill();
                p.restore();
            }
        });
        [[1, -78, 34], [2, 78, 24], [0, 0, 48]].forEach(([place, dx, h]) => {
            const r = table[place];
            if (!r) return;
            const x = c.mid + dx;
            const metal = ['gold', 'silver', 'bronze'][place];
            const w = place ? 80 : 84;
            lay(ctx, 'block' + place, x - w / 2 - 4, floor - h - 4, w + 8, h + 10, (box, p) => {
                const roll = dice(place + 2);
                p.translate(4, 4);
                box('rgba(0,0,6,0.65)', -3, h - 1.5, w + 7, 5);
                // Cast concrete with broken corners.
                p.beginPath();
                p.moveTo(1 + roll() * 3, 0);
                for (let i = 1; i < 10; i++) p.lineTo(w * i / 10, roll() * 0.8);
                p.lineTo(w - 1 - roll() * 3, 0.3);
                p.lineTo(w, 3 + roll() * 3);
                p.lineTo(w - roll(), h);
                p.lineTo(roll(), h);
                p.lineTo(0, 2 + roll() * 4);
                p.closePath();
                p.save();
                p.clip();
                const face = p.createLinearGradient(0, 0, 0, h);
                [[0, '#8d867c'], [0.1, '#5e5852'], [1, '#26231f']].forEach(([at, fill]) => face.addColorStop(at, fill));
                p.fillStyle = face;
                p.fillRect(0, 0, w, h);
                grit(p, 'steel', w, h, place * 9 + 4, 3);
                p.globalAlpha = 0.8;
                grit(p, 'soot', w, h, place * 5 + 2);
                p.globalAlpha = 0.55;
                grit(p, 'chips', w, h, place * 3 + 1);
                p.globalAlpha = 1;
                const side = p.createLinearGradient(0, 0, w, 0);
                side.addColorStop(0, 'rgba(0,0,6,0.5)');
                side.addColorStop(0.3, 'rgba(0,0,6,0)');
                side.addColorStop(0.7, 'rgba(0,0,6,0)');
                side.addColorStop(1, 'rgba(0,0,6,0.5)');
                p.fillStyle = side;
                p.fillRect(0, 0, w, h);
                box('rgba(255,240,210,0.55)', 0, 0, w, 0.7);
                p.restore();
                // The place as a number, painted by hand and half gone.
                p.globalAlpha = 0.3;
                text(p, String(place + 1), w - 14, h - 16, { font: 'big', color: METALS[metal], shadow: false });
                p.globalAlpha = 1;
                for (let i = 0; i < 4; i++) {
                    const px = roll() * w;
                    p.strokeStyle = 'rgba(0,0,6,0.7)';
                    p.lineWidth = 0.35;
                    p.beginPath();
                    p.moveTo(px, 0);
                    p.lineTo(px + roll() * 6 - 3, h * 0.3);
                    p.lineTo(px + roll() * 10 - 5, h * (0.5 + roll() * 0.4));
                    p.stroke();
                }
            });
            text(ctx, fit(r.human ? r.name : r.name.toUpperCase().split(' ')[0], 74), x, floor - h + 5, { align: 'center', color: METALS[metal] });
            const points = r.points + ' PTS';
            const pole = flag(ctx, r.country, x - ((width(points) + 16) >> 1), floor - h + 14);
            text(ctx, points, x + (pole >> 1), floor - h + 15, { align: 'center', color: INK });
            if (!r.human) {
                const [fw, fh] = faceBox(faceArt(r.driverId));
                portrait(ctx, r.driverId, x - (fw >> 1), floor - h - fh - 2);
            } else humanFace(G, r.human - 1, x - 27, floor - h - 34);
            if (r.human) {
                const cup = RTG.art.trophy(metal);
                put(ctx, cup, x + 10, floor - h - Math.round(high(cup)));
            }
        });
    }

    const podium = {
        enter(G, p) {
            p.t = 0;
            p.table = G.standings(G.session.raceIndex);
            p.best = p.table.findIndex(r => r.human);
            p.won = G.movesUp(p.table, p.table[p.best]);
            G.music(p.won ? 'podium' : 'lose');
            if (p.won) G.sfx('crowd');
            bits = [];
        },
        say: () => 'The tournament is over.',
        update(G, dt) {
            G.params.t += dt;
            if (G.params.won) confetti(G);
            moveBits(dt);
        },
        draw(G, ctx) {
            const p = G.params;
            const c = column(G);
            if (RTG.isKart(G.classId())) paddockRoom(G, 0.3);
            else scene(G, 'podium', G.classId(), [{ x: 0.5, color: '255,190,90' }]);
            plumbing(G);
            titleBar(G, 'TOURNAMENT', RTG.CLASSES[G.classId()].name.toUpperCase());
            // The headline drops in from above.
            const drop = G.reducedMotion() ? 0 : Math.pow(clamp(1 - p.t * 3, 0, 1), 2) * 40;
            headline(ctx, p.best === 0 ? 'CHAMPION!' : p.won ? 'ON THE PODIUM' : 'GOOD FIGHT', c.mid, 24 - drop, c.w);
            podiumBlocks(G, p.table, c, 200);
            drawBits(ctx);
            text(ctx, fit(p.table[0].name.toUpperCase() + ' WINS IT WITH ' + p.table[0].points + ' POINTS', c.w), c.mid, 210, { align: 'center', color: GOLD });
            button(G, 'next', 'MENU', c.mid - 84, 230, 168, 20);
        },
        press(G) {
            G.sfx('select');
            G.quitToTitle();
        }
    };

    // ------------------------------------------------------------------ after the third race: up, stay or down

    // The old car leaves to the left, the next one rolls in from the right. Nothing waits for it: any key goes on.
    const HOME_CAR = 1.1;
    function swapCars(G, from, to, x, floor) {
        const p = G.params;
        const player = G.session.players[0];
        if (!p.home && p.t < HOME_CAR) {
            carSide(G, from, player, x - Math.pow(Math.max(0, p.t - 0.3), 2) * 560, floor);
            return;
        }
        const left = p.home ? 0 : clamp(1 - (p.t - HOME_CAR) / 0.6, 0, 1);
        carSide(G, to, player, x + left * left * 360, floor, {});
    }

    function swapScene(G, dt) {
        const p = G.params;
        p.t += dt;
        moveBits(dt);
        if (!p.home && p.t > HOME_CAR + 0.6) {
            p.home = true;
            G.sfx('land');
            burst(G.W >> 1, FLOOR.car - 24, 36, ['#ffffff', '#ffcc33', '#ff8833']);
        }
    }

    // At most three facts, then one sentence.
    function facts(G, c, y, list) {
        glass(G.ctx, c.x, y, c.w, list.length * 11 + 6);
        list.forEach(([str, fill], i) => text(G.ctx, fit(str, c.w - 16), c.mid, y + 5 + i * 11, { align: 'center', color: fill }));
    }

    const promo = {
        enter(G, p) {
            G.music('podium');
            G.sfx('promoted');
            G.sfx('crowd');
            p.t = 0;
            p.home = G.reducedMotion();
            bits = [];
        },
        say(G) {
            const to = RTG.classAbove(G.classId()), next = RTG.CLASSES[to];
            const fresh = newWeapons(to).map(w => w.name).join(', ');
            return 'You move up to ' + next.name + '. New car: ' + next.carName + '. ' + (to === RTG.PARTS_FROM ? 'Car parts are for sale now. ' : '') + (firstSponsor(to) ? 'Your first sponsor is waiting. ' : '') + (fresh ? 'New weapons: ' + fresh + '. ' : '') + (G.partsOpen() ? 'Money is kept, upgrades are gone.' : 'Money is kept.');
        },
        update: swapScene,
        draw(G, ctx) {
            const c = column(G);
            const classId = G.classId();
            const was = RTG.CLASSES[classId];
            const to = RTG.classAbove(classId);
            const next = RTG.CLASSES[to];
            const player = G.session.players[0];
            backdrop(G, 'garage' + to);
            titleBar(G, next.name.toUpperCase(), 'CLASS ' + RTG.rankOf(to) + ' OF ' + RTG.LADDER.length);
            headBand(G);
            stencil(ctx, 'YOU MOVE UP', c.mid, 20, c.w);
            swapCars(G, classId, to, c.mid, FLOOR.car);
            const metal = player.trophies[classId];
            if (metal) {
                const cup = RTG.art.trophy(metal);
                put(ctx, cup, c.x + 6, FLOOR.car - Math.round(high(cup)));
            }
            drawBits(ctx);
            const gain = key => '+' + Math.max(0, Math.round((next.base[key] / was.base[key] - 1) * 100)) + '% ';
            const fresh = newWeapons(to);
            const news = (to === RTG.PARTS_FROM ? ['CAR PARTS'] : [])
                .concat(firstSponsor(to) ? ['SPONSOR'] : []).concat(fresh.length > 2 ? ['WEAPONS'] : fresh.map(w => w.name.toUpperCase()));
            facts(G, c, 172, [
                [next.carName.toUpperCase(), GOLD],
                [gain('top') + 'SPEED  ' + gain('accel') + 'ACCEL  ' + gain('brake') + 'BRAKES', '#99ddff'],
                [(news.length ? 'NEW: ' + news.join(' + ') + '. ' : '') + money(player.money) + ' KEPT' + (G.partsOpen() ? ', UPGRADES GONE' : '') + (shots(player) && armory(classId + 1).length ? ', WEAPONS KEPT' : ''), news.length ? '#ff9977' : INK]
            ]);
            wrap(TALK.oldCar[classId], c.w - 12, 2).forEach((l, i) => text(ctx, l, c.mid, 215 + i * 10, { align: 'center' }));
            button(G, 'next', 'GARAGE', c.mid - 84, 237, 168, 17);
        },
        press(G) {
            G.sfx('select');
            G.leavePromo();
        }
    };

    const retry = {
        enter(G) {
            G.music('garage');
            bits = [];
        },
        say: () => 'You stay in this class. Car and money are kept, and the championship starts again.',
        draw(G, ctx) {
            const c = column(G);
            const { attempt, players: [player] } = G.session;
            const classId = G.classId();
            backdrop(G, 'garage' + classId);
            titleBar(G, RTG.CLASSES[classId].name.toUpperCase(), 'NEXT: TRY ' + (attempt + 1));
            headBand(G);
            stencil(ctx, 'NOT YET', c.mid, 20, c.w);
            carSide(G, classId, player, c.mid, FLOOR.car);
            const o = G.outlook(0);
            facts(G, c, 172, [
                [NTH[o.place] + ', ' + (o.gap ? o.gap + (o.gap === 1 ? ' POINT' : ' POINTS') + ' SHORT' : 'LEVEL WITH 3RD'), BAD],
                [(shots(player) ? 'CAR, PARTS, WEAPONS' : G.partsOpen() ? 'CAR, PARTS' : 'CAR') + ' AND ' + money(player.money) + ' KEPT', GOOD]
            ]);
            rivalSays(G, TALK.stay, attempt + classId, c, 201);
            button(G, 'next', 'GARAGE', c.mid - 84, 237, 168, 17);
        },
        press(G) {
            G.sfx('select');
            G.leaveRetry();
        }
    };

    const demote = {
        enter(G, p) {
            G.music('garage');
            G.sfx('demoted');
            p.t = 0;
            p.home = G.reducedMotion();
            bits = [];
        },
        say: G => 'You drop one class, to ' + RTG.CLASSES[RTG.classBelow(G.classId())].name + '. All money is kept. The upgrades stay with the old car.',
        update: swapScene,
        draw(G, ctx) {
            const c = column(G);
            const classId = G.classId();
            const player = G.session.players[0];
            const to = RTG.classBelow(classId);
            const next = RTG.CLASSES[to];
            backdrop(G, 'garage' + to);
            titleBar(G, next.name.toUpperCase(), 'CLASS ' + RTG.rankOf(to) + ' OF ' + RTG.LADDER.length);
            headBand(G);
            stencil(ctx, 'ONE STEP BACK', c.mid, 20, c.w);
            hazard(ctx, 0, 50, G.W);
            swapCars(G, classId, to, c.mid, FLOOR.car);
            drawBits(ctx);
            facts(G, c, 172, [
                [next.carName.toUpperCase() + ', ' + money(player.money) + ' KEPT', GOOD],
                [(shots(player) ? 'UPGRADES AND WEAPONS' : 'UPGRADES') + ' GONE', BAD]
            ]);
            rivalSays(G, TALK.fall, G.session.retries, c, 201);
            button(G, 'next', 'GARAGE', c.mid - 84, 237, 168, 17);
        },
        press(G) {
            G.sfx('select');
            G.leaveDemote();
        }
    };

    // ------------------------------------------------------------------ the go-karts: a driving school, so few words and no money

    // What each race is there to teach, in one short sentence for the start. track.lesson in tracks.js names it.
    const LESSONS = { steer: 'STEER GENTLY. FOLLOW THE WHITE LINE.', lift: 'TAP DRIFT AS YOU TURN IN. KEEP IT SHORT.' };
    const lessonOf = G => LESSONS[G.track().lesson] || '';

    // How the last race looked from the fence. G.lastRace.kart holds what was counted on the way (karts.js, game.js).
    function coachSaw(G) {
        const last = G.lastRace, row = last && RTG.isKart(last.classId) && last.rows.find(r => r.entry.human), k = last && last.kart;
        if (!row) return null;
        if (G.leftRace || row.retired) return 'left';
        const wide = k && k.turns > 3 && k.wide > k.turns * 0.5;
        if (row.position <= 3) return row.position === 1 ? 'won' : wide ? 'goodWide' : 'good';
        if (k && (k.crashes > 3 || k.rescues > 0)) return 'crashed';
        if (k && k.turns > 3 && k.off > k.turns * 0.35) return 'off';
        return wide ? 'line' : 'poor';
    }
    const COACH_FACE = { won: 'laugh', good: 'laugh', up: 'laugh', upWon: 'laugh', crashed: 'grave', off: 'grave', line: 'grave', poor: 'grave', left: 'grave' };
    const coachLine = (G, about) => TALK.coach[about][(G.session.attempt + G.session.starts) % TALK.coach[about].length];

    // She stands on the right, her feet out of the picture, and speaks over the nose of the kart.
    function coachStands(G, about, c, floor) {
        const ctx = G.ctx, img = RTG.art.coach(COACH_FACE[about] || 'calm');
        if (!img) return;
        const w = Math.round(wide(img)), h = Math.round(high(img));
        put(ctx, img, c.r - w, floor - h);
        bubble(ctx, wrap(coachLine(G, about), Math.min(170, c.w - w - 24), 3), c.r - w - 2, floor - h + 6);
    }

    function paddockRoom(G, amount) {
        if (RTG.PICS && RTG.PICS.kartbay) backdrop(G, 'kartbay', amount);
        else scene(G, 'kartbay', 2, [], amount);
    }

    // Before every race: the kart, the road, and the one thing to try. It is also the only stop between two races.
    const paddock = {
        enter(G, p) {
            G.music('garage');
            p.t = 0;
        },
        say: G => RTG.CLASSES[G.classId()].name + '. ' + (isCareer(G) ? [paddock.news(G), G.track().lesson].filter(Boolean).map(about => coachLine(G, about)).join(' ') : ''),
        // The first seconds belong to the last race.
        news(G) {
            if (RTG.raceInCup(G.session.raceIndex)) return coachSaw(G);
            return G.session.attempt > 1 ? 'again' : 'hello';
        },
        update(G, dt) {
            G.params.t += dt;
            if (G.params.t > 0.5) G.warmUp();
        },
        draw(G, ctx) {
            const c = column(G), classId = G.classId(), races = RTG.raceCount(classId), track = G.track(), { players } = G.session, two = players.length === 2;
            paddockRoom(G);
            titleBar(G, RTG.CLASSES[classId].name.toUpperCase(), 'RACE ' + (RTG.raceInCup(G.session.raceIndex) + 1) + ' OF ' + races);
            players.forEach((player, i) => carSide(G, classId, player, two ? c.x + 70 + (1 - i) * 164 : c.x + 84, isCareer(G) ? 200 : FLOOR.car)); // nearer, so that the coach's words stay above the helmet
            glass(ctx, c.r - 100, 20, 100, 78);
            trackMap(G, track, c.r - 100, 20, 100, 52, 8);
            text(ctx, fit(track.name.toUpperCase(), 94), c.r - 50, 74, { align: 'center', color: GOLD });
            text(ctx, track.laps + ' LAPS', c.r - 50, 86, { align: 'center' });
            if (isCareer(G)) {
                const news = paddock.news(G);
                coachStands(G, news && G.params.t < 5 ? news : track.lesson, c, 206);
            }
            players.forEach((player, i) => {
                const o = G.outlook(i), y = 210 + i * 12;
                strip(ctx, c.x, y - 2, c.w, 11);
                text(ctx, fit((two ? 'P' + (i + 1) + ' ' : '') + goalLine(G, o, c.w - 24), c.w - 8), c.mid, y, { align: 'center', color: needColor(o) });
            });
            button(G, 'quit', isCareer(G) ? 'SAVE & QUIT' : G.params.sure ? 'SURE?' : 'QUIT', c.x, 235, 86, 19);
            button(G, 'done', 'RACE', c.x + 90, 235, c.w - 90, 19, { main: true });
        },
        press(G, id) {
            G.sfx('select');
            if (id === 'done') G.startRace();
            else if (!isCareer(G) && !G.params.sure) G.params.sure = true;
            else G.quitToTitle();
        }
    };

    // After the last race of a kart championship.
    const kartUp = {
        enter(G, p) {
            G.music('podium');
            G.sfx('promoted');
            G.sfx('crowd');
            p.t = 0;
            p.home = G.reducedMotion();
            bits = [];
        },
        say: G => 'You move up. ' + coachLine(G, 'up'),
        update(G, dt) {
            G.params.t += dt;
            moveBits(dt);
            if (G.params.t < 2.5) confetti(G);
        },
        draw(G, ctx) {
            const c = column(G), classId = G.classId(), player = G.session.players[0], place = G.outlook(0).place, metal = player.trophies[classId];
            paddockRoom(G);
            titleBar(G, RTG.CLASSES[classId].name.toUpperCase(), G.playerName(0));
            headBand(G);
            stencil(ctx, 'YOU MOVE UP', c.mid, 20, c.w);
            carSide(G, classId, player, c.x + 84, FLOOR.car, {});
            coachStands(G, metal === 'gold' ? 'upWon' : 'up', c, 184);
            if (metal) {
                const cup = RTG.art.trophy(metal);
                put(ctx, cup, c.x + 200, FLOOR.car - Math.round(high(cup)));
            }
            drawBits(ctx);
            facts(G, c, 186, [[NTH[place] + ' IN THE CHAMPIONSHIP', GOLD], ['NEXT: ' + RTG.CLASSES[RTG.classAbove(classId)].name.toUpperCase(), '#ffffff']]);
            button(G, 'next', 'GO ON', c.mid - 84, 233, 168, 19);
        },
        press(G) {
            G.sfx('select');
            G.leavePromo();
        }
    };

    const kartAgain = {
        enter(G) {
            G.music('garage');
            bits = [];
        },
        say: G => 'Good try. Drive the championship again. ' + coachLine(G, coachSaw(G) || 'again'),
        draw(G, ctx) {
            const c = column(G), classId = G.classId(), o = G.outlook(0);
            paddockRoom(G);
            titleBar(G, RTG.CLASSES[classId].name.toUpperCase(), G.playerName(0));
            headBand(G);
            stencil(ctx, o.place < 6 ? 'SO CLOSE' : 'GOOD TRY', c.mid, 20, c.w);
            carSide(G, classId, G.session.players[0], c.x + 84, FLOOR.car);
            coachStands(G, coachSaw(G) || 'again', c, 184);
            facts(G, c, 186, [[NTH[o.place] + ' IN THE CHAMPIONSHIP', GOLD], ['THE TOP 3 MOVE UP', '#ffffff']]);
            button(G, 'next', 'TRY AGAIN', c.mid - 84, 233, 168, 19);
        },
        press(G) {
            G.sfx('select');
            G.leaveRetry();
        }
    };

    // From the last kart to the first car: the driver is grown up, and gets a face, a team and a wreck.
    const GROWN = [['teamName', 'TEAM NAME'], ['emblem', 'EMBLEM'], ['look', 'FACE']];
    const years = {
        enter(G, p) {
            G.music('garage');
            G.sfx('land');
            p.t = G.reducedMotion() ? 9 : 0;
            bits = [];
            looks().forEach((_, look) => faceSoon(faceOf({ ...G.session.players[0].team, look }), 'bust'));
        },
        say: () => 'Some years later. Choose your team name, emblem and face.',
        update(G, dt) { G.params.t += dt; },
        draw(G, ctx) {
            const p = G.params, c = column(G), player = G.session.players[0], t = player.team;
            backdrop(G, 'garage0');
            // First only the words over a dark garage, then the lamp comes on.
            const dark = clamp(1 - (p.t - 1.4) / 0.9, 0, 1);
            headBand(G);
            if (dark < 1) {
                titleBar(G, RTG.CLASSES[0].name.toUpperCase(), 'CLASS ' + RTG.rankOf(0) + ' OF ' + RTG.LADDER.length);
                carSide(G, 0, player, c.x + 82, FLOOR.car, {});
                portrait(ctx, faceOf(t), c.r - 78, 60, GOLD, 'bust');
                emblem(ctx, t, c.r - 110, 108);
                text(ctx, fit(t.driverName, 120), c.r - 46, 138, { align: 'center' });
                GROWN.forEach(([id, label], i) => {
                    const y = 182 + i * 15;
                    if (id === 'teamName') {
                        const on = hot(G, id, c.x, y, c.w, 14, label + ' ' + t[id]);
                        plate(ctx, c.x, y, c.w, 14, on ? 'lit' : 'steel');
                        well(ctx, c.x + 86, y + 2, c.w - 89, 10, on ? '#310' : METAL.well);
                        text(ctx, label, c.x + 6, y + 4, { color: on ? '#ffffff' : '#ddddee' });
                        text(ctx, t[id], c.x + 86 + ((c.w - 89) >> 1), y + 4, { align: 'center' });
                    } else formRow(G, id, label, id === 'emblem' ? (t.emblem + 1) + ' OF 8' : (t.look + 1) + ' OF ' + looks().length, c.x, y, c.w, 14, c.x + 86 + ((c.w - 89) >> 1), null);
                });
                button(G, 'next', 'GARAGE', c.mid - 84, 233, 168, 19, { main: true });
            } else hot(G, 'skip', 0, 0, G.W, G.H, 'Go on', true);
            if (dark) shade(G, dark * 0.86);
            stencil(ctx, 'SOME YEARS LATER', c.mid, 20 + Math.round(dark * 78), c.w);
            if (p.edit) nameEditor.draw(G);
        },
        change(G, id, dir) {
            const t = G.session.players[0].team;
            t[id] = cycle(t[id], dir, id === 'emblem' ? 8 : looks().length);
            G.writeSave();
            G.sfx('move');
        },
        rename(G) {
            const t = G.session.players[0].team;
            nameEditor.open(G, 'TEAM NAME', t.teamName, teamKit.TEAM_MAX, value => { t.teamName = cleanName(value, teamKit.TEAM_MAX, t.teamName); G.writeSave(); G.focus = 'teamName'; });
        },
        press(G, id) {
            if (G.params.edit) nameEditor.press(G, id);
            else if (id === 'skip') G.params.t = 9;
            else if (id === 'teamName') years.rename(G);
            else if (id === 'next') { G.sfx('select'); G.leaveYears(); }
            else years.change(G, id, stepOf(G));
        },
        typing: G => Boolean(G.params.edit) || G.focus === 'teamName',
        type(G, ch) {
            if (!G.params.edit) {
                if (G.focus !== 'teamName' || ch === ' ' || ch === 'delete' || !typeable(ch)) return false;
                years.rename(G);
            }
            return nameEditor.type(G, ch);
        },
        key(G, act) {
            if (G.params.edit) return nameEditor.key(G, act);
            if ((act === 'left' || act === 'right') && (G.focus === 'emblem' || G.focus === 'look')) {
                years.change(G, G.focus, act === 'left' ? -1 : 1);
                return true;
            }
            return false;
        }
    };

    // The fastest rival of the class sneers, but it is respect.
    const rivalSays = (G, lines, n, c, y) => quote(G, G.rivals()[0].driverId, lines[n % lines.length], c.x, y, c.w);

    // ------------------------------------------------------------------ finale

    const disk = {
        enter(G, p) { p.t = 0; },
        say: () => 'Please insert disk 2 of 11. Just kidding.',
        update(G, dt) {
            G.params.t += dt;
            if (G.params.t > 4) G.go('garage');
        },
        draw(G) {
            diskJoke(G, G.params.t);
            hot(G, 'skip', 0, 0, G.W, G.H, 'Skip');
        },
        press: G => G.go('garage'),
        key(G) {
            G.go('garage');
            return true;
        }
    };

    const finale = {
        enter(G, p) {
            G.music('finale');
            G.sfx('crowd');
            p.t = 0;
            bits = [];
        },
        say: () => 'You are a Formula legend. Career complete.',
        update(G, dt) {
            const p = G.params;
            p.t += dt;
            moveBits(dt);
            if (!G.reducedMotion() && Math.floor(p.t * 1.4) !== Math.floor((p.t - dt) * 1.4)) {
                const fills = [['#ff5544', '#ffcc88'], ['#55aaff', '#ffffff'], ['#66dd55', '#ffff99'], ['#ffcc33', '#ff8833']][Math.floor(p.t * 1.4) % 4];
                burst(30 + Math.random() * (G.W - 60), 24 + Math.random() * 50, 34, fills, 70, 10);
            }
        },
        draw(G, ctx) {
            const p = G.params;
            const c = column(G);
            const career = G.session;
            backdrop(G, 'finale');
            drawBits(ctx);
            headline(ctx, 'FORMULA LEGEND', c.mid, 8, c.w);
            const names = G.playerName(0) + ' AND ' + career.players[0].team.teamName;
            const pole = flag(ctx, career.players[0].team.country, c.mid - ((width(names) + 16) >> 1), 41);
            text(ctx, names, c.mid + (pole >> 1), 42, { align: 'center' });
            career.players.forEach((player, i) => {
                const y = 54 + i * 44;
                panel(ctx, c.x, y, c.w, 41, '#112', color(player.colorId).main);
                for (let k = 0; k < RTG.LADDER.length; k++) {
                    const metal = player.trophies[RTG.LADDER[k]];
                    const x = c.x + 6 + k * 20;
                    if (metal) {
                        const cup = RTG.art.trophy(metal);
                        const s = Math.min(1, 19 / wide(cup), 26 / high(cup));
                        put(ctx, cup, x, y + 32 - Math.round(high(cup) * s), Math.round(wide(cup) * s), Math.round(high(cup) * s));
                    } else {
                        ctx.fillStyle = '#334';
                        ctx.fillRect(x + 6, y + 28, 7, 3);
                    }
                }
                const sx = c.r - 6;
                text(ctx, 'YOUR SHELF', sx, y + 5, { align: 'right', color: bright(player.colorId) });
                text(ctx, player.wins + (player.wins === 1 ? ' WIN' : ' WINS'), sx, y + 16, { align: 'right' });
                text(ctx, money(player.earned), sx, y + 27, { align: 'right', color: GOLD });
            });
            // The scroller passes behind the driver's portrait, over open sky.
            scroller(G, TALK.credits.join('   ') + '   * * *', 108, p.t);
            humanFace(G, 0, c.x + 2, 98);
            emblem(ctx, career.players[0].team, c.x + 40, 102);
            // All ten cars drive past, the first wreck in front. Each is painted when its turn comes, not all in one frame.
            const lane = Math.max(960, G.W + 110);
            for (let i = 0; i < RTG.LADDER.length; i++) {
                const way = p.t * 46 - i * 96;
                if (way < 0) break;
                const owner = career.players[i % career.humans];
                const img = RTG.art.carSide(RTG.LADDER[i], owner.colorId, {}, owner.team.number);
                const s = Math.min(1, 92 / wide(img));
                put(ctx, img, Math.round(way % lane - 100), Math.round(229 - high(img) * s), Math.round(wide(img) * s), Math.round(high(img) * s));
            }
            button(G, 'title', 'BACK TO THE TITLE', c.mid - 84, 232, 168, 19);
        },
        press(G) {
            G.sfx('select');
            G.quitToTitle();
        },
        key: (G, act) => goBack(G, act, 'title')
    };

    // ------------------------------------------------------------------ pause

    const pause = {
        say: () => 'Paused.',
        draw(G, ctx) {
            G.drawRace();
            shade(G, 0.6);
            const mid = G.W >> 1;
            headline(ctx, 'PAUSED', mid, 34, 300);
            // Only a versus race may be restarted for free. In a cup every start counts.
            const versus = G.session.mode === 'versus';
            const items = [
                ['resume', 'CONTINUE'],
                ...(versus ? [['restart', 'RESTART RACE']] : []),
                ['options', 'OPTIONS'],
                ['retire', G.params.sure === 'retire' ? 'SURE? COUNTS AS LAST PLACE' : 'GIVE UP RACE'],
                ['quit', G.params.sure !== 'quit' ? 'QUIT TO TITLE' : isCareer(G) ? 'SURE? COUNTS AS LAST PLACE' : 'SURE? THIS ENDS THE EVENT']
            ];
            items.forEach(([id, label], i) => button(G, id, label, mid - 100, 80 + i * 25, 200, 21, { main: i === 0 }));
            if (!G.touched) text(ctx, 'M: SOUND ON/OFF', mid, 214, { align: 'center', color: DIM });
            text(ctx, fit(songLine(), G.W - 20), mid, 232, { align: 'center', color: GOLD });
        },
        press(G, id) {
            G.sfx('select');
            if (id === 'resume') G.resumeRace();
            else if (id === 'restart') G.restartRace();
            else if (id === 'options') G.go('options', { keepRace: true });
            else if (G.params.sure !== id) G.params.sure = id;
            else if (id === 'retire') G.retire();
            else G.quitRace();
        },
        key(G, act) {
            if (act !== 'back') return false;
            G.resumeRace();
            return true;
        }
    };

    // ------------------------------------------------------------------ drawn on top of the race

    // The renderer owns the race HUD and its messages; this adds only the key help and the waiting notes.
    let aimed = { race: null, words: '' };
    function raceOverlay(G, race, views, overTime, renderer) {
        const ctx = G.ctx;
        if (aimed.race !== race) {
            // Worked out once: the table does not change while they drive.
            const aim = isCareer(G) && race.phase !== 'finished' ? G.goal() : null;
            aimed = { race, words: aim ? goalLine(G, G.outlook(0), G.promise() ? 170 : 200) : '', promise: G.promise(), talk: G.rivalTalk() };
        }
        const two = views.length === 2;
        views.forEach((v, n) => {
            const car = race.cars[v.car];
            const i = car.entry.human - 1;
            const mid = v.x + (v.w >> 1);
            const armed = Boolean(car.front || car.rear);
            if (RTG.isKart(G.classId())) {
                kartWords(G, ctx, race, v, mid, two, car, i);
                return;
            }
            const firstTime = G.racesSeen === 1 || (isCareer(G) && (G.session.raceIndex < 2 || (RTG.raceInCup(G.session.raceIndex) === 0 && (armed && newWeapons(G.classId()).length > 0 || G.classId() === RTG.PARTS_FROM && car.stats.nitro > 0))));
            if ((aimed.promise || aimed.talk) && !two && (race.phase === 'countdown' || race.time < 3)) {
                // Goal and promise, one below the other: low in the picture, above the keys if those are shown and clear of the
                // map in a narrow window. Where the thumbs have their buttons they go below the start lights.
                // Before them, what a rival or a friend calls over.
                const { talk } = aimed;
                const lines = [talk && talk.first.toUpperCase() + ': "' + talk.line + '"', aimed.words, aimed.promise && 'PROMISE: ' + aimed.promise.label].filter(Boolean);
                const wide = Math.max(...lines.map(l => width(l))) + 26;
                const tall = lines.length * 11 + 6;
                const y = G.touched ? v.y + 88 : v.y + v.h - tall - (v.w < 370 ? 50 : firstTime ? 44 : 4);
                panel(ctx, mid - (wide >> 1), y, wide, tall);
                lines.forEach((l, k) => {
                    const mine = Boolean(aimed.promise) && k === lines.length - 1;
                    if (mine) seal(ctx, mid - ((width(l) + 12) >> 1), y + 3 + k * 11);
                    text(ctx, l, mid + (mine ? 6 : 0), y + 4 + k * 11, { align: 'center', color: mine ? INK : talk && k === 0 ? talk.feud ? BAD : GOOD : GOLD });
                });
            }
            if (isCareer(G) && G.session.raceIndex === RTG.BRAKE_FROM * 3 && (race.phase === 'countdown' || race.time < 4)) {
                // The first car with a brake that is worth the name.
                const touch = G.touched, y = v.y + v.h - 38;
                panel(ctx, mid - 88, y, 176, 21);
                text(ctx, 'NEW: BRAKE', mid - 82, y + 7, { color: GOLD });
                if (!touch) keyArrow(ctx, 'down', mid - 14, y + 4);
                text(ctx, 'BEFORE CORNERS', touch ? mid - 10 : mid + 6, y + 7);
                return;
            }
            if (firstTime && (race.phase === 'countdown' || race.time < (isCareer(G) && G.session.raceIndex === 0 ? 7 : 3)) && !(G.touched && !two)) {
                // The start lights sit in the half without the car; the keys go opposite them.
                const carY = car.y - renderer.camera(n).y;
                let y = v.y + (carY < v.h * 0.44 ? 48 : carY > v.h * 0.57 ? 88 : v.h - 82);
                if (isCareer(G) && G.session.raceIndex === 0) {
                    // The rest can wait until the second race. These keys stay on into the first corner,
                    // so they keep off the road: down between the gauges and the map, where there is room.
                    if (v.w >= 370) y = v.y + v.h - 38;
                    panel(ctx, mid - 93, y, 186, aimed.words ? 34 : 21);
                    keyStart(ctx, mid - 87, y + 4);
                    if (aimed.words) text(ctx, aimed.words, mid, y + 22, { align: 'center', color: GOLD });
                    return;
                }
                // Alone there is room between the gauges and the map, away from the car and the road ahead.
                if (!two) y = v.y + v.h - 40;
                panel(ctx, mid - 76, y, 152, 36);
                keyHelp(ctx, two ? DUO_KEYS[i] : SOLO_KEYS, mid - 72, y + 4, armed, car.stats.nitro);
            }
            if (two && car.finished && race.phase !== 'finished' && !(car.out && race.time - car.outTime < 3)) note(ctx, 'WAITING FOR PLAYER ' + (2 - i), mid, v.y + 98);
        });
    }

    // Go-karts: one short sentence before the start, and later a word of praise. Never both, and nothing else.
    function kartWords(G, ctx, race, v, mid, two, car, i) {
        if (two && car.finished && race.phase !== 'finished') { note(ctx, 'WAITING FOR PLAYER ' + (2 - i), mid, v.y + 98); return; }
        if (race.phase === 'countdown' || race.time < 1.5) {
            if (!isCareer(G)) return;
            const line = lessonOf(G), first = G.session.raceIndex === RTG.firstRace(RTG.LADDER[0]), auto = 'GAS IS AUTOMATIC. TAP DRIFT IN TURNS.';
            const w = Math.max(width(line), first ? G.touched ? width(auto) : 174 : 0) + 20, h = first ? 34 : 19, y = v.y + v.h - h - (v.w < 370 ? 50 : 6);
            panel(ctx, mid - (w >> 1), y, w, h);
            text(ctx, line, mid, y + 6, { align: 'center', color: GOLD });
            if (first && G.touched) text(ctx, auto, mid, y + 20, { align: 'center' });
            else if (first) keyStart(ctx, mid - 87, y + 17);
        } else if (isCareer(G) && race.track.lesson === 'lift' && car.lap === 1 && car.position > 1 && !car.finished && race.time - car.lapStart > 3 && race.time - car.lapStart < 7) {
            note(ctx, 'NOW PASS ON THE INSIDE', mid, v.y + v.h - (v.w < 370 ? 65 : 21), GOLD); // the second thing to learn waits for the second lap
        } else if (G.praise > 0 && race.phase !== 'finished' && !car.finished) {
            ctx.globalAlpha = Math.min(1, G.praise * 3);
            text(ctx, 'CLEAN TURN', mid, v.y + 62, { font: 'plate', align: 'center', color: GOOD });
            ctx.globalAlpha = 1;
        }
    }

    function note(ctx, str, mid, y, fill) {
        const w = width(str) + 12;
        panel(ctx, mid - (w >> 1), y, w, 15, '#112');
        text(ctx, str, mid, y + 4, { align: 'center', color: fill || INK });
    }

    function toast(G, str) {
        const w = width(str) + 20;
        panel(G.ctx, (G.W - w) >> 1, 112, w, 20, '#112', RUST);
        text(G.ctx, str, G.W >> 1, 119, { align: 'center' });
    }

    // Between two screens a steel shutter rattles up. `left` runs from 1 (closed) to 0.
    function shutter(G, left) {
        const { ctx } = G;
        const y = (left * left - 1) * (G.H + 8) - 8 * (1 - left);
        lay(ctx, 'shutter' + G.W, 0, y, G.W, G.H + 14, (box, c) => {
            for (let row = 0; row < G.H; row += 12) {
                const slat = c.createLinearGradient(0, row, 0, row + 12);
                [[0, '#4a4852'], [0.12, '#2c2a33'], [0.6, '#1a1920'], [0.9, '#0a090d'], [1, '#000004']].forEach(([at, fill]) => slat.addColorStop(at, fill));
                c.fillStyle = slat;
                c.fillRect(0, row, G.W, 12);
            }
            grit(c, 'steel', G.W, G.H, 6);
            c.globalAlpha = 0.6;
            grit(c, 'rust', G.W, G.H, 3, 3);
            c.globalAlpha = 1;
            grit(c, 'soot', G.W, G.H, 5, 2);
            box('#16140f', 0, G.H, G.W, 8);
            c.fillStyle = '#c08a14';
            for (let x = -8; x < G.W; x += 16) {
                c.beginPath();
                c.moveTo(x, G.H + 1);
                c.lineTo(x + 8, G.H + 1);
                c.lineTo(x + 14, G.H + 7);
                c.lineTo(x + 6, G.H + 7);
                c.fill();
            }
            c.save();
            c.translate(0, G.H);
            grit(c, 'soot', G.W, 8, 7);
            c.restore();
            const fall = c.createLinearGradient(0, G.H + 8, 0, G.H + 14);
            fall.addColorStop(0, 'rgba(0,0,6,0.6)');
            fall.addColorStop(1, 'rgba(0,0,6,0)');
            c.clearRect(0, G.H + 8, G.W, 6);
            c.fillStyle = fall;
            c.fillRect(0, G.H + 8, G.W, 6);
        });
    }

    // The flag of a country, or nothing. Returns the room it takes.
    function flag(ctx, country, x, y) {
        const cloth = RTG.art.flag && RTG.art.flag(country);
        if (!cloth) return 0;
        put(ctx, cloth, x, y);
        return Math.ceil(wide(cloth)) + 3;
    }

    RTG.screens = { shutter, steam, changed, loading, title, slot, team, event, setup, controls, options, garage, results, press, podium, promo, retry, demote, disk, finale, pause, raceOverlay, toast, paintFace, years, kart: { garage: paddock, promo: kartUp, retry: kartAgain } };
    // What the screens in files of their own (podium.js, vax.js) are built from.
    RTG.screens.kit = { clamp, GOLD, METALS, NTH, FLOOR, text, width, fit, wrap, flag, headline, button, titleBar, glass, panel, strip, plate, backdrop, column, shade, portrait, carSide, put, wide, high, kept, lay, puff, burst, confetti, moveBits, drawBits, isCareer,
        clearBits: () => { bits = []; } };
    // The race HUD writes in the same letters: picture(str, { font, scale, color, gradient, shadow }) is a canvas with `edge` layout pixels around the text.
    RTG.screens.letters = { picture: lettering, width, heights: { small: TYPE.small.height, plate: TYPE.plate.height, big: TYPE.big.height }, edge: EDGE };
})(typeof window !== 'undefined' ? window : globalThis);
