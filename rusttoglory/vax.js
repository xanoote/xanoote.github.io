/*
 * RUST TO GLORY - Wax Van Tappen (driver id 'vax'), the friend who turns up along the way.
 *
 * Once in a career he stands in the garage door, after the first folkrace race (a full picture). Before and after that he only
 * looks in: one hello at the karts, then at most twice in a championship, never at two races running, never with the same words
 * twice. What he has said is kept in the career (session.vax); a career from before that meets him at its next garage.
 * Everything he says about the game must be true (see the sources in the comments), and he never speaks of anybody's private life.
 * Names come from RTG.DRIVERS, never from here.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG;
    const K = RTG.screens.kit;
    const { clamp, GOLD } = K;
    const ID = 'vax';
    const him = () => RTG.DRIVERS.find(d => d.id === ID);

    // ------------------------------------------------------------------ what he says

    // [id, when it is true, words, picture]. The first one that fits and was not said yet is taken, so the most exact ones stand first.
    // c = facts(G) below. {n} = a number from the third entry's function.
    const crossed = 'pf_v1', thumb = 'pf_v2', clap = 'pf_v3';
    const LINES = {
        // A new class, right after the podium
        up: [
            ['up-mate', c => c.rival, 'NOW WE RACE EACH OTHER. I WILL HELP YOU. I WILL NOT LET YOU PASS.', crossed],
            ['up-champion', c => c.cupPlace === 1, 'CHAMPION. SIMPLY DECENT.', clap],
            ['up-derby', c => c.classId === 1, 'YOU MOVED UP. HERE THEY HIT BACK. LEAVE ROOM, AND KEEP DRIVING.', thumb],
            ['up-british', c => c.classId === 5, 'LONG STRAIGHTS NOW. BRAKE EARLY, GO EARLY. AND THEY WILL LEAN ON YOUR DOOR.', thumb],
            ['up-rally', c => c.classId === 6, 'BACK TO THE MUD. SLIDE BEFORE THE BEND, NOT IN IT. LIFT WHEN THE ROAD ENDS IN SKY.', thumb],
            ['up-formula', c => c.classId === 7, 'NO ROOF AND NO WEAPONS. NOW ONLY DRIVING COUNTS. BRAKE EARLIER THAN YOU THINK.', thumb],
            ['up-clean', c => c.classId > 2 && !c.rough, 'NO HOLES AND NO MUD HERE. NOW EVERY SMALL MISTAKE COUNTS.', crossed],
            ['up-third', c => c.cupPlace === 3, 'THIRD PLACE MOVES UP, TOO. YOU FOUGHT FOR IT.', clap],
            ['up-far', c => c.classId > 4, 'I REMEMBER YOU IN THE MUD. LOOK WHERE YOU ARE NOW.', clap],
            ['up-road', () => true, 'YOU MOVED UP. NOBODY GAVE IT TO YOU. I LIKE THAT.', thumb],
            ['up-learn', () => true, 'NEW CLASS, NEW CAR. LEARN THE CORNERS FIRST. THE SPEED COMES.', crossed],
            ['up-two', c => c.cupPlace === 2, 'SECOND IS VERY GOOD. YOU KNOW WHAT IS BETTER.', thumb]
        ],
        // After a race to forget
        bad: [
            ['bad-rescue', c => c.rescues > 1 && c.rescues, 'THEY PUT YOU BACK ON THE ROAD {n} TIMES. SLOW IN, THEN FULL POWER.', thumb], // a reset stands you still
            ['bad-cut', c => c.cutPenalty > 0 && Math.round(c.cutPenalty), 'THE SHORT CUTS COST YOU {n} SECONDS. THE ROAD IS FASTER.', crossed], // physics.js: cuts
            ['bad-alone', c => c.crashes > 2 && !c.carCrashes && c.crashes, '{n} HITS, AND NO CAR NEAR YOU. LOOK AT THE NEXT CORNER, NOT AT THIS ONE.', thumb],
            ['bad-cars', c => c.classId > 1 && c.carCrashes > 1 && c.carCrashes, 'YOU TOUCHED OTHER CARS {n} TIMES. BRAKE A LITTLE BEFORE THEY DO.', crossed],
            ['bad-damage', c => c.damage > 0.4, 'A CAR AS BENT AS THIS ONE IS SLOWER. REPAIR IT FIRST.', crossed], // H.damageSlow: from 0.4 on
            ['bad-lapone', c => c.lostFirst > 2 && c.lostFirst, 'LAP ONE COST YOU {n} PLACES. GIVE THE OTHERS MORE ROOM IN THE FIRST CORNER.', crossed],
            ['bad-gaveup', c => c.retired, 'SOME DAYS ARE LIKE THAT. JUST FINISH THE NEXT ONE.', thumb],
            ['bad-time', () => true, 'A BAD RACE IS ALSO DATA. NOW YOU KNOW WHERE THE TIME IS.', thumb],
            ['bad-next', () => true, 'THE NEXT RACE KNOWS NOTHING ABOUT THIS ONE. HEAD UP.', thumb],
            ['bad-fast', () => true, 'I STILL THINK YOU ARE FAST. SHOW THEM.', thumb],
            ['bad-month', () => true, 'IN A MONTH NOBODY REMEMBERS THIS RACE. BUT YOU LEARNED FROM IT.', crossed]
        ],
        // Before the race that decides, or a hard track: one true tip
        hard: [
            ['hard-train', c => c.track.train, 'A FREIGHT TRAIN CROSSES THIS TRACK. WHEN THE LAMPS BLINK, WAIT. THE TRAIN WILL NOT.', crossed],
            ['hard-win', c => c.above && c.last && c.sure === 1, 'WIN THIS RACE, AND YOU MOVE UP. YOU CAN DO THAT.', thumb],
            ['hard-place', c => c.above && c.last && c.sure > 1 && c.sure < RTG.fieldSize(c.classId) && K.NTH[c.sure], 'FINISH {n} OR BETTER, AND YOU MOVE UP. YOU CAN DO THAT.', thumb], // game.js: outlook
            ['hard-safe', c => c.above && c.last && c.sure === RTG.fieldSize(c.classId), 'YOU MOVE UP TODAY, WHATEVER HAPPENS. SO DRIVE FOR FUN.', thumb],
            ['hard-tyres', c => c.tyres, 'YOU HAVE MONEY AND OLD TYRES. NEW TYRES HELP IN EVERY CORNER.', crossed],
            ['hard-joker', c => c.track.joker, 'STUCK BEHIND SOMEBODY? THAT IS THE TIME FOR THE JOKER LAP.', crossed],
            ['hard-night', c => c.track.night, 'IT IS DARK OUT THERE. THE MAP SHOWS THE CORNER BEFORE YOUR LIGHTS DO.', crossed],
            ['hard-tow', c => c.longRoad, 'STAY CLOSE BEHIND ON THE STRAIGHT. THERE YOU HAVE LESS WIND. THEN PULL OUT.', crossed], // draftGain
            ['hard-jump', c => c.has('jump'), 'THERE IS A JUMP. PUT THE CAR STRAIGHT BEFORE YOU FLY.', crossed],
            ['hard-nitro', c => c.nitro, 'NITRO BELONGS AT THE START OF A STRAIGHT. YOU GET IT BACK EVERY RACE.', crossed],
            ['hard-puddle', c => c.has('puddle'), 'DRIVE AROUND THE PUDDLES. WATER TAKES YOUR GRIP.', crossed],
            ['hard-start', () => true, 'HOLD THE GAS BEFORE THE LIGHTS GO OUT. IT COSTS NOTHING.', thumb], // there is no false start
            ['hard-boost', c => c.has('boost'), 'THE BOOST PLATES ARE FREE. HIT THEM STRAIGHT.', thumb],
            ['hard-leader', c => c.last && c.place === 1, 'YOU LEAD THE TABLE. DRIVE LIKE YESTERDAY. NOTHING MORE.', crossed]
        ],
        // The same championship again
        again: [
            ['again-tracks', () => true, 'SAME TRACKS, SAME CORNERS. BUT NOW YOU KNOW THEM.', thumb],
            ['again-back', () => true, 'YOU CAME BACK. THAT IS HALF OF RACING.', clap],
            ['again-top', c => c.above, 'YOU DO NOT HAVE TO WIN HERE. THE TOP THREE MOVE UP.', crossed]
        ],
        good: [
            ['good-first', c => c.firstWin, 'YOUR FIRST WIN IN THIS CLASS. SIMPLY DECENT.', clap],
            ['good-clean', c => c.position <= 3 && c.crashes === 0 && c.rescues === 0, 'NO CRASH, NO MISTAKE. I HAVE NOTHING TO SAY. THAT IS GOOD.', thumb],
            ['good-gain', c => c.gained > 3 && c.gained, '{n} PLACES UP SINCE THE START. I SAW EVERY ONE OF THEM.', clap]
        ]
    };
    const HELLO = ['kart-hello', 'HELLO. I STARTED IN KARTS, TOO. LEARN THE CORNERS. THE SPEED COMES LATER.', thumb];
    const FIRST = ['first', 'I SAW YOUR FOLKRACE. TOO MUCH MUD. GOOD HANDS.', 'WE KNOW EACH OTHER FROM THE KARTS. NOW IT IS FOLKRACE. TOO MUCH MUD. GOOD HANDS.'];

    // The top class, where they race each other: the garage next door, the night before Vegas, and the first hand after the final. Once in a career each.
    const SCENES = {
        box: { id: 'scene-box', words: 'BOLL AND I SHARE A GARAGE. NOT A PACE.', scene: 'vax3' },
        night: { id: 'scene-night', words: 'TOMORROW I AM NOT YOUR FRIEND. AFTER THE RACE, YES.', scene: 'vax2' },
        glory: { id: 'scene-glory', words: 'GOOD. NOW DO IT AGAIN.', scene: 'vax4' }
    };

    // ------------------------------------------------------------------ when he comes

    const known = () => ['kart-hello', 'first'].concat(Object.values(SCENES).map(s => s.id), ...Object.values(LINES).map(list => list.map(l => l[0])));
    // last = the race count (session.starts) at which he was here; cup and n = how often in the running championship.
    const fresh = () => ({ met: false, last: -9, cup: '', n: 0, said: [] });
    function clean(raw) {
        const out = fresh();
        if (!raw || typeof raw !== 'object') return out;
        const ids = known();
        if (Number.isInteger(raw.last) && raw.last >= -9 && raw.last <= 1e6) out.last = raw.last;
        if (typeof raw.cup === 'string' && raw.cup.length < 12) out.cup = raw.cup;
        if (Number.isInteger(raw.n) && raw.n >= 0 && raw.n < 99) out.n = raw.n;
        if (Array.isArray(raw.said)) out.said = ids.filter(id => raw.said.includes(id));
        out.met = raw.met === true || out.said.includes(FIRST[0]);
        return out;
    }
    const cupOf = session => RTG.classOf(session.raceIndex) + ':' + session.attempt;

    function facts(G) {
        const { session, lastRace } = G, player = session.players[0], classId = G.classId(), race = RTG.raceInCup(session.raceIndex), track = G.track();
        // The race just driven, if it is still known. After a restart of the page only the place is.
        const fromHere = lastRace && lastRace.table && lastRace.rows ? lastRace : null, me = fromHere && fromHere.rows.find(r => r.entry.human), news = fromHere && fromHere.press ? fromHere.press.context : {};
        const position = me ? me.position : race ? player.places[session.raceIndex - 1] || 0 : 0, look = G.outlook(0), hazards = (track.hazards || []).map(h => h.type);
        const cost = RTG.upgradeCost(classId, 'tyres', 1), laps = news.lapPositions || [];
        return {
            above: RTG.classAbove(classId) !== null, // nobody moves up from the last class
            classId, race, track, position, retired: Boolean(me && me.retired),
            last: race === RTG.raceCount(classId) - 1, sure: look.racesLeft === 1 ? look.sure : 0, place: look.place,
            up: Boolean(fromHere && fromHere.outcome === 'promoted' && fromHere.classId !== classId && race === 0),
            cupPlace: fromHere && fromHere.lastOfCup ? fromHere.table.findIndex(r => r.human) + 1 : 0,
            rival: G.rivals().some(r => r.driverId === ID),
            crashes: news.crashes === undefined ? -1 : news.crashes, carCrashes: news.carCrashes || 0, rescues: news.rescues === undefined ? -1 : news.rescues, cutPenalty: news.cutPenalty || 0,
            gained: news.startPosition ? news.startPosition - position : 0, lostFirst: laps.length ? laps[0] - news.startPosition : 0,
            firstWin: position === 1 && race > 0 && session.attempt === 1 && !player.places.slice(RTG.firstRace(classId), session.raceIndex - 1).includes(1),
            damage: player.damage, tyres: G.partsOpen() && !player.upgrades.tyres && player.money >= cost, nitro: player.upgrades.nitro > 0,
            rough: hazards.length > 0, longRoad: !hazards.length, has: type => hazards.includes(type)
        };
    }

    function pick(kind, c, said) {
        for (const [id, when, words, pic] of LINES[kind]) {
            if (said.includes(id)) continue;
            const n = when(c);
            if (n) return { id, words: words.replace('{n}', n), pic };
        }
        return null;
    }

    /** Is he standing there when the garage opens? What he says, or null. Changes nothing. */
    function due(G) {
        const { session } = G;
        if (!session || session.mode !== 'career' || G.testing || !['garage', 'finale'].includes(session.stage) || !him()) return null;
        if (session.stage === 'finale') return (session.vax || (session.vax = fresh())).said.includes(SCENES.glory.id) ? null : SCENES.glory;
        const vax = session.vax || (session.vax = fresh()), classId = G.classId(), race = RTG.raceInCup(session.raceIndex);
        if (RTG.isKart(classId)) return race > 0 && !vax.met && !vax.said.length ? { id: HELLO[0], words: HELLO[1], pic: HELLO[2] } : null;
        const firstCars = RTG.classBelow(classId) === null || RTG.isKart(RTG.classBelow(classId));
        if (!vax.met) return firstCars && !race && session.attempt < 2 ? null : { id: FIRST[0], words: FIRST[vax.said.includes(HELLO[0]) ? 2 : 1], scene: 'vax1' };
        const big = classId === RTG.TEAMS.classId && (race === 1 ? SCENES.box : race === 2 ? SCENES.night : null);
        if (big && !vax.said.includes(big.id)) return big;
        if (session.starts - vax.last < 2 || vax.cup === cupOf(session) && vax.n > 1) return null;
        const c = facts(G), { said } = vax;
        return c.up && pick('up', c, said) || c.position >= 6 && race > 0 && pick('bad', c, said) || !race && session.attempt > 1 && pick('again', c, said)
            || (c.last || c.track.train) && pick('hard', c, said) || race > 0 && pick('good', c, said) || null;
    }

    // Called by game.js whenever the garage is about to open: the name of the screen that opens instead.
    let news = null;
    function door(G) {
        news = due(G);
        return news ? 'vax' : null;
    }

    function said(G) {
        const { session } = G, vax = session.vax, cup = cupOf(session);
        vax.n = vax.cup === cup ? vax.n + 1 : 1;
        vax.cup = cup;
        vax.last = session.starts;
        if (news.scene) vax.met = true;
        if (!vax.said.includes(news.id)) vax.said.push(news.id);
        G.writeSave();
    }

    // ------------------------------------------------------------------ the screen

    // The first time: he stands in the open door, and the camera comes slowly closer. Later: he is simply there, beside the work.
    const screen = {
        enter(G, p) {
            p.t = G.reducedMotion() ? 9 : 0;
            p.news = news;
            G.music('garage');
            G.sfx(news.scene ? 'land' : 'select', { vol: 0.6 });
        },
        say: G => him().name + ': ' + G.params.news.words,
        update(G, dt) {
            G.params.t += dt;
            if (G.params.t > 1) G.warmUp();
        },
        draw(G, ctx) {
            if (G.params.news.scene) scene(G, ctx, G.params);
            else visit(G, ctx, G.params);
        },
        press(G) {
            if (G.params.t < 0.6) return;
            G.sfx('select');
            said(G);
            G.go(G.session.stage === 'finale' ? 'finale' : 'garage', G.session.stage === 'finale' ? {} : undefined);
        }
    };

    // His name with the flag, and the words, as if they were written down one after the other.
    function words(G, ctx, p, x, y, w, rows, from) {
        const d = him(), lines = K.wrap(p.news.words, w - 18, rows), shown = Math.max(0, Math.floor((p.t - from) * 46));
        const h = 21 + lines.length * 10;
        K.glass(ctx, x, y, w, h);
        const pole = K.flag(ctx, d.country, x + 9, y + 6);
        K.text(ctx, d.name.toUpperCase(), x + 9 + pole, y + 7, { color: GOLD });
        let left = shown;
        lines.forEach((line, i) => {
            if (left > 0) K.text(ctx, line.slice(0, left), x + 9, y + 18 + i * 10, { color: '#ffffff' });
            left -= line.length;
        });
        return h;
    }

    function scene(G, ctx, p) {
        const calm = G.reducedMotion(), name = p.news.scene, near = calm ? 1.03 : 1 + 0.05 * (1 - Math.exp(-p.t / 5));
        ctx.save();
        ctx.translate(G.W * 0.62, 92);
        ctx.scale(near, near);
        ctx.translate(-G.W * 0.62, -92);
        K.backdrop(G, name);
        const pic = RTG.art.picture(name);
        if (pic && !calm && name === 'vax1') {
            const k = Math.max(256 / pic.height, G.W / pic.width), ox = (G.W - pic.width * k) / 2, oy = (256 - pic.height * k) / 2;
            // Rain outside, on both sides of him; the bulb is not quite steady.
            ctx.save();
            ctx.beginPath();
            for (const [x0, x1] of [[0.422, 0.555], [0.73, 0.93]]) ctx.rect(ox + x0 * pic.width * k, oy + 0.1 * pic.height * k, (x1 - x0) * pic.width * k, 0.5 * pic.height * k);
            ctx.clip();
            ctx.strokeStyle = 'rgba(190,214,232,0.3)';
            ctx.lineWidth = 0.45;
            ctx.beginPath();
            for (let i = 0; i < 90; i++) {
                const x = ox + (0.41 + (i * 0.6180339 % 1) * 0.54) * pic.width * k, y = oy + ((p.t * (1.5 + i % 5 * 0.16) + i * 0.377) % 1 * 0.6 + 0.05) * pic.height * k;
                ctx.moveTo(x, y); ctx.lineTo(x - 1.2, y + 7 + i % 4);
            }
            ctx.stroke();
            ctx.restore();
            const x = ox + 0.155 * pic.width * k, y = oy + 0.17 * pic.height * k, g = ctx.createRadialGradient(x, y, 0, x, y, 70), a = 0.1 + Math.sin(p.t * 2.1) * 0.02 + (Math.sin(p.t * 31) > 0.96 ? -0.07 : 0);
            g.addColorStop(0, 'rgba(255,190,110,' + a + ')');
            g.addColorStop(1, 'rgba(255,170,90,0)');
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = g;
            ctx.fillRect(x - 70, y - 70, 140, 140);
        }
        ctx.restore();
        ctx.globalCompositeOperation = 'source-over';
        const dark = clamp(1 - p.t / 0.9, 0, 1);
        if (dark) { ctx.fillStyle = 'rgba(2,2,6,' + dark + ')'; ctx.fillRect(0, 0, G.W, 256); }
        const w = Math.min(G.W - 24, 330);
        if (p.t > 0.8) words(G, ctx, p, (G.W - w) >> 1, 188, w, 2, 1);
        K.button(G, 'next', p.t > 3.4 ? 'THANK YOU' : 'GO ON', (G.W >> 1) - 84, 234, 168, 19);
    }

    function visit(G, ctx, p) {
        const c = K.column(G), classId = G.classId(), kart = RTG.isKart(classId);
        K.backdrop(G, kart ? 'kartbay' : 'garage' + classId, kart ? 0.12 : 0.3);
        const shape = (RTG.PODIUM_SHAPE || {})[p.news.pic] ? p.news.pic : 'pf_a3';
        const body = RTG.podium.figure({ key: 'him', driverId: ID, colorId: 0 }, { pic: shape, own: true }, 246, kart ? 0.12 : 0.24);
        const come = Math.pow(clamp(1 - p.t * 2.4, 0, 1), 2), x = c.r - 72 + come * 60, still = G.reducedMotion() ? 0 : 1;
        if (body) {
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.globalAlpha = clamp(p.t * 4, 0, 1);
            // Down to the belt or so: the rest is below the edge of the picture.
            ctx.translate(x, 290);
            ctx.scale(1, 1 + Math.sin(p.t * 1.8) * 0.003 * still);
            ctx.drawImage(body.img, -body.foot[0], -body.foot[1], body.w, body.h);
            ctx.restore();
        }
        const left = c.x, w = c.w - 142; // he stands on the right and looks at his words
        if (p.t > 0.25) words(G, ctx, p, left, 118, w, 5, 0.4);
        K.button(G, 'next', 'THANK YOU', left, 234, w, 19);
    }

    RTG.vax = { clean, due, door, lines: LINES, first: FIRST, hello: HELLO };
    RTG.screens.vax = screen;
})(typeof window !== 'undefined' ? window : globalThis);
