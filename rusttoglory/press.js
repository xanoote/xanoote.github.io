/*
 * RUST TO GLORY - press and sponsors: magazines, interviews, fans and sponsor contracts. No DOM, works in Node.
 *
 * How the parts are meant to be called in a career:
 *   new championship   once per slot: offers = RTG.sponsorOffers(media, classId, seed); the player picks one;
 *                      media = RTG.signSponsors(media, everything picked so far). The next call then offers
 *                      sponsors for the next slot. From class 3 the first slot is the main sponsor.
 *   after each race    RTG.fansAfterRace, RTG.settlePromise, RTG.settleSponsors (pay and loyalty), RTG.pressQuestion, RTG.answerPress.
 *                      An answerIndex of -1 skips the interview: no change, but the question is not asked again.
 *   instead of the press, at most every third race: RTG.encounter(ctx, media, money, seed) gives null or somebody
 *                      else's question, which RTG.answerPress takes too. Its moneyChange is for the caller to pay.
 * Every function returns a new media object and leaves the one it was given alone.
 */
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    // ------------------------------------------------------------------ TUNING
    const TUNING = {
        // Fans come from two sources that fill up separately, so results or charm alone never reach the top.
        // Answers weigh most. Bad ones first cost charm, and then the fans that the results brought.
        startFans: 5,
        racingMax: 40,
        charmMax: 60,
        // Gains shrink by this share as a source fills up. Losses never do.
        racingSlowdown: 0.8,
        charmSlowdown: 0.75,
        raceFans: [4, 3, 2, 1, 1, 0, -1, -2], // by finishing position
        // The crowd loves a fighter: for each of a comeback, a beaten favourite and a wreck on the podium, up to the limit.
        underdogFans: 1,
        underdogMost: 2,
        outcomeFans: { promoted: 3, stay: 0, demoted: -3 },
        // How an answer's tone goes down: the magazine's favourite, its second favourite, neutral, disliked.
        tone: { first: 5, second: 3, neutral: 0, dislike: -4 },
        // A new player cannot know yet who likes what: the most that one answer costs in the first championship ever,
        // and in the car types up to gentleClass. Promises are not covered.
        firstCupLoss: 0,
        gentleLoss: 2,
        gentleClass: 1,

        // A promise about the next race, given in an interview. Paid out exactly, so that the button tells the truth.
        promiseWin: 6,
        promiseLose: 3,

        // A question does not come back for this many interviews.
        restQuestions: 14,

        // Somebody other than a journalist: earliest after so many races, and then with this chance per race.
        meetingGap: 3,
        meetingChance: 0.5,

        // Sponsor income per race as a share of the prize for 5th place, all slots together, goals met:
        // valueBase for an unknown driver, plus valueFame for a star with star sponsors.
        valueBase: 0.06,
        valueFame: 0.62,
        slotShare: { 1: [1], 2: [0.6, 0.4], 3: [0.44, 0.28, 0.28] },
        // Share of the value paid as base and as bonus. The brave deal is worth more, if it works out.
        deal: { safe: { base: 0.75, bonus: 0.25 }, brave: { base: 0.40, bonus: 0.75 } },
        loyaltyPay: 0.04,      // extra pay per loyalty level
        loyaltyFans: 10,       // fans a loyal sponsor overlooks, per level
        goalsPerLoyalty: 2,    // goals met without a miss between them for one level up
        missesPerLoyalty: 2,   // misses in a row for one level down
        upsetPay: 0.5          // share of the base pay left after a race with something the sponsor dislikes
    };
    RTG.PRESS_TUNING = TUNING;

    // Damage that counts as a crash, and as a clean race. Contact in the slow classes leaves few marks.
    function crashLimit(classId) { return classId < 3 ? 0.15 : 0.35; }
    function cleanLimit(classId) { return classId < 3 ? 0.10 : 0.20; }

    // Attitudes: humble = honest, bold = confident, funny = joking, spicy = provoking.
    const TRAITS = ['humble', 'bold', 'funny', 'spicy'];
    // Older saved games knew two more.
    const OLD_TRAITS = { technical: 'humble', warm: 'humble' };

    // ------------------------------------------------------------------ MAGAZINES
    // likes: favourite tone first. dislikes: what makes the readers write angry letters.
    // style.kind is the cover layout in art.js, colors are its main and second colour.
    function look(skin, hair, hairStyle, head, face, eyes, mood, suit, accent) {
        return { skin: skin, hair: hair, hairStyle: hairStyle, head: head, face: face, eyes: eyes, mood: mood, suit: suit, accent: accent };
    }

    RTG.MAGAZINES = [
        {
            id: 'riot', name: 'Rust & Riot', tagline: 'Copied after dark', minClass: 0, maxClass: 1,
            likes: ['humble', 'spicy'], dislikes: ['bold'],
            journalist: { name: 'Tova Häftstift', look: look('#ffccaa', '#cc2266', 'mohawk', 'none', 'scar', 'normal', 'smirk', '#222222', '#dd2222') },
            style: { kind: 'newsletter', colors: ['#dd2222', '#ffcc22'] },
            reactions: {
                good: ['The readers love it. "One of us," they write.', 'Tova smiles. The readers like you even more now.', 'The readers like it. Somebody paints it on a jacket.'],
                fine: ['The readers are not excited, but not angry either.', 'Tova prints it. Nobody says much about it.'],
                poor: ['The readers do not like it. They wanted an honest answer, not big talk.', 'Tova stops writing. These readers prefer drivers who do not show off.']
            }
        },
        {
            id: 'sheet', name: 'Night Sheet', tagline: 'Odds and rumours', minClass: 0, maxClass: 2,
            likes: ['funny', 'spicy'], dislikes: ['humble'],
            journalist: { name: 'Ronny Rykte', look: look('#eebb99', '#443322', 'short', 'cap', 'stubble', 'shades', 'smirk', '#554433', '#ffcc11') },
            style: { kind: 'paper', colors: ['#cc3311', '#ffcc22'] },
            reactions: {
                good: ['Ronny laughs, and so do the readers. They love it.', 'The readers love it. It goes on the front page.', 'The readers like it. They tell it to their friends.'],
                fine: ['The readers shrug. Not good, not bad.', 'Ronny prints it on page five. Nobody is angry.'],
                poor: ['The readers do not like it. They wanted a joke.', 'Ronny yawns. These readers prefer something funny or cheeky.']
            }
        },
        {
            id: 'weld', name: 'Weld & Burn', tagline: 'Grease, not gloss', minClass: 1, maxClass: 3,
            likes: ['humble', 'funny'], dislikes: ['bold'],
            journalist: { name: 'Vera Vinkelslip', look: look('#ee9977', '#aa3311', 'bun', 'headband', 'none', 'goggles', 'calm', '#445566', '#ff7711') },
            style: { kind: 'club', colors: ['#ff6611', '#66ddff'] },
            reactions: {
                good: ['Vera nods. The mechanics like your answer.', 'The readers love it. It hangs in every workshop.', 'The mechanics like it. They want you to win.'],
                fine: ['The mechanics read it and go back to work.', 'Vera writes it down. Nobody is excited, nobody is angry.'],
                poor: ['The mechanics do not like it. They wanted an honest answer.', 'Vera is not pleased. These readers do not like big talk.']
            }
        },
        {
            id: 'redline', name: 'Red Line Club', tagline: 'Members bite back', minClass: 2, maxClass: 4,
            likes: ['humble', 'bold'], dislikes: ['spicy'],
            journalist: { name: 'Siv Skrapa', look: look('#ffddbb', '#222222', 'short', 'none', 'none', 'glasses', 'frown', '#881111', '#dddddd') },
            style: { kind: 'club', colors: ['#cc1122', '#dddd44'] },
            reactions: {
                good: ['Siv is pleased. The members like your answer.', 'The members like it. "A serious driver," they say.', 'The club approves. You have more friends here now.'],
                fine: ['The members read it and say nothing. That is not bad.', 'Siv writes it down. No praise, no anger.'],
                poor: ['The members do not like it. They wanted a polite answer.', 'Siv is not pleased. This club does not like angry words.']
            }
        },
        {
            id: 'sideways', name: 'SIDEWAYS!', tagline: 'Loud since lap one', minClass: 3, maxClass: 6,
            likes: ['bold', 'funny'], dislikes: ['humble'],
            journalist: { name: 'Jinx Halvorsen', look: look('#cc8855', '#22ddcc', 'mohawk', 'none', 'none', 'patch', 'wild', '#222233', '#ee2288') },
            style: { kind: 'tabloid', colors: ['#ee1188', '#ffee22'] },
            reactions: {
                good: ['"YES!" shouts Jinx. The readers love it!', 'The readers love it! Jinx prints it in huge letters!', 'The readers like it! They shout your words all evening!'],
                fine: ['Okay! The readers are not angry, but not excited!', 'Jinx prints it in small letters! Nobody minds!'],
                poor: ['The readers do not like it! They wanted more courage!', 'Jinx is disappointed! These readers love big words and jokes!']
            }
        },
        {
            id: 'whisper', name: 'Pit Whisper', tagline: 'Dirt, fresh daily', minClass: 4, maxClass: 8,
            likes: ['spicy', 'funny'], dislikes: ['humble'],
            journalist: { name: 'Perry Parabol', look: look('#eebb99', '#222222', 'short', 'none', 'moustache', 'shades', 'smirk', '#aa2244', '#ffdd44') },
            style: { kind: 'tabloid', colors: ['#dd1133', '#ffffff'] },
            reactions: {
                good: ['Perry smiles. The readers love it.', 'The readers love it. Everybody talks about you now.', 'The readers like it. The magazine sells out.'],
                fine: ['The readers read it and forget it. No harm done.', 'Perry hoped for more, but nobody is angry.'],
                poor: ['The readers do not like it. It was too nice for them.', 'Perry is disappointed. These readers want sharp words or a joke.']
            }
        },
        {
            id: 'brass', name: 'Brass & Boost', tagline: 'Pressure is truth', minClass: 5, maxClass: 7,
            likes: ['bold', 'humble'], dislikes: ['funny'],
            journalist: { name: 'Dr Hedda Ånga', look: look('#ffddcc', '#bbbbcc', 'bun', 'none', 'scar', 'goggles', 'frown', '#553322', '#ddaa44') },
            style: { kind: 'tech', colors: ['#cc8833', '#55bbcc'] },
            reactions: {
                good: ['Dr Ånga nods. The readers like your answer.', 'The engineers like it. They believe in you now.', 'The readers like it. "Clear and strong," they write.'],
                fine: ['The engineers are not impressed, but not angry.', 'Dr Ånga writes it down. The readers stay calm.'],
                poor: ['The readers do not like it. They wanted a serious answer.', 'Dr Ånga does not laugh. These readers do not like jokes.']
            }
        },
        {
            id: 'frost', name: 'Black Frost', tagline: 'Few words. Cold.', minClass: 7, maxClass: 8,
            likes: ['humble', 'funny'], dislikes: ['bold'],
            journalist: { name: 'Eskil Istapp', look: look('#ffddcc', '#eeeeff', 'long', 'beanie', 'beard', 'normal', 'frown', '#222233', '#77aacc') },
            style: { kind: 'glossy', colors: ['#2277aa', '#ddeeff'] },
            reactions: {
                good: ['Eskil almost smiles. The readers like you more now.', 'The readers like it. Up here, they do not say that often.', 'The readers like your answer. Eskil even says so.'],
                fine: ['Eskil says "Hm". The readers are not angry.', 'The readers say nothing. Up here, that is normal.'],
                poor: ['The readers do not like it. They wanted a modest answer.', 'Eskil is not pleased. These readers do not like big talk.']
            }
        },
        {
            id: 'crown', name: 'Chrome Crown', tagline: 'Legends, polished', minClass: 7, maxClass: 9,
            likes: ['bold', 'humble'], dislikes: ['spicy'],
            journalist: { name: 'Celestine Lux', look: look('#aa6633', '#eeeeee', 'spiky', 'none', 'none', 'normal', 'smirk', '#331144', '#ffcc44') },
            style: { kind: 'world', colors: ['#ddaa33', '#aa1144'] },
            reactions: {
                good: ['Celestine is delighted. The readers love it.', 'The readers love it. It goes on the cover.', 'The readers like it. They see a star in you.'],
                fine: ['The readers like the photo more than the answer.', 'Celestine prints it. Nobody is excited, nobody is angry.'],
                poor: ['The readers do not like it. They wanted a polite star.', 'Celestine is not pleased. These readers do not like angry words.']
            }
        },
        {
            id: 'planet', name: 'Planet Pit TV', tagline: 'Live and merciless', minClass: 8, maxClass: 9,
            likes: ['funny', 'spicy'], dislikes: ['humble'],
            journalist: { name: 'Chip Volt', look: look('#eebb88', '#ffcc44', 'spiky', 'none', 'none', 'shades', 'grin', '#2244cc', '#ffee44') },
            style: { kind: 'world', colors: ['#2255ee', '#ffdd22'] },
            reactions: {
                good: ['Chip laughs! The viewers love it!', 'The viewers love it! They want to see it again!', 'The viewers like it! Your fans get louder!'],
                fine: ['The viewers are not excited, but not angry either!', 'Chip says thank you, and the next driver comes in!'],
                poor: ['The viewers do not like it! They wanted a joke!', 'Chip is bored! These viewers want jokes or sharp words!']
            }
        },
        {
            id: 'sandiron', name: 'Sand & Iron', tagline: 'Tales off the road', minClass: 9, maxClass: 9,
            likes: ['humble', 'bold'], dislikes: ['spicy'],
            journalist: { name: 'Samira Simoom', look: look('#aa7744', '#332211', 'long', 'headband', 'scar', 'goggles', 'calm', '#774422', '#ddaa44') },
            style: { kind: 'glossy', colors: ['#cc5511', '#ffcc66'] },
            reactions: {
                good: ['Samira smiles. The readers like your answer.', 'The old drivers like it. They respect you now.', 'The readers like it. They tell it around the fire.'],
                fine: ['The old drivers listen. They are not angry.', 'Samira writes it down. Nobody says anything bad.'],
                poor: ['The old drivers do not like it. They wanted respect.', 'Samira is not pleased. These readers do not like angry words.']
            }
        }
    ];

    const MAGAZINE = {};
    RTG.MAGAZINES.forEach(function (magazine) { MAGAZINE[magazine.id] = magazine; });

    // ------------------------------------------------------------------ SITUATIONS
    // For visitors: somebody only comes when the situation fits. weight: how eagerly that happens compared with small talk (1).
    const SITUATIONS = {
        any: { weight: 1, test: function () { return true; } },
        win: { weight: 5, test: function (c) { return c.position === 1; } },
        back: { weight: 4, test: function (c) { return c.position >= 7; } },
        crash: { weight: 5, test: function (c) { return c.damage >= crashLimit(c.classId); } },
        comeback: { weight: 6, test: function (c) { return c.previousPosition !== null && c.previousPosition - c.position >= 3; } },
        slump: { weight: 5, test: function (c) { return c.previousPosition !== null && c.position - c.previousPosition >= 3; } },
        // charge: from the back to the front within one race. giant: ahead of the strongest rival.
        charge: { weight: 7, test: function (c) { return c.position <= 4 && c.worstPosition - c.position >= 4; } },
        giant: { weight: 6, test: function (c) { return c.position <= 3 && c.favouriteName !== '' && (c.raceInCup === 0 || c.cupPlace > 1); } },
        wreck: { weight: 8, test: function (c) { return !c.retired && c.position <= 3 && c.damage >= 0.4; } },
        gave: { weight: 3, test: function (c) { return c.classId >= 2 && c.hitsGiven > 0; } },
        took: { weight: 2.5, test: function (c) { return c.classId >= 2 && c.hitsTaken > 1; } },
        joker: { weight: 9, test: function (c) { return (c.classId === 3 || c.classId === 5) && c.jokerPenalty > 0; } },
        first: { weight: 3, test: function (c) { return c.raceInCup === 0 && !c.outcome; } },
        leader: { weight: 5, test: function (c) { return !c.outcome && c.cupPlace === 1; } },
        danger: { weight: 5, test: function (c) { return !c.outcome && c.classId >= 3 && c.raceInCup === 1 && c.cupPlace >= 7; } },
        retry: { weight: 3, test: function (c) { return !c.outcome && c.attempt >= 2; } },
        promoted: { weight: 40, test: function (c) { return c.outcome === 'promoted' && c.classId < 9; } },
        champion: { weight: 80, test: function (c) { return c.outcome === 'promoted' && c.classId === 9; } },
        stay: { weight: 25, test: function (c) { return c.outcome === 'stay'; } },
        demoted: { weight: 40, test: function (c) { return c.outcome === 'demoted'; } },
        // These look at the player's media instead: what the sponsors thought of the latest race, and the crowd.
        loyal: { weight: 3, test: function (c, m) { return Boolean(m.news.loyal); } },
        missed: { weight: 3, test: function (c, m) { return Boolean(m.news.missed); } },
        met: { weight: 2, test: function (c, m) { return Boolean(m.news.met); } }
    };

    // ------------------------------------------------------------------ STORIES
    // What a race can be about. score: how remarkable it is (0 = did not happen); the journalist asks about the best
    // story. uses: facts that its questions speak of even without a placeholder.
    const STORIES = {
        champion: { uses: ['outcome'], score: function (c) { return c.outcome === 'promoted' && c.classId === 9 ? 120 : 0; } },
        promiseKept: { uses: ['promise'], score: function (c, m) { return m.settled && m.settled.kept ? 100 : 0; } },
        promiseBroken: { uses: ['promise'], score: function (c, m) { return m.settled && !m.settled.kept ? 100 : 0; } },
        promoted: { uses: ['outcome'], score: function (c) { return c.outcome === 'promoted' && c.classId < 9 ? 95 : 0; } },
        demoted: { uses: ['outcome'], score: function (c) { return c.outcome === 'demoted' ? 95 : 0; } },
        retired: { uses: ['retired'], score: function (c) { return c.retired ? 90 : 0; } },
        wreck: { uses: ['damage', 'position'], score: function (c) { return SITUATIONS.wreck.test(c) ? 84 : 0; } },
        closeWin: { uses: ['position', 'gapBehind'], score: function (c) { return c.position === 1 && c.gapBehind !== null && c.gapBehind <= 1.5 ? 82 : 0; } },
        fromBack: {
            uses: ['position', 'lapPositions'],
            score: function (c) {
                const gain = worstLap(c) && !c.retired ? worstLap(c).place - c.position : 0;
                return gain >= 4 ? 80 : gain === 3 ? 68 : 0;
            }
        },
        joker: { uses: ['jokerPenalty'], score: function (c) { return c.jokerPenalty > 0 ? 80 : 0; } },
        cuts: { uses: ['cutPenalty'], score: function (c) { return c.cutPenalty > 0 ? 80 : 0; } },
        win: { uses: ['position'], score: function (c) { return c.position === 1 ? 73 : 0; } },
        closeLoss: {
            uses: ['position', 'gapAhead', 'aheadName'],
            score: function (c) { return c.gapAhead !== null && c.aheadName ? c.gapAhead <= 0.3 ? 75 : c.gapAhead <= 1 ? 67 : 0 : 0; }
        },
        lostPlaces: {
            // A penalty may have cost the place, and then it would be wrong to ask about the driving.
            uses: ['position', 'lapPositions'],
            score: function (c) {
                const loss = bestLap(c) && !c.retired && !c.cutPenalty && !c.jokerPenalty ? c.position - bestLap(c).place : 0;
                return loss >= 4 ? 72 : loss === 3 ? 63 : 0;
            }
        },
        crash: {
            uses: ['crashes', 'position'],
            score: function (c) { return c.retired ? 0 : c.crashes >= 3 ? 71 : c.crashes >= 1 && c.damage >= crashLimit(c.classId) ? 65 : 0; }
        },
        favourite: { uses: ['favouriteName'], score: function (c) { return SITUATIONS.giant.test(c) ? 70 : 0; } },
        fastestLap: { uses: ['fastestLap'], score: function (c) { return c.fastestLap && c.position > 1 && !c.retired ? 66 : 0; } },
        stay: { uses: ['outcome'], score: function (c) { return c.outcome === 'stay' ? 78 : 0; } },
        last: { uses: ['position'], score: function (c) { return c.position === 8 && !c.retired ? 62 : 0; } },
        rescues: { uses: ['rescues'], score: function (c) { return c.rescues >= 2 && !c.retired ? 61 : 0; } },
        comeback: { uses: ['position', 'previousPosition'], score: function (c) { return SITUATIONS.comeback.test(c) ? 60 : 0; } },
        slump: { uses: ['position', 'previousPosition'], score: function (c) { return !c.retired && c.previousPosition !== null && c.position - c.previousPosition >= 3 ? 59 : 0; } },
        podium: { uses: ['position'], score: function (c) { return c.position === 2 || c.position === 3 ? 58 : 0; } },
        leader: { uses: ['cupPlace'], score: function (c) { return !c.outcome && c.raceInCup === 1 && c.cupPlace === 1 ? 57 : 0; } },
        danger: { uses: ['cupPlace'], score: function (c) { return !c.outcome && c.classId >= 3 && c.raceInCup === 1 && c.cupPlace >= 7 ? 56 : 0; } },
        took: { uses: ['hitsTaken'], score: function (c) { return c.classId >= 2 && c.hitsTaken >= 3 ? 54 : 0; } },
        gave: { uses: ['hitsGiven'], score: function (c) { return c.classId >= 2 && c.hitsGiven >= 2 ? 53 : 0; } },
        middle: { uses: ['position'], score: function (c) { return c.position === 4 || c.position === 5 ? 50 : 0; } },
        lower: { uses: ['position'], score: function (c) { return (c.position === 6 || c.position === 7) && !c.retired ? 50 : 0; } },
        sponsorMissed: { uses: ['sponsor'], score: function (c, m) { return m.news.missed ? 49 : 0; } },
        sponsorMet: { uses: ['sponsor'], score: function (c, m) { return m.news.met ? 49 : 0; } }
    };

    // The lap after which the player was furthest back, or furthest forward, before the finish: { place, laps }.
    function extremeLap(c, better) {
        let found = null;
        c.lapPositions.slice(0, -1).forEach(function (place, i) {
            if (!found || better(place, found.place)) found = { place: place, laps: i + 1 };
        });
        return found;
    }
    function worstLap(c) { return extremeLap(c, function (a, b) { return a >= b; }); }
    function bestLap(c) { return extremeLap(c, function (a, b) { return a <= b; }); }

    // ------------------------------------------------------------------ FACTS
    const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    function inWords(n) { return NUMBERS[n] || String(n); }
    function timesInWords(n) { return n === 1 ? 'once' : n === 2 ? 'twice' : inWords(n) + ' times'; }
    function gapInWords(s) {
        if (s === null) return null;
        if (s < 0.05) return 'almost nothing';
        if (s >= 0.45 && s < 0.55) return 'half a second';
        const rounded = s >= 10 ? Math.round(s) : Math.round(s * 10) / 10;
        return rounded + (rounded === 1 ? ' second' : ' seconds');
    }
    function lapsInWords(lap) { return lap ? inWords(lap.laps) + (lap.laps === 1 ? ' lap' : ' laps') : null; }
    function capital(text) { return text ? text[0].toUpperCase() + text.slice(1) : text; }
    function firstName(full) { return full ? full.split(' ')[0] : null; }

    // Everything a text may mention, in words. null = not known in this race: such a question is not asked.
    function facts(c, media, sponsorId) {
        const worst = worstLap(c);
        const best = bestLap(c);
        const settled = media && media.settled;
        return {
            gain: worst && worst.place > c.position ? inWords(worst.place - c.position) : null,
            pos: ordinal(c.position), prev: c.previousPosition ? ordinal(c.previousPosition) : null,
            table: ordinal(c.cupPlace), attempt: c.attempt > 1 ? ordinal(c.attempt) : null,
            better: c.position > 2 ? 'top ' + (c.position - 1) : null,
            car: c.carName, track: c.trackName || null, rival: c.rivalName, favourite: c.favouriteName || null,
            favouriteFirst: firstName(c.favouriteName),
            ahead: c.aheadName || null, aheadFirst: firstName(c.aheadName),
            behind: c.behindName || null, behindFirst: firstName(c.behindName), winner: c.winnerName || null,
            GapAhead: capital(gapInWords(c.gapAhead)), gapAhead: gapInWords(c.gapAhead), gapBehind: gapInWords(c.gapBehind), gapWinner: gapInWords(c.gapWinner),
            worst: worst ? ordinal(worst.place) : null, worstLaps: lapsInWords(worst),
            best: best ? ordinal(best.place) : null, bestLaps: lapsInWords(best),
            crashes: c.crashes ? timesInWords(c.crashes) : null, rescues: c.rescues ? timesInWords(c.rescues) : null,
            cutPenalty: c.cutPenalty ? c.cutPenalty + (c.cutPenalty === 1 ? ' second' : ' seconds') : null,
            jokerPenalty: c.jokerPenalty ? c.jokerPenalty + ' seconds' : null,
            hitsTaken: c.hitsTaken ? timesInWords(c.hitsTaken) : null, hitsGiven: c.hitsGiven ? timesInWords(c.hitsGiven) : null,
            sponsor: knownId(SPONSOR, sponsorId) ? SPONSOR[sponsorId].name : null,
            promisedName: settled && settled.rivalName || null, promisedFirst: firstName(settled && settled.rivalName),
            promisedPlace: settled && settled.place > 1 ? 'top ' + settled.place : null
        };
    }

    // The fact of the race context behind a placeholder, so that the screen can show a different one above the question.
    const FACT_OF = {
        pos: 'position', prev: 'previousPosition', table: 'cupPlace', attempt: 'attempt', better: 'position', track: 'trackName',
        favourite: 'favouriteName', ahead: 'aheadName', behind: 'behindName', winner: 'winnerName',
        gapAhead: 'gapAhead', gapBehind: 'gapBehind', gapWinner: 'gapWinner', worst: 'lapPositions', best: 'lapPositions',
        crashes: 'crashes', rescues: 'rescues', cutPenalty: 'cutPenalty', jokerPenalty: 'jokerPenalty', hitsTaken: 'hitsTaken', hitsGiven: 'hitsGiven'
    };

    // Conditions for a question whose words claim more than its story does.
    const ONLY = {
        contact: function (c) { return c.carCrashes > 0; },                           // somebody is blamed for a push
        untouched: function (c) { return c.carCrashes === 0 && c.hitsTaken === 0; },  // no other car did any harm
        scenery: function (c) { return c.crashes > 0 && c.carCrashes === 0; },        // only things by the road were hit
        clean: function (c) { return c.crashes === 0 && c.rescues === 0 && !c.hitsGiven && !c.hitsTaken && c.damage < 0.1; },
        damaged: function (c) { return c.damage >= crashLimit(c.classId); },
        fromLast: function (c) { return c.lapPositions[0] === 8; },
        closeAhead: function (c) { return c.gapAhead !== null && c.gapAhead <= 3; },
        bigGap: function (c) { return c.gapBehind >= 4; },
        notLast: function (c) { return c.position < 8; },
        finished: function (c) { return !c.retired; },
        second: function (c) { return c.position === 2; },
        third: function (c) { return c.position === 3; },
        fourth: function (c) { return c.position === 4; },
        fifth: function (c) { return c.position === 5; },
        sixth: function (c) { return c.position === 6; },
        seventh: function (c) { return c.position === 7; },
        promisedPlace: function (c, m) { return Boolean(m.settled) && m.settled.place > 1; },
        justMissed: function (c, m) { return Boolean(m.settled) && c.position - m.settled.place === 1; },
        promisedWin: function (c, m) { return Boolean(m.settled) && m.settled.place === 1; }
    };

    // ------------------------------------------------------------------ QUESTIONS
    // Every magazine asks in its own way: about the car, strictly, looking for gossip, or loudly.
    const VOICES = {
        car: ['weld', 'brass', 'sandiron'],
        strict: ['redline', 'frost', 'crown'],
        gossip: ['sheet', 'whisper', 'planet'],
        loud: ['riot', 'sideways', 'planet']
    };

    // q(voice or 'all', story, question, three answers, conditions from ONLY).
    // An answer: [attitude, answer, headline] and perhaps a promise about the next race: 'beat' (the driver just ahead),
    // 'better' (one place better, called {better}) or a number (at least that place; one or two better than today).
    // The question names something that happened in the race and then asks one plain thing. Limits: question 110, answer 60
    // (45 with a promise), headline 40 characters. No idioms, no riddles: many players read English as a second language.
    // Exactly one answer must suit each magazine best; the tests check that.
    const QUESTIONS = [];
    const QUESTION = {};

    function q(voice, story, text, a, b, c, only) {
        let n = 1;
        while (QUESTION[story + '-' + n]) n++;
        const question = {
            id: story + '-' + n, story: story, text: text, only: only ? only.split(' ') : [],
            magazines: Object.keys(MAGAZINE), voices: VOICES[voice] || [], // voices ask it first, the others if they are not around
            answers: [a, b, c].map(function (row) { return { trait: row[0], text: row[1], headline: row[2], promise: row[3] || null }; })
        };
        const words = question.answers.map(function (row) { return row.text + row.headline; }).concat(text).join(' ');
        question.needs = (words.match(/\{\w+\}/g) || []).map(function (word) { return word.slice(1, -1); });
        QUESTION[question.id] = question;
        QUESTIONS.push(question);
    }

    // ---- winning
    q('gossip', 'closeWin', 'You won, {gapBehind} ahead of {behind}. Were you nervous on the last lap?',
        ['humble', 'Yes. I looked in my mirrors all the time.', 'WINNER: "YES, I WAS NERVOUS"'],
        ['bold', 'No. I knew nobody could catch me today.', '"NOBODY COULD CATCH ME TODAY"'],
        ['funny', 'Only when I noticed that I was in front.', 'SURPRISED WINNER HOLDS ON TO 1ST']);
    q('car', 'closeWin', '{behind} was only {gapBehind} behind you at the finish. How did you stay in front?',
        ['humble', 'I made no mistakes. It was very close.', 'WON BY {gapBehind}, NO MISTAKES'],
        ['bold', 'I was faster. I did not even have to show it.', 'WINNER: "I AM FASTER THAN YOU SAW"'],
        ['spicy', 'I gave {behindFirst} a good view of my rear bumper.', '{behindFirst} ONLY SAW THE REAR BUMPER']);
    q('all', 'closeWin', 'One small mistake and {behind} would have won. What did you think about?',
        ['humble', 'I only thought about the next corner.', 'WON BY THINKING OF ONE CORNER'],
        ['bold', 'I thought about where to put the trophy.', 'WINNER HAD A PLACE FOR THE CUP'],
        ['funny', 'I hoped that I would not run out of fuel.', 'WINNER WORRIED ABOUT THE FUEL']);
    q('loud', 'win', 'First place, {gapBehind} ahead of everybody. Was it as easy as it looked?',
        ['humble', 'No. I worked hard in every single lap.', '1ST: "IT WAS NOT EASY"'],
        ['bold', 'Yes. Today I was simply the best.', '1ST: "I WAS SIMPLY THE BEST"'],
        ['funny', 'It was so quiet in front that I felt lonely.', 'WINNER FELT LONELY IN FRONT'], 'bigGap');
    q('car', 'win', 'You won at {track}. What was the key to this race?',
        ['humble', 'My crew was. They gave me a perfect car.', 'WINNER THANKS THE CREW'],
        ['bold', 'I was. I drove better than all the others.', 'KEY TO THE WIN: "ME"'],
        ['funny', 'I found the right pedal and kept it down.', 'WINNER FOUND THE RIGHT PEDAL']);
    q('loud', 'win', 'You beat seven cars today. Can you do it again in the next race?',
        ['humble', 'I hope so, but they will be ready for me.', 'WINNER EXPECTS A HARDER RACE'],
        ['bold', 'Yes. I will win the next one, too.', 'WINNER PROMISES ANOTHER WIN', 1],
        ['spicy', 'Yes. Those seven already look worried.', 'SEVEN DRIVERS LOOK WORRIED']);
    q('gossip', 'win', 'First place today. Who was the hardest to beat?',
        ['humble', '{behind} was. That is a very good driver.', 'WINNER PRAISES {behind}'],
        ['bold', 'Nobody was. I only raced against the clock.', 'WINNER RACED AGAINST THE CLOCK'],
        ['funny', 'My own car was. It wanted to go another way.', 'WON AGAINST SEVEN AND OWN CAR'], 'bigGap');
    q('all', 'win', 'You won without a single crash. How did you stay so calm?',
        ['humble', 'I left space and waited for my chance.', 'CLEAN WIN: "I WAITED"'],
        ['bold', 'Good drivers do not crash. It is that simple.', 'CLEAN WIN: "GOOD DRIVERS DO NOT CRASH"'],
        ['funny', 'I was too scared to hit anything.', 'CLEAN WIN: "TOO SCARED TO CRASH"'], 'clean');
    q('gossip', 'win', 'You won today. What will you say to {behind}, who finished 2nd?',
        ['humble', 'Good race. You made me drive better.', 'WINNER THANKS {behindFirst}'],
        ['bold', 'Second place is good, but first place is mine.', 'WINNER: "FIRST IS MINE"'],
        ['spicy', 'I will see you next time, behind me again.', '"BEHIND ME AGAIN, {behindFirst}"']);

    // ---- on the podium
    q('gossip', 'podium', '2nd place, {gapAhead} behind {ahead}. Are you happy or angry?',
        ['humble', 'I am happy. {aheadFirst} was faster today.', '2ND AND HAPPY WITH IT'],
        ['bold', 'I am hungry. I will win the next race.', '2ND TODAY, PROMISES A WIN', 1],
        ['funny', 'Both. I am smiling, but I also kicked a tyre.', '2ND: ONE SMILE, ONE KICKED TYRE'], 'second');
    q('strict', 'podium', 'You finished 2nd. What was missing for the win?',
        ['humble', 'I need more speed out of the corners.', '2ND: "I NEED BETTER CORNERS"'],
        ['bold', 'Not much. I will win one of these soon.', '2ND: "I WILL WIN SOON"'],
        ['spicy', 'Nothing. {aheadFirst} was lucky today.', '2ND: "{aheadFirst} WAS LUCKY"'], 'second');
    q('all', 'podium', '3rd place, a podium! Did you expect that this morning?',
        ['humble', 'No. I only hoped for the top five.', '3RD PLACE BEATS OWN HOPES'],
        ['bold', 'Yes. Next time I want more than 3rd.', '3RD, AND WANTS MORE'],
        ['funny', 'No. I did not even wash my racing suit.', 'ON THE PODIUM IN A DIRTY SUIT'], 'third');
    q('loud', 'podium', '3rd place today. Can you finish even higher in the next race?',
        ['humble', 'I will try. The two in front are strong.', '3RD: "THE TWO IN FRONT ARE STRONG"'],
        ['bold', 'Yes. I will finish in the top 2 next time.', '3RD TODAY, PROMISES TOP 2', 2],
        ['spicy', 'Yes. The two in front should be careful.', '3RD WARNS THE TOP TWO'], 'third');
    q('all', 'podium', 'You are on the podium at {track}. Who do you want to thank?',
        ['humble', 'My crew. They worked on the car all night.', 'PODIUM FOR A TIRED CREW'],
        ['bold', 'My right foot. It did a great job.', 'PODIUM THANKS TO ONE RIGHT FOOT'],
        ['funny', 'All the drivers who let me pass.', '{pos}, THANKS THOSE WHO LET ME PASS']);
    q('loud', 'podium', '{pos} place, {gapWinner} behind {winner}. Can you beat that driver?',
        ['humble', 'Not yet, but I am getting closer.', '{pos}: "I AM GETTING CLOSER"'],
        ['bold', 'Yes, I can. You will see it soon.', '{pos}: "I CAN BEAT {winner}"'],
        ['funny', 'Yes, if {winner} stops for lunch.', '{pos}, WAITING FOR A LUNCH BREAK']);
    q('strict', 'podium', 'You finished {pos} without a crash. Was that the plan?',
        ['humble', 'Yes. A clean race is a good race for me.', '{pos} WITH A CLEAN RACE'],
        ['bold', 'I do not need to crash. I am fast enough.', '{pos}: "FAST ENOUGH WITHOUT CRASHING"'],
        ['funny', 'No, but it made my mechanic cry with joy.', '{pos}, AND ONE HAPPY MECHANIC'], 'clean');

    // ---- 4th and 5th
    q('strict', 'middle', 'You finished 4th, one place from the podium. Where did you lose it?',
        ['humble', 'In the corners. I braked too early.', '4TH PLACE: "I BRAKED TOO EARLY"'],
        ['bold', 'I will be on the podium next time.', '4TH TODAY, PROMISES A PODIUM', 3],
        ['spicy', 'Ask the driver who pushed me off the road.', '4TH AND ANGRY: "I WAS PUSHED"'], 'fourth contact');
    q('all', 'middle', '4th place, one behind {ahead}. How far away is the podium?',
        ['humble', 'It is one place away, and that is the hardest one.', '4TH: "THE HARDEST PLACE TO GAIN"'],
        ['bold', 'Not far. I will be in the top 3 next time.', '4TH: "TOP 3 NEXT TIME"', 3],
        ['funny', 'I could see it from my car. It looked nice.', '4TH, WITH A VIEW OF THE PODIUM'], 'fourth');
    q('strict', 'middle', '4th today. Is that a good result or a bad one?',
        ['humble', 'It is a good one. The others are very fast.', '4TH: "A GOOD RESULT"'],
        ['bold', 'It is a bad one. I came here for a trophy.', '4TH IS NOT ENOUGH'],
        ['funny', 'It is good. Now I have no trophy to clean.', '4TH, WITH NO TROPHY TO CLEAN'], 'fourth');
    q('all', 'middle', '5th place, in the middle of the field. Are you satisfied?',
        ['humble', 'Yes. I learned a lot about this track.', '5TH AND STILL LEARNING'],
        ['bold', 'No. I will finish in the top 3 next time.', '5TH: "I WANT TO BE IN THE TOP 3"', 3],
        ['funny', 'Yes. I had friends in front and behind me.', '5TH, WITH FRIENDS ON BOTH SIDES'], 'fifth');
    q('car', 'middle', 'You finished 5th, {gapWinner} behind the winner. Is your car fast enough?',
        ['humble', 'The car is fast enough. I need more practice.', '5TH: "I NEED MORE PRACTICE"'],
        ['bold', 'Yes. I will be in the top 4 next time.', '5TH: "TOP 4 NEXT TIME"', 4],
        ['funny', 'It is very fast downhill. We need more hills.', '5TH: "WE NEED MORE HILLS"'], 'fifth');
    q('strict', 'middle', 'You finished {pos} at {track}. What would you do differently?',
        ['humble', 'I would brake later and stay calm in traffic.', '{pos}: "I MUST BRAKE LATER"'],
        ['bold', 'I would change nothing. I drove well.', '{pos}: "I DROVE WELL"'],
        ['spicy', 'I would start before all the others.', '{pos}, WANTS AN EARLIER START']);
    q('strict', 'middle', '{pos} place today. What did {winner} do better than you?',
        ['humble', 'Almost everything. I watched and learned.', '{pos}: "I WATCHED AND LEARNED"'],
        ['bold', 'Not much. I can win here, too.', '{pos}: "I CAN WIN HERE, TOO"'],
        ['spicy', 'I think {winner} just bought a better engine.', '{pos}: "THEY BOUGHT THE WIN"']);
    q('strict', 'middle', 'You had a clean race and finished {pos}. Did you drive too carefully?',
        ['humble', 'Maybe. I did not want to break the car.', '{pos}: "MAYBE TOO CAREFUL"'],
        ['bold', 'No. I was clean, and next time I will be faster.', '{pos}: "FASTER NEXT TIME"'],
        ['funny', 'Yes, but my mother will be proud of me.', '{pos}, AND A PROUD MOTHER'], 'clean');

    // ---- 6th and 7th
    q('car', 'lower', 'You finished 6th. What do you need to reach the top five?',
        ['humble', 'I need better tyres and better starts.', '6TH: "I NEED BETTER STARTS"'],
        ['bold', 'I will finish in the top 5 next time.', '6TH: "TOP 5 NEXT TIME"', 5],
        ['funny', 'I need five other drivers with flat tyres.', '6TH, HOPES FOR FIVE FLAT TYRES'], 'sixth');
    q('all', 'lower', '7th place, {gapAhead} behind {ahead}. Is this class too hard for you?',
        ['humble', 'It is hard, but I learn in every race.', '7TH: "I LEARN IN EVERY RACE"'],
        ['bold', 'No. I will beat {aheadFirst} next time.', '7TH: "NEXT TIME I BEAT {aheadFirst}"', 'beat'],
        ['spicy', 'Ask me again when I start in front of them.', '7TH: "LET ME START IN FRONT"'], 'seventh');
    q('loud', 'lower', '{pos} place today. What was the best moment of your race?',
        ['humble', 'My crew was waving at me at the finish.', '{pos}, AND A WAVE FROM THE CREW'],
        ['bold', 'I took one corner at full speed. I loved it.', '{pos}: "I LOVE FULL SPEED"'],
        ['funny', 'The moment before the start. We were all equal.', '{pos}: "WE WERE ALL EQUAL AT FIRST"']);
    q('car', 'lower', 'You were {gapWinner} behind {winner} today. How do you close that gap?',
        ['humble', 'I will practise more and brake later.', '{pos}: "MORE PRACTICE, LATE BRAKES"'],
        ['bold', 'I will be brave and finish in the {better}.', '{pos}, PROMISES {better}', 'better'],
        ['funny', 'I will ask {winner} to wait for me.', '{pos}: "PLEASE WAIT FOR ME"']);
    q('gossip', 'lower', '{pos} with a small team, against teams with money. Is it a fair fight?',
        ['humble', 'No, but we knew that when we started.', '{pos}: "WE KNEW IT WOULD BE HARD"'],
        ['bold', 'No, but money alone will not stop me.', '{pos}: "MORE MONEY WILL NOT STOP ME"'],
        ['funny', 'They have a coffee machine. We have one cup.', '{pos}: ONE TEAM, ONE CUP']);
    q('all', 'lower', 'You finished {pos} at {track}. Was the track the problem?',
        ['humble', 'No, I was the problem. I must learn the corners.', '{pos}: "I MUST LEARN THE CORNERS"'],
        ['bold', 'No. I will be faster here next time.', '{pos}: "I WILL BE FASTER HERE"'],
        ['spicy', 'Yes. The person who built it does not like cars.', '{pos} IS ANGRY WITH THE TRACK']);

    // ---- last
    q('all', 'last', 'Last place, {gapWinner} behind the winner. What do you do now?',
        ['humble', 'I learn from it. This was a hard race.', 'LAST TODAY, STILL LEARNING'],
        ['bold', 'I will not be last again. Write that down.', 'PROMISE: "NOT LAST NEXT TIME"', 7],
        ['funny', 'At least nobody hit me from behind.', '8TH, WITH A PERFECT REAR BUMPER'], 'untouched');
    q('loud', 'last', 'You finished 8th, but you never gave up. What kept you going?',
        ['humble', 'My crew did. They worked hard for this race.', '8TH, BUT NEVER GAVE UP'],
        ['bold', 'I am a racer. I always finish.', '8TH: "I ALWAYS FINISH"'],
        ['funny', 'I wanted to be home before dark.', '8TH, AND HOME BEFORE DARK']);
    q('car', 'last', '8th place today. Is this car good enough?',
        ['humble', 'The car needs some work, and so do I.', '8TH: "THE CAR AND I NEED WORK"'],
        ['bold', 'Yes. I will show you in the next race.', '8TH: "WAIT FOR THE NEXT RACE"', 7],
        ['funny', 'Yes, but it does not like to hurry.', '8TH IN A CAR THAT HATES TO HURRY']);
    q('strict', 'last', 'A hard day at {track}: 8th place. What will you change?',
        ['humble', 'I will brake earlier and stay calm.', '8TH: "I MUST STAY CALM"'],
        ['bold', 'My place. I will beat {aheadFirst} next time.', '8TH: "I WILL PASS {aheadFirst}"', 'beat'],
        ['spicy', 'I want new rules. The last car should start first.', '8TH WANTS A HEAD START']);
    q('all', 'last', 'You finished last, {gapAhead} behind {ahead}. How close was it?',
        ['humble', 'It was closer than last place sounds.', '8TH, BUT NOT FAR AWAY'],
        ['bold', 'Very close. I will beat {aheadFirst} next time.', '8TH: "{aheadFirst} IS MINE NEXT TIME"', 'beat'],
        ['funny', 'I could read the stickers on that car.', '8TH, CLOSE ENOUGH TO READ STICKERS'], 'closeAhead');
    q('all', 'last', 'Everybody starts somewhere. You were 8th today. Where will you end?',
        ['humble', 'I hope to finish a little higher each time.', '8TH: "A LITTLE HIGHER EACH TIME"'],
        ['bold', 'I will end at the top. Remember my name.', '8TH: "REMEMBER MY NAME"'],
        ['funny', 'I will end at the workshop, with this car.', 'FROM 8TH PLACE TO THE WORKSHOP']);

    // ---- gaining and losing places in the race
    q('loud', 'fromBack', 'You were {worst} after {worstLaps} and finished {pos}! What happened out there?',
        ['humble', 'I made a bad start. Then I stayed calm.', 'FROM {worst} TO {pos} BY STAYING CALM'],
        ['bold', 'I am faster than them. You all saw it.', '{worst} TO {pos}: "I AM FASTER"'],
        ['funny', 'I wanted to see all the other cars first.', 'SAW EVERY CAR, THEN PASSED {gain}'], 'fromLast');
    q('loud', 'fromBack', 'From {worst} to {pos} in one race. What was your best moment?',
        ['humble', 'I passed the first car, and then I believed in it.', '{worst} TO {pos}: "I BELIEVED IN IT"'],
        ['bold', 'I enjoyed every car that I passed.', '{worst} TO {pos}, ENJOYED EVERY PASS'],
        ['spicy', 'I passed them when they forgot to look behind.', '{worst} TO {pos}: "THEY FORGOT TO LOOK"']);
    q('all', 'fromBack', '{worst} after {worstLaps}, then {pos} at the finish. Did you ever think of giving up?',
        ['humble', 'Yes, for a moment. Then I saw my crew.', '{worst} TO {pos}, THANKS TO THE CREW'],
        ['bold', 'Never. A race is not over before the finish.', '{worst} TO {pos}: "I NEVER GIVE UP"'],
        ['funny', 'I tried to give up, but the car did not listen.', '{worst} TO {pos}: CAR SAYS NO TO GIVING UP']);
    q('car', 'fromBack', 'You gained {gain} places and finished {pos}. Where did that speed come from?',
        ['humble', 'I found a better line through the corners.', '{pos} WITH A BETTER LINE'],
        ['bold', 'I am always this fast. Today everybody saw it.', '{pos}: "I ALWAYS HAVE THAT SPEED"'],
        ['funny', 'I did not want to be late for dinner.', '{pos}, AND IN TIME FOR DINNER']);
    q('car', 'lostPlaces', 'You were {best} after {bestLaps} but finished {pos}. Was it the car or the driver?',
        ['humble', 'The driver. I pushed too hard and went wide.', '{pos}: "IT WAS ME, NOT THE CAR"'],
        ['bold', 'I was {best} today. I can do it again.', 'WAS {best}: "I CAN DO IT AGAIN"'],
        ['funny', 'The car says it was me. I say it was the car.', '{pos}: CAR AND DRIVER DISAGREE']);
    q('strict', 'lostPlaces', 'After {bestLaps} you were {best}. At the finish you were {pos}. What went wrong?',
        ['humble', 'I got nervous and made mistakes.', 'FROM {best} TO {pos}: "I GOT NERVOUS"'],
        ['bold', 'I took a risk. I would do it again.', 'FROM {best} TO {pos}: "I TOOK A RISK"'],
        ['funny', 'I was polite and let everybody pass.', 'FROM {best} TO {pos}, VERY POLITE']);
    q('all', 'lostPlaces', 'You were {best} during the race, but you finished {pos}. Does that hurt?',
        ['humble', 'Yes. But now I know that I can be {best}.', '{pos}: "I KNOW I CAN BE {best}"'],
        ['bold', 'No. Now they have seen what I can do.', '{pos}: "THEY SAW WHAT I CAN DO"'],
        ['spicy', 'It hurts them more. They had to chase me.', '{pos}: "THEY HAD TO CHASE ME"']);

    // ---- close to the car ahead
    q('gossip', 'closeLoss', '{ahead} beat you by {gapAhead}. Will you get them next time?',
        ['humble', '{aheadFirst} drove better today. I must practise.', '"{aheadFirst} WAS BETTER TODAY"'],
        ['bold', 'Yes. I will beat {aheadFirst} in the next race.', 'PROMISE: "I WILL BEAT {aheadFirst}"', 'beat'],
        ['funny', '{GapAhead}? I lost that when I sneezed.', '{gapAhead} LOST TO A SNEEZE']);
    q('car', 'closeLoss', 'You finished {pos}, only {gapAhead} behind {ahead}. Where did you lose that time?',
        ['humble', 'In one corner. I know exactly which one.', '{pos}: "I LOST IT IN ONE CORNER"'],
        ['bold', 'I did not lose it. The race was too short.', '{pos}: "THE RACE WAS TOO SHORT"'],
        ['spicy', 'I was stuck behind {aheadFirst}. That car is very wide.', '{pos}, STUCK BEHIND {aheadFirst}']);
    q('all', 'closeLoss', 'You almost caught {ahead} at the line. What did you feel?',
        ['humble', 'I was sad for a second. Then I was proud.', '{pos}: "SAD, THEN PROUD"'],
        ['bold', 'I felt that {aheadFirst} is afraid of me now.', '{pos}: "{aheadFirst} IS AFRAID OF ME"'],
        ['funny', 'I felt that I ate too much breakfast.', '{pos}, ONE BREAKFAST TOO HEAVY']);
    q('gossip', 'closeLoss', 'Only {gapAhead} between you and {ahead}. What do you say to them?',
        ['humble', 'Well done. That was a great fight.', '{pos}, FULL OF PRAISE FOR {aheadFirst}'],
        ['bold', 'Enjoy it now. I will beat you next time.', '"ENJOY IT, {aheadFirst}"', 'beat'],
        ['funny', 'Nice car. I saw the back of it all day.', '{pos}, KNOWS THE BACK OF THAT CAR']);
    q('car', 'closeLoss', '{pos} place, {gapAhead} behind {ahead}. Would a better car change that?',
        ['humble', 'Maybe. But first I must drive better.', '{pos}: "FIRST I MUST DRIVE BETTER"'],
        ['bold', 'I do not need a better car to beat {aheadFirst}.', '"MY CAR CAN BEAT {aheadFirst}"'],
        ['funny', 'Yes, but only if the better car is longer.', '{pos}, NEEDS A LONGER CAR'], 'closeAhead');
    q('loud', 'closeLoss', 'What a finish! {ahead} was just {gapAhead} in front of you. Did you enjoy it?',
        ['humble', 'Yes. My hands are still shaking.', '{pos} IN A CLOSE FINISH, HANDS SHAKING'],
        ['bold', 'I enjoy it more when I am in front.', '{pos}: "I WANT TO BE IN FRONT"'],
        ['spicy', 'I did, but {aheadFirst} did not. I saw the fear.', '{pos}: "I SAW FEAR IN {aheadFirst}"']);

    // ---- a favourite beaten
    q('all', 'favourite', 'You finished ahead of {favourite}, the favourite. Did you believe that you could?',
        ['humble', 'Not really. I just drove my own race.', '{pos}: "I DROVE MY OWN RACE"'],
        ['bold', 'Yes. Now everybody else believes it, too.', 'BEAT THE FAVOURITE, AS EXPECTED'],
        ['funny', 'No. I looked twice to be sure who it was.', 'BEAT THE FAVOURITE, LOOKED TWICE']);
    q('all', 'favourite', '{favourite} has a bigger team and more money. How did you beat them?',
        ['humble', 'I have a good crew, and I was a little lucky.', 'GOOD CREW BEATS BIG MONEY'],
        ['bold', 'I drove faster. Money cannot drive a car.', '"MONEY CANNOT DRIVE"'],
        ['spicy', 'Maybe they should buy a new driver.', '"THEY SHOULD BUY A NEW DRIVER"']);
    q('gossip', 'favourite', 'Nobody expected you to beat {favourite} today. What do you say to them now?',
        ['humble', 'Thank you to the few who believed in us.', 'SMALL TEAM BEATS {favourite}'],
        ['bold', 'You should expect it next time.', '{pos}: "EXPECT IT NEXT TIME"'],
        ['funny', 'I am sorry. I did not expect it either.', 'BEATS {favourite}, SAYS SORRY']);

    // ---- crashes, rescues, a wreck
    q('car', 'crash', 'You crashed {crashes} and still finished {pos}. Is the car all right?',
        ['humble', 'No. We will be repairing it all night.', '{pos} PLACE, THEN A LONG NIGHT'],
        ['bold', 'It still runs, and so do I.', 'CRASHED, {pos}, STILL RUNNING'],
        ['funny', 'The car is fine. What I hit is not.', '{pos}, AND THE TRACK NEEDS REPAIRS'], 'scenery notLast');
    q('all', 'crash', 'You crashed {crashes} today. What happened?',
        ['humble', 'I drove too fast into the corners.', '{pos}: "I DROVE TOO FAST"'],
        ['bold', 'I wanted to find the limit, and I found it.', '{pos}: "I FOUND THE LIMIT"'],
        ['funny', 'The road turned, but I did not.', '{pos}: "THE ROAD TURNED, I DID NOT"'], 'scenery');
    q('gossip', 'crash', 'You and another car hit each other hard today. Whose fault was it?',
        ['humble', 'It was my fault, too. I left too little space.', '{pos}: "IT WAS MY FAULT, TOO"'],
        ['bold', 'It was nobody\'s fault. This is racing.', '{pos}: "THIS IS RACING"'],
        ['spicy', 'It was not mine. My car is easy to see.', '{pos}: "MY CAR IS EASY TO SEE"'], 'contact');
    q('car', 'crash', 'Your car was damaged today, and you finished {pos}. Are you all right?',
        ['humble', 'Yes, thank you. I will be more careful now.', '{pos}: "I WILL BE MORE CAREFUL"'],
        ['bold', 'Of course. It takes more to stop me.', '{pos}: "IT TAKES MORE TO STOP ME"'],
        ['funny', 'I am, but the car needs a holiday.', '{pos}, CAR NEEDS A HOLIDAY'], 'damaged');
    q('car', 'crash', 'You crashed {crashes}, and your team must repair the car. What do you tell them?',
        ['humble', 'I am sorry. I will help you all evening.', '{pos}, THEN HELPS WITH THE REPAIRS'],
        ['bold', 'Make it strong, because I will drive hard again.', '{pos}: "I WILL DRIVE HARD AGAIN"'],
        ['funny', 'I will tell them after I have bought pizza.', '{pos}, BUYS PIZZA FOR THE CREW']);
    q('strict', 'rescues', 'You had to be put back on the road {rescues}. What was so difficult?',
        ['humble', 'I drove into the fast corners too quickly.', '{pos}: "I CAME IN TOO QUICKLY"'],
        ['bold', 'I wanted to know how fast I can go here.', '{pos}: "I WAS TESTING THE LIMIT"'],
        ['funny', 'I have more courage than the road has space.', '{pos}, MORE COURAGE THAN ROAD']);
    q('gossip', 'rescues', 'You left the road {rescues} and finished {pos}. Did you see anything nice out there?',
        ['humble', 'I only saw my mistakes. I will learn from them.', '{pos}: "I SAW MY MISTAKES"'],
        ['bold', 'I saw where I can go faster next time.', '{pos}: "I CAN GO FASTER THERE"'],
        ['funny', 'Yes. I found a lovely place for a picnic.', '{pos}, FOUND A PLACE FOR A PICNIC']);
    q('car', 'wreck', 'Your car was badly damaged, and you still finished {pos}. How did you do that?',
        ['humble', 'I drove carefully, and I was lucky.', '{pos} IN A BROKEN CAR'],
        ['bold', 'I do not stop because of a few dents.', '{pos}: "DENTS DO NOT STOP ME"'],
        ['funny', 'It got lighter every time a part fell off.', '{pos} IN A CAR THAT GOT LIGHTER']);
    q('car', 'wreck', '{pos} place with a car that is almost a wreck. What will your crew say?',
        ['humble', 'They will be proud, and then very tired.', '{pos}, A PROUD AND TIRED CREW'],
        ['bold', 'They will say that I can drive anything.', '{pos}: "I CAN DRIVE ANYTHING"'],
        ['funny', 'They will say "well done" and "where is the door?"', '{pos}, BUT WHERE IS THE DOOR?']);
    q('strict', 'retired', 'You did not finish the race today. What went wrong?',
        ['humble', 'I could not go on. I am sorry for my team.', 'NO FINISH: "SORRY, TEAM"'],
        ['bold', 'It was one bad day. I will come back stronger.', 'NO FINISH: "I WILL BE BACK"'],
        ['funny', 'Nothing. I wanted to be first in the shower.', 'NO FINISH, BUT FIRST IN THE SHOWER']);
    q('all', 'retired', 'Your race ended before the finish line. How do you feel now?',
        ['humble', 'I am sad. My crew worked hard for this race.', 'NO FINISH: "I AM SAD FOR MY CREW"'],
        ['bold', 'I feel strong. The next race is a new chance.', 'NO FINISH: "NEXT RACE, NEW CHANCE"'],
        ['funny', 'I am hungry. At least I was first at the food.', 'NO FINISH, BUT FIRST AT THE FOOD']);

    // ---- penalties
    q('strict', 'cuts', 'You got a penalty for cutting corners. Did you know you were doing it?',
        ['humble', 'Yes. It was wrong, and I paid for it.', 'PENALTY: "YES, IT WAS WRONG"'],
        ['bold', 'No. And I am fast without it.', 'PENALTY, BUT "FAST WITHOUT IT"'],
        ['spicy', 'Then put a fence there. I like short roads.', 'PENALTY: "PUT A FENCE THERE"']);
    q('strict', 'cuts', '{cutPenalty} added to your time for cutting corners. Was the penalty fair?',
        ['humble', 'Yes. The rules are the same for all of us.', 'PENALTY: "IT WAS FAIR"'],
        ['bold', 'Yes. Next time I will be fast without it.', 'PENALTY: "NEXT TIME WITHOUT IT"'],
        ['spicy', 'No. The road was in the wrong place.', 'PENALTY: "THE ROAD IS WRONG"']);
    q('strict', 'cuts', 'The judges saw you cut the corners. What do you tell them?',
        ['humble', 'I am sorry. I will stay on the road.', 'PENALTY: "I WILL STAY ON THE ROAD"'],
        ['bold', 'I will not do it again. I am fast enough.', 'PENALTY: "I AM FAST ENOUGH"'],
        ['funny', 'I was only looking for my hubcap.', 'PENALTY FOR A LOST HUBCAP']);
    q('strict', 'joker', 'You did not take the side road, so you got {jokerPenalty}. What happened?',
        ['humble', 'I made a mistake. I must look at the map.', 'JOKER PENALTY: "MY MISTAKE"'],
        ['bold', 'I made a mistake, but I am still fast.', 'JOKER PENALTY: "I AM STILL FAST"'],
        ['funny', 'I thought the joker was somebody else.', 'JOKER PENALTY FOR THE REAL JOKER']);
    q('strict', 'joker', 'The joker lap rule cost you {jokerPenalty}. Will you remember it next time?',
        ['humble', 'Yes. I will write it on my steering wheel.', 'WRITES JOKER RULE ON THE WHEEL'],
        ['bold', 'Yes. I never make the same mistake twice.', 'JOKER: "I ONLY MAKE A MISTAKE ONCE"'],
        ['spicy', 'Yes, but I still do not like that rule.', 'JOKER RULE: "I DO NOT LIKE IT"']);

    // ---- compared with the last race, and fastest lap
    q('car', 'comeback', '{prev} in the last race and {pos} today. What did you change?',
        ['humble', 'We worked on the car, and I slept well.', 'FROM {prev} TO {pos}: "I SLEPT WELL"'],
        ['bold', 'Nothing. This is my normal speed.', '{pos}: "THIS IS MY NORMAL SPEED"'],
        ['funny', 'I took the handbrake off this time.', '{prev} TO {pos} WITHOUT A HANDBRAKE']);
    q('loud', 'comeback', 'What a change: {prev} last time, {pos} now. Can you do this again?',
        ['humble', 'I hope so. It was a very good day.', 'FROM {prev} TO {pos}: "A GOOD DAY"'],
        ['bold', 'Yes. The others should be worried now.', '{prev} TO {pos}: "BE WORRIED"'],
        ['funny', 'I hope so. Then I will soon finish in place zero.', '{prev} TO {pos}, NEXT STOP: ZERO']);
    q('all', 'slump', '{prev} in the last race, but {pos} today. What was different?',
        ['humble', 'The driver. I made too many small mistakes.', '{pos}: "TOO MANY SMALL MISTAKES"'],
        ['bold', 'It was one bad day. I am still the same driver.', '{pos}: "I AM STILL THE SAME DRIVER"'],
        ['funny', 'My lucky socks are in the wash.', '{pos}, LUCKY SOCKS IN THE WASH']);
    q('all', 'slump', 'After {prev} last time, many expected more than {pos}. Did you, too?',
        ['humble', 'Yes. I am disappointed, but not broken.', '{pos}: "DISAPPOINTED, NOT BROKEN"'],
        ['bold', 'Yes. I will be {better} next time.', '{pos}: "I WILL BE {better} NEXT TIME"', 'better'],
        ['spicy', 'Yes, but they can drive my car if they want.', '{pos}: "DRIVE MY CAR YOURSELF"']);
    q('car', 'fastestLap', 'You had the fastest lap of all, but finished {pos}. How is that possible?',
        ['humble', 'One lap was perfect. The others were not.', 'FASTEST LAP, {pos}: "ONE GOOD LAP"'],
        ['bold', 'I am the fastest. Soon I will win, too.', 'FASTEST LAP: "SOON I WILL WIN"'],
        ['funny', 'I brought only one fast lap with me today.', 'BROUGHT ONLY ONE FAST LAP']);
    q('car', 'fastestLap', 'Nobody drove a faster lap than you today. What does that tell the others?',
        ['humble', 'It tells them that a small team can be fast.', 'FASTEST LAP FOR A SMALL TEAM'],
        ['bold', 'It tells them that I am coming.', 'FASTEST LAP: "I AM COMING"'],
        ['spicy', 'It tells them that they were lucky today.', 'FASTEST LAP: "THEY WERE LUCKY"']);

    // ---- weapons
    q('gossip', 'took', 'Weapons hit you {hitsTaken} today. Are the others afraid of you?',
        ['humble', 'No. I was just in the wrong place.', '{pos}: "IN THE WRONG PLACE"'],
        ['bold', 'Yes. They only shoot at fast cars.', '{pos}: "THEY SHOOT AT FAST CARS"'],
        ['funny', 'I think they just like my colour.', '{pos}, HIT BECAUSE OF THE COLOUR']);
    q('gossip', 'took', 'You were hit by weapons {hitsTaken} in this race. Will you hit back?',
        ['humble', 'No. I will try to drive away from them.', '{pos}: "I WILL DRIVE AWAY"'],
        ['bold', 'I will hit back with speed. That hurts more.', '{pos}: "I HIT BACK WITH SPEED"'],
        ['spicy', 'Yes. I know who it was, and I can aim, too.', '{pos}: "I CAN AIM, TOO"']);
    q('loud', 'gave', 'You hit other cars {hitsGiven} with your weapons. Do you feel sorry for them?',
        ['humble', 'A little. But they do the same to me.', '{pos}: "A LITTLE SORRY"'],
        ['bold', 'No. I hit the cars that I want to hit.', '{pos}: "I HIT WHO I WANT TO HIT"'],
        ['spicy', 'No. I am only sorry that I had no more.', '{pos}: "I NEEDED MORE AMMO"']);
    q('strict', 'gave', 'Your weapons hit {hitsGiven} today, and you finished {pos}. Was that the plan?',
        ['humble', 'Partly, but I also have to drive faster.', '{pos}: "I MUST DRIVE FASTER, TOO"'],
        ['bold', 'Yes, and it worked very well.', '{pos}: "THE PLAN WORKED"'],
        ['funny', 'No. I was trying to turn on the radio.', '{pos}, PRESSED THE WRONG BUTTON']);

    // ---- the table
    q('loud', 'leader', 'You lead the championship with one race left. Can you win it?',
        ['humble', 'I hope so. One race can change everything.', 'LEADER: "NOTHING IS SAFE YET"'],
        ['bold', 'Yes. Nobody will take it from me.', 'LEADER: "NOBODY WILL TAKE IT"'],
        ['funny', 'Yes, if we stop now. I like this table.', 'LEADER WANTS TO STOP NOW']);
    q('gossip', 'leader', 'One race to go, and you are first in the table. How will you sleep?',
        ['humble', 'I will sleep badly. This means a lot to me.', 'LEADER WILL NOT SLEEP WELL'],
        ['bold', 'I will sleep very well. The others will not.', 'LEADER: "THE OTHERS WILL NOT SLEEP"'],
        ['funny', 'I will sleep in the car, so nobody can steal it.', 'LEADER SLEEPS IN THE CAR']);
    q('loud', 'danger', 'You are {table} in the table with one race left. Are you afraid of going down?',
        ['humble', 'Yes. But fear makes me work harder.', '{table}: "FEAR MAKES ME WORK"'],
        ['bold', 'No. I drive best when it matters.', '{table}: "I AM BEST WHEN IT MATTERS"'],
        ['funny', 'I am more afraid of my mechanic.', '{table}, AFRAID OF THE MECHANIC']);
    q('strict', 'danger', '{table} in the table, and only one race to save the season. What is the plan?',
        ['humble', 'I want a clean race with no mistakes.', '{table}: "NO MISTAKES NOW"'],
        ['bold', 'I will attack from the first corner.', '{table}: "I WILL ATTACK"'],
        ['spicy', 'I will send somebody else down.', '{table}: "SOMEBODY ELSE GOES DOWN"']);

    // ---- after the third race
    q('strict', 'promoted', 'You are moving up a class. Are you ready for faster cars?',
        ['humble', 'Not yet. But I was not ready here either.', 'PROMOTED: "I AM NOT READY YET"'],
        ['bold', 'Yes. They should get ready for me.', 'PROMOTED: "GET READY FOR ME"'],
        ['funny', 'I hope the faster cars have better brakes.', 'PROMOTED, HOPES FOR BRAKES']);
    q('all', 'promoted', 'You finished {table} in the table and move up! Who do you thank?',
        ['humble', 'I thank my crew. They built this with me.', 'PROMOTED, THANKS THE CREW'],
        ['bold', 'I thank everybody who said I could not do it.', 'PROMOTED: "THEY SAID I COULD NOT"'],
        ['funny', 'I thank my car. It did not break until today.', 'PROMOTED: THE CAR HELD TOGETHER']);
    q('loud', 'promoted', 'A new class and new rivals. What should they know about you?',
        ['humble', 'They should know that I work hard and listen.', 'PROMOTED: "I WORK HARD"'],
        ['bold', 'I did not come here to finish second.', 'PROMOTED: "NOT HERE TO BE SECOND"'],
        ['spicy', 'They will soon know the back of my car.', 'PROMOTED: "LOOK AT MY BUMPER"']);
    q('car', 'promoted', 'You move up, and your old car stays here. Will you miss it?',
        ['humble', 'Yes. It never let me down when it counted.', 'PROMOTED, WILL MISS THE OLD CAR'],
        ['bold', 'No. I need something faster now.', 'PROMOTED: "I NEED MORE SPEED"'],
        ['funny', 'Yes. My sandwich is still in it.', 'PROMOTED, SANDWICH LEFT IN CAR']);
    q('all', 'promoted', 'Three races, and you are one class higher. Which moment will you remember?',
        ['humble', 'I will remember my crew running to meet me.', 'PROMOTED: "MY CREW RAN TO ME"'],
        ['bold', 'The moment when the others saw who was faster.', 'PROMOTED: "THEY UNDERSTOOD"'],
        ['funny', 'My engine stopped, but only after the finish.', 'PROMOTED, ENGINE STOPPED IN TIME']);
    q('all', 'demoted', 'You finished {table} in the table and drop one class. How do you feel?',
        ['humble', 'It hurts. But I know what I must improve.', 'ONE CLASS DOWN: "IT HURTS"'],
        ['bold', 'I will be back up here very soon.', 'ONE CLASS DOWN: "BACK SOON"'],
        ['funny', 'I left my jacket here, so I must come back.', 'DROPS A CLASS, LEAVES A JACKET']);
    q('strict', 'promoted', 'You move up after finishing {pos} today. What must you learn for the next class?',
        ['humble', 'I must learn to brake later and stay calm.', 'PROMOTED: "I STILL HAVE TO LEARN"'],
        ['bold', 'Nothing. The next class can learn from me.', 'PROMOTED: "THEY CAN LEARN FROM ME"'],
        ['funny', 'First I must learn where the toilets are.', 'PROMOTED, LOOKING FOR THE TOILETS']);
    q('gossip', 'promoted', 'Some say that you are not good enough for the next class. What do you answer?',
        ['humble', 'They may be right. I will do my best.', 'PROMOTED: "I WILL DO MY BEST"'],
        ['bold', 'They said the same thing in this class.', 'PROMOTED: "THEY SAID IT BEFORE"'],
        ['spicy', 'I will wave to them when I pass.', 'PROMOTED: "I WILL WAVE TO THEM"']);
    q('loud', 'promoted', 'You are {table} in the table and going up! How will you celebrate?',
        ['humble', 'I will eat with my crew. Then we work again.', 'PROMOTED, THEN BACK TO WORK'],
        ['bold', 'I will celebrate when I have won it all.', 'PROMOTED: "I WANT TO WIN IT ALL"'],
        ['funny', 'We will eat cake and cut it with a hacksaw.', 'PROMOTED: CAKE CUT WITH A HACKSAW']);
    q('all', 'demoted', 'You go down one class. What will you do there?',
        ['humble', 'I will practise, repair the car and start again.', 'ONE CLASS DOWN, STARTS AGAIN'],
        ['bold', 'I will win there and then come back up.', 'ONE CLASS DOWN: "I WILL WIN THERE"'],
        ['funny', 'I will tell them how nice it is up here.', 'ONE CLASS DOWN, WITH STORIES TO TELL']);
    q('strict', 'demoted', 'This class was too fast this time. What did it teach you?',
        ['humble', 'I need a better car and more patience.', 'ONE CLASS DOWN: "I NEED PATIENCE"'],
        ['bold', 'I belong in this class. I only need more time.', 'ONE CLASS DOWN: "I BELONG THERE"'],
        ['spicy', 'Now I know who I must pass when I come back.', 'ONE CLASS DOWN, WITH A LIST']);
    q('strict', 'stay', '{table} in the table, so you stay in this class. What was missing?',
        ['humble', 'A few points. I made too many mistakes.', '{table} IN THE TABLE: "MY MISTAKES"'],
        ['bold', 'Not much. I will move up next time.', '{table} NOW, WANTS TO MOVE UP'],
        ['funny', 'I needed more points. I looked everywhere.', '{table}, STILL LOOKING FOR POINTS']);
    q('all', 'stay', 'You must drive this championship again. Is that hard to accept?',
        ['humble', 'Yes, but now I know all the tracks.', 'STAYS: "I KNOW THE TRACKS NOW"'],
        ['bold', 'No. This time I will win it.', 'STAYS: "THIS TIME I WILL WIN IT"'],
        ['funny', 'No. I had not packed my bags yet.', 'STAYS, BAGS NOT PACKED YET']);
    q('all', 'stay', 'You finished {pos} today and {table} in the table. Will you be stronger next time?',
        ['humble', 'I think so. I learned something in each race.', 'STAYS: "I LEARNED IN EACH RACE"'],
        ['bold', 'Yes. The others had their chance.', 'STAYS: "THEY HAD THEIR CHANCE"'],
        ['spicy', 'Yes. And I remember who was in my way.', 'STAYS: "I REMEMBER THEM ALL"']);
    q('all', 'stay', 'Your {attempt} try in this class, and you are still here. Why do you go on?',
        ['humble', 'I get a little better each time.', '{attempt} TRY: "A LITTLE BETTER"'],
        ['bold', 'I go on because I will win it.', '{attempt} TRY: "I WILL WIN IT"'],
        ['funny', 'I have forgotten the way home.', '{attempt} TRY, FORGOT THE WAY HOME']);
    q('all', 'champion', 'You have won your way through all ten classes. What do you say to the people at home?',
        ['humble', 'Thank you. You believed in an old wreck.', 'CHAMPION: "YOU BELIEVED IN US"'],
        ['bold', 'I told you that I would do it.', 'CHAMPION: "I TOLD YOU"'],
        ['funny', 'Please make some coffee. I am coming home.', 'CHAMPION WANTS COFFEE AT HOME']);
    q('all', 'champion', 'You started in an old wreck, and now you are at the top. What was the hardest part?',
        ['humble', 'It was hard to go on when I was last.', 'CHAMPION: "I WENT ON WHEN I WAS LAST"'],
        ['bold', 'I had to wait until everybody else believed it.', 'CHAMPION: "I ALWAYS KNEW"'],
        ['funny', 'It was hard to find a parking place for the wreck.', 'CHAMPION FINALLY FINDS PARKING']);

    // ---- promises
    q('gossip', 'promiseKept', 'You promised to beat {promisedName}, and you did. How does it feel?',
        ['humble', 'Good. I was afraid of looking stupid.', 'PROMISE KEPT: "I WAS AFRAID"'],
        ['bold', 'I do what I say. Remember that.', 'PROMISE KEPT: "I DO WHAT I SAY"'],
        ['funny', 'Great. Next time I promise something easier.', 'PROMISE KEPT, NEXT ONE EASIER']);
    q('all', 'promiseKept', 'You said that you would beat {promisedName}. Now you have. What do you tell them?',
        ['humble', 'Thank you for a good, hard race.', 'PROMISE KEPT, THANKS {promisedFirst}'],
        ['bold', 'I said it before the race. Nobody listened.', 'PROMISE KEPT: "NOBODY LISTENED"'],
        ['spicy', 'You should read the newspaper, {promisedFirst}.', 'PROMISE KEPT: "READ THE PAPER"']);
    q('strict', 'promiseKept', 'You promised a {promisedPlace} place and finished {pos}. Were you sure about it?',
        ['humble', 'No. I was nervous all day.', 'PROMISE KEPT, NERVOUS ALL DAY'],
        ['bold', 'Yes. I know what I can do.', 'PROMISE KEPT: "I KNOW WHAT I CAN DO"'],
        ['funny', 'No, but it sounded good in the paper.', 'PROMISE KEPT, TO OWN SURPRISE'], 'promisedPlace');
    q('all', 'promiseKept', 'A {promisedPlace} place was your promise, and you kept it. What comes next?',
        ['humble', 'More work comes next. The next race is a new start.', 'PROMISE KEPT, BACK TO WORK'],
        ['bold', 'I want more. This was only the beginning.', 'PROMISE KEPT: "ONLY THE BEGINNING"'],
        ['funny', 'I will sleep. Promises make me tired.', 'PROMISE KEPT, NOW TIRED'], 'promisedPlace');
    q('all', 'promiseKept', 'You promised to win, and you won. Were you ever in doubt?',
        ['humble', 'Yes, in every corner.', 'PROMISE KEPT: "I HAD DOUBTS"'],
        ['bold', 'No. I said it, so I did it.', 'PROMISE KEPT: "I SAID IT, I DID IT"'],
        ['funny', 'Yes. I had already written an apology.', 'PROMISE KEPT, APOLOGY NOT NEEDED'], 'promisedWin');
    q('gossip', 'promiseBroken', 'You promised a {promisedPlace} place but finished {pos}. What do you tell your fans?',
        ['humble', 'I am sorry. I was close, but not close enough.', '{pos}, NOT {promisedPlace}: "I AM SORRY"'],
        ['bold', 'Give me one more race. Then it is {better}.', '{pos}: "GIVE ME ONE MORE RACE"', 'better'],
        ['funny', 'I said {promisedPlace}. I did not say which race.', '{pos}: "I DID NOT SAY WHICH RACE"'], 'promisedPlace justMissed');
    q('all', 'promiseBroken', 'Your promise was a {promisedPlace} place. It ended with {pos}. What happened?',
        ['humble', 'I wanted too much and made mistakes.', '{pos}: "I WANTED TOO MUCH"'],
        ['bold', 'I promised too early. But I will get there.', '{pos}: "I WILL GET THERE"'],
        ['funny', 'I counted the cars from the other end.', '{pos}, COUNTED FROM THE WRONG END'], 'promisedPlace');
    q('all', 'promiseBroken', 'You promised a {promisedPlace} place. You finished {pos}. Do you want to try again?',
        ['humble', 'No more promises. I will just drive.', '{pos}: "NO MORE PROMISES"'],
        ['bold', 'Yes. This time I promise {better}.', '{pos}, NOW PROMISES {better}', 'better'],
        ['spicy', 'Yes. This time I will promise it quietly.', '{pos}, NEXT PROMISE WILL BE QUIET'], 'promisedPlace');
    q('gossip', 'promiseBroken', 'You said that you would beat {promisedName}, but it did not work. Why not?',
        ['humble', '{promisedFirst} was too good for me today.', '"{promisedFirst} WAS TOO GOOD TODAY"'],
        ['bold', 'I need one more race. Then I will do it.', 'BROKEN PROMISE: "ONE MORE RACE"'],
        ['funny', '{promisedFirst} read my promise in the paper, too.', '{promisedFirst} WAS WARNED BY THE PAPERS']);
    q('gossip', 'promiseBroken', '{promisedName} finished ahead of you after all. Do you regret your promise?',
        ['humble', 'Yes. I should talk less and drive more.', '{pos}: "TALK LESS, DRIVE MORE"'],
        ['bold', 'No. I still want to beat {promisedFirst}.', '"I STILL WANT TO BEAT {promisedFirst}"'],
        ['spicy', 'No. At least now {promisedFirst} knows my name.', '"{promisedFirst} KNOWS MY NAME NOW"'], 'finished');
    q('all', 'promiseBroken', 'You promised to win, but you finished {pos}. Was the promise too big?',
        ['humble', 'Yes. Winning is harder than I thought.', '{pos}: "THE PROMISE WAS TOO BIG"'],
        ['bold', 'No. A racer must want to win.', '{pos}: "I ALWAYS WANT TO WIN"'],
        ['funny', 'No. The promise was fine, but the race was too long.', '{pos}: PROMISE FINE, RACE TOO LONG'], 'promisedWin');

    // ---- sponsors
    q('all', 'sponsorMissed', 'You did not reach the goal of your sponsor, {sponsor}. What do you tell them?',
        ['humble', 'I am sorry, and I will work harder.', '{pos}, SAYS SORRY TO {sponsor}'],
        ['bold', 'I tell them that my best race is still to come.', '{pos}: "THE BEST IS STILL TO COME"'],
        ['funny', 'At least their sticker looked great all day.', '{pos}, BUT THE STICKER LOOKED GOOD']);
    q('gossip', 'sponsorMissed', 'No bonus from {sponsor} today: you missed their goal. Are you worried about money?',
        ['humble', 'Yes. A small team needs every coin.', '"A SMALL TEAM NEEDS EVERY COIN"'],
        ['bold', 'No. I will earn it in the next race.', '{pos}: "I WILL EARN IT NEXT TIME"'],
        ['spicy', 'No. They can drive the car if they want.', '{sponsor} INVITED TO DRIVE']);
    q('all', 'sponsorMet', 'You reached the goal that {sponsor} gave you. How important is that?',
        ['humble', 'It is very important. They pay for our tyres.', '{pos}, AND MONEY FOR NEW TYRES'],
        ['bold', 'It shows that they chose the right driver.', '{sponsor} "CHOSE THE RIGHT DRIVER"'],
        ['funny', 'It is very important. Now I can buy lunch.', '{pos}, LUNCH PAID BY {sponsor}']);
    q('all', 'sponsorMet', '{sponsor} is happy with you today. What will you do with the bonus?',
        ['humble', 'I will spend it on the car. It needs love.', '{pos}: "THE CAR NEEDS LOVE"'],
        ['bold', 'I will save it and win even more.', '{pos}: "MORE MONEY IS COMING"'],
        ['funny', 'I will look at it for a minute. Then it is gone.', '{pos}, BONUS GONE IN A MINUTE']);

    RTG.PRESS_QUESTIONS = QUESTIONS;

    // ------------------------------------------------------------------ MEETINGS
    // Now and then somebody other than a journalist is waiting after a race. Each person has a favourite attitude,
    // a second favourite and one that never works, so the right answer depends on who is asking.
    // classes: where they turn up. title: shown below the name. The rival is whoever {rival} is, see visitorFor.
    const VISITORS = [
        {
            id: 'batong', kind: 'police', name: 'Sgt Sten Batong', title: 'Traffic police', classes: [0, 4],
            likes: ['humble', 'funny'], dislikes: ['bold'],
            look: look('#ffccaa', '#887766', 'short', 'cap', 'moustache', 'normal', 'frown', '#223355', '#ffcc22'),
            reactions: { good: ['Sten likes the answer and puts the notebook away.', 'Sten almost smiles. That went well.'], fine: ['Sten is not happy, but not angry either.', 'Sten writes it down and walks on.'], poor: ['Sten does not like it. Sten wanted an honest answer.', 'Sten is angry. Big talk does not work on the police.'] }
        },
        {
            id: 'falk', kind: 'police', name: 'Capt Ines Falk', title: 'Road crimes', classes: [5, 9],
            likes: ['humble', 'bold'], dislikes: ['funny'],
            look: look('#cc8855', '#222222', 'short', 'none', 'scar', 'shades', 'calm', '#222233', '#aabbcc'),
            reactions: { good: ['Falk believes you. That went well.', 'Falk likes a clear answer and closes the file.'], fine: ['Falk writes it down. No harm done.', 'Falk is not convinced, but lets you go.'], poor: ['Falk does not like it. Falk wanted facts, not games.', 'Falk is angry. Next time, give a serious answer.'] }
        },
        {
            id: 'tolk', kind: 'inspector', name: 'Ture Tolk', title: 'Car inspector', classes: [0, 4],
            likes: ['humble', 'funny'], dislikes: ['bold'],
            look: look('#eebb99', '#999999', 'bald', 'none', 'stubble', 'glasses', 'frown', '#667755', '#ffffff'),
            reactions: { good: ['Ture is happy with you. A green stamp!', 'Ture likes the answer. The car may race.'], fine: ['Ture is not happy, but the car may race.', 'Ture sighs and lets you go.'], poor: ['Ture does not like it. Ture wanted you to admit it.', 'Ture is angry. Big talk does not help with inspectors.'] }
        },
        {
            id: 'kaliber', kind: 'inspector', name: 'Dr Mila Kaliber', title: 'Chief inspector', classes: [5, 9],
            likes: ['humble', 'funny'], dislikes: ['bold'],
            look: look('#ffddcc', '#cccccc', 'bun', 'none', 'none', 'glasses', 'smirk', '#eeeeee', '#cc2233'),
            reactions: { good: ['Dr Kaliber smiles. An honest answer helps here.', 'Dr Kaliber likes it and signs the paper.'], fine: ['Dr Kaliber makes a small note. No harm done.', 'Dr Kaliber is not angry, only a little tired.'], poor: ['Dr Kaliber does not like it. Better to admit a mistake.', 'Dr Kaliber is angry. Never argue about the rules here.'] }
        },
        {
            id: 'slant', kind: 'boss', name: 'Gordon Slant', title: '{sponsor}', classes: [0, 9],
            likes: ['bold', 'spicy'], dislikes: ['humble'],
            look: look('#ffccaa', '#111111', 'spiky', 'none', 'stubble', 'shades', 'grin', '#881133', '#ffcc22'),
            reactions: { good: ['Slant loves it and shakes your hand.', 'Slant likes a driver who thinks big.'], fine: ['Slant shrugs. Not good, not bad.', 'Slant hoped for more, but is not angry.'], poor: ['Slant does not like it. Slant wanted more courage.', 'Slant is disappointed. This sponsor pays for big words.'] }
        },
        {
            id: 'krona', kind: 'boss', name: 'Mama Krona', title: '{sponsor}', classes: [0, 9],
            likes: ['humble', 'funny'], dislikes: ['spicy'],
            look: look('#aa6633', '#331111', 'curly', 'headband', 'none', 'normal', 'calm', '#552211', '#ddaa33'),
            reactions: { good: ['Mama Krona likes the answer. That went well.', 'Mama Krona trusts you more now.'], fine: ['Mama Krona is not happy, but not angry.', 'Mama Krona thinks about it and leaves.'], poor: ['Mama Krona does not like it. This sponsor wanted respect.', 'Mama Krona is angry. Be honest next time.'] }
        },
        {
            id: 'kvitto', kind: 'boss', name: 'Ivar Kvitto', title: '{sponsor}', classes: [0, 9],
            likes: ['humble', 'bold'], dislikes: ['funny'],
            look: look('#ffddbb', '#665544', 'short', 'none', 'none', 'glasses', 'calm', '#444455', '#99aabb'),
            reactions: { good: ['Ivar likes a clear answer. That went well.', 'Ivar is happy with you and with the numbers.'], fine: ['Ivar writes it down. No harm done.', 'Ivar is not happy, but not angry.'], poor: ['Ivar does not like it. Ivar wanted a serious answer.', 'Ivar is angry. Do not joke about money here.'] }
        },
        {
            id: 'hot', kind: 'rival', classes: [0, 9], likes: ['bold', 'spicy'], dislikes: ['humble'],
            reactions: { good: ['Your rival has no answer. The fans love it.', 'Your rival walks away. The fans cheer for you.'], fine: ['Your rival leaves. Nobody won this one.', 'Your rival stares at you, then goes back to work.'], poor: ['Your rival laughs at you. The fans wanted more courage.', 'The fans do not like it. They wanted you to stand up.'] }
        },
        {
            id: 'cool', kind: 'rival', classes: [0, 9], likes: ['humble', 'funny'], dislikes: ['bold'],
            reactions: { good: ['You shake hands. The fans like that.', 'Your rival smiles. The fans like you both.'], fine: ['Your rival nods and goes back to work.', 'No harm done. You both go back to work.'], poor: ['The fans do not like it. A friendly answer was better.', 'Your rival is disappointed, and so are the fans.'] }
        },
        {
            id: 'nilsson', kind: 'debt', name: 'Knuckles Nilsson', title: 'Debt collector', classes: [0, 4],
            likes: ['funny', 'humble'], dislikes: ['bold'],
            look: look('#ee9977', '#222222', 'bald', 'beanie', 'beard', 'normal', 'smirk', '#222222', '#887755'),
            reactions: { good: ['Knuckles laughs. That went well.', 'Knuckles likes you and leaves you in peace.'], fine: ['Knuckles is not angry, but will be back.', 'Knuckles takes the money and says goodbye.'], poor: ['Knuckles does not like it. A joke works better here.', 'Knuckles is angry and takes more than planned.'] }
        },
        {
            id: 'ranta', kind: 'debt', name: 'Madame Ränta', title: 'Private loans', classes: [5, 9],
            likes: ['bold', 'humble'], dislikes: ['funny'],
            look: look('#ffddcc', '#772233', 'long', 'none', 'none', 'normal', 'smirk', '#331133', '#ddddee'),
            reactions: { good: ['Madame Ränta respects you. That went well.', 'Madame Ränta likes a strong answer.'], fine: ['Madame Ränta is not impressed, but not angry.', 'Madame Ränta writes it down and leaves.'], poor: ['Madame Ränta does not like it. A strong answer works better.', 'Madame Ränta is angry. Do not joke about money here.'] }
        }
    ];
    RTG.VISITORS = VISITORS;
    const VISITOR = {};
    VISITORS.forEach(function (visitor) { VISITOR[visitor.id] = visitor; });

    // Two situations of the wallet, on top of SITUATIONS. The third argument is the player's money.
    const WALLET = {
        poor: { weight: 6, test: function (c, media, money) { return money < 0.5 * RTG.CLASSES[c.classId].prize[4]; } },
        rich: { weight: 5, test: function (c, media, money) { return money > 3 * RTG.CLASSES[c.classId].prize[4]; } }
    };
    function situationOf(when) { return SITUATIONS[when] || WALLET[when]; }

    // meet(visitor, situation, line, three answers). An answer: [tone, text, result], and a bluff:
    // [tone, text, chance, result if it works, result if it does not].
    // A result: [headline, money in percent of the prize for 5th place, fans, loyalty]. Money stays within 10 percent.
    const MEETINGS = [];
    const MEETING = {};

    function meet(visitorId, when, text, a, b, c) {
        const prefix = 'meet-' + visitorId + '-' + when + '-';
        let n = 1;
        while (MEETING[prefix + n]) n++;
        const meeting = {
            id: prefix + n, visitorId: visitorId, when: when, text: text,
            answers: [a, b, c].map(function (row) {
                const bluff = typeof row[2] === 'number';
                const results = row.slice(bluff ? 3 : 2).map(function (r) {
                    return { headline: r[0], money: r[1], fans: r[2], loyalty: r[3] || 0 };
                });
                return { trait: row[0], text: row[1], chance: bluff ? row[2] : 1, win: results[0], lose: results[1] || null };
            })
        };
        MEETING[meeting.id] = meeting;
        MEETINGS.push(meeting);
    }

    // One plain request or question each. The favourite attitude of the visitor always gives the best result.

    // ---- Sten Batong: tired and fair. Hates big talk.
    meet('batong', 'any', 'Your number plate is painted by hand. Why?',
        ['humble', 'I could not afford a real one. I am sorry.', ['HONEST DRIVER GETS A SMALL FINE', -2, 3]],
        ['bold', 'Do you know who I am?', ['POLICE NOW KNOWS WHO YOU ARE', -8, -1]],
        ['funny', 'I also paint faces. Do you want a tiger?', ['PLATE FINE, BUT A GOOD LAUGH', -3, 2]]);
    meet('batong', 'any', 'The neighbours say your garage is too loud at night. Is that true?',
        ['humble', 'Yes. I will stop work at ten from now on.', ['GARAGE PROMISES QUIET NIGHTS', 0, 3]],
        ['bold', 'Racing is loud. They must live with it.', ['NOISE FINE FOR LOUD GARAGE', -7, -1]],
        ['funny', 'That is my singing. The engine is quiet.', ['SINGING DRIVER GETS A WARNING', -1, 2]]);
    meet('batong', 'win', 'You won today. Did you also drive too fast on the way here?',
        ['humble', 'Yes, a little. It will not happen again.', ['WINNER GETS A WARNING, NO FINE', 0, 3]],
        ['bold', 'You must catch me before you can ask.', ['WINNER GETS A SPEEDING FINE', -9, 0]],
        ['spicy', 'No. That was {rival}.', 0.35, ['POLICE GOES TO SEE {rival}', 0, 3], ['THE PHOTO SHOWS YOUR CAR', -8, -2]]);
    meet('batong', 'crash', 'You left some car parts on the track. Are they yours?',
        ['humble', 'Yes. Thank you. I need them back.', ['DRIVER GETS LOST PARTS BACK', 4, 2]],
        ['bold', 'No. My car does not lose parts.', ['FINE FOR PARTS LEFT ON TRACK', -6, -1]],
        ['funny', 'Yes. I hoped they would find the way home.', ['LOST PARTS FIND THE WAY HOME', 1, 2]]);
    meet('batong', 'gave', 'You used weapons in the race. Are they locked now?',
        ['humble', 'Yes. Here is the key. You can check.', ['WEAPONS LOCKED, POLICE HAPPY', 0, 3]],
        ['bold', 'I lock them when I want to.', ['WEAPON FINE FOR PROUD DRIVER', -8, -1]],
        ['funny', 'Yes, but now I cannot find the key.', 0.5, ['POLICE HELPS TO FIND THE KEY', 0, 4], ['NO KEY, BUT A FINE', -8, -1]]);

    // ---- Ines Falk: wants facts, does not like jokes.
    meet('falk', 'any', 'Your truck has no papers. Where are they?',
        ['humble', 'At home. I can send them today.', ['PAPERS SENT, CASE CLOSED', 0, 3]],
        ['funny', 'The dog ate them. And one tyre.', ['TRUCK FINE, DOG INNOCENT', -7, -1]],
        ['bold', 'Everybody here knows my truck.', 0.4, ['EVEN THE POLICE KNOWS THE TRUCK', 4, 2], ['TRUCK KNOWN, FINE PAID', -9, -2]]);
    meet('falk', 'any', 'Somebody stole oil at the port. Where did you buy yours?',
        ['humble', 'In the shop. Here is the receipt.', ['RECEIPT CLEARS THE TEAM', 3, 2]],
        ['funny', 'It is not oil. It is my perfume.', ['POLICE TESTS THE "PERFUME"', -6, -1]],
        ['bold', 'I win with my foot, not with stolen oil.', ['TEAM IS INNOCENT, SAYS POLICE', 0, 2]]);
    meet('falk', 'win', 'Somebody says that you paid a judge to win today. Is it true?',
        ['humble', 'No. Please check my account. It is empty.', ['ACCOUNT CHECKED: FAIR WIN', 2, 3]],
        ['funny', 'With what? Half a sandwich?', ['POLICE TAKES THE SANDWICH', -5, -1]],
        ['spicy', 'No. Ask {rival} who said that.', 0.4, ['{rival} MUST EXPLAIN IT', 2, 3], ['FALSE STORY COSTS YOU FANS', -8, -3]]);
    meet('falk', 'took', 'Other drivers hit you with weapons today. Do you want to report it?',
        ['humble', 'Yes. Here are the photos of the damage.', ['DRIVER GETS MONEY FOR DAMAGE', 8, 1]],
        ['funny', 'Yes. I report that it hurt.', ['REPORT TOO SHORT, NO MONEY', -3, 0]],
        ['bold', 'No. I answer on the track.', ['"I ANSWER ON THE TRACK"', 0, 4]]);
    meet('falk', 'promoted', 'You move up a class, but you have old parking fines. Will you pay them?',
        ['humble', 'Yes. I should have paid long ago.', ['PROMOTED, AND ALL FINES PAID', -3, 4]],
        ['funny', 'I wanted to collect a hundred first.', ['FINE COLLECTION GETS EXPENSIVE', -10, 0]],
        ['bold', 'Keep them. My name will be worth more.', 0.3, ['CAPTAIN WANTS AN AUTOGRAPH', 0, 5], ['FAMOUS NAME, FULL PRICE', -10, -1]]);

    // ---- Ture Tolk: likes drivers who admit it.
    meet('tolk', 'any', 'Your seat belt looks home-made. Is it safe?',
        ['humble', 'I sewed it twice. Please test it.', ['HOME-MADE BELT PASSES THE TEST', 2, 2]],
        ['bold', 'I do not need a belt. I do not crash.', ['FINE FOR A BAD SEAT BELT', -7, 0]],
        ['funny', 'It has held my trousers for ten years.', ['TROUSER BELT GETS A WARNING', -2, 2]]);
    meet('tolk', 'any', 'Your engine is louder than the rules allow. What did you do?',
        ['humble', 'The exhaust has a hole. I will fix it.', ['HOLE FOUND, HOLE FIXED', 0, 3]],
        ['bold', 'Good engines are loud.', ['LOUD ENGINE, LOUD FINE', -7, -1]],
        ['funny', 'It shouts because it is happy.', ['HAPPY ENGINE GETS SMALL FINE', -2, 2]]);
    meet('tolk', 'win', 'I check every winner. What will I find in your car?',
        ['humble', 'A legal car with ugly repairs.', ['WINNING CAR IS UGLY BUT LEGAL', 2, 3]],
        ['bold', 'Nothing. Look as long as you want.', 0.4, ['NOTHING WRONG WITH WINNING CAR', 3, 3], ['INSPECTOR FINDS SOMETHING', -9, -2]],
        ['funny', 'My lunch, I hope. I lost it in lap one.', ['LUNCH FOUND IN WINNING CAR', 0, 3]]);
    meet('tolk', 'crash', 'Your car has new damage. Can you make it safe for the next race?',
        ['humble', 'Yes. We work on it all night.', ['CAR MAY RACE AGAIN', 0, 3]],
        ['bold', 'It is safe. I say so.', ['INSPECTOR DOES NOT AGREE', -7, -1]],
        ['funny', 'Yes. We have a lot of tape.', ['TAPE IS NOT A REPAIR', -2, 1]]);

    // ---- Mila Kaliber: wrote the rule book, so never argue.
    meet('kaliber', 'any', 'Your rear wing is a little too wide. Did you know that?',
        ['humble', 'No. I will cut it now.', ['WING CUT, NO FINE', 0, 3]],
        ['bold', 'My wing is right. Your ruler is wrong.', ['THE RULER WAS RIGHT', -8, -1]],
        ['funny', 'No. It must have eaten too much.', ['WING GOES ON A DIET', -1, 2]]);
    meet('kaliber', 'any', 'Your car is lighter than your form says. Who made the mistake?',
        ['humble', 'I did. I did not weigh it.', ['DRIVER ADMITS IT, NO FINE', 0, 3]],
        ['bold', 'You did. Please weigh it again.', 0.4, ['INSPECTOR WAS WRONG', 5, 2], ['SAME WEIGHT, BIGGER FINE', -9, -1]],
        ['funny', 'The car did. It cannot write well.', ['CAR CANNOT WRITE, SMALL FINE', -2, 2]]);
    meet('kaliber', 'win', 'You won, but the seal on your engine is broken. How did that happen?',
        ['humble', 'I dropped a hammer on it. I am sorry.', ['WIN STANDS: IT WAS A HAMMER', 1, 3]],
        ['bold', 'I do not know, and it does not matter.', ['IT DID MATTER: FINE FOR WINNER', -8, -1]],
        ['spicy', '{rival} was standing next to it.', 0.35, ['WINNER WAS RIGHT ABOUT THE SEAL', 4, 3], ['WINNER BLAMED THE WRONG PERSON', -8, -3]]);
    meet('kaliber', 'back', 'You were slow today. Shall I look at your engine?',
        ['humble', 'Yes, please. I need the help.', ['INSPECTOR FINDS A LOOSE HOSE', 6, 1]],
        ['bold', 'No. I know my own engine.', ['PROBLEM STILL IN THE ENGINE', -4, -1]],
        ['funny', 'Yes. Tell me if you find one.', ['ENGINE FOUND, IT IS SMALL', 2, 2]]);

    // ---- Gordon Slant: pays for courage and noise.
    meet('slant', 'any', '{sponsor} wants a bigger logo on your car. Where can we put it?',
        ['bold', 'On the roof. I will be on TV a lot.', ['LOGO ON THE ROOF, MONEY IN HAND', 6, 1, 1]],
        ['humble', 'Wherever there is a little room.', ['LOGO TOO SMALL, SPONSOR SAD', -3, 0]],
        ['spicy', 'On the back. The others will read it.', ['LOGO ON THE BACK FOR RIVALS', 4, 2]]);
    meet('slant', 'missed', 'You missed our goal today. What do we get in the next race?',
        ['bold', 'A show. Everybody will talk about me.', ['SPONSOR PAYS FOR A BETTER SHOW', 5, 1]],
        ['humble', 'I am sorry. I will try harder.', ['"TRY HARDER" IS NOT ENOUGH', -5, 0, -1]],
        ['funny', 'The same car, but washed.', ['SPONSOR GETS A CLEAN CAR', 0, 1]]);
    meet('slant', 'met', 'You reached our goal. What do you want for it?',
        ['bold', 'More money. I am worth it.', ['DRIVER ASKS FOR MORE, GETS IT', 10, 0]],
        ['humble', 'Nothing. I am just thankful.', ['DRIVER ASKS FOR NOTHING', 0, 0]],
        ['spicy', 'Do not sponsor {rival}.', ['{rival} LOSES A SPONSOR', 3, 2]]);

    // ---- Mama Krona: family first, no rude words.
    meet('krona', 'any', 'A young person in my family wants to work in your garage. Can you help?',
        ['humble', 'Yes. We all started with a broom.', ['NEW HELPER IN THE GARAGE', 5, 1, 1]],
        ['spicy', 'Can they work, or only eat?', ['RUDE ANSWER COSTS MONEY', -6, 0, -1]],
        ['funny', 'Yes, if they do not fear my coffee.', ['NEW HELPER SURVIVES THE COFFEE', 1, 2]]);
    meet('krona', 'missed', 'You missed our goal today. Can I still trust you?',
        ['humble', 'Yes. I made mistakes. I will work on them.', ['MAMA KRONA TRUSTS YOU', 3, 1]],
        ['spicy', 'You can drive yourself, if you want.', ['RUDE TO THE SPONSOR', -7, 0, -1]],
        ['bold', 'Yes. The next race will be mine.', 0.4, ['MAMA KRONA LIKES YOUR COURAGE', 5, 0], ['MAMA KRONA DOES NOT BELIEVE IT', -6, 0]]);
    meet('krona', 'loyal', 'Other teams want my money now. Why should I stay with you?',
        ['humble', 'Because we never forget who helped us.', ['MAMA KRONA STAYS WITH THE TEAM', 6, 2]],
        ['spicy', 'Go. Then you can lose with them.', ['BAD WORDS FOR A GOOD SPONSOR', -5, 0, -1]],
        ['funny', 'We have the best biscuits.', ['SPONSOR STAYS FOR THE BISCUITS', 2, 1]]);

    // ---- Ivar Kvitto: reads every receipt.
    meet('kvitto', 'any', 'You bought twenty boxes of tape for the car. Why so many?',
        ['humble', 'We cannot afford new parts yet.', ['SPONSOR PAYS FOR REAL PARTS', 5, 0, 1]],
        ['funny', 'It holds the car. And me.', ['SPONSOR WILL NOT PAY FOR TAPE', -6, 0, -1]],
        ['bold', 'I can win with tape. Can the others?', ['"I CAN WIN WITH TAPE"', 1, 2]]);
    meet('kvitto', 'missed', 'You missed our goal today. What was the reason?',
        ['humble', 'Me. I must drive better.', ['HONEST ANSWER SAVES THE DEAL', 3, 1, 1]],
        ['funny', 'I thought the goal was a joke.', ['IVAR KVITTO IS NOT LAUGHING', -6, 0, -1]],
        ['bold', 'Bad luck. Next time I reach it.', ['SPONSOR WAITS FOR THE NEXT RACE', 1, 1]]);
    meet('kvitto', 'met', 'You reached our goal, and there is money left. What do you need?',
        ['humble', 'New brakes. These are the prices.', ['SPONSOR PAYS FOR NEW BRAKES', 9, 0]],
        ['funny', 'A swimming pool in the truck.', ['NO POOL AND NO MONEY', -2, 0]],
        ['bold', 'More speed. Then I will win for you.', ['SPONSOR PAYS FOR MORE SPEED', 6, 1]]);

    // ---- A hot-headed rival: respects courage.
    meet('hot', 'any', '"Move your truck," says {rival}. "You are in my way."',
        ['bold', 'No. Learn to drive around things.', ['TRUCK STAYS, RIVAL DRIVES AROUND', 0, 4]],
        ['humble', 'Sorry. I will move it at once.', ['RIVAL WINS THE PARKING PLACE', 0, -3]],
        ['funny', 'I would, but it does not start.', ['NOBODY CAN MOVE THIS TRUCK', 0, 2]]);
    meet('hot', 'gave', '"You used weapons today," says {rival}. "Can you not win without them?"',
        ['bold', 'I can. But this is faster.', ['"I CAN WIN WITHOUT WEAPONS"', 0, 4]],
        ['humble', 'You are right. I am sorry.', ['DRIVER SORRY FOR USING WEAPONS', 0, -2]],
        ['spicy', 'Stand in front of me and find out.', ['RIVAL TOLD TO WATCH OUT', 0, 3]]);
    meet('hot', 'win', '"That was only luck," says {rival}. Was it?',
        ['bold', 'No. I was faster than you.', ['WINNER: "I WAS FASTER"', 0, 4]],
        ['humble', 'Maybe. You are a very good driver.', ['WINNER SAYS IT WAS LUCK', 0, -3]],
        ['spicy', 'Is that also why you lost?', ['WINNER ANSWERS {rival}', 0, 3]]);
    meet('hot', 'crash', '"You drive like a beginner," says {rival}. "Look at your car!"',
        ['bold', 'I drive hard. That is why I am here.', ['DAMAGED CAR, PROUD DRIVER', 0, 4]],
        ['humble', 'Yes. It was a bad day.', ['RIVAL LAUGHS AT DAMAGED CAR', 0, -2]],
        ['funny', 'It was too clean. I fixed that.', ['CAR WAS TOO CLEAN, SAYS DRIVER', 0, 2]]);

    // ---- A cool rival: pays back a favour, walks away from big talk.
    meet('cool', 'any', '"My fuel pump is broken," says {rival}. "Can I borrow yours?"',
        ['humble', 'Of course. We help each other here.', ['FUEL PUMP LENT, RIVAL SAYS THANKS', 4, 2]],
        ['bold', 'No. You cannot beat me anyway.', ['NO HELP FOR A RIVAL', 0, -4]],
        ['funny', 'Yes, but it only likes my jokes.', ['RIVAL GETS A PUMP AND A JOKE', 1, 2]]);
    meet('cool', 'back', '"A hard race for you," says {rival}. "Do you want some advice?"',
        ['humble', 'Yes, please. Where do you brake?', ['RIVAL SHOWS WHERE TO BRAKE', 5, 1]],
        ['bold', 'No. I let you pass today.', ['NOBODY BELIEVES THAT ANSWER', 0, -4]],
        ['funny', 'Yes. How do I make you slower?', ['BOTH DRIVERS LAUGH', 1, 2]]);
    meet('cool', 'took', '"You were hit a lot today," says {rival}. "Do you need spare parts?"',
        ['humble', 'Yes. That is very kind of you.', ['RIVAL HELPS WITH SPARE PARTS', 6, 2]],
        ['bold', 'No. Broken, I am still faster than you.', ['HELP REFUSED, RIVAL LEAVES', 0, -3]],
        ['funny', 'Yes. Do you have a spare car, too?', ['PARTS YES, SPARE CAR NO', 3, 2]]);
    meet('cool', 'any', '"I show you my car settings if you show me yours," says {rival}. Deal?',
        ['humble', 'Deal. We can both learn from it.', ['TWO RIVALS SHARE THEIR SECRETS', 5, 1]],
        ['bold', 'No. You need mine. I do not need yours.', ['SETTINGS STAY SECRET', -3, -2]],
        ['spicy', 'Deal. (Show the wrong settings.)', 0.4, ['WRONG SETTINGS, NOBODY NOTICED', 7, 0], ['CAUGHT WITH WRONG SETTINGS', -5, -4]]);

    // ---- Knuckles Nilsson: large, polite, likes to laugh.
    meet('nilsson', 'any', 'We towed your car last month. When will you pay?',
        ['funny', 'When it drives. So maybe next year.', ['DEBT COLLECTOR LAUGHS, TAKES LESS', -1, 3]],
        ['bold', 'Never. I owe you nothing.', ['NOW IT COSTS MORE', -9, -1]],
        ['humble', 'I can pay half of it today.', ['HALF OF THE DEBT PAID', -4, 2]]);
    meet('nilsson', 'poor', 'I came to collect money, but you have none. What now?',
        ['funny', 'You could lend me some.', ['DEBT COLLECTOR LEAVES A TIP', 5, 2]],
        ['bold', 'Now you get out of my garage.', ['COLLECTOR TAKES SOME TOOLS', -6, 0]],
        ['humble', 'Please give me one more week.', ['ONE MORE WEEK TO PAY', 0, 2]]);
    meet('nilsson', 'win', 'You won today. Will you pay your debt from the prize?',
        ['humble', 'Yes. I always wanted to pay it.', ['WINNER PAYS THE DEBT', -3, 4]],
        ['bold', 'No. The prize is mine.', ['COLLECTOR TAKES IT ANYWAY', -10, -1]],
        ['funny', 'Yes, but can I hold it for a minute?', ['WINNER HOLDS PRIZE FOR A MINUTE', -2, 4]]);
    meet('nilsson', 'rich', 'You have a lot of money now. Can we have our part?',
        ['funny', 'Yes. You can carry the coins.', ['COLLECTOR CARRIES HEAVY COINS', -2, 3]],
        ['bold', 'No. It is all mine.', ['COLLECTOR DOES NOT AGREE', -10, -1]],
        ['spicy', 'It is not mine. It belongs to {rival}.', 0.35, ['COLLECTOR GOES TO {rival}', 0, 3], ['COLLECTOR COMES BACK ANGRY', -9, -2]]);

    // ---- Madame Ränta: contracts, not feelings. Respects a strong answer.
    meet('ranta', 'any', 'Your loan is getting bigger every week. How will you pay it back?',
        ['bold', 'With prize money. Bet on me.', ['MADAME RÄNTA BETS ON YOU', 3, 2]],
        ['humble', 'Slowly. A little after every race.', ['LOAN PAID STEP BY STEP', -1, 2]],
        ['funny', 'Do you take old tyres?', ['OLD TYRES ARE NOT MONEY', -7, 0]]);
    meet('ranta', 'poor', 'Your account is almost empty. Why should I lend you more?',
        ['bold', 'Because I will win. You will earn a lot.', ['MADAME RÄNTA LENDS YOU MONEY', 8, 0]],
        ['humble', 'You do not have to. I can wait.', ['NO LOAN, BUT NO PRESSURE', 0, 2]],
        ['funny', 'It looks so lonely.', ['NO MONEY FOR A LONELY ACCOUNT', -4, 0]]);
    meet('ranta', 'rich', 'You have a lot of cash here. Shall I look after it for you?',
        ['bold', 'No. I look after my own money.', ['DRIVER KEEPS THE MONEY', 0, 4]],
        ['humble', 'No, thank you. I need it for the car.', ['MONEY GOES INTO THE CAR', 0, 2]],
        ['funny', 'Sure, if I may look after yours.', ['EXPENSIVE JOKE FOR THE DRIVER', -8, 0]]);
    meet('ranta', 'promoted', 'You move up a class. Now I want more interest. Do you agree?',
        ['bold', 'No. We have a contract. It stays.', ['PROMOTED, AND THE CONTRACT STAYS', 3, 2]],
        ['humble', 'I cannot pay more yet. Please wait.', ['MADAME RÄNTA WAITS A LITTLE', 0, 1]],
        ['funny', 'Then I will move down again.', ['MADAME RÄNTA RAISES THE PRICE', -7, 0]]);
    RTG.PRESS_MEETINGS = MEETINGS;

    // ------------------------------------------------------------------ SPONSORS
    // deal: 'safe' = most of the money up front, easy goal; 'brave' = little up front, a big bonus.
    // goal: what an ordinary contract asks for. A main sponsor asks for the harder one, see MAIN_GOAL.
    // hates: null, 'weapons', 'crash', or a tone of answer that costs loyalty. Offers carry it as dislikes, in words.
    // logo: shape of the plate, colours [plate, lettering, accent] and the picture on it (mark). See art.js.
    function sponsor(id, name, slogan, classes, fansNeeded, likes, deal, goal, hates, shape, mark, colors) {
        return {
            id: id, name: name, slogan: slogan, minClass: classes[0], maxClass: classes[1], fansNeeded: fansNeeded,
            likes: likes, deal: deal, goal: goal, hates: hates, logo: { shape: shape, colors: colors, mark: mark }
        };
    }

    RTG.SPONSORS = [
        sponsor('rustex', 'Rust-Ex Paint', 'Hides what the welder missed', [0, 3], 0, 'humble', 'safe', 'top6', 'crash', 'box', 'drop', ['#114477', '#ffdd66', '#cc5522']),
        sponsor('bertil', 'Bertil Oil Co', 'Blacker than your conscience', [0, 4], 0, 'humble', 'safe', 'clean', 'bold', 'oval', 'drop', ['#115522', '#ffffcc', '#ddaa33']),
        sponsor('saints', 'Scrap Saints', 'We bury them. You race them.', [0, 3], 0, 'bold', 'brave', 'climb', null, 'hex', 'tool', ['#883311', '#ffeecc', '#ffaa33']),
        sponsor('needle', 'Night Needle', 'Tattoos that outlast engines', [0, 4], 0, 'funny', 'brave', 'podium', null, 'slant', 'star', ['#221133', '#ff55aa', '#55ddff']),
        sponsor('gasket', 'Blown Gasket', 'Coffee as black as a sump', [1, 5], 10, 'humble', 'safe', 'top5', 'crash', 'pill', 'cup', ['#331100', '#ffcc88', '#dd4422']),
        sponsor('amps', 'Feedback Amps', 'If it hums, turn it up', [1, 5], 14, 'funny', 'brave', 'podium', null, 'box', 'wave', ['#222222', '#ffaa22', '#dd2222']),
        sponsor('pirates', 'Tyre Pirates', 'Fell off a lorry. Honest.', [1, 5], 8, 'spicy', 'safe', 'top6', 'weapons', 'flag', 'tyre', ['#111111', '#ffffff', '#dd2222']),
        sponsor('arc', 'Arc & Anger', 'If it moves, weld it', [2, 6], 0, 'humble', 'safe', 'clean', 'bold', 'hex', 'bolt', ['#223355', '#aaeeff', '#ff8822']),
        sponsor('spark', 'Mega Spark', 'Plugs you into trouble', [2, 6], 20, 'bold', 'brave', 'podium', 'humble', 'slant', 'bolt', ['#331144', '#66eeff', '#ffff66']),
        sponsor('rivet', 'Rivet & Hide', 'Leather for bad weather', [2, 9], 0, 'humble', 'safe', 'top6', 'weapons', 'shield', 'star', ['#442211', '#ddbb77', '#ffffff']),
        sponsor('boom', 'Boom Bureau', 'We take down your walls', [3, 7], 10, 'spicy', 'brave', 'hits', null, 'hex', 'sun', ['#ffbb11', '#111111', '#cc2200']),
        sponsor('dent', 'Dent Doctors', 'Your dent is our rent', [3, 8], 0, 'funny', 'brave', 'climb', null, 'pill', 'tool', ['#ffffff', '#cc1122', '#334455']),
        sponsor('grim', 'Grim & Grin', 'Insurance with teeth', [3, 9], 4, 'humble', 'safe', 'untouched', 'crash', 'shield', 'wave', ['#224455', '#ffffff', '#66ddcc']),
        sponsor('volt', 'Wild Volt', 'Sleep is for passengers', [4, 8], 36, 'bold', 'brave', 'win', 'humble', 'slant', 'bolt', ['#ccff22', '#111111', '#117744']),
        sponsor('static', 'Static FM', 'Unlicensed and proud', [4, 9], 28, 'spicy', 'brave', 'table', 'humble', 'flag', 'wave', ['#cc1155', '#ffffff', '#ffee44']),
        sponsor('debt', 'Debt & Sons', 'We know where you park', [5, 9], 32, 'humble', 'safe', 'top5', 'weapons', 'box', 'wave', ['#223322', '#ddcc88', '#ffffff']),
        sponsor('eye', 'Burning Eye', 'Headlights with bad manners', [6, 9], 18, 'humble', 'safe', 'clean', 'crash', 'oval', 'sun', ['#111111', '#ffee77', '#ff5511']),
        sponsor('eau', 'Eau de Diesel', 'Smell the finish line', [6, 9], 38, 'spicy', 'brave', 'podium', 'humble', 'pill', 'drop', ['#551144', '#ffccee', '#ddaa33']),
        sponsor('hour', 'Brass Hour', 'Time, beaten by hand', [6, 9], 45, 'bold', 'safe', 'top4', 'funny', 'oval', 'tyre', ['#aa7722', '#110800', '#ffeeaa']),
        sponsor('airship', 'Airship Nine', 'Late, but with style', [6, 9], 52, 'bold', 'brave', 'win', 'crash', 'slant', 'wing', ['#883322', '#ffeecc', '#ddaa44']),
        sponsor('boiler', 'Boiler Union', 'Under pressure since 1891', [7, 9], 0, 'humble', 'brave', 'climb', 'bold', 'hex', 'tool', ['#774411', '#ffdd99', '#eeeeee']),
        sponsor('cola', 'Nitro Cola', 'Do not shake. Ever.', [7, 9], 8, 'funny', 'brave', 'podium', null, 'box', 'cup', ['#dd2222', '#ffffff', '#ffdd44']),
        sponsor('inferno', 'Hotel Inferno', 'Five stars, no sleep', [7, 9], 56, 'humble', 'safe', 'top4', 'spicy', 'shield', 'star', ['#771111', '#ffcc55', '#ffffff']),
        sponsor('oasis', 'Iron Oasis', 'Water costs extra', [8, 9], 66, 'bold', 'brave', 'win', 'weapons', 'flag', 'sun', ['#115566', '#ffdd88', '#ff8833']),
        sponsor('comet', 'Comet Foundry', 'Space travel, with rivets', [8, 9], 74, 'spicy', 'safe', 'podium', 'humble', 'oval', 'star', ['#111144', '#eeeeff', '#ff6633'])
    ];

    const SPONSOR = {};
    RTG.SPONSORS.forEach(function (row) { SPONSOR[row.id] = row; });

    // text: a few words for the offer. test: is the goal met?
    function percent(share) { return Math.round(share * 100) + '%'; }
    const GOALS = {
        win: { text: function () { return 'WIN'; }, test: function (c) { return c.position === 1; } },
        podium: { text: function () { return 'FINISH TOP 3'; }, test: function (c) { return c.position <= 3; } },
        top4: { text: function () { return 'FINISH TOP 4'; }, test: function (c) { return c.position <= 4; } },
        top5: { text: function () { return 'FINISH TOP 5'; }, test: function (c) { return c.position <= 5; } },
        top6: { text: function () { return 'FINISH TOP 6'; }, test: function (c) { return c.position <= 6; } },
        clean: {
            text: function (classId) { return 'DAMAGE UNDER ' + percent(cleanLimit(classId)); },
            test: function (c) { return !c.retired && c.damage < cleanLimit(c.classId); }
        },
        cleanTop4: {
            text: function (classId) { return 'TOP 4, DAMAGE UNDER ' + percent(cleanLimit(classId)); },
            test: function (c) { return c.position <= 4 && c.damage < cleanLimit(c.classId); }
        },
        climb: {
            // With no earlier race to compare with, or nothing above, a podium is enough.
            text: function () { return 'TOP 3, OR BEAT LAST RACE IN THIS CUP'; },
            test: function (c) { return c.position <= 3 || (c.previousPosition !== null && c.position < c.previousPosition); }
        },
        hits: { text: function () { return 'LAND 1 HIT'; }, test: function (c) { return c.hitsGiven >= 1; } },
        hits3: { text: function () { return 'LAND 3 HITS'; }, test: function (c) { return c.hitsGiven >= 3; } },
        untouched: { text: function () { return 'TAKE MAX 2 HITS'; }, test: function (c) { return !c.retired && c.hitsTaken <= 2; } },
        table: { text: function () { return 'TOP 3 IN TABLE'; }, test: function (c) { return c.cupPlace <= 3; } },
        lead: { text: function () { return 'LEAD THE TABLE'; }, test: function (c) { return c.cupPlace === 1; } }
    };
    const MAIN_GOAL = {
        top6: 'top4', top5: 'podium', top4: 'podium', podium: 'win', win: 'win', clean: 'cleanTop4',
        climb: 'podium', hits: 'hits3', untouched: 'podium', table: 'lead'
    };

    // Written to follow the word HATES in the offer.
    const TONE_NAME = { spicy: 'PROVOKING', bold: 'BIG TALK', humble: 'MODEST TALK', funny: 'JOKES' };

    // Are weapons sold in this class?
    function armed(classId) { return !RTG.weaponsFor || RTG.weaponsFor(classId).length > 0; }

    function dislikesOf(row, classId) {
        if (!row.hates || (row.hates === 'weapons' && !armed(classId))) return [];
        if (row.hates === 'weapons') return [{ type: 'weapons', text: 'WEAPON HITS: HALF PAY' }];
        if (row.hates === 'crash') return [{ type: 'crash', text: percent(crashLimit(classId)) + ' DAMAGE: HALF PAY' }];
        return [{ type: row.hates, text: TONE_NAME[row.hates] + ' IN THE PRESS' }];
    }

    // ------------------------------------------------------------------ FANS
    const FAN_LEVELS = [
        { from: 0, name: 'Garage Crew', line: 'Three friends and a bent flag.' },
        { from: 12, name: 'Street Buzz', line: 'Your name is on a bridge!' },
        { from: 28, name: 'Local Menace', line: 'Kids carve your car into desks!' },
        { from: 46, name: 'Scene Hero', line: 'They wear your patch on leather!' },
        { from: 66, name: 'Headline Act', line: 'Your face is on every wall!' },
        { from: 86, name: 'Living Legend', line: 'They tattoo your name. On purpose!' }
    ];
    RTG.FAN_LEVELS = FAN_LEVELS;

    // next = fans needed for the next level, null at the top. line = text for celebrating the level.
    RTG.fanLevel = function (fans) {
        const value = whole(fans, 0, 100, 0);
        let index = 0;
        while (index < FAN_LEVELS.length - 1 && value >= FAN_LEVELS[index + 1].from) index++;
        const next = FAN_LEVELS[index + 1];
        return { index: index, name: FAN_LEVELS[index].name, next: next ? next.from : null, line: FAN_LEVELS[index].line };
    };

    // ------------------------------------------------------------------ SMALL HELPERS
    function whole(value, min, max, fallback) {
        return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
    }

    function own(object, key) {
        return Boolean(object) && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key);
    }

    // The id if the table has it, else null. Guards against anything odd in a saved game.
    function knownId(table, id) { return typeof id === 'string' && own(table, id) ? id : null; }

    // A seeded random generator; the seed may be a number or a string.
    function randomFrom(seed, salt) {
        const text = String(seed) + '|' + salt;
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return function () {
            h = (h + 0x6D2B79F5) | 0;
            let t = Math.imul(h ^ (h >>> 15), 1 | h);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function pick(list, random) { return list[Math.floor(random() * list.length)]; }

    function pickWeighted(list, random) {
        let left = random() * list.reduce(function (sum, row) { return sum + row.weight; }, 0);
        return list.find(function (row) { left -= row.weight; return left < 0; }) || list[list.length - 1];
    }

    function roundMoney(value) {
        const step = value < 100 ? 5 : value < 1000 ? 10 : value < 10000 ? 50 : 500;
        return Math.max(step, Math.round(value / step) * step);
    }

    function ordinal(n) { return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'); }

    function name(value, max, fallback) {
        const text = typeof value === 'string' ? value.trim().slice(0, max) : '';
        return text || fallback;
    }

    // Fills gaps in a race context, so that a missing field never breaks an interview.
    function cleanContext(ctx) {
        const c = ctx && typeof ctx === 'object' ? ctx : {};
        const classId = whole(c.classId, 0, 9, 0);
        const position = whole(c.position, 1, 8, 5);
        // Without word from the game, only a win over one of the great names counts as beating a favourite.
        const second = position === 1 && RTG.DRIVERS.find(function (row) { return row.name === c.rivalName; });
        return {
            classId: classId,
            raceInCup: whole(c.raceInCup, 0, 2, 0),
            position: position,
            worstPosition: whole(c.worstPosition, position, 8, position),
            favouriteName: name(c.favouriteName, 16, second && second.skill >= 0.8 ? second.name : ''),
            previousPosition: c.previousPosition > 0 ? whole(c.previousPosition, 1, 8, null) : null,
            cupPlace: whole(c.cupPlace, 1, 8, 5),
            hitsGiven: whole(c.hitsGiven, 0, 999, 0),
            hitsTaken: whole(c.hitsTaken, 0, 999, 0),
            damage: Number.isFinite(c.damage) ? Math.max(0, Math.min(1, c.damage)) : 0,
            jokerPenalty: whole(c.jokerPenalty, 0, 999, 0),
            outcome: ['promoted', 'stay', 'demoted'].indexOf(c.outcome) >= 0 ? c.outcome : null,
            attempt: whole(c.attempt, 1, 99, 1),
            retired: c.retired === true,
            teamName: name(c.teamName, 16, 'your team'),
            driverName: name(c.driverName, 12, 'The Rookie'),
            carName: name(c.carName, 16, RTG.CLASSES[classId].carName),
            rivalName: name(c.rivalName, 16, 'The Neighbour'),
            trackName: name(c.trackName, 18, ''),
            // Everything below may be missing: null, '' or an empty list then, and no question speaks of it.
            lapPositions: Array.isArray(c.lapPositions) && c.lapPositions.every(function (n) { return whole(n, 1, 8, 0) === n; }) ?
                c.lapPositions.slice() : [],
            gapAhead: position > 1 ? seconds(c.gapAhead) : null,
            gapBehind: position < 8 ? seconds(c.gapBehind) : null,
            gapWinner: position > 1 ? seconds(c.gapWinner) : null,
            aheadName: position > 1 ? name(c.aheadName, 16, '') : '',
            behindName: position < 8 ? name(c.behindName, 16, '') : '',
            winnerName: position > 1 ? name(c.winnerName, 16, '') : '',
            crashes: whole(c.crashes, 0, 999, null),
            carCrashes: whole(c.carCrashes, 0, 999, null),
            rescues: whole(c.rescues, 0, 999, null),
            fastestLap: c.fastestLap === true,
            cutPenalty: whole(c.cutPenalty, 0, 999, 0),
            places: c.places && typeof c.places === 'object' ? c.places : {}
        };
    }

    function seconds(value) { return Number.isFinite(value) && value >= 0 ? value : null; }

    function fill(text, c, sponsorId, media) {
        const values = facts(c, media, sponsorId);
        return text.replace(/\{(\w+)\}/g, function (all, key) { return own(values, key) && values[key] !== null ? values[key] : all; });
    }

    // ------------------------------------------------------------------ MEDIA
    // fans = racing + charm. asked: question ids, oldest first. traits: how often each tone was used.
    // sponsors: contracts of this championship. loyalty: 0..3 per sponsor (missing = 0). record: progress towards
    // the next loyalty step. news: what the sponsors thought of the latest race; partners: who they were.
    // best: highest fan level so far. levelUp: level index reached by the latest call, else null.
    // promise: what the next race has to keep. settled: the promise that the latest race kept or broke (kept).
    // races: all races so far. quiet: races since the last meeting. visit: somebody is waiting after this race.
    RTG.newMedia = function () {
        return {
            fans: TUNING.startFans, asked: [], traits: {}, sponsors: [], loyalty: {},
            racing: TUNING.startFans, charm: 0, record: {}, partners: [], news: { met: null, missed: null, loyal: null },
            best: 0, levelUp: null, lastMagazine: null,
            races: 0, quiet: 0, visit: false, lastKind: null,
            promise: null, settled: null
        };
    };

    RTG.cleanMedia = function (x) {
        const media = RTG.newMedia();
        if (!x || typeof x !== 'object') return media;
        media.fans = whole(x.fans, 0, 100, media.fans);
        media.racing = whole(x.racing, 0, TUNING.racingMax, -1);
        media.charm = whole(x.charm, 0, TUNING.charmMax, -1);
        if (media.racing < 0 || media.charm < 0 || media.racing + media.charm !== media.fans) {
            media.racing = Math.round(media.fans * TUNING.racingMax / 100);
            media.charm = media.fans - media.racing;
        }
        if (Array.isArray(x.asked)) {
            media.asked = x.asked.filter(function (id, i, all) { return (knownId(QUESTION, id) || knownId(MEETING, id)) && all.indexOf(id) === i; });
        }
        TRAITS.forEach(function (trait) {
            const count = own(x.traits, trait) ? whole(x.traits[trait], 0, 9999, 0) : 0;
            if (count) media.traits[trait] = count;
        });
        Object.keys(OLD_TRAITS).forEach(function (trait) {
            const count = own(x.traits, trait) ? whole(x.traits[trait], 0, 9999, 0) : 0;
            if (count) countTrait(media, trait, count);
        });
        RTG.SPONSORS.forEach(function (row) {
            const level = own(x.loyalty, row.id) ? whole(x.loyalty[row.id], 0, 3, 0) : 0;
            if (level) media.loyalty[row.id] = level;
            const record = own(x.record, row.id) ? whole(x.record[row.id], 1 - TUNING.missesPerLoyalty, TUNING.goalsPerLoyalty - 1, 0) : 0;
            if (record) media.record[row.id] = record;
        });
        if (Array.isArray(x.sponsors)) media.sponsors = tidyContracts(x.sponsors);
        if (Array.isArray(x.partners)) {
            media.partners = x.partners.filter(function (id) { return knownId(SPONSOR, id); }).slice(0, 3);
        }
        Object.keys(media.news).forEach(function (key) {
            media.news[key] = own(x.news, key) ? knownId(SPONSOR, x.news[key]) : null;
        });
        media.best = Math.max(RTG.fanLevel(media.fans).index, whole(x.best, 0, 5, 0));
        media.levelUp = whole(x.levelUp, 0, 5, null);
        media.lastMagazine = knownId(MAGAZINE, x.lastMagazine);
        media.races = whole(x.races, 0, 99999, 0);
        media.quiet = whole(x.quiet, 0, 99999, 0);
        media.visit = x.visit === true;
        media.lastKind = VISITORS.some(function (visitor) { return visitor.kind === x.lastKind; }) ? x.lastKind : null;
        media.promise = cleanPromise(x.promise);
        media.settled = cleanPromise(x.settled);
        if (media.settled) media.settled.kept = x.settled.kept === true;
        return media;
    };

    function countTrait(media, trait, count) {
        const known = OLD_TRAITS[trait] || trait;
        media.traits[known] = (media.traits[known] || 0) + count;
    }

    // Reward and cost always come from TUNING, so a saved game cannot ask for more.
    function cleanPromise(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const rival = raw.type === 'beat' && RTG.DRIVERS.find(function (row) { return row.id === raw.rivalId; });
        const place = raw.type === 'place' ? whole(raw.place, 1, 7, 0) : 0;
        if (!rival && !place) return null;
        return {
            type: raw.type, rivalId: rival ? rival.id : null, rivalName: rival ? rival.name : '', place: place || null,
            label: rival ? 'BEAT ' + rival.name.toUpperCase() : place === 1 ? 'WIN THE NEXT RACE' : 'FINISH IN THE TOP ' + place,
            win: TUNING.promiseWin, lose: TUNING.promiseLose
        };
    }

    function cleanContract(raw) {
        if (!raw || typeof raw !== 'object' || !knownId(SPONSOR, raw.sponsorId)) return null;
        const row = SPONSOR[raw.sponsorId];
        const classId = whole(raw.classId, 0, 9, row.minClass);
        const main = raw.main === true;
        const type = main ? MAIN_GOAL[row.goal] : row.goal;
        const most = RTG.CLASSES[classId].prize[0]; // no honest contract pays more than the win itself
        return {
            sponsorId: row.id, classId: classId, main: main, deal: row.deal,
            basePay: whole(raw.basePay, 0, most, 0),
            goal: { type: type, text: GOALS[type].text(classId) },
            bonusPay: whole(raw.bonusPay, 0, most, 0),
            dislikes: dislikesOf(row, classId),
            loyalty: whole(raw.loyalty, 0, 3, 0)
        };
    }

    // Valid contracts only: each sponsor once, one main sponsor, which stands first, and no more than there are slots.
    // A second main offer is not lost: it becomes an ordinary contract, with the goal and pay of the next free slot.
    function tidyContracts(list) {
        const result = [];
        list.forEach(function (raw) {
            let contract = cleanContract(raw);
            if (!contract || result.some(function (row) { return row.sponsorId === contract.sponsorId; })) return;
            const slots = RTG.sponsorSlots(contract.classId);
            if (result.length >= slots) return;
            if (contract.main && result.some(function (row) { return row.main; })) {
                const shares = TUNING.slotShare[slots];
                const part = shares[result.length] / shares[0];
                contract = cleanContract(Object.assign({}, contract, {
                    main: false, basePay: roundMoney(contract.basePay * part), bonusPay: roundMoney(contract.bonusPay * part)
                }));
            }
            result.push(contract);
        });
        return result.sort(function (a, b) { return Number(b.main) - Number(a.main); });
    }

    function loyaltyOf(media, sponsorId) { return media.loyalty[sponsorId] || 0; }

    // Counts goals met and missed: record goes up from 0 with every goal met and down with every miss.
    // Returns the change in loyalty: 1, 0 or -1.
    function judge(media, sponsorId, happy) {
        const before = media.record[sponsorId] || 0;
        const now = happy ? Math.max(0, before) + 1 : Math.min(0, before) - 1;
        const step = now >= TUNING.goalsPerLoyalty ? 1 : now <= -TUNING.missesPerLoyalty ? -1 : 0;
        if (step) delete media.record[sponsorId];
        else media.record[sponsorId] = now;
        const was = loyaltyOf(media, sponsorId);
        const level = Math.max(0, Math.min(3, was + step));
        if (level) media.loyalty[sponsorId] = level;
        else delete media.loyalty[sponsorId];
        return level - was;
    }

    // Adds fans to one source ('racing' or 'charm') and returns the change that the player sees.
    function addFans(media, source, amount) {
        const max = source === 'racing' ? TUNING.racingMax : TUNING.charmMax;
        const slowdown = source === 'racing' ? TUNING.racingSlowdown : TUNING.charmSlowdown;
        const before = media.fans;
        let step = amount;
        if (amount > 0) step = Math.max(1, Math.round(amount * (1 - slowdown * media[source] / max)));
        // Once the charm is gone, a bad answer drives away those who came for the racing.
        const rest = source === 'charm' ? Math.min(0, media.charm + step) : 0;
        media[source] = Math.max(0, Math.min(max, media[source] + step));
        media.racing = Math.max(0, media.racing + rest);
        noteLevel(media);
        return media.fans - before;
    }

    // An exact number of fans, whichever source has room for them.
    function moveFans(media, amount) {
        const charm = Math.max(0, Math.min(TUNING.charmMax, media.charm + amount));
        const rest = amount - (charm - media.charm);
        media.charm = charm;
        media.racing = Math.max(0, Math.min(TUNING.racingMax, media.racing + rest));
        noteLevel(media);
    }

    function noteLevel(media) {
        media.fans = media.racing + media.charm;
        const level = RTG.fanLevel(media.fans).index;
        // Two changes after one race may each reach a level; the screen shows the higher one.
        if (level > media.best) media.levelUp = media.best = level;
    }

    // After RTG.fansAfterRace and before RTG.settleSponsors: was the promise from the last interview kept?
    // promise is null if there was none, or if the result does not say.
    RTG.settlePromise = function (oldMedia, ctx) {
        const media = RTG.cleanMedia(oldMedia);
        const c = cleanContext(ctx);
        const promise = media.promise;
        media.promise = null;
        media.settled = null;
        const rivalPlace = promise && promise.type === 'beat' && own(c.places, promise.rivalName) ? whole(c.places[promise.rivalName], 1, 8, null) : null;
        if (!promise || (promise.type === 'beat' && rivalPlace === null)) return { media: media, promise: null, kept: null, fansChange: 0 };

        const kept = !c.retired && c.position <= (promise.type === 'beat' ? rivalPlace - 1 : promise.place);
        const before = media.fans;
        moveFans(media, kept ? promise.win : -promise.lose);
        media.settled = Object.assign({}, promise, { kept: kept });
        // The press wants to talk about it, so any other visitor waits for the next race.
        if (media.visit) media.quiet = TUNING.meetingGap;
        media.visit = false;
        return { media: media, promise: promise, kept: kept, fansChange: media.fans - before };
    };

    RTG.fansAfterRace = function (oldMedia, ctx) {
        const media = RTG.cleanMedia(oldMedia);
        const c = cleanContext(ctx);
        let amount = TUNING.raceFans[c.position - 1];
        const fights = Number(SITUATIONS.comeback.test(c) || SITUATIONS.charge.test(c)) +
            Number(SITUATIONS.giant.test(c)) + Number(SITUATIONS.wreck.test(c));
        amount += Math.min(TUNING.underdogMost, fights * TUNING.underdogFans);
        if (c.outcome) amount += TUNING.outcomeFans[c.outcome];
        addFans(media, 'racing', amount);
        // Decided here, once per race, so that a skipped meeting does not come back after the next race.
        media.races++;
        media.quiet++;
        const random = randomFrom([media.races, media.fans, media.asked.length, c.position].join(), 'visit');
        media.visit = media.quiet >= TUNING.meetingGap && random() < TUNING.meetingChance;
        if (media.visit) media.quiet = 0;
        return media;
    };

    // ------------------------------------------------------------------ INTERVIEWS
    // How well an answer goes down with a magazine's readers.
    function gentle(fans, c, media) {
        if (media.races <= 3) return Math.max(fans, 0 - TUNING.firstCupLoss);
        return c.classId <= TUNING.gentleClass ? Math.max(fans, -TUNING.gentleLoss) : fans;
    }

    function toneScore(magazine, trait) {
        if (magazine.likes[0] === trait) return TUNING.tone.first;
        if (magazine.likes[1] === trait) return TUNING.tone.second;
        return magazine.dislikes.indexOf(trait) >= 0 ? TUNING.tone.dislike : TUNING.tone.neutral;
    }

    // The rows ({ question, weight }) that are still new. If everything has been asked, those asked the longest ago.
    function notAskedLately(rows, media) {
        const fresh = rows.filter(function (row) { return media.asked.indexOf(row.question.id) < 0; });
        if (fresh.length) return fresh;
        const ids = media.asked.filter(function (id) { return rows.some(function (row) { return row.question.id === id; }); });
        const oldest = ids.slice(0, Math.max(1, Math.ceil(ids.length / 3)));
        return rows.filter(function (row) { return oldest.indexOf(row.question.id) >= 0; });
    }

    // key: which of the question's answers it is, because the order changes every time.
    function shuffledAnswers(question, random, show) {
        const order = [0, 1, 2];
        for (let i = 2; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            const swap = order[i];
            order[i] = order[j];
            order[j] = swap;
        }
        return order.map(function (key) {
            const answer = question.answers[key];
            return { text: show(answer.text), trait: answer.trait, key: key };
        });
    }

    // The promise in an answer, or null if it is out of reach or cannot be judged in the next race.
    // After the third race the class or the field changes, so nothing is promised then.
    function promiseFor(kind, c) {
        if (!kind || c.outcome || c.raceInCup === 2) return null;
        if (kind === 'beat') {
            const rival = RTG.DRIVERS.find(function (row) { return row.name === c.aheadName; });
            return rival ? cleanPromise({ type: 'beat', rivalId: rival.id }) : null;
        }
        const place = kind === 'better' ? c.position - 1 : kind;
        const reach = c.position - place;
        // A winner may promise to win again.
        const fair = (reach >= 1 && reach <= 2) || (place === 1 && c.position === 1);
        return fair ? cleanPromise({ type: 'place', place: place }) : null;
    }

    // Can this question be asked about this race? Every fact and promise in it must be there.
    function fits(question, c, media, values) {
        return question.needs.every(function (key) { return own(values, key) && values[key] !== null; }) &&
            question.only.every(function (key) { return ONLY[key](c, media); }) &&
            question.answers.every(function (answer) { return !answer.promise || promiseFor(answer.promise, c); });
    }

    // The sponsor that a question is about, if any.
    function sponsorOf(question, media) {
        return question.story === 'sponsorMet' ? media.news.met : question.story === 'sponsorMissed' ? media.news.missed : null;
    }

    // A question about the most remarkable thing in the race, or null if nothing is known about it.
    RTG.pressQuestion = function (ctx, oldMedia, seed) {
        const c = cleanContext(ctx);
        const media = RTG.cleanMedia(oldMedia);
        const random = randomFrom(seed, 'question');
        const lately = media.asked.slice(-TUNING.restQuestions);
        const last = lately[lately.length - 1];
        const lastStory = last && own(QUESTION, last) ? QUESTION[last].story : '';
        let chosen = null;
        QUESTIONS.forEach(function (question) {
            const score = STORIES[question.story].score(c, media);
            const sponsorId = sponsorOf(question, media);
            if (!score || !fits(question, c, media, facts(c, media, sponsorId))) return;
            // The best story wins, unless it has been told lately. A little chance decides between equals.
            let points = score + random() * 4;
            const rest = lately.indexOf(question.id);
            if (rest >= 0) points -= 200 - 5 * (lately.length - rest);
            else if (media.asked.indexOf(question.id) >= 0) points -= 12;
            if (question.story === lastStory && score < 90) points -= 12;
            question.magazines.forEach(function (id) {
                if (c.classId < MAGAZINE[id].minClass || c.classId > MAGAZINE[id].maxClass) return;
                const total = points + random() + (question.voices.indexOf(id) >= 0 ? 3 : 0) - (id === media.lastMagazine ? 2 : 0);
                if (!chosen || total > chosen.points) chosen = { question: question, magazineId: id, sponsorId: sponsorId, points: total };
            });
        });
        if (!chosen) return null;

        const question = chosen.question;
        const show = function (text) { return fill(text, c, chosen.sponsorId, media); };
        const answers = shuffledAnswers(question, random, show);
        answers.forEach(function (answer) {
            const promise = promiseFor(question.answers[answer.key].promise, c);
            if (promise) answer.promise = promise;
        });
        const used = STORIES[question.story].uses.concat((question.text.match(/\{\w+\}/g) || []).map(function (word) { return FACT_OF[word.slice(1, -1)]; }));
        return {
            id: question.id, magazineId: chosen.magazineId, sponsorId: chosen.sponsorId, text: show(question.text), answers: answers,
            facts: used.filter(function (fact, i) { return fact && used.indexOf(fact) === i; })
        };
    };

    RTG.answerPress = function (asked, answerIndex, ctx, oldMedia, seed) {
        const media = RTG.cleanMedia(oldMedia);
        const c = cleanContext(ctx);
        const nothing = { media: media, fansChange: 0, moneyChange: 0, loyaltyChange: 0, headline: '', reaction: '' };
        media.levelUp = null;
        if (asked && knownId(MEETING, asked.id)) return answerMeeting(asked, answerIndex, c, media, seed, nothing);
        if (!asked || !knownId(QUESTION, asked.id) || !knownId(MAGAZINE, asked.magazineId)) return nothing;
        const source = QUESTION[asked.id];
        const magazine = MAGAZINE[asked.magazineId];
        media.asked = media.asked.filter(function (id) { return id !== source.id; }).concat(source.id);
        media.lastMagazine = magazine.id;
        media.promise = null;

        const shown = Array.isArray(asked.answers) ? asked.answers[answerIndex] : null;
        const answer = shown ? source.answers[shown.key] : null;
        if (!answer) return nothing; // skipped

        let score = toneScore(magazine, answer.trait);
        // Big words sound a little hollow right after a bad day.
        if (answer.trait === 'bold' && score > 1 && (c.position >= 7 || c.outcome === 'demoted')) score--;
        countTrait(media, answer.trait, 1);
        media.promise = promiseFor(answer.promise, c);
        // A sponsor who dislikes the attitude takes it as a missed goal.
        media.partners.forEach(function (id) {
            if (SPONSOR[id].hates === answer.trait) judge(media, id, false);
        });
        const change = addFans(media, 'charm', gentle(score, c, media));
        const mood = score > 0 ? 'good' : score < 0 ? 'poor' : 'fine';
        return {
            media: media,
            fansChange: change,
            moneyChange: 0,
            loyaltyChange: 0,
            headline: fill(answer.headline, c, asked.sponsorId, media).toUpperCase(),
            reaction: pick(magazine.reactions[mood], randomFrom(seed, 'answer'))
        };
    };

    // ------------------------------------------------------------------ MEETINGS, THE RULES
    // Who speaks for which sponsors. Gordon Slant speaks for all the others.
    const BOSSES = {
        krona: ['rustex', 'bertil', 'pirates', 'rivet', 'grim', 'debt', 'static', 'inferno', 'gasket'],
        kvitto: ['saints', 'arc', 'eye', 'hour', 'boiler']
    };
    function bossOf(sponsorId) {
        return Object.keys(BOSSES).find(function (id) { return BOSSES[id].indexOf(sponsorId) >= 0; }) || 'slant';
    }

    // Who stands there, or null if this visitor has no business with the player today.
    // Returns { who: { id, name, title, look }, sponsorId }.
    function visitorFor(meeting, c, media) {
        const visitor = VISITOR[meeting.visitorId];
        if (c.classId < visitor.classes[0] || c.classId > visitor.classes[1]) return null;
        if (visitor.kind === 'rival') {
            const driver = RTG.DRIVERS.find(function (row) { return row.name === c.rivalName; });
            if (!driver || (driver.aggression >= 0.6 ? 'hot' : 'cool') !== visitor.id) return null;
            return { who: { id: driver.id, name: driver.name, title: driver.nick, look: driver.look }, sponsorId: null };
        }
        let sponsorId = null;
        if (visitor.kind === 'boss') {
            sponsorId = media.news[meeting.when] || (meeting.when === 'any' ? media.partners[0] : null);
            if (!sponsorId || bossOf(sponsorId) !== visitor.id) return null;
        }
        return { who: { id: visitor.id, name: visitor.name, title: fill(visitor.title, c, sponsorId), look: visitor.look }, sponsorId: sponsorId };
    }

    // Somebody other than a journalist, or null (then ask RTG.pressQuestion). Call it after RTG.fansAfterRace and
    // RTG.settleSponsors. Same shape as a press question, with kind and who instead of a magazine.
    // money: what the player has now. Nobody can take more than that.
    RTG.encounter = function (ctx, oldMedia, money, seed) {
        const c = cleanContext(ctx);
        const media = RTG.cleanMedia(oldMedia);
        if (!media.visit) return null;
        const cash = whole(Math.floor(money), 0, 1e9, 0);
        const random = randomFrom(seed, 'meeting');
        const rows = [];
        MEETINGS.forEach(function (meeting) {
            const situation = situationOf(meeting.when);
            if (!situation.test(c, media, cash)) return;
            if (c.outcome && meeting.when !== c.outcome) return;    // up, down or staying is the news of the day, not small talk
            const visit = visitorFor(meeting, c, media);
            if (!visit) return;
            const again = VISITOR[meeting.visitorId].kind === media.lastKind ? 0.2 : 1;
            rows.push({ question: meeting, visit: visit, weight: Math.min(6, situation.weight) * again });
        });
        if (!rows.length) return null;
        const chosen = pickWeighted(notAskedLately(rows, media), random);
        const meeting = chosen.question;
        return {
            id: meeting.id, kind: VISITOR[meeting.visitorId].kind, who: chosen.visit.who, magazineId: null,
            sponsorId: chosen.visit.sponsorId, money: cash, text: fill(meeting.text, c, chosen.visit.sponsorId),
            answers: shuffledAnswers(meeting, random, function (text) { return fill(text, c, chosen.visit.sponsorId, media); })
        };
    };

    // What a result is worth to the player, in percent of the prize for 5th place. Decides the reaction.
    function worth(result) { return result.money + 2 * result.fans + 4 * result.loyalty; }

    function answerMeeting(asked, answerIndex, c, media, seed, nothing) {
        const meeting = MEETING[asked.id];
        const visitor = VISITOR[meeting.visitorId];
        media.asked = media.asked.filter(function (id) { return id !== meeting.id; }).concat(meeting.id);
        media.lastKind = visitor.kind;
        media.visit = false;
        const shown = Array.isArray(asked.answers) ? asked.answers[answerIndex] : null;
        const answer = shown ? meeting.answers[shown.key] : null;
        if (!answer) return nothing;

        const random = randomFrom(seed, 'meeting answer');
        const result = answer.lose && random() >= answer.chance ? answer.lose : answer.win;
        countTrait(media, answer.trait, 1);
        const sum = result.money ? roundMoney(RTG.CLASSES[c.classId].prize[4] * Math.abs(result.money) / 100) : 0;
        const moneyChange = result.money < 0 ? 0 - Math.min(sum, whole(asked.money, 0, 1e9, 0)) : sum;
        let loyaltyChange = 0;
        const sponsorId = knownId(SPONSOR, asked.sponsorId);
        if (sponsorId && result.loyalty) {
            const was = loyaltyOf(media, sponsorId);
            const now = Math.max(0, Math.min(3, was + result.loyalty));
            if (now) media.loyalty[sponsorId] = now;
            else delete media.loyalty[sponsorId];
            loyaltyChange = now - was;
        }
        const fansChange = result.fans ? addFans(media, 'charm', gentle(result.fans, c, media)) : 0;
        const mood = worth(result) > 0 ? 'good' : worth(result) < -4 ? 'poor' : 'fine';
        return {
            media: media, fansChange: fansChange, moneyChange: moneyChange || 0, loyaltyChange: loyaltyChange,
            headline: fill(result.headline, c, sponsorId, media).toUpperCase(),
            reaction: pick(visitor.reactions[mood], random)
        };
    }

    // ------------------------------------------------------------------ CONTRACTS
    RTG.sponsorSlots = function (classId) { return classId >= 7 ? 3 : classId >= 3 ? 2 : 1; };

    // Offers for the next free slot; contracts already in media.sponsors count as signed for this championship.
    // If the list is full, it is left over from the last championship and the offers start from the first slot.
    // Goals about the finishing place, hard to easy. Beating the last race counts as easier than the top three.
    const GOAL_EASE = { win: 1, podium: 2, climb: 3, top4: 4, top5: 5, top6: 6 };

    RTG.sponsorOffers = function (oldMedia, rawClassId, seed) {
        const media = RTG.cleanMedia(oldMedia);
        const classId = whole(rawClassId, 0, 9, 0);
        const slots = RTG.sponsorSlots(classId);
        const signed = media.sponsors.length < slots ? media.sponsors : [];
        const main = classId >= 3 && !signed.some(function (contract) { return contract.main; });
        const random = randomFrom(seed, 'offers' + signed.length);

        // What the player is known for attracts sponsors who like that.
        const fame = TRAITS.slice().sort(function (a, b) { return (media.traits[b] || 0) - (media.traits[a] || 0); })[0];
        const free = [];
        RTG.SPONSORS.forEach(function (row) {
            const loyal = loyaltyOf(media, row.id);
            if (classId < row.minClass - loyal || classId > row.maxClass + loyal) return; // old friends travel along
            if (signed.some(function (contract) { return contract.sponsorId === row.id; })) return;
            if (!armed(classId) && row.goal === 'hits') return; // no weapons down there
            free.push({
                sponsor: row, loyal: loyal, need: Math.max(0, row.fansNeeded - loyal * TUNING.loyaltyFans),
                weight: (1 + row.fansNeeded / 20) * (1 + loyal) * (media.traits[fame] && row.likes === fame ? 1.6 : 1)
            });
        });
        let pool = free.filter(function (row) { return row.need <= media.fans; });
        if (pool.length < 2) pool = free.slice().sort(function (a, b) { return a.need - b.need; }).slice(0, 2);

        const share = TUNING.slotShare[slots][Math.min(slots - 1, signed.length)];
        const offerOf = function (row) { return makeOffer(row, media, classId, main, share); };
        // Never pays less, and its goal is met whenever the other one is.
        function beats(a, b) {
            const x = offerOf(a), y = offerOf(b), rank = GOAL_EASE[a.sponsor.goal], other = GOAL_EASE[b.sponsor.goal];
            const easy = a.sponsor.goal === b.sponsor.goal || rank && other && rank >= other;
            return easy && x.basePay >= y.basePay && x.basePay + x.bonusPay >= y.basePay + y.bonusPay;
        }
        const chosen = [];
        function take(list) {
            const row = pickWeighted(list, random);
            chosen.push(row);
            pool.splice(pool.indexOf(row), 1);
        }
        const friends = pool.filter(function (row) { return row.loyal >= 2; });
        if (friends.length) take(friends);
        while (chosen.length < 3 && pool.length) {
            // The last offer brings in the other kind of deal if it is missing, so there is a real choice.
            const same = chosen.length === 2 && chosen[0].sponsor.deal === chosen[1].sponsor.deal;
            const others = same ? pool.filter(function (row) { return row.sponsor.deal !== chosen[0].sponsor.deal; }) : [];
            const list = others.length ? others : pool;
            // Two offers of which one is better in every way are no choice.
            const fair = list.filter(function (row) { return chosen.every(function (old) { return !beats(old, row) && !beats(row, old); }); });
            take(fair.length ? fair : list);
        }
        return chosen.map(offerOf);
    };

    function makeOffer(row, media, classId, main, share) {
        const fame = (media.fans * 0.7 + Math.min(media.fans, row.sponsor.fansNeeded) * 0.3) / 100;
        const value = RTG.CLASSES[classId].prize[4] * share * (TUNING.valueBase + TUNING.valueFame * fame) *
            (1 + TUNING.loyaltyPay * row.loyal);
        const split = TUNING.deal[row.sponsor.deal];
        return cleanContract({
            sponsorId: row.sponsor.id, classId: classId, main: main, loyalty: row.loyal,
            basePay: roundMoney(value * split.base), bonusPay: roundMoney(value * split.bonus)
        });
    }

    // Replaces all contracts. Also used between slots, with everything picked so far.
    RTG.signSponsors = function (oldMedia, offers) {
        const media = RTG.cleanMedia(oldMedia);
        media.sponsors = tidyContracts(Array.isArray(offers) ? offers : []);
        return media;
    };

    // Income from one contract for one race. upset: the driver did something the sponsor pays less for.
    RTG.sponsorPay = function (raw, ctx) {
        const contract = cleanContract(raw);
        if (!contract) return { base: 0, bonus: 0, goalMet: false, upset: false };
        const c = cleanContext(ctx);
        const upset = contract.dislikes.some(function (row) {
            return (row.type === 'weapons' && c.hitsGiven > 0) || (row.type === 'crash' && c.damage >= crashLimit(c.classId));
        });
        const goalMet = GOALS[contract.goal.type].test(c);
        return {
            base: upset ? roundMoney(contract.basePay * TUNING.upsetPay) : contract.basePay,
            bonus: goalMet ? contract.bonusPay : 0,
            goalMet: goalMet,
            upset: upset
        };
    };

    // Pays out after a race, updates loyalty, and ends the contracts after the third race.
    RTG.settleSponsors = function (oldMedia, ctx) {
        const media = RTG.cleanMedia(oldMedia);
        const c = cleanContext(ctx);
        media.partners = media.sponsors.map(function (contract) { return contract.sponsorId; });
        media.news = { met: null, missed: null, loyal: null };
        const payments = media.sponsors.map(function (contract) {
            const id = contract.sponsorId;
            const pay = RTG.sponsorPay(contract, c);
            const step = judge(media, id, pay.goalMet && !pay.upset);
            const news = pay.goalMet ? 'met' : 'missed';
            media.news[news] = media.news[news] || id; // the main sponsor comes first
            if (loyaltyOf(media, id) >= 2) media.news.loyal = media.news.loyal || id;
            let note = pay.goalMet ? 'GOAL MET' : 'GOAL MISSED';
            if (pay.upset) note = 'HALF PAY';
            else if (step > 0) note = 'LOYALTY UP';
            else if (step < 0) note = 'LOYALTY DOWN';
            return { sponsorId: id, base: pay.base, bonus: pay.bonus, goalMet: pay.goalMet, note: note };
        });
        if (c.raceInCup === 2) media.sponsors = [];
        return { media: media, payments: payments };
    };
})(typeof window !== 'undefined' ? window : globalThis);
