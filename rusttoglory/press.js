/*
 * RUST TO GLORY - press and sponsors: magazines, interviews, fans and sponsor contracts. No DOM, works in Node.
 *
 * How the parts are meant to be called in a career:
 *   new championship   once per slot: offers = RTG.sponsorOffers(media, classId, seed); the player picks one;
 *                      media = RTG.signSponsors(media, everything picked so far). The next call then offers
 *                      sponsors for the next slot. From class 3 the first slot is the main sponsor.
 *   after each race    RTG.fansAfterRace, RTG.settlePromise, RTG.settleSponsors (pay and loyalty), RTG.pressQuestion, RTG.answerPress.
 *                      An answerIndex of -1 skips the interview: no change, but the question is not asked again.
 *                      RTG.settleFeud goes with RTG.settlePromise; RTG.rivalTalk gives the line that a feuding or friendly rival says before a race.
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

        // A feud with a named rival, started by an answer: who ends higher in the table of this championship?
        // No cost in the first championship ever, and at most gentleLoss up to gentleClass.
        feudWin: 3,
        feudLose: 3,

        // A question does not come back for this many interviews.
        restQuestions: 14,
        // A story that was told in one of the last few interviews waits, if there is another good one.
        restStories: 3,
        // A hopeless reporter: earliest after so many ordinary interviews, then with this chance. Answers move few fans.
        foolGap: 2,
        foolChance: 0.6,
        foolLoss: 2,
        foolWin: 3,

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

    // Two reporters who come unprepared: Folke does not check the results, Milo is new and does not know the sport. hopeless: they ask only the questions marked as BLUNDERS.
    // The faces are painted already, on the sheet people3 in art.js.
    RTG.MAGAZINES.push(
        {
            id: 'facts', name: 'Fast Facts', tagline: 'First with the news', minClass: 0, maxClass: 9, hopeless: true,
            likes: ['humble', 'spicy'], dislikes: ['bold'],
            journalist: { name: 'Folke Felskriv', look: { pic: 'mechanic2' } },
            style: { kind: 'paper', colors: ['#335577', '#dd8822'] },
            reactions: {
                good: ['Folke still prints it wrong. Your fans know the result and like your answer.'],
                fine: ['Folke prints it wrong. Your fans know better.'],
                poor: ['Folke prints it wrong, and your answer sounds like big talk.']
            }
        },
        {
            id: 'soup', name: 'Town Post', tagline: 'News for everybody', minClass: 0, maxClass: 9, hopeless: true,
            likes: ['funny', 'humble'], dislikes: ['spicy'],
            journalist: { name: 'Milo Måltid', look: { pic: 'mechanic3' } },
            style: { kind: 'club', colors: ['#7a4a1c', '#e8c070'] },
            reactions: {
                good: ['Milo misunderstands it, but the readers like you.'],
                fine: ['Milo misunderstands it. The readers turn the page.'],
                poor: ['Milo misunderstands it. The readers wanted a friendly answer.']
            }
        }
    );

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
        // Places won or lost between the start and the end of the first lap.
        goodStart: { uses: ['position', 'startPosition', 'lapPositions'], score: function (c) { return firstLapGain(c) >= 3 ? 76 : 0; } },
        badStart: { uses: ['position', 'startPosition', 'lapPositions'], score: function (c) { return firstLapGain(c) <= -3 ? 70 : 0; } },
        next: { uses: ['position'], score: function (c) { return !c.outcome && c.raceInCup < 2 ? 66 : 0; } },
        blunder: { uses: [], score: function () { return 0; } }, // see foolishQuestion
        // Nobody pays a beginner. The first sponsor is asked about once.
        poor: { uses: ['position'], score: function (c, m) { return c.classId <= 1 && !m.partners.length && !c.outcome && c.position <= 3 ? 75 : 0; } },
        firstSponsor: {
            uses: ['sponsor'],
            score: function (c, m) { return c.classId === 2 && m.partners.length && !c.outcome && !m.asked.some(function (id) { return id.indexOf('firstSponsor.') === 0; }) ? 84 : 0; }
        },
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
        lastPassed: { uses: ['position'], score: function (c) { return c.passedName && c.passedName === c.behindName ? 83 : 0; } },
        lastLost: { uses: ['position'], score: function (c) { return c.lostToName && c.lostToName === c.aheadName && !c.retired ? 83 : 0; } },
        feudWon: { uses: ['cupPlace'], score: function (c, m) { return m.duel && m.duel.won ? 97 : 0; } },
        feudLost: { uses: ['cupPlace'], score: function (c, m) { return m.duel && !m.duel.won ? 97 : 0; } },
        feudOn: { uses: ['cupPlace'], score: function (c, m) { return m.feud && c.raceInCup === 1 && feudPlace(c, m) ? 86 : 0; } },
        bigWords: {
            uses: ['position'],
            score: function (c, m) { return m.said && !c.retired && m.said.trait !== 'humble' && c.position >= 7 ? 86 : 0; }
        },
        smallWords: {
            uses: ['position'],
            score: function (c, m) { return m.said && m.said.trait === 'humble' && (c.position === 1 || (c.position <= 3 && m.said.place >= 6)) ? 81 : 0; }
        },
        friend: { uses: ['position'], score: function (c, m) { return !c.retired && neighbour(c, m, 'friend') ? 78 : 0; } },
        enemy: { uses: ['position'], score: function (c, m) { return !c.retired && !m.feud && (neighbour(c, m, 'won') || neighbour(c, m, 'lost')) ? 78 : 0; } },
        // The driver just behind, or just ahead, has something to say about it.
        sour: {
            uses: ['position'],
            score: function (c) { return c.position <= 3 && c.behindName && c.gapBehind !== null ? c.position === 1 ? 74 : 63 : 0; }
        },
        proud: { uses: ['position'], score: function (c) { return !c.retired && c.aheadName && c.gapAhead !== null ? c.position <= 3 ? 64 : 63 : 0; } },
        wide: { uses: [], score: function (c) { return c.wideName ? 72 : 0; } },
        // Boll near the front in the rain: whoever won, everybody talks about that.
        wet: { uses: [], score: function (c) { return bollInRain(c) ? 98 : 0; } },
        boll: { uses: ['position'], score: function (c) { return !c.retired && (driverNamed(c.aheadName) || {}).id === RTG.BOLL.id && !bollInRain(c) ? 99 : 0; } },
        contact: { uses: ['carCrashes'], score: function (c) { return !c.retired && c.carCrashes > 0 && c.crasherName ? 69 : 0; } },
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
        last: { uses: ['position'], score: function (c) { return c.position === RTG.fieldSize(c.classId) && !c.retired ? 62 : 0; } },
        rescues: { uses: ['rescues'], score: function (c) { return c.rescues >= 2 && !c.retired ? 61 : 0; } },
        comeback: { uses: ['position', 'previousPosition'], score: function (c) { return SITUATIONS.comeback.test(c) ? 60 : 0; } },
        slump: { uses: ['position', 'previousPosition'], score: function (c) { return !c.retired && c.previousPosition !== null && c.position - c.previousPosition >= 3 ? 59 : 0; } },
        podium: { uses: ['position'], score: function (c) { return c.position === 2 || c.position === 3 ? 58 : 0; } },
        leader: { uses: ['cupPlace'], score: function (c) { return !c.outcome && c.raceInCup === 1 && c.cupPlace === 1 ? 79 : 0; } },
        title: {
            uses: ['cupPlace'],
            score: function (c) { return !c.outcome && c.raceInCup === 1 && c.cupPlace >= 2 && c.cupPlace <= 4 && c.tableGap >= 1 && c.tableGap <= 5 ? 77 : 0; }
        },
        danger: { uses: ['cupPlace'], score: function (c) { return !c.outcome && c.classId >= 3 && c.raceInCup === 1 && c.cupPlace >= 7 ? 74 : 0; } },
        hitBy: { uses: ['hitsTaken'], score: function (c) { return c.classId >= 2 && c.hitByName && c.hitByTimes >= 2 ? 76 : 0; } },
        victim: { uses: ['hitsGiven'], score: function (c) { return c.classId >= 2 && c.victimName && c.victimTimes >= 2 ? 70 : 0; } },
        took: { uses: ['hitsTaken'], score: function (c) { return c.classId >= 2 && c.hitsTaken >= 3 ? 54 : 0; } },
        gave: { uses: ['hitsGiven'], score: function (c) { return c.classId >= 2 && c.hitsGiven >= 2 ? 53 : 0; } },
        middle: { uses: ['position'], score: function (c) { return c.position === 4 || c.position === 5 ? 50 : 0; } },
        lower: { uses: ['position'], score: function (c) { return (c.position === 6 || c.position === 7) && !c.retired ? 50 : 0; } },
        sponsorMissed: { uses: ['sponsor'], score: function (c, m) { return m.news.missed ? 61 : 0; } },
        sponsorMet: { uses: ['sponsor'], score: function (c, m) { return m.news.met ? 61 : 0; } }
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

    function driverNamed(full) { return full ? RTG.DRIVERS.find(function (row) { return row.name === full; }) || null : null; }
    function driverWith(id) { return id ? RTG.DRIVERS.find(function (row) { return row.id === id; }) || null : null; }

    // The number of the race of this class, for RTG.getTrack.
    function raceOf(c) { return c.classId * 3 + c.raceInCup; }

    // Places won (or lost, below 0) between the start and the end of the first lap.
    function firstLapGain(c) { return c.startPosition && c.lapPositions.length > 1 && !c.retired ? c.startPosition - c.lapPositions[0] : 0; }

    // The driver one place ahead or behind whom the player knows as a 'friend', or from a feud 'won' or 'lost'.
    function neighbour(c, m, kind) {
        return [c.aheadName, c.behindName].find(function (full) {
            const driver = driverNamed(full);
            return driver && m.known[driver.id] === kind;
        }) || null;
    }

    // Where the rival of the feud is in the table, or null.
    function feudPlace(c, m) {
        const rival = driverWith(m.feud);
        return rival && own(c.tablePlaces, rival.name) ? whole(c.tablePlaces[rival.name], 1, 11, null) : null;
    }

    // ------------------------------------------------------------------ FACTS
    const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    function inWords(n) { return NUMBERS[n] || String(n); }
    function timesInWords(n) { return n === 1 ? 'once' : n === 2 ? 'twice' : inWords(n) + ' times'; }
    function gapInWords(s) {
        if (s === null) return null;
        if (s < 0.05) return 'less than 0.1 seconds';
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
        const people = peopleIn(c, media);
        const names = {};
        Object.keys(people).forEach(function (key) {
            names[key] = people[key] || null;
            names[key + 'First'] = firstName(people[key]);
        });
        return Object.assign(names, {
            behindSour: bollLine(c, c.behindName, 0) || talkOf(c.behindName, 0), aheadProud: bollLine(c, c.aheadName, 1) || talkOf(c.aheadName, 1),
            wideSays: c.wideName ? RTG.bollSays(c.wideLapped ? 'lapped' : 'spin', raceOf(c) + c.attempt, c.cars) : null,
            mateSays: people.mate ? RTG.bollMate(raceOf(c) + c.attempt * 3, bollInRain(c)) : null, wetPlace: bollInRain(c) ? ordinal(bollInRain(c)) : null, wetSays: RTG.bollSays('wet', raceOf(c) + c.attempt),
            tableGap: c.tableGap ? inWords(c.tableGap) + (c.tableGap === 1 ? ' point' : ' points') : null,
            hitByTimes: c.hitByTimes ? timesInWords(c.hitByTimes) : null, victimTimes: c.victimTimes ? timesInWords(c.victimTimes) : null,
            bollPlace: c.position > 1 ? ordinal(c.position - 1) : null,
            wideTimes: c.wideTimes ? timesInWords(c.wideTimes) : null, lastPlace: ordinal(c.cars),
            said: media && media.said ? media.said.text : null,
            driver: c.driverName, start: c.startPosition ? ordinal(c.startPosition) : null,
            firstLap: c.lapPositions.length > 1 ? ordinal(c.lapPositions[0]) : null,
            nextTrack: c.raceInCup < 2 && RTG.getTrack ? RTG.getTrack(raceOf(c) + 1).name : null,
            gain: worst && worst.place > c.position ? inWords(worst.place - c.position) : null,
            pos: ordinal(c.position), prev: c.previousPosition ? ordinal(c.previousPosition) : null,
            table: ordinal(c.cupPlace), tableFirst: firstName(c.tableRivalName), attempt: c.attempt > 1 ? ordinal(c.attempt) : null,
            better: c.position > 2 ? 'top ' + (c.position - 1) : null,
            car: c.carName, track: c.trackName || null,
            GapAhead: capital(gapInWords(c.gapAhead)), gapAhead: gapInWords(c.gapAhead), gapBehind: gapInWords(c.gapBehind), gapWinner: gapInWords(c.gapWinner),
            worst: worst ? ordinal(worst.place) : null, worstLaps: lapsInWords(worst),
            best: best ? ordinal(best.place) : null, bestLaps: lapsInWords(best),
            crashes: c.crashes ? timesInWords(c.crashes) : null, rescues: c.rescues ? timesInWords(c.rescues) : null,
            cutPenalty: c.cutPenalty ? c.cutPenalty + (c.cutPenalty === 1 ? ' second' : ' seconds') : null,
            jokerPenalty: c.jokerPenalty ? c.jokerPenalty + ' seconds' : null,
            hitsTaken: c.hitsTaken ? timesInWords(c.hitsTaken) : null, hitsGiven: c.hitsGiven ? timesInWords(c.hitsGiven) : null,
            sponsor: knownId(SPONSOR, sponsorId) ? SPONSOR[sponsorId].name : null,
            promisedPlace: settled && settled.place > 1 ? 'top ' + settled.place : null
        });
    }

    // Everybody whom a text or an answer can name. {rival} is the full name, {rivalFirst} the first one.
    function peopleIn(c, media) {
        const m = media || { known: {} };
        const feud = driverWith(m.feud);
        return {
            rival: c.rivalName, favourite: c.favouriteName, ahead: c.aheadName, behind: c.behindName, winner: c.winnerName,
            crasher: c.crasherName, hitBy: c.hitByName, victim: c.victimName, wide: c.wideName, wet: bollInRain(c) ? driverWith(RTG.BOLL.id).name : '', mate: (c.wideName || bollInRain(c) && bollInRain(c) < c.places[driverWith(RTG.BOLL.mate.id).name]) && own(c.places, driverWith(RTG.BOLL.mate.id).name) ? driverWith(RTG.BOLL.mate.id).name : '', passed: c.passedName, lostTo: c.lostToName,
            tableRival: c.tableRivalName, table: '', promised: m.settled ? m.settled.rivalName : '',
            feud: m.duel ? m.duel.rivalName : feud ? feud.name : '',
            friend: neighbour(c, m, 'friend'), enemy: neighbour(c, m, 'won') || neighbour(c, m, 'lost')
        };
    }

    // What each driver says after a race with the player: [finished just behind the player, finished just ahead].
    // At most 40 characters, words that a driver would really say, and nothing that the race could prove wrong.
    const TALK = {
        sixten: ['My brakes were bad all day.', 'My brakes were bad. I still beat you.'],
        gunnel: ['I will be here longer than you.', 'You still have a lot to learn.'],
        pekka: ['You were in my way the whole race.', 'You should have let me go earlier.'],
        moa: ['I was tired today. That is all.', 'I was tired, and it was still enough.'],
        bosse: ['You drove on my part of the road.', 'If you want my place, push harder.'],
        colin: ['The judges should look at your race.', 'I followed the rules and beat you.'],
        dolores: ['I attacked too early and lost time.', 'You are too careful to beat me.'],
        baptiste: ['I made one mistake. You were lucky.', 'You were not a problem for me.'],
        nkechi: ['The fans know who is really faster.', 'The fans came to see me, not you.'],
        otto: ['I took every risk. It was not enough.', 'I took more risks than you.'],
        mei: ['My lap times were good. You had luck.', 'My lap times were better than yours.'],
        viktor: ['I will ask the judges about your engine.', 'You need a better car to beat me.'],
        aino: ['I will not make that mistake again.', 'You did not make it difficult.'],
        rocco: ['On a track with more corners, I win.', 'You brake too early in the corners.'],
        zahra: ['That was my place. I want it back.', 'I did not have to drive at my limit.'],
        iron: ['That will not happen a second time.', 'You had no chance to pass me.'],
        'is-hekla': ['I drive better when the road is bad.', 'I was never worried about you.'],
        'ie-cormac': ['I braked too late once. That was it.', 'You are fast, but not fast enough.'],
        'nl-femke': ['You were lucky on the long straights.', 'I was faster on the long straights.'],
        'be-joris': ['My car did not like this track.', 'You lose time on every bump.'],
        'ch-seraina': ['I lost the race at the start.', 'I had a good plan, and it worked.'],
        'at-severin': ['I was careful. That was a mistake.', 'I was faster in every fast corner.'],
        'pl-kalina': ['I will take that place back.', 'I never give a place away.'],
        'cz-radek': ['You pushed too much out there.', 'I can pass without pushing. Can you?'],
        'hu-emese': ['We chose the wrong plan today.', 'My plan was better than yours.'],
        'ro-horia': ['There were not enough corners for me.', 'I saw that you are slow in corners.'],
        'ee-liis': ['Our data says that I was faster.', 'Our data shows where you are slow.'],
        'lv-andris': ['I went sideways too often today.', 'You steer too much. That costs time.'],
        'lt-milda': ['I was faster. I just could not pass.', 'I could go faster if I had to.'],
        'ua-taras': ['A longer race would be better for me.', 'My engine was stronger. That is all.'],
        'gr-danae': ['I lost time in the first laps.', 'I know roads like this better than you.'],
        'pt-duarte': ['I waited too long to attack.', 'I waited for the right moment.'],
        'us-wade': ['I braked too much. That is not like me.', 'You brake too much. I do not.'],
        'ca-harper': ['Sorry, but you gave me no space.', 'Sorry, but I was faster today.'],
        'mx-mateo': ['I will be ready the next time.', 'You will need more speed than that.'],
        'jm-shanelle': ['I never found my rhythm today.', 'I had a good rhythm. You did not.'],
        'cu-yoel': ['My engine is old. That was the problem.', 'My engine is old, and I still beat you.'],
        'br-jaciara': ['In the rain I would be in front.', 'In the rain I am even faster.'],
        'ar-lautaro': ['I drove well. You were just luckier.', 'I drove a perfect race today.'],
        'cl-rayen': ['No excuses. But I will remember this.', 'I was faster. There is nothing to say.'],
        'pe-amaru': ['I stay calm. There are more races.', 'You get nervous when I am near.'],
        'co-valeria': ['I had a slow start. You were lucky.', 'After my good start it was easy.'],
        'au-angus': ['This race was too short for me.', 'I was not even tired after that.'],
        'nz-aroha': ['I was too careful once. Never again.', 'You are too careful in fast corners.'],
        'za-lwazi': ['I tried to pass you everywhere.', 'I found a way past. You did not.'],
        'ke-akinyi': ['I was just getting faster at the end.', 'I am strongest at the end of a race.'],
        'eg-tarek': ['I drove the right line, but too slowly.', 'You do not drive the right line.'],
        'et-selam': ['One more lap, and I pass you.', 'I got faster on every lap.'],
        'jp-akane': ['One bad corner. I will practise it.', 'I practise more than you. It shows.'],
        'kr-dohyun': ['My start was too slow today.', 'My start was better than yours.'],
        'in-kavya': ['On paper I was faster than you.', 'I knew before the race that I am faster.'],
        'np-pasang': ['I need a track with more hills.', 'I did not have to work very hard.'],
        'mn-sarnai': ['There was too little space to pass.', 'You leave too much space. I used it.'],
        'kz-arman': ['My start was good. The rest was not.', 'My start decided it.'],
        'tr-elif': ['Next time I will not brake first.', 'You always brake first. I noticed.'],
        'ge-levan': ['I missed one corner. That was enough.', 'You could not pass me. Nobody could.'],
        'lb-yasmine': ['I was not at my best today.', 'I was not at my best, and I beat you.'],
        'sa-faris': ['I did not think that you were so fast.', 'I did not see you as a danger.'],
        'id-ayu': ['I was too calm at the start.', 'I stayed calm. You did not.'],
        'ph-dante': ['My tyres were finished at the end.', 'I looked after my tyres. You did not.'],
        'th-malee': ['I left too much space in one corner.', 'I gave you no space, and it worked.'],
        'vn-quang': ['I saw a gap, but it was too small.', 'You left a gap, so I used it.'],
        'sn-awa': ['I lost too much time in traffic.', 'I have driven on much harder tracks.'],
        'gh-kwabena': ['I made one small mistake today.', 'You made mistakes. I did not.']
    };

    // What a rival calls over before the start. hot and cool: by temper.
    const BEFORE = {
        feud: {
            hot: ['TODAY I FINISH IN FRONT OF YOU.', 'YOU TALKED ABOUT ME. NOW DRIVE.', 'I WILL NOT LEAVE YOU ANY SPACE.', 'I READ YOUR INTERVIEW. NOW WE RACE.'],
            cool: ['I READ YOUR INTERVIEW.', 'THE TABLE WILL SHOW WHO IS BETTER.', 'LET US KEEP IT FAIR TODAY.', 'NO MORE TALKING. LET US RACE.']
        },
        friend: ['GOOD LUCK. DRIVE CAREFULLY.', 'GOOD LUCK! I STILL WANT TO BEAT YOU.', 'SEE YOU AFTER THE RACE.', 'LEAVE ME SOME SPACE AT THE START.']
    };

    // Boll's place, if it rained and was one of the first three.
    function bollInRain(c) {
        const full = driverWith(RTG.BOLL.id).name;
        return c.wet && own(c.places, full) && c.places[full] <= 3 ? c.places[full] : null;
    }

    // Vance Boll has more to say than the others.
    function bollLine(c, full, ahead) {
        const driver = driverNamed(full);
        return driver && driver.id === RTG.BOLL.id ? RTG.bollSays(c.wet && whole(own(c.places, driver.name) && c.places[driver.name], 1, 11, 8) <= 4 ? 'wet' : ahead ? 'ahead' : 'last', raceOf(c) + c.attempt, c.cars) : null;
    }

    function talkOf(full, ahead) {
        const driver = driverNamed(full);
        return driver && (driver.talk || own(TALK, driver.id) && TALK[driver.id] || [])[ahead] || null;
    }

    // The fact of the race context behind a placeholder, so that the screen can show a different one above the question.
    const FACT_OF = {
        pos: 'position', prev: 'previousPosition', table: 'cupPlace', attempt: 'attempt', better: 'position', track: 'trackName',
        favourite: 'favouriteName', ahead: 'aheadName', behind: 'behindName', winner: 'winnerName',
        gapAhead: 'gapAhead', gapBehind: 'gapBehind', gapWinner: 'gapWinner', worst: 'lapPositions', best: 'lapPositions',
        crashes: 'crashes', rescues: 'rescues', cutPenalty: 'cutPenalty', jokerPenalty: 'jokerPenalty', hitsTaken: 'hitsTaken', hitsGiven: 'hitsGiven', start: 'startPosition', firstLap: 'lapPositions'
    };

    // Conditions for a question whose words claim more than its story does.
    const ONLY = {
        untouched: function (c) { return c.carCrashes === 0 && c.hitsTaken === 0; },  // no other car did any harm
        scenery: function (c) { return c.crashes > 0 && c.carCrashes === 0; },        // only things by the road were hit
        clean: function (c) { return c.crashes === 0 && c.rescues === 0 && !c.hitsGiven && !c.hitsTaken && c.damage < 0.1; },
        damaged: function (c) { return c.damage >= crashLimit(c.classId); },
        bigGap: function (c) { return c.gapBehind >= 4; },
        feudUp: function (c, m) { return c.cupPlace < feudPlace(c, m); },
        feudDown: function (c, m) { return c.cupPlace > feudPlace(c, m); },
        friendAhead: function (c, m) { return neighbour(c, m, 'friend') === c.aheadName; },
        friendBehind: function (c, m) { return neighbour(c, m, 'friend') === c.behindName; },
        enemyBeaten: function (c, m) { return Boolean(neighbour(c, m, 'won')); },
        enemyBetter: function (c, m) { return !neighbour(c, m, 'won') && Boolean(neighbour(c, m, 'lost')); },
        second: function (c) { return c.position === 2; },
        third: function (c) { return c.position === 3; },
        fourth: function (c) { return c.position === 4; },
        won: function (c) { return c.position === 1; },
        low: function (c) { return c.position >= 6; },
        titleWon: function (c) { return c.cupPlace === 1; },
        titleLost: function (c) { return c.cupPlace > 1; },
        notLast: function (c) { return c.position < RTG.fieldSize(c.classId); },
        secondOrThird: function (c) { return c.position === 2 || c.position === 3; },
        surprise: function (c) { return c.previousPosition === null || c.previousPosition > 3; },
        noCrash: function (c) { return c.crashes === 0 && c.damage < 0.1; },
        crashy: function (c) { return c.crashes >= 3; },
        otherPlace: function (c) { return c.previousPosition !== null && Math.abs(c.previousPosition - c.position) >= 2; },
        promisedAhead: function (c, m) { return Boolean(m.settled) && whole(c.places[m.settled.rivalName], 1, 11, 9) < c.position; },
        behindWinner: function (c) { return c.position > 1 && c.position < RTG.fieldSize(c.classId); },
        jokerClass: function (c) { return (RTG.getTrack ? Boolean(RTG.getTrack(raceOf(c)).joker) : c.classId === 3 || c.classId === 5) && !c.jokerPenalty; },
        factsAgain: function (c, m) { return m.fools.facts >= 1; },
        factsOld: function (c, m) { return m.fools.facts >= 2; },
        soupAgain: function (c, m) { return m.fools.soup >= 1; },
        metZebedee: function (c, m) { return m.asked.indexOf('blunder.7') >= 0; },
        metLaps: function (c, m) { return m.asked.indexOf('blunder.12') >= 0; },
        promisedPlace: function (c, m) { return Boolean(m.settled) && m.settled.place > 1; },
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

    // q(who, story, question, three answers, conditions from ONLY). who: 'all', a voice that asks it first, or '=' and the only
    // magazines that would say it like that. Rust & Riot is on the side of the poor, Night Sheet asks about pressure and nerves, Weld & Burn looks
    // under the car, Red Line Club thinks you do not belong, SIDEWAYS! wants a show, Pit Whisper tells what others say behind your
    // back, Brass & Boost believes in numbers, Black Frost says little, Chrome Crown wants a clean star, Planet Pit TV is live,
    // Sand & Iron asks what the old drivers think.
    // An answer: [attitude, answer, headline] and perhaps what follows from it: a promise about the next race, 'beat' (the driver just
    // ahead), 'better' (one place better, called {better}) or a number (at least that place; one or two better than today); or
    // 'feud:who' or 'friend:who' with somebody from peopleIn. A star before the answer: worth quoting in the next interview.
    // The reporter wants a headline: a claim, a quote, a doubt or a choice, and always true to the race. Rivals are quoted only if they
    // were part of it. Limits: question 112, answer 60 (45 with a promise), headline 40 characters, and all must fit the screen.
    // Every question says what happened before it asks, as a real reporter would do beside the track, and an answer is what a driver
    // would say aloud. No riddles, no puns and no idioms: many players read English as a second language. The three attitudes of a question are different.
    const QUESTIONS = [];
    const QUESTION = {};

    // The namesakes of real drivers (see NAMESAKES in data.js) must never be tied to words that could sound like a claim about a real
    // person: cheating, bad manners, a crash on purpose, money, private life. Where a question or a visit does that, gently() right
    // after it gives other words for those drivers; everything else stays the same, so nothing is asked more often.
    // text: null = as it is. rows: { place of the answer: [answer, headline, headline of a bluff that fails] }. Tone and effect stay.
    let latest = null;
    function gently(text, rows) {
        const words = function (row) { return [row.text, row.headline, row.win && row.win.headline, row.lose && row.lose.headline]; };
        const answers = latest.answers.map(function (answer, i) {
            const row = rows && rows[i];
            if (!row) return answer;
            const other = Object.assign({}, answer, { text: row[0], quotable: false });
            if (answer.win) {
                other.win = Object.assign({}, answer.win, { headline: row[1] });
                other.lose = answer.lose && Object.assign({}, answer.lose, { headline: row[2] });
            } else other.headline = row[1];
            return other;
        });
        const said = latest.text + latest.answers.map(words).join();
        latest.names = (said.match(/\{\w+\}/g) || []).map(function (word) { return word.slice(1, -1).replace(/(First|Sour|Proud)$/, '').replace(/^table$/, 'tableRival'); });
        latest.gentle = Object.assign({}, latest, { text: text || latest.text, answers: answers });
    }

    // The question or visit in the words that suit the drivers in it.
    function wording(source, c, media) {
        if (!source.gentle) return source;
        const people = peopleIn(c, media);
        return source.names.some(function (key) {
            const driver = own(people, key) && driverNamed(people[key]);
            return driver && driver.namesake !== undefined;
        }) ? source.gentle : source;
    }

    function q(voice, story, text, a, b, c, only) {
        let n = 1;
        while (QUESTION[story + '.' + n]) n++;
        const mine = voice[0] === '=' ? voice.slice(1).split(' ') : null;
        const question = {
            id: story + '.' + n, story: story, text: text, only: only ? only.split(' ') : [],
            magazines: mine || Object.keys(MAGAZINE).filter(function (id) { return !MAGAZINE[id].hopeless; }), voices: mine || VOICES[voice] || [], // voices ask it first, the others if they are not around
            answers: [a, b, c].map(function (row) {
                const link = /^(feud|friend):(\w+)$/.exec(row[3] || '');
                return {
                    trait: row[0], text: row[1].replace(/^\*/, ''), headline: row[2], promise: link ? null : row[3] || null,
                    feud: link && link[1] === 'feud' ? link[2] : null, friend: link && link[1] === 'friend' ? link[2] : null, quotable: row[1][0] === '*'
                };
            })
        };
        const words = question.answers.map(function (row) { return row.text + row.headline; }).concat(text).join(' ');
        question.needs = (words.match(/\{\w+\}/g) || []).map(function (word) { return word.slice(1, -1); });
        QUESTION[question.id] = latest = question;
        QUESTIONS.push(question);
    }

    // ---- winning
    q('all', 'closeWin', 'You won by {gapBehind}. {behind} says you were lucky. Were you?',
        ['humble', 'A little. {behindFirst} was very fast today.', 'WINNER: "I HAD A LITTLE LUCK"', 'friend:behind'],
        ['spicy', 'No. {behindFirst} had the whole race to pass me.', '{behindFirst} "HAD TIME TO PASS ME"', 'feud:behind'],
        ['funny', 'Yes. I was lucky that the race ended there.', 'WINNER GLAD THAT THE RACE WAS OVER']);
    gently('You won by {gapBehind}, just in front of {behind}. Were you lucky?');
    q('gossip', 'closeWin', '{behind} was close behind you at the finish. What did you think on the last lap?',
        ['humble', 'Do not make a mistake. I was very nervous.', 'WINNER WAS NERVOUS ON THE LAST LAP'],
        ['bold', 'Nothing special. I knew that I was faster.', 'WINNER: "I KNEW I WAS FASTER"'],
        ['funny', 'I thought about the prize money. Too early.', 'WINNER THOUGHT ABOUT THE MONEY']);
    q('strict', 'closeWin', 'You won by {gapBehind}. That is not much. Did you make mistakes today?',
        ['humble', 'Yes, a few. {behindFirst} almost used them.', 'WINNER ADMITS MISTAKES'],
        ['bold', 'No. The car cannot go faster than that.', 'WINNER: "I MADE NO MISTAKES"'],
        ['spicy', 'I won. Ask {behindFirst} about mistakes.', '{behindFirst} "MADE THE MISTAKES"', 'feud:behind']);
    gently(null, { 2: ['I won. {behindFirst} was close, but not in front.', '{behindFirst} "CLOSE, BUT NOT IN FRONT"'] });
    q('car', 'closeWin', 'You won by {gapBehind}. Would you also win in the car of {behind}?',
        ['humble', 'I do not know. My car was very good today.', 'WINNER THANKS THE CAR'],
        ['bold', '*I can win in any of these cars.', '"I CAN WIN IN ANY OF THESE CARS"'],
        ['funny', 'I would like to try. Ask {behindFirst} for the keys.', 'WINNER WANTS TO TEST A RIVAL\'S CAR']);
    q('=riot', 'win', 'Your team is small, and you beat teams with a lot more money. How did you do that?',
        ['humble', 'My crew works every evening. This is their win.', 'SMALL TEAM WINS WITH HARD WORK'],
        ['bold', '*I drive better than the others.', 'WINNER: "I DRIVE BETTER"'],
        ['spicy', 'They buy new parts. We know how to use old ones.', 'RICH TEAMS BEATEN WITH OLD PARTS']);
    q('=sheet', 'win', 'Not many people expected you to win today. Did you?',
        ['humble', 'No. I hoped for the top five.', 'WINNER ONLY HOPED FOR THE TOP FIVE'],
        ['spicy', 'Yes. You could have asked me before the race.', 'WINNER: "ASK ME BEFORE THE RACE"'],
        ['funny', 'No. I have not prepared a speech.', 'WINNER HAS NO SPEECH READY'], 'surprise');
    q('=weld', 'win', 'Your car won today. What did your crew change before the race?',
        ['humble', 'Small things. They checked every part twice.', 'WINNING CREW CHECKED EVERY PART TWICE'],
        ['bold', 'Not much. The driver made the difference.', '"THE DRIVER MADE THE DIFFERENCE"'],
        ['funny', 'They told me to brake later. That was free.', 'WINNER BRAKED LATER: "IT WAS FREE"']);
    q('=redline', 'win', 'You won. Our members think that your team cannot do it again. What do you tell them?',
        ['humble', 'They may be right. We will work hard for it.', 'WINNER: "THEY MAY BE RIGHT"'],
        ['bold', 'I will win again. They can come and watch.', 'WINNER PROMISES TO WIN AGAIN', 1],
        ['funny', 'Then they should celebrate this one with us.', 'WINNER INVITES CRITICS TO THE PARTY']);
    q('=sideways', 'win', 'You won! The fans are shouting your name! Will you win the next race, too?',
        ['humble', 'I will try. But I cannot promise it.', 'WINNER: "I CANNOT PROMISE IT"'],
        ['bold', 'Yes! I will win the next race, too!', 'WINNER PROMISES THE NEXT WIN, TOO!', 1],
        ['funny', 'Let me drink some water first!', 'WINNER NEEDS A GLASS OF WATER FIRST!']);
    q('=whisper', 'win', 'You won, and some people say that your engine is not legal. Is it?',
        ['humble', 'It is legal. The judges can check it any time.', 'WINNER: "CHECK MY ENGINE"'],
        ['spicy', 'It is legal. They should look at their drivers.', 'WINNER: "THE ENGINE IS NOT THE REASON"'],
        ['funny', 'It is legal. We cannot afford the other kind.', 'LEGAL ENGINE "WAS CHEAPER"']);
    q('=brass', 'win', 'You won by {gapBehind}. Was it your speed, or did the others make mistakes?',
        ['humble', 'Both. We were fast, and we had some luck.', 'WINNER WAS FAST AND HAD SOME LUCK'],
        ['bold', '*It was my speed. I was fast on every lap.', 'WINNER: "I WAS FAST ON EVERY LAP"'],
        ['spicy', 'They made one mistake. They let me go in front.', '"IT WAS A MISTAKE TO LET ME GO"']);
    q('=frost', 'win', 'You won today. What was the most difficult moment?',
        ['humble', 'The first lap. There was very little space.', 'WINNER: "THE FIRST LAP WAS HARD"'],
        ['bold', 'There was none. I felt strong all day.', 'WINNER FELT STRONG ALL DAY'],
        ['funny', 'This interview. The race was easier.', 'WINNER: "THE INTERVIEW IS HARDER"']);
    q('=crown', 'win', 'You won today, and our readers want to know you. How did you learn to drive like this?',
        ['humble', 'In an old car, with a lot of mistakes.', 'WINNER LEARNED FROM MISTAKES'],
        ['bold', 'By racing people who said that I could not.', 'WINNER PROVES THE CRITICS WRONG'],
        ['spicy', 'Not from magazines. You never wrote about me.', 'WINNER: "YOU NEVER WROTE ABOUT ME"']);
    q('=planet', 'win', 'You won, and {behind} was 2nd. Did you two talk after the race?',
        ['humble', 'Yes. {behindFirst} drove a very good race.', 'WINNER PRAISES {behindFirst}', 'friend:behind'],
        ['spicy', 'No. {behindFirst} did not want to talk to me.', '{behindFirst} DOES NOT TALK TO WINNER', 'feud:behind'],
        ['funny', 'I said hello. The answer was very short.', 'WINNER GETS A VERY SHORT ANSWER']);
    gently(null, { 1: ['No. We can talk when {behindFirst} is faster.', 'WINNER: "{behindFirst} MUST GET FASTER"'], 2: ['Yes. We talked about tyres for an hour.', 'WINNER AND {behindFirst} TALK ABOUT TYRES'] });
    q('=sandiron', 'win', 'You won today. The older drivers say that one win can be luck. What do you think?',
        ['humble', 'They have more experience. I listen to them.', 'WINNER LISTENS TO OLDER DRIVERS'],
        ['bold', 'I will win again. Then you can ask them.', 'WINNER: "I WILL WIN THE NEXT RACE"', 1],
        ['funny', 'Then I would like more of this luck.', 'WINNER WOULD LIKE MORE LUCK']);
    q('all', 'win', 'You won by {gapBehind}. That is a lot. Was this race too easy for you?',
        ['humble', 'No. I was afraid of a mistake on every lap.', 'WINNER: "IT WAS NOT EASY"'],
        ['bold', '*The other drivers must get faster.', '"THE OTHER DRIVERS MUST GET FASTER"'],
        ['funny', 'It looked easy because you were sitting down.', 'WINNER: "IT ONLY LOOKED EASY"'], 'bigGap');
    q('all', 'win', 'You won. The other drivers will watch you more closely now. Does that worry you?',
        ['humble', 'Yes. It was easier when nobody knew me.', 'WINNER: "IT WAS EASIER BEFORE"'],
        ['bold', 'No. They still have to pass me.', '"THEY STILL HAVE TO PASS ME"'],
        ['funny', 'No. They will mostly see the back of my car.', '"THEY WILL SEE THE BACK OF MY CAR"']);
    q('all', 'win', 'You won today without a single crash. Was that your plan?',
        ['humble', 'Yes. We cannot pay for new parts every week.', 'CLEAN WIN SAVES THE TEAM MONEY'],
        ['bold', 'Yes. A fast driver does not need to push.', '"A FAST DRIVER DOES NOT NEED TO PUSH"'],
        ['funny', 'No, but my crew is very happy about it.', 'WINNING CREW HAS NOTHING TO REPAIR'], 'clean');
    q('all', 'win', 'You won today. Who was more important for this win, you or your crew?',
        ['humble', 'The crew. They gave me a very good car.', 'WINNER: "THE CREW DID IT"'],
        ['bold', 'I was. Somebody had to drive the car.', 'WINNER: "I WAS MORE IMPORTANT"'],
        ['funny', 'The crew. They are standing behind you.', 'WINNER PRAISES CREW WHILE THEY LISTEN']);

    // ---- the driver who finished just behind has something to say
    q('all', 'sour', 'You beat {behind}, who says: "{behindSour}" What is your answer?',
        ['humble', '{behindFirst} drove well today. I respect that.', '{behindFirst} "DROVE WELL TODAY"', 'friend:behind'],
        ['spicy', '{behindFirst} should look at the result list.', '{behindFirst} TOLD TO READ THE RESULTS', 'feud:behind'],
        ['funny', 'I also find good reasons when I lose.', '{driver} UNDERSTANDS {behindFirst}']);
    gently(null, { 1: ['Thank you. Now {behindFirst} has to catch me.', '{behindFirst} "HAS TO CATCH ME NOW"'], 2: ['I will write that on my garage wall.', 'RIVAL QUOTE GOES ON THE GARAGE WALL'] });
    q('gossip', 'sour', '{behind} finished behind you and told me: "{behindSour}" Is that fair?',
        ['humble', 'Maybe. I also had some luck today.', '{driver}: "I ALSO HAD SOME LUCK"'],
        ['bold', 'No. I was the faster driver today.', '"I WAS FASTER THAN {behindFirst}"', 'feud:behind'],
        ['funny', 'I will ask {behindFirst} when we are both calm.', 'TALK WITH {behindFirst} HAS TO WAIT']);
    gently('{behind} finished behind you and told me: "{behindSour}" Do you agree?', { 1: ['I was the faster driver today. It is that simple.', '"I WAS QUICKER THAN {behindFirst}"'], 2: ['I will ask {behindFirst} over a cup of coffee.', 'COFFEE WITH {behindFirst} HAS TO WAIT'] });
    q('all', 'sour', '{behind} is not happy: "{behindSour}" Will you two talk about it?',
        ['humble', 'Yes. I will go to {behindFirst} after this.', '{driver} WILL TALK TO {behindFirst} TODAY', 'friend:behind'],
        ['spicy', 'No. I have nothing to say to {behindFirst}.', 'NOTHING TO SAY TO {behindFirst}', 'feud:behind'],
        ['funny', 'Yes, but not before we have eaten.', 'TALK WITH {behindFirst} AFTER DINNER']);
    gently('{behind} says: "{behindSour}" Will you two talk about the race?');
    q('loud', 'sour', '{behind} is angry: "{behindSour}" Will you race {behindFirst} differently next time?',
        ['humble', 'I will leave more space. I want a fair race.', 'MORE SPACE FOR {behindFirst} NEXT TIME', 'friend:behind'],
        ['bold', 'No. I will finish in front again.', '{driver} WANTS TO BEAT {behindFirst} AGAIN', 'feud:behind'],
        ['funny', 'Yes. I will try to be further away.', 'WANTS TO KEEP AWAY FROM {behindFirst}']);
    gently('{behind} says: "{behindSour}" Will you race {behindFirst} differently next time?');

    // ---- the driver who finished just ahead has something to say
    q('all', 'proud', '{ahead} beat you and says: "{aheadProud}" What is your answer?',
        ['humble', 'That is fair. {aheadFirst} was faster today.', '{aheadFirst} "WAS FASTER TODAY"', 'friend:ahead'],
        ['bold', 'I will beat {aheadFirst} in the next race.', '{driver}: "I WILL BEAT {aheadFirst} NEXT"', 'beat'],
        ['spicy', '{aheadFirst} should be careful with such words.', '{aheadFirst} WARNED AFTER THE RACE', 'feud:ahead']);
    gently(null, { 2: ['Nice words. Next time I will say them.', '{aheadFirst} TOLD: "NEXT TIME I SAY THAT"'] });
    q('gossip', 'proud', '{ahead} beat you and told me: "{aheadProud}" Is that true?',
        ['humble', 'Yes. I have to find more speed.', '{driver}: "I MUST FIND MORE SPEED"'],
        ['bold', 'It was true today. Next time I am in front.', '{driver}: "NEXT TIME I AM IN FRONT"', 'beat'],
        ['funny', 'I only saw the back of that car. It looked fast.', '{driver} ONLY SAW THE BACK OF {aheadFirst}']);
    gently('{ahead} beat you and told me: "{aheadProud}" Do you agree?');
    q('all', 'proud', '{ahead} beat you and says: "{aheadProud}" Does that make you angry?',
        ['humble', 'No. I am only angry with myself.', '{driver}: "I AM ANGRY WITH MYSELF"'],
        ['spicy', 'Yes. I will remember those words.', '"I WILL REMEMBER {aheadFirst}"', 'feud:ahead'],
        ['funny', 'No. I have a repair bill for that.', 'REPAIR BILL WORSE THAN {aheadFirst}']);
    gently('{ahead} beat you and says: "{aheadProud}" Does that hurt?');

    // ---- a place won or lost on the last lap
    q('all', 'lastPassed', 'You passed {passed} on the last lap. Did you plan to wait that long?',
        ['humble', 'No. I was not close enough before.', '{pos} AFTER LAST-LAP CHANCE'],
        ['bold', 'Yes. I knew where {passedFirst} was slow.', '"I KNEW WHERE {passedFirst} WAS SLOW"', 'feud:passed'],
        ['funny', 'No. I tried it earlier. It did not work.', '{pos} AFTER ONE MOVE THAT WORKED']);
    q('gossip', 'lastPassed', 'You passed {passed} on the last lap. {passedFirst} says that you left no space. Is that right?',
        ['humble', 'It was very close. I will talk to {passedFirst}.', '{driver} WILL TALK TO {passedFirst}', 'friend:passed'],
        ['spicy', 'No. {passedFirst} was too slow. That is all.', '{passedFirst} "WAS TOO SLOW"', 'feud:passed'],
        ['funny', 'There was space. I still have both mirrors.', 'LAST-LAP MOVE: BOTH MIRRORS SURVIVED']);
    gently('You passed {passed} on the last lap. That looked very close. Was there enough space?', { 0: ['It was very close. {passedFirst} did well there.', '{passedFirst} "DID WELL ON THE LAST LAP"'] });
    q('all', 'lastPassed', 'You were behind {passed} until the last lap. Where did you find the extra speed?',
        ['humble', 'I saved my tyres for the end. It was close.', 'SAVED TYRES HELP ON THE LAST LAP'],
        ['bold', '*I am always fast when it matters.', '"I AM FAST WHEN IT MATTERS"'],
        ['funny', 'I stopped looking at the engine temperature.', 'LAST LAP: ENGINE WAS VERY HOT']);
    q('all', 'lastLost', '{lostTo} passed you on the last lap. What happened?',
        ['humble', 'I braked too early, and {lostToFirst} was there.', '{driver}: "I BRAKED TOO EARLY"'],
        ['bold', 'I lost one corner. Next time I stay in front.', '{driver}: "NEXT TIME I STAY IN FRONT"', 'beat'],
        ['spicy', '{lostToFirst} gave me no space. Ask the judges.', '{lostToFirst} "GAVE ME NO SPACE"', 'feud:lostTo']);
    gently(null, { 2: ['{lostToFirst} needed the whole race to do that.', '{lostToFirst} "NEEDED THE WHOLE RACE"'] });
    q('gossip', 'lastLost', '{lostTo} passed you on the last lap and says it was planned. Did you see it coming?',
        ['humble', 'No. {lostToFirst} did it very well.', '{lostToFirst} "DID IT VERY WELL"', 'friend:lostTo'],
        ['spicy', 'It was not planned. {lostToFirst} was lucky.', '{lostToFirst} "WAS ONLY LUCKY"', 'feud:lostTo'],
        ['funny', 'Yes, in my mirror. That did not help me.', '{driver}: "I SAW IT IN MY MIRROR"']);
    q('all', 'lastLost', 'You were in front of {lostTo} until the last lap. How angry are you now?',
        ['humble', 'Very angry, but only with myself.', '"THE LAST LAP WAS MY MISTAKE"'],
        ['bold', 'Not at all. I will beat {lostToFirst} next time.', 'NEXT TARGET: {lostToFirst}', 'beat'],
        ['funny', 'Ask me again when I have kicked a tyre.', '{driver} NEEDS TO KICK A TYRE FIRST']);

    // ---- on the podium
    q('all', 'podium', 'You finished 2nd, and {ahead} won. What did you need to win today?',
        ['humble', 'A better start and fewer mistakes.', '{driver}: "I MADE TOO MANY MISTAKES"'],
        ['bold', 'One more lap. I will win the next race.', '2ND TODAY, PROMISES TO WIN NEXT', 1],
        ['funny', 'It would help if {aheadFirst} stayed at home.', '"{aheadFirst} SHOULD STAY AT HOME"'], 'second');
    q('all', 'podium', '{ahead} won, and you finished 2nd. Is {aheadFirst} the better driver?',
        ['humble', 'Today, yes. I can learn from {aheadFirst}.', '{driver}: "I CAN LEARN FROM {aheadFirst}"', 'friend:ahead'],
        ['bold', 'No. I will show it in the next race.', '{driver} PROMISES TO BEAT {aheadFirst}', 'beat'],
        ['spicy', 'No. {aheadFirst} only has the better car.', '{aheadFirst} "ONLY HAS THE BETTER CAR"', 'feud:ahead'], 'second');
    gently(null, { 2: ['No. {aheadFirst} was better for one lap too many.', '{aheadFirst} "WAS BETTER BY ONE LAP"'] });
    q('all', 'podium', 'You finished 3rd. Are you happy with that, or did you want more?',
        ['humble', 'I am happy. My crew has earned this.', '3RD PLACE MAKES THE CREW HAPPY'],
        ['bold', 'I want more. Next time I finish higher.', '{driver} PROMISES A BETTER PLACE', 2],
        ['funny', 'I am happy. I am also very tired. Is there a chair?', '3RD: HAPPY, AND LOOKING FOR A CHAIR'], 'third');
    q('=riot', 'podium', 'You finished {pos} against teams with much more money. Did they say anything to you?',
        ['humble', 'Two of them said well done. That was nice.', '{pos}: RICH TEAMS SAY WELL DONE'],
        ['bold', 'No. But now they know who I am.', '{driver}: "NOW THEY KNOW WHO I AM"'],
        ['spicy', 'No. They were busy with their excuses.', 'RICH TEAMS "BUSY WITH EXCUSES"']);
    q('=sheet', 'podium', 'You finished 3rd. Should our readers bet on you in the next race?',
        ['humble', 'They should keep their money. I promise nothing.', '{driver}: "KEEP YOUR MONEY"'],
        ['bold', 'Yes. I will finish in the top two.', '{driver} PROMISES THE TOP TWO', 2],
        ['funny', 'Ask my mechanic. I never bet on myself.', '{driver}: "I NEVER BET ON MYSELF"'], 'third');
    q('=sheet weld', 'podium', 'You finished {pos}, but your car is damaged. Can you repair it before the next race?',
        ['humble', 'Yes, but my crew will not sleep much.', '{pos}, AND A LONG NIGHT FOR THE CREW'],
        ['bold', 'Yes. I would also race it like this.', '"I WOULD ALSO RACE IT LIKE THIS"'],
        ['funny', 'My crew says yes. Then they sent me away.', 'CREW SENDS {pos} PLACE DRIVER AWAY'], 'damaged');
    q('=redline', 'podium', 'You finished {pos}. Our experts say that you braked too late in many corners. Do you agree?',
        ['humble', 'Yes. I know where I lost time.', '{driver}: "I KNOW WHERE I LOST TIME"'],
        ['bold', 'No. This is my style, and it works.', '{driver}: "MY STYLE WORKS"'],
        ['spicy', 'Your experts can sit in my car and show me.', 'EXPERTS INVITED TO DRIVE THE CAR']);
    q('=sideways', 'podium', 'You finished {pos}, but the fans only shout for {winner}! Does that hurt?',
        ['humble', 'No. {winnerFirst} was the best today.', '{winnerFirst} "WAS THE BEST TODAY"', 'friend:winner'],
        ['bold', 'They will shout for me soon!', '"THEY WILL SHOUT FOR ME SOON!"'],
        ['funny', 'A little! But I heard my mother, too!', '{driver}: "I HEARD MY MOTHER SHOUT!"']);
    q('=whisper', 'podium', '{winner} won and says that your {pos} place was a surprise. Is that a compliment?',
        ['humble', 'I think so. Thank you, {winnerFirst}.', '{driver} THANKS {winnerFirst}', 'friend:winner'],
        ['spicy', 'No. {winnerFirst} thinks that I am slow.', '{winnerFirst} "THINKS THAT I AM SLOW"', 'feud:winner'],
        ['funny', 'It was a surprise for me, too.', '{driver}: "I WAS SURPRISED, TOO"']);
    gently('{winner} won, and you finished {pos}. Many people call that a surprise. Is that a compliment?', { 0: ['I think so. {winnerFirst} was very good today.', '{winnerFirst} "WAS VERY GOOD TODAY"'], 1: ['No. Tell them, and {winnerFirst}, to look behind.', '{winnerFirst} TOLD TO LOOK BEHIND'] });
    q('=brass', 'podium', 'You finished {gapWinner} behind {winner}. Where did you lose that time?',
        ['humble', 'In the slow corners. I must work on that.', '{driver}: "I WAS WEAK IN SLOW CORNERS"'],
        ['bold', 'Not in the corners. We need a faster engine.', '{driver}: "WE NEED A FASTER ENGINE"'],
        ['funny', 'A little in every corner. I was fair to them.', '{driver} LOST TIME IN EVERY CORNER']);
    q('=frost', 'podium', 'You finished {pos}. Was it possible to win today?',
        ['humble', 'No. {pos} place was the best I could do.', '{driver}: "IT WAS THE BEST I COULD DO"'],
        ['bold', 'Yes. I was fast enough to win.', '{driver}: "I WAS FAST ENOUGH TO WIN"'],
        ['funny', 'Yes. {winnerFirst} has shown that it was possible.', '{driver}: "{winnerFirst} SHOWED HOW"']);
    q('=crown', 'podium', 'You finished {pos} today. What did {winner} do better than you?',
        ['humble', 'Everything a little. I still need experience.', '{driver}: "I STILL NEED EXPERIENCE"'],
        ['bold', 'Not much. I will win here soon.', '{driver}: "I WILL WIN HERE SOON"'],
        ['spicy', '{winnerFirst} spends more money than we do.', '{winnerFirst} "ONLY SPENDS MORE MONEY"', 'feud:winner']);
    gently(null, { 2: ['{winnerFirst} was quicker today. Only today.', '{winnerFirst} "WAS QUICKER, ONLY TODAY"'] });
    q('=planet', 'podium', 'You finished {pos}. A viewer asks: are you too careful when you pass other cars?',
        ['humble', 'Sometimes, yes. I do not want to hit anybody.', 'LIVE: "SOMETIMES I AM TOO CAREFUL"'],
        ['spicy', 'Has the viewer ever sat in a racing car?', 'LIVE: {pos} PLACE ANGRY WITH VIEWER'],
        ['funny', 'The viewer should see my repair bills.', 'LIVE: "LOOK AT MY REPAIR BILLS"']);
    q('=sandiron', 'podium', 'You finished {pos}. What was the hardest part of this race for you?',
        ['humble', 'The fast corners. I was not brave enough.', '{driver}: "I WAS NOT BRAVE ENOUGH"'],
        ['bold', 'Nothing. I like difficult races.', '{driver}: "I LIKE DIFFICULT RACES"'],
        ['funny', 'The other seven cars.', 'HARDEST PART: "THE OTHER SEVEN CARS"']);

    // ---- 4th to 7th
    q('all', 'middle', 'You finished {pos}, {gapAhead} behind {ahead}. What was missing today?',
        ['humble', 'Speed. We have to work on the car.', '{driver}: "WE HAVE TO WORK ON THE CAR"'],
        ['bold', 'Not much. Next time I am in the {better}.', '{driver} PROMISES THE {better} NEXT TIME', 'better'],
        ['funny', 'A faster car, or a slower {aheadFirst}.', '{driver} WANTS A SLOWER {aheadFirst}']);
    q('all', 'middle', 'You finished 4th, one place behind the podium. How do you feel?',
        ['humble', 'Sad, but proud. We were near.', '{driver}: "SAD, BUT PROUD"'],
        ['bold', 'Hungry for more. Next time I am on it.', '{driver} PROMISES A PODIUM', 3],
        ['funny', 'Like the first driver who gets no cup.', '{driver}: "THE FIRST WITHOUT A CUP"'], 'fourth');
    q('strict', 'middle', 'You finished {pos}. Is that enough for a driver who wants to move up?',
        ['humble', 'No. I know that I must do better.', '{driver}: "I MUST DO BETTER"'],
        ['bold', 'No. Next time I finish before {aheadFirst}.', '{driver} WANTS TO PASS {aheadFirst}', 'beat'],
        ['spicy', 'Judge me by the table, not by one race.', '"JUDGE ME BY THE TABLE"']);
    q('gossip', 'lower', 'You finished {pos}. People say your team has too little money for this class. Is that true?',
        ['humble', 'Money is a problem. But we are still here.', '{driver}: "MONEY IS A PROBLEM"'],
        ['bold', 'No. Next time I finish in the {better}.', 'TEAM WITH LITTLE MONEY PROMISES {better}', 'better'],
        ['spicy', '*Money does not drive the car. I do.', '"MONEY DOES NOT DRIVE THE CAR"']);
    q('strict', 'lower', 'You finished {pos}. Be honest: are you good enough for this class?',
        ['humble', '*I still have a lot to learn.', '"I STILL HAVE A LOT TO LEARN"'],
        ['bold', 'Yes. Next time I will be in the {better}.', '{driver}: "I AM GOOD ENOUGH"', 'better'],
        ['funny', 'They let me start. I did not ask why.', '{driver}: "THEY LET ME START"']);
    q('=riot', 'lower', 'You finished {pos}. The big teams have five mechanics each. Who helps you?',
        ['humble', 'Two friends, after their normal jobs.', 'TWO FRIENDS HELP {pos} PLACE DRIVER'],
        ['spicy', 'Give me five mechanics, and I will beat them.', '"GIVE ME FIVE MECHANICS"'],
        ['funny', 'One friend and a book about engines.', '{driver} HAS ONE FRIEND AND ONE BOOK']);
    q('=sheet', 'lower', 'We wrote that you could finish on the podium. You finished {pos}. What went wrong?',
        ['humble', 'I was too slow in the corners. Sorry.', '{driver}: "TOO SLOW IN CORNERS"'],
        ['bold', 'Write it again. I will be in the {better}.', '{driver}: "WRITE IT AGAIN"', 'better'],
        ['funny', 'You wrote it. I only read it.', '{driver} DID NOT BELIEVE THE NEWSPAPER']);
    q('loud', 'lower', 'You finished {pos}, and some fans still shouted your name! What do you say to them?',
        ['humble', 'Thank you. I heard you, and it helped.', '{driver} THANKS THE FANS'],
        ['bold', 'Stay with me. This team will win.', 'FANS TOLD: "THIS TEAM WILL WIN"'],
        ['funny', 'Thank you, all four of you.', '{driver} THANKS "ALL FOUR" FANS']);
    q('car', 'lower', 'You finished {gapWinner} behind {winner}. Was it the car or the driver?',
        ['humble', 'The driver. The car was good today.', '{driver}: "BLAME ME, NOT THE CAR"'],
        ['bold', 'The car. With more power I can win.', '{driver}: "I NEED MORE POWER"'],
        ['spicy', 'The car. I have told my crew.', '{driver} IS NOT HAPPY WITH THE CREW']);

    // ---- last
    q('all', 'last', 'You finished last, {gapWinner} behind the winner. What must change before the next race?',
        ['humble', 'The driver. I braked too early everywhere.', '{driver} LAST: "I BRAKED TOO EARLY"'],
        ['bold', 'Not much. I will not be last again.', '{driver} PROMISES: "NOT AGAIN"', 7],
        ['spicy', 'The car. It is too slow for me.', '{driver}: "THE CAR IS TOO SLOW FOR ME"']);
    q('gossip', 'last', 'You finished last. Some drivers say you are too slow for this class. What do you say?',
        ['humble', 'Today they are right. I will work on it.', '{driver}: "TODAY THEY ARE RIGHT"'],
        ['bold', 'I will beat at least one of them next time.', '{driver} PROMISES TO BEAT A RIVAL', 7],
        ['funny', 'I know. I was behind all of them.', '{driver}: "I WAS BEHIND ALL OF THEM"']);
    q('all', 'last', 'You finished last, one place behind {ahead}. What did {aheadFirst} do better?',
        ['humble', '{aheadFirst} made fewer mistakes. Well done.', '{aheadFirst} "MADE FEWER MISTAKES"', 'friend:ahead'],
        ['bold', 'Not much. I will beat {aheadFirst} next time.', 'LAST PLACE PROMISES TO BEAT {aheadFirst}', 'beat'],
        ['spicy', '{aheadFirst} was only lucky. We are both slow.', '{aheadFirst} "IS ALSO SLOW"', 'feud:ahead']);
    gently(null, { 2: ['{aheadFirst} had one good corner more than me.', '{aheadFirst} "HAD ONE GOOD CORNER MORE"'] });
    q('=riot', 'last', 'You finished last, but you drove to the end. Why did you not stop?',
        ['humble', 'My crew worked for this race. I could not stop.', 'LAST, BUT DROVE TO THE END FOR THE CREW'],
        ['spicy', 'Only rich drivers can afford to give up.', '"ONLY RICH DRIVERS CAN GIVE UP"'],
        ['funny', 'I paid for all the laps, so I drove them.', '{driver}: "I PAID FOR ALL THE LAPS"']);
    q('car', 'last', 'You finished last. Is something wrong with your car?',
        ['humble', 'No. The car is fine. I was too slow.', '{driver} LAST: "THE CAR IS FINE"'],
        ['bold', 'Yes. We repair it, and I will not be last.', '{driver}: "WE WILL REPAIR THE CAR"', 7],
        ['funny', 'Yes. It is slower than the other seven.', '{driver}: "SEVEN CARS ARE FASTER"']);
    q('strict', 'last', 'You finished last, and racing costs a lot of money. How long can you do this?',
        ['humble', 'Not very long. We need better results soon.', '{driver}: "WE NEED BETTER RESULTS"'],
        ['bold', 'Until I win. Then the money will come.', '{driver}: "I WILL RACE UNTIL I WIN"'],
        ['funny', 'Please do not ask my bank that question.', '{driver}: "DO NOT ASK MY BANK"']);

    // ---- the start, and gaining and losing places in the race
    q('all', 'goodStart', 'You started {start} and were {firstLap} after the first lap. How did you do that?',
        ['humble', 'The others left me some space. I was lucky.', '{start} TO {firstLap} IN ONE LAP: "I WAS LUCKY"'],
        ['bold', '*I am good at starts.', '"I AM GOOD AT STARTS"'],
        ['funny', 'I did not brake. I did not plan that.', '{start} TO {firstLap}: "I FORGOT TO BRAKE"']);
    q('car', 'goodStart', 'You went from {start} to {firstLap} in the first lap. Was that the car or your reactions?',
        ['humble', 'The car. My crew prepared it very well.', 'GOOD START: "THANK MY CREW"'],
        ['bold', 'My reactions. The others were asleep.', 'GOOD START: "THE OTHERS WERE ASLEEP"'],
        ['funny', 'I was nervous and pressed the pedal too hard.', 'GOOD START "BECAUSE I WAS NERVOUS"']);
    q('all', 'badStart', 'You started {start}, but you were {firstLap} after the first lap. What went wrong?',
        ['humble', 'I was too careful in the first corner.', 'BAD START: "I WAS TOO CAREFUL"'],
        ['bold', 'Nothing big. Only the finish counts.', 'BAD START, BUT "THE FINISH COUNTS"'],
        ['spicy', 'The others drove as if it was the last lap.', '"THEY DROVE LIKE ON THE LAST LAP"']);
    q('strict', 'badStart', 'You were {start} at the start and {firstLap} after one lap. Do you practise starts enough?',
        ['humble', 'No. We will practise them this week.', 'BAD START: "WE MUST PRACTISE"'],
        ['bold', 'Yes. Today was only one bad start.', '"IT WAS ONLY ONE BAD START"'],
        ['funny', 'Only when I drive to the supermarket.', 'STARTS PRACTISED AT THE SUPERMARKET']);
    q('all', 'fromBack', 'You were {worst} after {worstLaps}, and you finished {pos}. How did you do that?',
        ['humble', 'I stayed calm and waited for mistakes.', '{worst} TO {pos}: "I STAYED CALM"'],
        ['bold', 'I passed them, one after the other.', '{worst} TO {pos}: "I PASSED THEM ALL"'],
        ['funny', 'I did not know that I was {worst}. It helped.', '{worst} TO {pos} WITHOUT KNOWING IT']);
    q('gossip', 'fromBack', 'You were {worst}, but you finished {pos}, in front of {behind}. What did {behindFirst} say?',
        ['humble', '{behindFirst} said well done. That was kind.', '{behindFirst} SAYS WELL DONE TO {driver}', 'friend:behind'],
        ['spicy', 'Nothing. {behindFirst} is a bad loser.', '{behindFirst} "IS A BAD LOSER"', 'feud:behind'],
        ['funny', 'A short word. You cannot print it.', '{behindFirst} USED A BAD WORD']);
    gently('You were {worst}, but you finished {pos}, in front of {behind}. What do you say to {behindFirst}?', { 0: ['That was a good fight. Thank you.', 'GOOD FIGHT, SAYS {driver} TO {behindFirst}'], 1: ['Look in the mirror more often. I am coming.', '{behindFirst} TOLD TO USE THE MIRROR'], 2: ['Hello. And goodbye.', '{driver} SAYS HELLO AND GOODBYE'] });
    q('loud', 'fromBack', 'You were {worst} after {worstLaps} and finished {pos}! What was wrong at the beginning?',
        ['humble', 'I was too careful near the other cars.', '{driver}: "I WAS TOO CAREFUL AT FIRST"'],
        ['bold', 'Nothing! A race is decided at the end!', '"A RACE IS DECIDED AT THE END!"'],
        ['funny', 'I needed some time to wake up.', '{driver} NEEDED TIME TO WAKE UP']);
    q('car', 'fromBack', 'You were {worst}, and you finished {pos}. Did the car get better, or did you?',
        ['humble', 'The car. The tyres needed time to get warm.', '{worst} TO {pos}: TYRES NEEDED TIME'],
        ['bold', 'I did. I found the fast way round.', '{worst} TO {pos}: "I GOT BETTER"'],
        ['funny', 'The car. It never tells me why.', '{worst} TO {pos}: CAR SURPRISES DRIVER']);
    q('strict', 'lostPlaces', 'You were {best} after {bestLaps}, but you finished {pos}. What happened?',
        ['humble', '*I made mistakes, and then I got nervous.', '{best} TO {pos}: "I MADE MISTAKES"'],
        ['bold', 'I took risks. I would do it again.', '"I WOULD TAKE THE RISK AGAIN"'],
        ['spicy', 'The car got slower. Ask my crew why.', '{driver}: "ASK MY CREW WHY"']);
    q('gossip', 'lostPlaces', 'You were {best} after {bestLaps}, but finished {pos}. Were you nervous near the front?',
        ['humble', 'Yes. I am not used to being there.', '{driver}: "YES, I WAS NERVOUS"'],
        ['spicy', 'No. Some drivers there do not race fairly.', '"SOME DRIVERS DO NOT RACE FAIRLY"'],
        ['funny', 'No. I got nervous when they passed me.', '{driver} NERVOUS AFTER LOSING PLACES']);
    q('car', 'lostPlaces', 'You were {best} after {bestLaps} and finished {pos}. Were your tyres the problem?',
        ['humble', 'Yes, because I drove too hard on them.', '{driver}: "I USED THE TYRES TOO HARD"'],
        ['bold', 'Yes. With better tyres I stay in front.', '{driver}: "I NEED BETTER TYRES"'],
        ['funny', 'No, my tyres are fine. I was the problem.', '{driver}: "MY TYRES WERE FINE"']);

    // ---- close to the car ahead
    q('all', 'closeLoss', 'You finished {gapAhead} behind {ahead}. What could you do better?',
        ['humble', 'Brake later. I was too careful at the end.', '"I WAS TOO CAREFUL AT THE END"'],
        ['bold', 'Not much. Next time I beat {aheadFirst}.', '{driver}: "NEXT TIME I BEAT {aheadFirst}"', 'beat'],
        ['funny', 'Eat a smaller breakfast. It was that close.', '{driver} WILL EAT A SMALLER BREAKFAST']);
    q('loud', 'closeLoss', 'You were {gapAhead} behind {ahead} and never touched that car. Did you think about pushing it?',
        ['humble', 'No. I want to pass in a fair way.', '{driver} WANTS TO PASS IN A FAIR WAY', 'friend:ahead'],
        ['spicy', 'Yes. Next time I may do it.', '{aheadFirst} WARNED ABOUT A PUSH', 'feud:ahead'],
        ['funny', 'Yes. Then I thought about the repair bill.', 'REPAIR BILL STOPS {pos} PLACE DRIVER'], 'untouched');
    q('all', 'closeLoss', 'You lost to {ahead} by {gapAhead}. Is that worse than losing by a lot?',
        ['humble', 'Yes. I will think about it all night.', '{driver} WILL THINK ABOUT IT ALL NIGHT'],
        ['bold', 'No. It shows that I can beat {aheadFirst}.', '{driver}: "I CAN BEAT {aheadFirst}"', 'beat'],
        ['funny', 'Yes. This time I cannot blame the car.', '{driver}: "I CANNOT BLAME THE CAR"']);
    q('gossip', 'closeLoss', '{ahead} finished {gapAhead} in front of you and says you were no danger. Is that right?',
        ['humble', 'Yes. I was close, but I could not pass.', '{driver}: "I COULD NOT PASS"'],
        ['bold', 'No. Next time I am in front of {aheadFirst}.', '{driver}: "I AM A DANGER TO {aheadFirst}"', 'beat'],
        ['spicy', 'No. {aheadFirst} looked in the mirror all the time.', '{aheadFirst} "WAS NERVOUS"', 'feud:ahead']);
    gently('{ahead} finished {gapAhead} in front of you. Were you ever a real danger?', { 2: ['Yes. {aheadFirst} heard my engine all the time.', '{aheadFirst} "HEARD MY ENGINE"'] });

    // ---- a favourite beaten
    q('all', 'favourite', '{favourite} was the favourite today, but you finished in front. How did you do it?',
        ['humble', '{favouriteFirst} had a bad day. I had a good one.', '{favouriteFirst} "HAD A BAD DAY"', 'friend:favourite'],
        ['bold', 'I was faster. It is that simple.', 'FAVOURITE BEATEN: "I WAS FASTER"'],
        ['spicy', '{favouriteFirst} is not as good as people say.', '{favouriteFirst} "IS NOT SO GOOD"', 'feud:favourite']);
    gently(null, { 2: ['{favouriteFirst} is fast. I was faster.', '{favouriteFirst} "IS FAST, I WAS FASTER"'] });
    q('all', 'favourite', '{favourite} has more money than you, but you finished in front. Does money matter?',
        ['humble', 'Yes. But hard work matters, too.', 'HARD WORK BEATS {favouriteFirst}'],
        ['bold', '*Money does not matter when I drive.', '"MONEY DOES NOT MATTER WHEN I DRIVE"'],
        ['spicy', 'Ask {favouriteFirst}. It was an expensive defeat.', '{favouriteFirst}: "AN EXPENSIVE DEFEAT"', 'feud:favourite']);
    gently('{favourite} was in front of you on paper, but not on the track. Does the paper matter?', { 1: ['The paper does not drive. I do.', '"THE PAPER DOES NOT DRIVE. I DO."'], 2: ['Ask {favouriteFirst} to print a new one.', '{favouriteFirst} "NEEDS A NEW PAPER"'] });
    q('gossip', 'favourite', 'You beat {favourite}, the favourite. Did {favouriteFirst} talk to you after the race?',
        ['humble', 'Yes. {favouriteFirst} shook my hand. I liked that.', '{favouriteFirst} SHAKES HANDS AFTER DEFEAT', 'friend:favourite'],
        ['spicy', 'No. {favouriteFirst} walked away very fast.', '{favouriteFirst} "WALKED AWAY"', 'feud:favourite'],
        ['funny', 'Yes. I was asked what my name is.', '{favouriteFirst} ASKS: "WHO ARE YOU?"']);
    gently('You beat {favourite}, the favourite. What would you like to say to {favouriteFirst}?', { 0: ['Thank you for a fair race. I learned a lot.', '{favouriteFirst} THANKED FOR A FAIR RACE'], 1: ['Get used to the back of my car.', '{favouriteFirst} TOLD TO GET USED TO IT'], 2: ['My name. We have not met before.', '{driver} SAYS HELLO TO {favouriteFirst}'] });
    q('loud', 'favourite', 'Many fans came to see {favourite} win, but you finished in front! Are they angry?',
        ['humble', 'I hope not. {favouriteFirst} will win again.', '{favouriteFirst} "WILL WIN AGAIN"', 'friend:favourite'],
        ['bold', 'They can shout for me now!', 'FANS OF {favouriteFirst} "CAN SHOUT FOR ME"'],
        ['funny', 'One was angry. Then I had to sign a cap.', 'ANGRY FAN STILL WANTS A SIGNATURE']);

    // ---- a hard hit with another car
    q('all', 'contact', 'You and {crasher} hit each other hard. {crasherFirst} says it was your fault. Was it?',
        ['humble', 'Partly. I will talk to {crasherFirst}.', '{driver}: "IT WAS PARTLY MY FAULT"', 'friend:crasher'],
        ['spicy', 'No. {crasherFirst} drove into my car.', '{crasherFirst} "DROVE INTO MY CAR"', 'feud:crasher'],
        ['funny', 'We both say that. Only the bills are the same.', '{crasherFirst} AND {driver} BLAME EACH OTHER']);
    gently('You and {crasher} hit each other hard. Was it your fault?', { 0: ['Partly. The corner was too small for two.', '{driver}: "IT WAS PARTLY ME"'], 1: ['No. We both wanted the same corner.', 'TWO CARS WANTED THE SAME CORNER'], 2: ['Maybe. Only the bills are the same.', 'AFTER THE HIT: TWO EQUAL BILLS'] });
    q('gossip', 'contact', 'You and {crasher} hit each other hard. What will you do when you meet on the track again?',
        ['humble', 'Leave more space. We both have to pay for this.', '{crasherFirst} WILL GET MORE SPACE', 'friend:crasher'],
        ['bold', 'The same as today. I do not move away.', '{crasherFirst} TOLD: "I DO NOT MOVE AWAY"', 'feud:crasher'],
        ['funny', 'Stay far away. I have no money for new doors.', 'NO MONEY FOR NEW DOORS AFTER HARD HIT']);
    gently(null, { 1: ['The same as today. I do not move away.', '{driver}: "I DO NOT MOVE AWAY"'] });
    q('loud', 'contact', 'You and {crasher} hit each other hard! Was it too much, or is that part of racing?',
        ['humble', 'It was too much. I am glad we are both fine.', '{driver}: "THE HIT WAS TOO HARD"'],
        ['bold', 'It is part of racing. I am not afraid of it.', '"HARD HITS ARE PART OF RACING"'],
        ['spicy', 'Ask {crasherFirst}. It was not my mistake.', '{crasherFirst} "MADE THE MISTAKE"', 'feud:crasher']);
    gently(null, { 2: ['It is, but {crasherFirst} and I need a wider road.', 'WIDER ROAD FOR {crasherFirst} AND {driver}'] });

    // ---- crashes, rescues, a wreck
    q('car', 'crash', 'You crashed {crashes} today. What will your crew say when they see the car?',
        ['humble', 'Nothing nice. I will help them tonight.', 'DRIVER HELPS TO REPAIR THE CAR'],
        ['bold', 'Not much. They know that I drive hard.', '"MY CREW KNOWS THAT I DRIVE HARD"'],
        ['funny', 'They have seen it. They do not talk to me now.', 'CREW DOES NOT TALK TO THE DRIVER']);
    q('gossip', 'crash', 'You crashed {crashes} today. Some drivers say you take too many risks. Are they right?',
        ['humble', 'Yes. I must be more careful.', '{driver}: "I MUST BE MORE CAREFUL"'],
        ['spicy', 'They say that about every fast driver.', '"THEY SAY THAT ABOUT FAST DRIVERS"'],
        ['funny', 'My mechanic says the same, but louder.', 'MECHANIC ALSO ANGRY ABOUT THE RISKS']);
    q('strict', 'crash', 'You crashed {crashes}, and no other car touched you. What went wrong?',
        ['humble', '*I was too fast for the corner. My mistake.', 'CRASH: "I WAS TOO FAST FOR THE CORNER"'],
        ['bold', 'I tried to find the limit. Now I know it.', '{driver}: "NOW I KNOW THE LIMIT"'],
        ['funny', 'Nobody touched me. I did it all alone.', '{driver}: "I DID IT ALL ALONE"'], 'scenery');
    q('all', 'crash', 'Your car is badly damaged. Will you be ready for the next race?',
        ['humble', 'Yes, but my crew has to work all night.', 'CREW HAS TO WORK ALL NIGHT'],
        ['bold', 'Yes. I would drive it with three wheels.', '"I WOULD DRIVE WITH THREE WHEELS"'],
        ['funny', 'Yes. But then my bank account will be empty.', 'CAR WILL BE READY, BANK ACCOUNT EMPTY'], 'damaged');
    q('strict', 'rescues', 'You left the road {rescues} and needed help. What was the problem?',
        ['humble', 'I was too fast. The road was fine.', 'OFF THE ROAD: "I WAS TOO FAST"'],
        ['bold', 'I drive at the limit. Then this can happen.', '{driver}: "I DRIVE AT THE LIMIT"'],
        ['funny', 'The road turned, and I did not.', '"THE ROAD TURNED, AND I DID NOT"']);
    q('all', 'rescues', 'The rescue crew put you back on the road {rescues}. What did you say to them?',
        ['humble', 'Thank you. They worked very fast.', '{driver} THANKS THE RESCUE CREW'],
        ['bold', 'That they will not see me next time.', '"THEY WILL NOT SEE ME NEXT TIME"'],
        ['funny', 'Hello again.', 'RESCUE CREW KNOWS THE DRIVER WELL']);
    q('all', 'wreck', 'Your car is badly damaged, but you finished {pos}. How did you do that?',
        ['humble', 'My crew builds strong cars. I only had to steer.', '{driver} THANKS TO A STRONG CAR'],
        ['bold', '*I never drive slowly to save the car.', '"I NEVER DRIVE SLOWLY"'],
        ['funny', 'I did not look at the damage. That helped.', '"I DID NOT LOOK AT THE DAMAGE"']);
    q('car', 'wreck', 'Your car took a lot of damage, but you finished {pos}. Did you think about stopping?',
        ['humble', 'Yes. Then I thought about my crew.', '{driver}: "I THOUGHT ABOUT STOPPING"'],
        ['bold', 'No. The car still had four wheels.', '{driver}: "IT STILL HAD FOUR WHEELS"'],
        ['spicy', 'No. The others should think about stopping.', 'RIVALS "SHOULD THINK ABOUT STOPPING"']);
    q('gossip', 'wreck', 'You finished {pos}, but your car needs big repairs. Was it worth it?',
        ['humble', 'For me, yes. But I feel sorry for my crew.', '{pos}, BUT SORRY FOR THE CREW'],
        ['bold', 'Yes. I would do it again tomorrow.', 'DAMAGED CAR: "I WOULD DO IT AGAIN"'],
        ['funny', 'I will tell you when I see the bill.', '{pos} PLACE WAITS FOR THE REPAIR BILL']);
    q('all', 'retired', 'You did not finish today. What do you tell your crew?',
        ['humble', 'That I am sorry. They worked hard for this.', 'NO FINISH: DRIVER SAYS SORRY TO CREW'],
        ['bold', 'That the next race will be better.', 'NO FINISH: "NEXT RACE WILL BE BETTER"'],
        ['funny', 'That we saved some fuel.', 'NO FINISH, BUT THE TEAM SAVED FUEL']);
    q('strict', 'retired', 'You did not reach the finish. Was it your own fault?',
        ['humble', 'Yes. I must take better care of the car.', 'NO FINISH: "IT WAS MY OWN FAULT"'],
        ['bold', 'No. That is racing. We come back.', 'NO FINISH: "THAT IS RACING"'],
        ['spicy', 'I sat in the car. You did not.', 'NO FINISH: DRIVER ANGRY WITH REPORTER']);

    // ---- penalties
    q('strict', 'cuts', 'You cut corners and got {cutPenalty} of extra time. Did you do it on purpose?',
        ['humble', 'No, but it was my mistake. The penalty is fair.', 'DRIVER SAYS THE PENALTY IS FAIR'],
        ['bold', 'No. I am fast enough without that.', 'PENALTY: "I AM FAST ENOUGH WITHOUT IT"'],
        ['spicy', 'Others do it, too. The judges only saw me.', '"OTHERS CUT CORNERS, TOO"']);
    q('all', 'cuts', 'You got a penalty of {cutPenalty} for cutting corners. What do you say to the judges?',
        ['humble', 'They are right. I will stay on the road.', 'PENALTY: "THE JUDGES ARE RIGHT"'],
        ['bold', 'Nothing. I will be faster next time.', 'PENALTY: "I WILL JUST BE FASTER"'],
        ['funny', 'That the short way took longer in the end.', 'PENALTY: "THE SHORT WAY TOOK LONGER"']);
    q('all', 'joker', 'You did not take the joker lap and got {jokerPenalty} of extra time. What happened?',
        ['humble', 'I forgot it. My crew even showed me a sign.', 'JOKER LAP: "I FORGOT IT"'],
        ['spicy', 'My crew told me too late.', 'JOKER LAP: DRIVER BLAMES THE CREW'],
        ['funny', 'I remembered it just after the finish.', 'JOKER LAP REMEMBERED AFTER THE FINISH']);
    q('strict', 'joker', 'You did not take the joker lap, and it cost you {jokerPenalty}. Do you know the rules?',
        ['humble', 'Yes. I was too busy with the other cars.', 'JOKER LAP: "I WAS TOO BUSY"'],
        ['bold', 'Yes. I was too fast to think about it.', 'JOKER LAP: "I WAS TOO FAST TO THINK"'],
        ['funny', 'I know them better than this morning.', 'DRIVER KNOWS THE RULES "BETTER NOW"']);

    // ---- compared with the last race, and fastest lap
    q('gossip', 'comeback', 'You finished {prev} in the last race and {pos} today. What did you change?',
        ['humble', 'Small things on the car. I also slept better.', '{prev} TO {pos} AFTER SMALL CHANGES'],
        ['bold', 'Nothing. Last time I had bad luck.', '{driver}: "LAST TIME WAS BAD LUCK"'],
        ['funny', 'I listened to my crew for once.', '{pos} AFTER LISTENING TO THE CREW']);
    q('all', 'comeback', 'You finished {prev} last time and {pos} today. How good are you really?',
        ['humble', 'Something between the two. I am still learning.', '{driver}: "I AM STILL LEARNING"'],
        ['bold', '*I belong at the front.', '"I BELONG AT THE FRONT"'],
        ['funny', 'Ask me only after days like this.', '{driver}: "ASK ME ON GOOD DAYS"']);
    q('strict', 'slump', 'You finished {prev} in the last race and {pos} today. What was different?',
        ['humble', 'I made more mistakes. That is all.', '{driver}: "I MADE MORE MISTAKES"'],
        ['bold', 'A bad day. Next time I am in the {better}.', '{pos} AFTER {prev}, PROMISES {better}', 'better'],
        ['spicy', 'Write about the good days, too.', '{driver} WANTS A FAIR NEWSPAPER']);
    q('all', 'slump', 'You were {prev} last time, so the fans expected more than {pos} today. What do you tell them?',
        ['humble', '*I was not good enough today.', '{driver} SAYS SORRY TO THE FANS'],
        ['bold', 'It was one bad day. I will be back in front.', '"IT WAS ONLY ONE BAD DAY"'],
        ['funny', 'That I expected more, too.', '{driver}: "I EXPECTED MORE, TOO"']);
    q('car', 'fastestLap', 'You drove the fastest lap, but you finished {pos}. What went wrong on the other laps?',
        ['humble', 'I made mistakes. One fast lap is not enough.', '"ONE FAST LAP IS NOT ENOUGH"'],
        ['bold', '*I am the fastest driver in this class.', '"I AM THE FASTEST DRIVER HERE"'],
        ['funny', 'There were other cars on the road.', '{driver}: "TOO MANY CARS ON THE ROAD"']);
    q('all', 'fastestLap', '{winner} won, but you drove the fastest lap. Who was the best driver today?',
        ['humble', '{winnerFirst}. One fast lap does not win a race.', '{winnerFirst} "WAS THE BEST DRIVER"', 'friend:winner'],
        ['bold', 'I was. The lap times show it.', '"LAP TIMES SHOW THAT I WAS THE BEST"'],
        ['spicy', 'Not {winnerFirst}. Look at the lap times.', '{winnerFirst} "WAS NOT THE BEST"', 'feud:winner']);

    // ---- weapons
    q('all', 'hitBy', '{hitBy} hit you {hitByTimes} with weapons. Do you think it was personal?',
        ['humble', 'No. Weapons are allowed. It was well done.', '{hitByFirst} "DID NOTHING WRONG"', 'friend:hitBy'],
        ['bold', 'No. They shoot at me because I am fast.', '"THEY SHOOT BECAUSE I AM FAST"'],
        ['spicy', 'Yes. I will remember it in the next race.', '{hitByFirst} MUST WATCH OUT NEXT TIME', 'feud:hitBy']);
    gently('{hitBy} hit you {hitByTimes} with weapons. How do you feel about that?', { 0: ['Fine. Weapons are allowed. It was well done.', '{hitByFirst} "DID IT WELL"'], 1: ['Good. They only shoot at me because I am fast.', '"THEY ONLY SHOOT AT FAST CARS"'], 2: ['Awake. I will remember it in the next race.', '{hitByFirst} WOKE UP {driver}'] });
    q('gossip', 'hitBy', '{hitBy} hit you {hitByTimes} with weapons and says that it is part of racing. Do you agree?',
        ['humble', 'Yes. The rules are the same for all of us.', '"THE RULES ARE THE SAME FOR ALL"'],
        ['spicy', 'No. {hitByFirst} cannot pass me without weapons.', '{hitByFirst} "NEEDS WEAPONS TO PASS"', 'feud:hitBy'],
        ['funny', 'Yes. But {hitByFirst} can pay for my repairs.', '{hitByFirst} "SHOULD PAY FOR REPAIRS"']);
    gently('{hitBy} hit you {hitByTimes} with weapons. Is that part of racing?', { 1: ['Yes. And next time it is my turn.', '{hitByFirst} TOLD: "NEXT TIME IT IS MY TURN"'] });
    q('all', 'wide', '{wide} missed a corner {wideTimes} today and came in last. What happened there?',
        ['humble', 'I do not know. But {wideFirst} never gives up.', '{wideFirst} "NEVER GIVES UP"'],
        ['bold', 'I did not see it. I looked at the road.', '{driver}: "I LOOKED AT THE ROAD"'],
        ['funny', '{wideFirst} likes the view there.', '{wideFirst} "LIKES THE VIEW"']);
    q('all', 'wide', '{wide} finished {lastPlace} and says: "{wideSays}" What do you say to that?',
        ['humble', 'Everybody works hard here. {wideFirst}, too.', '{wideFirst} "WORKS HARD, TOO"'],
        ['bold', 'I say: see you on the next lap.', '{driver}: "SEE YOU ON THE NEXT LAP"'],
        ['funny', 'I want to be in that good mood, too.', '{driver} WANTS THE MOOD OF {wideFirst}']);
    q('all', 'wide', 'I asked {mate} about {wide}: "{mateSays}" Is that a good team?',
        ['humble', 'Yes. They both love racing.', '{mateFirst} AND {wideFirst} "BOTH LOVE RACING"'],
        ['bold', 'It is. I still want to beat both.', '{driver} "WANTS TO BEAT BOTH"'],
        ['funny', 'Yes. They never fight for the same place.', '"THEY NEVER FIGHT FOR THE SAME PLACE"']);
    q('all', 'wet', '{wet} was {wetPlace} in the rain. I cleaned my glasses twice. What did you see?',
        ['humble', 'A very good drive. Well done, {wetFirst}.', '"A VERY GOOD DRIVE" BY {wetFirst}'],
        ['bold', 'Rain. In the dry I am faster.', '{driver}: "I AM FASTER IN THE DRY"'],
        ['funny', 'An umbrella. It was very fast.', 'UMBRELLA "WAS VERY FAST"']);
    q('all', 'wet', '{wet} was {wetPlace} today and says: "{wetSays}" Are you surprised?',
        ['humble', 'No. {wetFirst} drove very well.', '{wetFirst} "DROVE VERY WELL"'],
        ['bold', 'A little. I look at the weather next time.', '{driver} WILL LOOK AT THE WEATHER'],
        ['funny', 'Yes. I am buying an umbrella today.', '{driver} BUYS AN UMBRELLA']);
    q('all', 'wet', '{mate} finished behind {wet} and says: "{mateSays}" Do you hope so, too?',
        ['humble', 'No. Rain or sun, I want a good race.', '{driver} WANTS A GOOD RACE'],
        ['bold', 'I win in any weather.', '{driver}: "I WIN IN ANY WEATHER"'],
        ['funny', 'Yes. My socks are still wet.', '{driver} HAS WET SOCKS']);
    // To finish behind Vance Boll is front page news, of the friendly kind.
    q('all', 'boll', '{ahead} finished in front of you and says: "{aheadProud}" What do you say?',
        ['humble', 'Well done, {aheadFirst}. I mean it.', 'LOST TO {aheadFirst}: "WELL DONE"'],
        ['bold', 'That was the one time. Look again soon.', 'LOST TO {aheadFirst}: "ONLY ONE TIME"'],
        ['funny', 'I want a photo with {aheadFirst}.', 'LOST TO {aheadFirst}, ASKS FOR A PHOTO']);
    q('all', 'boll', '{ahead} was {bollPlace} today, and you were {pos}. Where did you lose the race?',
        ['humble', 'Everywhere. {aheadFirst} drove well.', 'LOST TO {aheadFirst} "EVERYWHERE"'],
        ['bold', 'I lost it once. I win it next time.', 'LOST TO {aheadFirst}: "I WIN NEXT TIME"'],
        ['funny', 'I looked up. It must have rained.', 'LOST TO {aheadFirst}: "IT MUST HAVE RAINED"']);
    q('all', 'took', 'Weapons hit you {hitsTaken} today. Did that decide your race?',
        ['humble', 'A little. But I also made mistakes myself.', '"I ALSO MADE MISTAKES MYSELF"'],
        ['spicy', 'Yes. Some drivers can only shoot, not drive.', '"SOME DRIVERS CAN ONLY SHOOT"'],
        ['funny', 'It decided what I will repair tonight.', 'LONG REPAIR LIST AFTER WEAPON HITS']);
    q('all', 'victim', 'You hit {victim} {victimTimes} with weapons, and {victimFirst} is angry. Was it necessary?',
        ['humble', 'Maybe not. I will talk to {victimFirst}.', 'WILL TALK TO {victimFirst} AFTER WEAPON HITS', 'friend:victim'],
        ['bold', 'Yes. They are allowed, and I use them well.', '"I USE MY WEAPONS WELL"'],
        ['spicy', 'Yes. {victimFirst} would do the same to me.', '{victimFirst} "WOULD DO THE SAME"', 'feud:victim']);
    gently('You hit {victim} {victimTimes} with weapons. Was it necessary?', { 0: ['Maybe not. I will say sorry to {victimFirst}.', '{driver} SAYS SORRY TO {victimFirst}'], 2: ['Yes. {victimFirst} was in front of me.', '{victimFirst} "WAS IN FRONT OF ME"'] });
    q('strict', 'victim', 'You hit {victim} {victimTimes} with weapons. Can you also pass without them?',
        ['humble', 'Not always. I must get better at it.', '{driver}: "I MUST LEARN TO PASS"'],
        ['bold', 'Yes. But weapons are part of this sport.', '"WEAPONS ARE PART OF THIS SPORT"'],
        ['spicy', 'Yes. {victimFirst} is not hard to pass.', '{victimFirst} "IS NOT HARD TO PASS"', 'feud:victim']);
    q('all', 'gave', 'You hit other cars {hitsGiven} with weapons today. Are you proud of that?',
        ['humble', 'No. I would like to win without weapons.', '"I WANT TO WIN WITHOUT WEAPONS"'],
        ['bold', 'Yes. It is hard to hit a moving car.', '"IT IS HARD TO HIT A MOVING CAR"'],
        ['spicy', 'They would do the same to me.', '"THE OTHERS WOULD DO THE SAME"']);

    // ---- the table, one race before the end
    q('all', 'leader', 'One race is left. You lead, and {tableRival} is {tableGap} behind. Are you nervous?',
        ['humble', 'Yes. {tableFirst} is a very strong driver.', 'LEADER: "{tableFirst} IS VERY STRONG"', 'friend:tableRival'],
        ['bold', 'No. {tableFirst} should be nervous.', 'LEADER: "{tableFirst} SHOULD BE NERVOUS"', 'feud:tableRival'],
        ['funny', 'My crew is. I try not to look at them.', 'LEADER HAS A NERVOUS CREW']);
    q('gossip', 'leader', 'You lead the table. {tableRival} says you will make a mistake in the last race. Will you?',
        ['humble', 'I hope not. But it can happen.', 'LEADER: "A MISTAKE CAN HAPPEN"'],
        ['spicy', 'No. {tableFirst} can only hope for that.', '{tableFirst} "CAN ONLY HOPE"', 'feud:tableRival'],
        ['funny', 'I always make some. I will try to make small ones.', 'LEADER WILL MAKE "SMALL MISTAKES"']);
    gently('You lead the table, and {tableRival} is next. Will you make a mistake in the last race?');
    q('strict', 'leader', 'You lead the table with one race left. How will you drive the last race, safe or fast?',
        ['humble', 'Safe. I only need a good place.', 'LEADER WILL DRIVE SAFELY'],
        ['bold', 'Fast. I want to win that race, too.', 'LEADER WANTS TO WIN THE LAST RACE'],
        ['funny', 'Safe. That is what I say before every race.', 'LEADER PLANS TO DRIVE SAFELY, AGAIN']);
    q('all', 'title', 'One race is left. {tableRival} is {tableGap} in front of you in the table. What is your plan?',
        ['humble', 'No mistakes. Then I hope for a chance.', 'HOPES FOR A CHANCE AGAINST {tableFirst}'],
        ['bold', 'I will finish above {tableFirst} in the table.', 'WANTS TO FINISH ABOVE {tableFirst}', 'feud:tableRival'],
        ['funny', 'To drive fast. My crew does the maths.', 'DRIVER LEAVES THE MATHS TO THE CREW']);
    q('gossip', 'title', '{tableRival} is {tableGap} in front of you and says the table will not change now. Will it?',
        ['humble', 'I do not know. {tableFirst} has the better chance.', '{tableFirst} "HAS THE BETTER CHANCE"'],
        ['spicy', 'Yes. {tableFirst} should not celebrate yet.', '{tableFirst} "SHOULD NOT CELEBRATE YET"', 'feud:tableRival'],
        ['funny', 'I hope so. I do not like the table now.', 'DRIVER WANTS A DIFFERENT TABLE']);
    gently('{tableRival} is {tableGap} in front of you with one race left. Can the table still change?');
    q('all', 'title', 'You are {table} in the table with one race left. How much pressure do you feel?',
        ['humble', 'A lot. I think about one corner at a time.', '{table} IN THE TABLE: "A LOT OF PRESSURE"'],
        ['bold', '*I like races that matter.', '{table} IN THE TABLE: "NO PRESSURE"'],
        ['funny', 'Enough. I cleaned my helmet three times.', 'NERVOUS DRIVER CLEANS HELMET 3 TIMES']);
    q('all', 'danger', 'You are {table} in the table with one race left. You may lose your place in this class. Are you afraid?',
        ['humble', 'Yes. It would be hard for the whole team.', '{table} IN THE TABLE: "YES, I AM AFRAID"'],
        ['bold', 'No. I know what I have to do.', '{table} IN THE TABLE: "I AM NOT AFRAID"'],
        ['funny', 'Yes. We have just unpacked our tools.', '{table} DOES NOT WANT TO PACK THE TOOLS']);
    q('gossip', 'danger', 'You are {table} in the table. People say your crew will leave if you drop a class. Is that true?',
        ['humble', 'They have not said that. I hope they stay.', '{table}: "I HOPE MY CREW STAYS"'],
        ['spicy', 'No. People should ask my crew, not each other.', '"ASK MY CREW, NOT EACH OTHER"'],
        ['funny', 'No. I still owe them money.', 'CREW STAYS: DRIVER STILL OWES THEM MONEY']);

    // ---- after the third race
    q('all', 'promoted', 'You move up to the next class. When did you believe that it was possible?',
        ['humble', 'Only today. I was never sure.', 'MOVES UP: "I WAS NEVER SURE"'],
        ['bold', 'Before the first race. I was sure.', 'MOVES UP: "I WAS SURE FROM THE START"'],
        ['funny', 'I still want to see it in writing.', 'MOVES UP: "I WANT TO SEE IT IN WRITING"']);
    q('all', 'promoted', 'You move up. The cars there are faster and the repairs cost more. Are you ready?',
        ['humble', 'Not yet. We have a lot of work to do.', 'MOVES UP: "WE ARE NOT READY YET"'],
        ['bold', 'Yes. I need a faster car.', 'MOVES UP: "I NEED A FASTER CAR"'],
        ['funny', 'I am ready. My bank is not.', 'MOVES UP, BUT THE BANK IS WORRIED']);
    q('gossip', 'promoted', 'You move up. Which rival in this class was the hardest to beat?',
        ['humble', '{rivalFirst}. I learned a lot from those races.', '{rivalFirst} "WAS THE HARDEST RIVAL"', 'friend:rival'],
        ['spicy', 'None of them. That is why I am leaving.', 'MOVES UP: "NO RIVAL WAS HARD TO BEAT"'],
        ['funny', 'My own car. It did not want to turn.', 'MOVES UP: HARDEST RIVAL WAS OWN CAR']);
    q('=riot', 'promoted', 'You move up to richer teams. Will you still talk to a small paper like ours?',
        ['humble', 'Of course. You wrote about me first.', 'MOVES UP, BUT WILL STILL TALK TO US'],
        ['spicy', 'Yes. The big papers never asked me anything.', 'MOVES UP: "BIG PAPERS NEVER ASKED ME"'],
        ['funny', 'Yes, if you still bring coffee.', 'MOVES UP, STILL WANTS OUR COFFEE']);
    q('=sheet', 'promoted', 'You move up. Many people here thought that you would fail. What do you say to them?',
        ['humble', 'I understand them. I had doubts, too.', 'MOVES UP: "I HAD DOUBTS, TOO"'],
        ['spicy', 'They can look at the table.', 'MOVES UP: "LOOK AT THE TABLE"'],
        ['funny', 'They can buy me a drink.', 'MOVES UP, WAITS FOR A FREE DRINK']);
    q('=weld', 'promoted', 'You move up and get a new car. What was the best thing about the old one?',
        ['humble', 'It was easy to repair. We did that often.', 'MOVES UP: OLD CAR WAS EASY TO REPAIR'],
        ['bold', 'The best thing about it was the driver.', 'MOVES UP: "THE DRIVER WAS THE BEST"'],
        ['funny', 'I knew every noise it made.', 'MOVES UP: "I KNEW EVERY NOISE"']);
    q('=redline', 'promoted', 'You move up, but our members think that it is too early for you. Are they right?',
        ['humble', 'Maybe. We will see in the first race.', 'MOVES UP: "MAYBE IT IS TOO EARLY"'],
        ['bold', '*I earned this place on the track.', 'MOVES UP: "I EARNED THIS PLACE"'],
        ['spicy', 'Your members watched. I drove.', 'MOVES UP: "YOUR MEMBERS ONLY WATCHED"']);
    q('=sideways', 'promoted', 'You move up! What do you want to say to the drivers in the next class?',
        ['humble', 'Hello! I hope for fair races!', 'MOVES UP: "I HOPE FOR FAIR RACES!"'],
        ['bold', '*I am not coming to finish last!', 'MOVES UP: "I WILL NOT FINISH LAST!"'],
        ['funny', 'Please tell me where I can park!', 'MOVES UP, ASKS WHERE TO PARK!']);
    q('=whisper', 'promoted', 'You move up. Teams there say that you crash too often. Should they worry?',
        ['humble', 'A little. I will try to be more careful.', 'MOVES UP: "I WILL BE MORE CAREFUL"'],
        ['spicy', 'Yes, but because I am fast.', 'MOVES UP: "WORRY BECAUSE I AM FAST"'],
        ['funny', 'Only if they drive near me.', 'MOVES UP: "DO NOT DRIVE NEAR ME"'], 'crashy');
    q('=brass', 'promoted', 'You move up. Many new drivers drop down again after one season. Why not you?',
        ['humble', 'It can happen to me, too. I must learn fast.', 'MOVES UP: "I MUST LEARN FAST"'],
        ['bold', 'Because I am faster than they were.', 'MOVES UP: "I AM FASTER THAN THEY WERE"'],
        ['spicy', 'Because I do not read your statistics.', 'MOVES UP: "I DO NOT READ STATISTICS"']);
    q('=frost', 'promoted', 'You move up. Are you afraid of the next class?',
        ['humble', 'Yes, a little. That is normal.', 'MOVES UP: "I AM A LITTLE AFRAID"'],
        ['bold', 'No. They should be afraid of me.', 'MOVES UP: "THEY SHOULD BE AFRAID"'],
        ['funny', 'Only of the prices.', 'MOVES UP, AFRAID OF THE PRICES']);
    q('=crown', 'promoted', 'You move up, and more people will know your name. Are you ready for that?',
        ['humble', 'I hope so. My crew will tell me if I change.', 'MOVES UP: "MY CREW WILL WARN ME"'],
        ['bold', 'Yes. I have waited a long time for it.', 'MOVES UP: "I AM READY TO BE FAMOUS"'],
        ['funny', 'I must learn to write my name nicely.', 'MOVES UP, PRACTISES SIGNATURE']);
    q('=planet', 'promoted', 'You move up to the highest class! What do you want to do there?',
        ['humble', 'Learn a lot, and finish every race.', 'LIVE: "I WANT TO FINISH EVERY RACE"'],
        ['bold', 'Win the championship. That is why I race.', 'LIVE: "I WANT TO WIN THE CHAMPIONSHIP"'],
        ['funny', 'Stay longer than one season.', 'LIVE: "I HOPE TO STAY A WHILE"']);
    q('all', 'promoted', 'You are {table} in the table and move up. What was the hardest moment of these three races?',
        ['humble', 'The evenings when the money was almost gone.', 'MOVES UP: "THE MONEY WAS ALMOST GONE"'],
        ['bold', 'Waiting for the next race. I wanted to drive.', 'MOVES UP: "WAITING WAS THE HARD PART"'],
        ['funny', 'The morning when we could not find the car keys.', 'MOVES UP AFTER LOSING THE CAR KEYS']);
    q('all', 'promoted', 'You move up. Who helped you the most?',
        ['humble', 'My crew. They always stayed until the end.', 'MOVES UP: "MY CREW HELPED ME MOST"'],
        ['bold', 'I did. Not many people believed in me.', 'MOVES UP: "FEW PEOPLE BELIEVED IN ME"'],
        ['funny', 'The rivals who made more mistakes than me.', 'MOVES UP, THANKS RIVALS FOR MISTAKES']);
    q('all', 'promoted', 'You finished {pos} today, and now you move up. Will you celebrate tonight?',
        ['humble', 'Yes, with my crew. They earned it.', 'MOVES UP: PARTY WITH THE CREW'],
        ['bold', 'No. I start to work for the next class.', 'MOVES UP: NO PARTY, ONLY WORK'],
        ['funny', 'Yes, until somebody has to clean the car.', 'MOVES UP: PARTY FIRST, CLEANING LATER']);
    q('car', 'promoted', 'You move up. What must your team improve before the first race in the new class?',
        ['humble', 'The driver. I still make too many mistakes.', 'MOVES UP: "THE DRIVER MUST IMPROVE"'],
        ['bold', 'Only the car. The driver is ready.', 'MOVES UP: "THE DRIVER IS READY"'],
        ['spicy', 'The money. The others buy, and we repair.', 'MOVES UP: "THE OTHERS BUY, WE REPAIR"']);
    q('all', 'demoted', 'You finished {table} in the table and drop one class. What do you say to your fans?',
        ['humble', 'I am sorry. I will fight to come back.', 'ONE CLASS DOWN: "I AM SORRY"'],
        ['bold', '*Wait for me. I will be back soon.', 'ONE CLASS DOWN: "I WILL BE BACK SOON"'],
        ['funny', 'The tickets will be cheaper now.', 'ONE CLASS DOWN, CHEAPER TICKETS']);
    q('all', 'demoted', 'You drop one class. Did you think about stopping?',
        ['humble', 'Yes, for a minute. Then I saw my crew at work.', 'ONE CLASS DOWN: "I ALMOST STOPPED"'],
        ['bold', 'No. I still want to win.', 'ONE CLASS DOWN: "I STILL WANT TO WIN"'],
        ['funny', 'No. I still have to pay for the car.', 'ONE CLASS DOWN, CAR NOT PAID YET']);
    q('strict', 'demoted', 'You drop one class. What was the biggest problem: the money, the car or the driver?',
        ['humble', 'The driver. I made too many mistakes.', 'ONE CLASS DOWN: "IT WAS MY FAULT"'],
        ['bold', 'The car. With a better one I would stay here.', 'ONE CLASS DOWN: "THE CAR WAS TOO SLOW"'],
        ['spicy', 'The money. The others have much more of it.', 'ONE CLASS DOWN: "WE HAD NO MONEY"']);
    q('all', 'stay', 'You finished {table} in the table, so you stay in this class. Are you disappointed?',
        ['humble', 'Yes. We were not good enough.', 'STAYS IN CLASS: "NOT GOOD ENOUGH"'],
        ['bold', 'Yes. I am ready for the next class.', 'STAYS: "I AM READY FOR THE NEXT CLASS"'],
        ['funny', 'A little. But I know the good parking places.', 'STAYS, KNOWS THE GOOD PARKING PLACES']);
    q('all', 'stay', 'You stay in this class and drive the same three races again. What will you do better?',
        ['humble', 'Make fewer mistakes. I made too many.', 'STAYS: "I MADE TOO MANY MISTAKES"'],
        ['bold', '*I know these tracks now. I can win here.', 'STAYS: "I CAN WIN HERE"'],
        ['funny', 'Learn from my mistakes. It is a long list.', 'STAYS, WITH A LONG LIST OF MISTAKES']);
    q('loud', 'stay', 'This was your {attempt} try in this class, and you did not move up. Why do you continue?',
        ['humble', 'I love racing, even when I lose.', '{attempt} TRY: "I LOVE RACING"'],
        ['bold', 'Because I know that I can do it.', '{attempt} TRY: "I CAN DO IT"'],
        ['funny', 'We have already paid for the tyres.', '{attempt} TRY: TYRES ARE ALREADY PAID']);
    q('gossip', 'stay', 'You stay in this class. People say you are not good enough for the next one. Are they right?',
        ['humble', 'Today, yes. I will work to change that.', 'STAYS: "TODAY THEY ARE RIGHT"'],
        ['spicy', 'They should race me first and talk later.', 'STAYS: "RACE ME FIRST, TALK LATER"'],
        ['funny', 'The table says the same. I will ask it again.', 'STAYS: "THE TABLE AGREES WITH THEM"']);
    q('all', 'champion', 'You started with an old wreck, and now you are the champion. Who do you want to thank?',
        ['humble', 'My crew. Without them I would have stopped.', 'CHAMPION THANKS THE CREW'],
        ['bold', 'Everybody who said that I could not do it.', 'CHAMPION THANKS THE CRITICS'],
        ['funny', 'The person who sold me that wreck. It was cheap.', 'CHAMPION THANKS SELLER OF THE WRECK'], 'titleWon');
    q('all', 'champion', 'You are the champion of the highest class. Will you continue, or will you stop now?',
        ['humble', 'First I will rest. Then I will ask my crew.', 'CHAMPION WILL REST FIRST'],
        ['bold', 'I will continue. I want to win it again.', 'CHAMPION WANTS TO WIN IT AGAIN'],
        ['funny', 'I must continue. I still owe the bank money.', 'CHAMPION CONTINUES FOR THE BANK'], 'titleWon');
    q('all', 'champion', 'You finished {table} in the highest class of all. What did you need to become the champion?',
        ['humble', 'Fewer mistakes. The champion made almost none.', '{table} OF ALL: "I NEEDED FEWER MISTAKES"'],
        ['bold', 'A little more time. Next year I will do it.', '{table} OF ALL: "NEXT YEAR I WILL DO IT"'],
        ['funny', 'A bigger garage. But I am happy with {table}.', '{table} OF ALL, WANTS A BIGGER GARAGE'], 'titleLost');
    q('all', 'champion', 'You started with an old wreck, and now you are {table} in the highest class. Are you proud?',
        ['humble', 'Yes, but most of all I am proud of my crew.', 'FROM A WRECK TO {table}: "PROUD OF MY CREW"'],
        ['bold', 'Yes. Nobody believed that I could come this far.', 'FROM A WRECK TO {table}: "NOBODY BELIEVED"'],
        ['funny', 'Yes. I still have the wreck. It still leaks oil.', 'FROM A WRECK TO {table}: "I STILL HAVE IT"'], 'titleLost');

    // ---- promises
    q('gossip', 'promiseKept', 'You promised to beat {promised}, and you did it. Were you sure before the race?',
        ['humble', 'No. {promisedFirst} is very fast. I was nervous.', 'PROMISE KEPT, BUT "I WAS NERVOUS"', 'friend:promised'],
        ['bold', 'Yes. I only promise what I can do.', 'PROMISE KEPT: "I WAS SURE"'],
        ['spicy', 'Yes. {promisedFirst} is not that fast.', 'PROMISE KEPT: "{promisedFirst} IS NOT FAST"', 'feud:promised']);
    gently(null, { 2: ['Yes. I knew where to pass {promisedFirst}.', 'PROMISE KEPT: KNEW WHERE TO PASS'] });
    q('all', 'promiseKept', 'You promised to beat {promised}, and you did it. What do you say to {promisedFirst} now?',
        ['humble', 'That it was a good fight. I respect that.', 'PROMISE KEPT, RESPECT FOR {promisedFirst}', 'friend:promised'],
        ['spicy', 'That I can do it again next time.', '{promisedFirst} BEATEN: "I CAN DO IT AGAIN"', 'feud:promised'],
        ['funny', 'Sorry. I had to do it. It was in the newspaper.', '{promisedFirst} BEATEN, AS WE WROTE']);
    q('all', 'promiseKept', 'You promised a {promisedPlace} place, and you finished {pos}. Do you promise more now?',
        ['humble', 'No. I was nervous all day because of it.', 'PROMISE KEPT, BUT NO NEW PROMISE'],
        ['bold', 'Yes. I will be in the {better} next time.', 'PROMISE KEPT, NEW PROMISE: {better}', 'better'],
        ['funny', 'Let me enjoy this one for a day first.', 'PROMISE KEPT, NOW A DAY OFF'], 'promisedPlace');
    q('all', 'promiseKept', 'You promised a {promisedPlace} place, and people had doubts. You finished {pos}. Are you proud?',
        ['humble', 'I am mostly happy that it is over.', 'PROMISE KEPT: "I AM HAPPY IT IS OVER"'],
        ['bold', 'Yes. People should believe me next time.', 'PROMISE KEPT: "BELIEVE ME NEXT TIME"'],
        ['funny', 'Yes. I was one of the people with doubts.', 'PROMISE KEPT: "I HAD DOUBTS, TOO"'], 'promisedPlace');
    q('all', 'promiseKept', 'You promised to win this race, and you won it. How much pressure did you feel?',
        ['humble', 'A lot. I did not sleep well.', 'PROMISED WIN AFTER A BAD NIGHT'],
        ['bold', 'None. I knew that I could do it.', 'PROMISED WIN: "I FELT NO PRESSURE"'],
        ['funny', 'Enough. Next time I will promise 5th place.', 'WINNER: "NEXT TIME I PROMISE 5TH PLACE"'], 'promisedWin');
    q('all', 'promiseBroken', 'You promised a {promisedPlace} place, but you finished {pos}. Why should fans believe you now?',
        ['humble', 'I must show them results, not words.', '"I MUST SHOW RESULTS, NOT WORDS"'],
        ['bold', 'Because I will be in the {better} next time.', 'PROMISE BROKEN, NEW PROMISE: {better}', 'better'],
        ['funny', 'They should wait until after the race.', '{driver}: "BELIEVE ME AFTER THE RACE"'], 'promisedPlace');
    q('all', 'promiseBroken', 'You promised a {promisedPlace} place, and we printed it. You finished {pos}. Did you say too much?',
        ['humble', 'Yes. I will be more careful with my words.', 'PROMISE BROKEN: "I SAID TOO MUCH"'],
        ['spicy', 'You asked for a promise. I gave you one.', 'PROMISE BROKEN: DRIVER BLAMES THE PRESS'],
        ['funny', 'Yes. Can you print it smaller next time?', 'PROMISE BROKEN: "PRINT IT SMALLER"'], 'promisedPlace');
    q('gossip', 'promiseBroken', 'You promised to beat {promised}, but {promisedFirst} finished in front of you. What happened?',
        ['humble', '{promisedFirst} was better today. I accept it.', '{promisedFirst} "WAS BETTER TODAY"', 'friend:promised'],
        ['spicy', '{promisedFirst} had luck. This is not over.', '{promisedFirst} "HAD LUCK"', 'feud:promised'],
        ['funny', '{promisedFirst} did not know about my promise.', 'PROMISE BROKEN: {promisedFirst} DID NOT KNOW'], 'promisedAhead');
    gently(null, { 1: ['{promisedFirst} was faster today. This is not over.', '{promisedFirst} "WAS FASTER, FOR NOW"'] });
    q('all', 'promiseBroken', 'You promised to beat {promised}, but you finished behind. Do you regret the promise?',
        ['humble', 'Yes. I should respect {promisedFirst} more.', '{driver}: "MORE RESPECT FOR {promisedFirst}"', 'friend:promised'],
        ['bold', 'No. I still think that I am faster.', '"I AM STILL FASTER THAN {promisedFirst}"', 'feud:promised'],
        ['funny', 'A little. I hope that nobody read it.', 'PROMISE BROKEN: "I HOPE NOBODY READ IT"'], 'promisedAhead');
    q('all', 'promiseBroken', 'You promised to win, but you finished {pos}. Did you really believe that you could win?',
        ['humble', 'I hoped for it. I should not have said it.', '{driver}: "I SHOULD NOT HAVE SAID IT"'],
        ['bold', 'Yes. And I still believe it.', '{driver}: "I STILL BELIEVE I CAN WIN"'],
        ['funny', 'Yes, until the race started.', '"I BELIEVED IT BEFORE THE RACE"'], 'promisedWin');

    // ---- old words come back: what was said in the last interview, and a very different race
    q('all', 'bigWords', 'Last time you said: "{said}" Today you finished {pos}. Do you still think so?',
        ['humble', 'No. Today showed that I was wrong.', '{driver}: "I WAS WRONG"'],
        ['bold', 'Yes. One bad race does not change that.', '"ONE BAD RACE CHANGES NOTHING"'],
        ['funny', 'I hoped that you had forgotten it.', '{driver} HOPED THAT WE HAD FORGOTTEN']);
    q('strict', 'bigWords', 'Last time you told us: "{said}" Now you finished {pos}. Do you regret those words?',
        ['humble', 'Yes. I should drive first and talk later.', '{driver}: "DRIVE FIRST, TALK LATER"'],
        ['spicy', 'No. Ask me again after the next race.', '{driver}: "ASK ME AFTER THE NEXT RACE"'],
        ['funny', 'They sounded better before this race.', '"IT SOUNDED BETTER BEFORE THE RACE"']);
    q('all', 'smallWords', 'Last time you said: "{said}" Today you finished {pos}. Are you better than you think?',
        ['humble', 'Maybe. But I can still have a bad day.', '{driver}: "I CAN STILL HAVE A BAD DAY"'],
        ['bold', 'Yes. Now I know it, too.', '{driver}: "NOW I KNOW THAT I AM GOOD"'],
        ['funny', 'Do not tell my crew. They will expect it now.', '{driver} IS AFRAID OF HIGH HOPES']);

    // ---- a feud: who ends higher in the table of this championship?
    q('all', 'feudOn', 'One race is left, and {feud} is above you in the table. Can you still win this feud?',
        ['humble', 'Yes, but it will be hard. {feudFirst} is good.', 'FEUD: "{feudFirst} IS GOOD"'],
        ['bold', 'Yes. I need one good race.', 'FEUD: "I NEED ONE GOOD RACE"'],
        ['spicy', 'Yes. {feudFirst} gets nervous at the end.', '{feudFirst} "GETS NERVOUS AT THE END"'], 'feudDown');
    gently(null, { 2: ['Yes. {feudFirst} has not seen my best race yet.', '{feudFirst} "HAS NOT SEEN MY BEST"'] });
    q('all', 'feudOn', 'You are above {feud} in the table with one race left. Have you already won this feud?',
        ['humble', 'No. {feudFirst} never gives up.', '{feudFirst} "NEVER GIVES UP"'],
        ['bold', 'Yes. {feudFirst} is not fast enough.', '{feudFirst} "IS NOT FAST ENOUGH"'],
        ['funny', 'Ask me after the race. I am careful today.', 'FEUD: NO ANSWER BEFORE THE LAST RACE'], 'feudUp');
    q('gossip', 'feudOn', 'You and {feud} did not say hello today. Is this feud still only about racing?',
        ['humble', 'Yes. I respect {feudFirst} as a driver.', '"I RESPECT {feudFirst} AS A DRIVER"'],
        ['spicy', 'No. I do not like how {feudFirst} talks about me.', '"I DO NOT LIKE HOW {feudFirst} TALKS"'],
        ['funny', 'Yes. We both forgot to say hello.', '{feudFirst} FORGOT TO SAY HELLO']);
    gently('You and {feud} have a feud. Is it still only about racing?', { 1: ['No. It is also about the best headline.', 'FEUD WITH {feudFirst} FOR THE BEST HEADLINE'], 2: ['Yes. My mother still cheers for {feudFirst}.', 'MOTHER STILL CHEERS FOR {feudFirst}'] });
    q('all', 'feudWon', 'You finished above {feud} in the table, so you won the feud. Will you shake hands now?',
        ['humble', 'Yes. {feudFirst} made me a better driver.', 'FEUD OVER: HANDSHAKE WITH {feudFirst}', 'friend:feud'],
        ['spicy', 'No. {feudFirst} should come to me first.', 'FEUD WON: "{feudFirst} MUST COME TO ME"'],
        ['funny', 'Yes, but I will keep my gloves on.', 'FEUD OVER: HANDSHAKE WITH GLOVES ON']);
    gently('You finished above {feud} in the table, so you won the feud. Is it over now?', { 1: ['Only until {feudFirst} wants to try again.', 'FEUD WON: "{feudFirst} CAN TRY AGAIN"'], 2: ['Yes. Now I need a new hobby.', 'FEUD WON, NEEDS A NEW HOBBY'] });
    q('gossip', 'feudWon', 'You finished above {feud} in the table. {feudFirst} says you were only lucky. Is that true?',
        ['humble', 'I had some luck. {feudFirst} is a strong driver.', 'FEUD WON: "{feudFirst} IS STRONG"'],
        ['bold', 'No. I would win again.', 'FEUD WON: "I WOULD WIN AGAIN"'],
        ['funny', 'Yes. I was lucky for three races.', 'FEUD WON: "LUCKY FOR THREE RACES"']);
    gently('You finished above {feud} in the table. Was there some luck in it?');
    q('loud', 'feudWon', 'The feud is over, and you finished above {feud}! How do you feel?',
        ['humble', 'Happy. {feudFirst} made it very hard for me.', 'FEUD WON: "{feudFirst} MADE IT HARD"', 'friend:feud'],
        ['bold', 'Very good. I showed who is faster.', 'FEUD WON: "I SHOWED WHO IS FASTER"'],
        ['funny', 'Good. Now I can read the newspaper again.', 'FEUD WON, CAN READ THE NEWS AGAIN']);
    q('all', 'feudLost', '{feud} finished above you in the table, so you lost the feud. Do you accept that?',
        ['humble', 'Yes. {feudFirst} was better. Well done.', '{feudFirst} "WAS BETTER. WELL DONE."', 'friend:feud'],
        ['bold', 'For now. I will be back.', 'FEUD LOST: "I WILL BE BACK"'],
        ['spicy', 'No. {feudFirst} had the better car.', '{feudFirst} "HAD THE BETTER CAR"']);
    q('gossip', 'feudLost', '{feud} finished above you and says that it was easy to beat you. What is your answer?',
        ['humble', 'It was fair. I must work harder.', 'FEUD LOST: "I MUST WORK HARDER"', 'friend:feud'],
        ['spicy', '{feudFirst} should not say that before the next race.', '{feudFirst} WARNED AFTER THE FEUD'],
        ['funny', '{feudFirst} looked very tired after that easy win.', '{feudFirst} "LOOKED VERY TIRED"']);
    gently('{feud} finished above you in the table. What do you say to {feudFirst} now?', { 0: ['Well done. I must work harder.', 'FEUD LOST: "WELL DONE, {feudFirst}"'], 1: ['Do not relax before the next race.', '{feudFirst} WARNED AFTER THE FEUD'], 2: ['You win. You can carry my tools.', '{feudFirst} WINS, MAY CARRY THE TOOLS'] });

    // ---- people the driver knows: friends, and old enemies
    q('all', 'friend', 'You and {friend} are friends, and you finished one place in front. Is that a problem?',
        ['humble', 'No. {friendFirst} said well done to me.', '{friendFirst} SAYS WELL DONE TO A FRIEND'],
        ['spicy', 'No. {friendFirst} knows that I am faster.', '{friendFirst} "KNOWS THAT I AM FASTER"'],
        ['funny', 'No. But I will pay for dinner tonight.', 'DINNER FOR {friendFirst} AFTER THE RACE'], 'friendBehind');
    q('all', 'friend', 'Your friend {friend} finished one place in front of you. Did you let {friendFirst} pass?',
        ['humble', 'No. {friendFirst} was faster today.', '"MY FRIEND {friendFirst} WAS FASTER"'],
        ['bold', 'No. On the track I race against everybody.', '"I RACE AGAINST FRIENDS, TOO"'],
        ['funny', 'No, and I will hear about it all week.', '{friendFirst} WILL TALK ABOUT IT ALL WEEK'], 'friendAhead');
    q('all', 'enemy', 'You once won a feud against {enemy}. Today you finished next to each other. Is it over?',
        ['humble', 'For me, yes. We can talk again.', 'PEACE WITH {enemyFirst}', 'friend:enemy'],
        ['spicy', 'Not if {enemyFirst} wants to try again.', 'NEW FEUD WITH {enemyFirst}?', 'feud:enemy'],
        ['funny', 'I hope so. The last one made me tired.', 'TOO TIRED FOR A FEUD WITH {enemyFirst}'], 'enemyBeaten');
    q('all', 'enemy', '{enemy} won your last feud. Today you finished next to each other. Do you want a new chance?',
        ['humble', 'No. I only want good races with {enemyFirst}.', '{driver} WANTS PEACE WITH {enemyFirst}', 'friend:enemy'],
        ['spicy', 'Yes. This time I will finish above {enemyFirst}.', 'WANTS TO BEAT {enemyFirst} THIS TIME', 'feud:enemy'],
        ['funny', 'Not today. I have not forgotten the last one.', 'NO NEW FEUD WITH {enemyFirst} TODAY'], 'enemyBetter');

    // ---- sponsors
    q('all', 'sponsorMissed', 'You did not reach the goal of your sponsor, {sponsor}. What will you tell them?',
        ['humble', 'The truth. I was not good enough today.', '{sponsor} WILL HEAR THE TRUTH'],
        ['bold', 'That my best race is still to come.', '"MY BEST RACE IS STILL TO COME"'],
        ['funny', 'That their name looked good on the car.', '{sponsor} "LOOKED GOOD ON THE CAR"']);
    q('gossip', 'sponsorMissed', '{sponsor} pays you, but you did not reach their goal. Are you afraid to lose them?',
        ['humble', 'Yes. We need that money.', '"WE NEED THE MONEY OF {sponsor}"'],
        ['bold', 'No. Other sponsors will call me.', '"OTHER SPONSORS WILL CALL ME"'],
        ['spicy', 'No. They can try to drive this car.', '{sponsor} INVITED TO DRIVE THE CAR']);
    q('gossip', 'sponsorMet', 'You reached the goal of your sponsor, {sponsor}. Do you race for them or for yourself?',
        ['humble', 'For my crew. The sponsor helps us a lot.', '{sponsor} "HELPS US A LOT"'],
        ['bold', 'For myself. That is good for them, too.', '"I RACE FOR MYSELF"'],
        ['spicy', 'For the money. We all do.', '"WE ALL RACE FOR MONEY"']);
    q('all', 'sponsorMet', 'You reached the goal of your sponsor, {sponsor}. Will you ask them for more money now?',
        ['humble', 'No. I am happy that they believe in us.', '{driver} IS HAPPY WITH {sponsor}'],
        ['bold', 'Yes. I am worth more now.', '"I AM WORTH MORE MONEY NOW"'],
        ['funny', 'My crew has already written the letter.', '{sponsor} WILL GET A LETTER']);

    // ---- BLUNDERS: the only questions that are not true, and must be wrong in a way that nobody can miss. Two reporters are not
    // prepared: Folke Felskriv of Fast Facts has not read the result list, has old notes and mixes people up; Milo Måltid of the
    // Town Post normally writes about food and does not know the sport. The bar above shows the real result, one answer always puts
    // it right, and the headline is wrong whatever is said. Asked by foolishQuestion alone, never in the order of the stories.
    q('=facts', 'blunder', 'That was a disappointing race for you. Why were you so far behind the winner?',
        ['humble', 'I was not behind. I won. It is in the result list.', '{driver} DISAPPOINTED AFTER BAD RACE'],
        ['spicy', 'I won. Please read the results before you ask.', '{driver} ANGRY AFTER BAD RACE'],
        ['funny', 'I won. I would like more bad races like this.', '{driver} WANTS MORE BAD RACES'], 'won');
    q('=facts', 'blunder', 'Congratulations on your podium today! How does it feel?',
        ['humble', 'I finished {pos}. You mean another driver.', '{driver} IS MODEST ABOUT THE PODIUM'],
        ['spicy', 'I finished {pos}. Did you look at the results?', '{driver} UNHAPPY WITH THE PODIUM'],
        ['funny', 'Podium? I finished {pos}. But thank you.', '{driver} THANKS US FOR THE PODIUM'], 'low');
    q('=facts', 'blunder', 'Congratulations, {winner}! When did you know that you would win?',
        ['humble', 'I am {driver}. {winnerFirst} won. I finished {pos}.', '{winnerFirst} WINS AND FINISHES {pos}'],
        ['spicy', 'I am {driver}. My name is on the car.', '{winnerFirst} PROUD OF NAME ON THE CAR'],
        ['funny', 'You must ask {winnerFirst}. I was behind.', '{winnerFirst} WINS FROM BEHIND'], 'behindWinner');
    q('=facts', 'blunder', '{behind}, you finished 2nd today. What did the winner do better than you?',
        ['humble', 'I am {driver}. I won. {behindFirst} was 2nd.', '{behindFirst} SAYS: "I WON"'],
        ['bold', 'I am {driver}, the winner. I was faster.', '{behindFirst}: "I WAS FASTER THAN THE WINNER"'],
        ['spicy', 'I am the winner. Look at your list again.', '{behindFirst} ANGRY ABOUT 2ND PLACE'], 'won');
    gently(null, { 2: ['I am the winner. Look at your list again.', '{behindFirst} READS THE LIST AGAIN'] });
    q('=facts', 'blunder', 'That was a terrible crash today. Can your car be repaired?',
        ['humble', 'I did not crash. My car is fine. Look at it.', '{driver}: CAR IS FINE AFTER BIG CRASH'],
        ['spicy', 'I did not crash. Which race did you watch?', '{driver} FORGETS THE CRASH'],
        ['funny', 'I did not crash. Please do not scare my crew.', '{driver} SCARES CREW AFTER CRASH'], 'noCrash');
    q('=facts', 'blunder', 'You finished {prev} today. Are you happy with that result?',
        ['humble', 'That was the last race. Today I finished {pos}.', '{driver} TALKS ABOUT {prev} PLACE'],
        ['spicy', 'Your notes are old. Today I finished {pos}.', '{driver} NOT HAPPY WITH {prev} PLACE'],
        ['funny', 'I was {prev} last time. That is old news.', '{driver} WANTS {prev} PLACE AGAIN'], 'otherPlace');
    q('=facts', 'blunder', 'I wrote your name as "Zebedee" in my last text. That is right, yes?',
        ['humble', 'No. My name is {driver}. Please change it.', 'ZEBEDEE WANTS TO CHANGE NAME'],
        ['spicy', 'No. It is {driver}. It is in the start list.', 'ZEBEDEE ANGRY ABOUT THE START LIST'],
        ['funny', 'No. But Zebedee can have my bad results.', 'BAD RESULTS FOR ZEBEDEE'], 'factsAgain');
    q('=facts', 'blunder', 'So, Zebedee, you finished {pos} today. How was the race?',
        ['humble', 'It was fine. But my name is still {driver}.', 'ZEBEDEE: "THE RACE WAS FINE"'],
        ['spicy', 'We talked about this. My name is {driver}.', 'ZEBEDEE DOES NOT WANT TO TALK'],
        ['funny', 'I will ask Zebedee. My name is {driver}.', 'ZEBEDEE WILL ASK ZEBEDEE'], 'metZebedee');
    q('=facts', 'blunder', 'You and {behind} drive for the same team. Did the team tell you to finish in front?',
        ['humble', 'No. We are in different teams. We are rivals.', '{driver} AND {behindFirst} LEAVE THEIR TEAM'],
        ['spicy', 'No. Every team is in the start list. Read it.', 'TEAM ORDER FOR {behindFirst}?'],
        ['funny', 'We are rivals. But {behindFirst} would like that.', '{behindFirst} HAPPY WITH TEAM ORDER'], 'notLast');
    gently('You and {behind} share a garage. Who has to clean the floor?', { 0: ['We do not share a garage. We are rivals.', '{driver} AND {behindFirst} SHARE A GARAGE'], 1: ['Nobody. The start list shows our teams. Read it.', '{behindFirst} MUST CLEAN THE FLOOR'], 2: ['We are rivals. But {behindFirst} may bring a broom.', '{behindFirst} BRINGS A BROOM'] });
    q('=facts', 'blunder', 'I was not here during the race. Can you tell me who won?',
        ['humble', '{winner} won. I finished {pos}.', '{driver} WINS THE RACE'],
        ['spicy', '{winner}. It is on the board behind you.', '{driver} DOES NOT KNOW WHO WON'],
        ['funny', '{winner}. I was here, so I saw it.', '{driver} WATCHES THE RACE'], 'behindWinner factsAgain');
    q('=facts', 'blunder', 'You told me last time that you will stop after this season. Why?',
        ['humble', 'I never said that. I will not stop.', '{driver} STOPS AFTER THIS SEASON'],
        ['spicy', 'That was another driver. Check your notes.', 'WHY {driver} WILL STOP'],
        ['funny', 'Did I? Please do not tell my crew.', '{driver} HIDES THE END FROM THE CREW'], 'factsOld');
    q('=soup', 'blunder', 'I normally write about food, so I am new here. Who decides how many laps you drive?',
        ['humble', 'The organisers. It is the same for all of us.', 'DRIVER MAY NOT CHOOSE THE LAPS'],
        ['spicy', 'The organisers. It is in the programme.', 'DRIVER DID NOT CHOOSE THE LAPS'],
        ['funny', 'The organisers. I would stop earlier for lunch.', 'DRIVER WANTS A LUNCH BREAK']);
    q('=soup', 'blunder', 'You finished {pos}. Is that good or bad? I do not know this sport.',
        ['humble', 'It is good. Eight cars started.', '{pos} PLACE: ONLY EIGHT CARS STARTED'],
        ['spicy', 'It is good. Ask the drivers behind me.', 'DRIVER DOES NOT WANT TO EXPLAIN'],
        ['funny', 'It is good. You can see my crew dancing.', 'CREW DANCES, DRIVER ONLY {pos}'], 'secondOrThird');
    q('=soup', 'blunder', 'You took the longer road once today. Was that a mistake?',
        ['humble', 'No. That is the joker lap. We must all take it once.', 'DRIVER TAKES THE WRONG ROAD'],
        ['spicy', 'No. It is the joker lap. It is in the rules.', 'RULES SEND DRIVER THE WRONG WAY'],
        ['funny', 'No, it is a rule. I also asked why at first.', 'DRIVER ASKS WHY THE ROAD WAS LONGER'], 'jokerClass');
    q('=soup', 'blunder', 'You drove very fast today. Did anybody finish before you?',
        ['humble', 'No. I won the race.', 'DRIVER WAS FAST, RESULT NOT KNOWN'],
        ['spicy', 'No. I won. They said it on the loudspeaker.', 'DRIVER HEARS RESULT ON LOUDSPEAKER'],
        ['funny', 'No. I won. That is why I have this cup.', 'DRIVER HAS A CUP, REASON NOT KNOWN'], 'won');
    q('=soup', 'blunder', 'You all start at the same time. Is it not safer to start one after the other?',
        ['humble', 'Maybe. But then it is not a race.', 'DRIVER WANTS A SAFER START'],
        ['spicy', 'It is a race, not a queue at the bank.', 'DRIVER COMPARES THE START WITH A BANK'],
        ['funny', 'Yes, if I can go first.', 'DRIVER WANTS TO START ALONE'], 'soupAgain');
    q('=soup', 'blunder', 'Some people are taking the wheels off your car. Do you know them?',
        ['humble', 'Yes. They are my mechanics. It is their job.', 'STRANGE PEOPLE TAKE WHEELS OFF CAR'],
        ['spicy', 'They are my mechanics. Look at their shirts.', 'DRIVER LIKES THE SHIRTS OF MECHANICS'],
        ['funny', 'My mechanics. I hope they put them back.', 'DRIVER WANTS THE WHEELS BACK'], 'soupAgain');
    q('=soup', 'blunder', 'There are many dents in your car. Were they there when you bought it?',
        ['humble', 'No. They are from the race today.', 'DRIVER BUYS CAR WITH MANY DENTS'],
        ['spicy', 'No. Did you see the race at all?', 'DRIVER DOES NOT KNOW ABOUT THE DENTS'],
        ['funny', 'No. I collected them all today.', 'DRIVER COLLECTS DENTS'], 'damaged');
    q('=soup', 'blunder', 'You finished {pos}. Did you drive slowly to save fuel?',
        ['humble', 'No. I drove as fast as I could.', 'DRIVER SAVES FUEL AND FINISHES {pos}'],
        ['spicy', 'No. This is a race. Nobody drives slowly here.', 'DRIVER: "NOBODY DRIVES SLOWLY"'],
        ['funny', 'No, but I will tell my crew that I did.', 'CREW HAPPY ABOUT SAVED FUEL'], 'low soupAgain');
    q('=soup', 'blunder', 'I must send my text in five minutes. How do the points work?',
        ['humble', 'You get ten for a win, and fewer for each place.', 'EVERY DRIVER GETS TEN POINTS'],
        ['spicy', 'You had all day to ask that. Ten for a win.', 'DRIVER NEEDED ALL DAY FOR TEN POINTS'],
        ['funny', 'Ten for a win. I normally get fewer.', 'DRIVER NORMALLY GETS FEWER POINTS'], 'soupAgain');
    q('=soup', 'blunder', 'I have lost my notes from last time. Who decides how many laps you drive?',
        ['humble', 'The organisers. I told you that last time.', 'DRIVER STILL MAY NOT CHOOSE THE LAPS'],
        ['spicy', 'You asked me that before. The organisers.', 'DRIVER DOES NOT LIKE THE LAPS'],
        ['funny', 'Still the organisers. Shall I write it down?', 'DRIVER WANTS TO WRITE THE RULES'], 'metLaps');

    // ---- money: no sponsors in the first two classes, the first one in the third
    q('all', 'poor', 'You finished {pos}, and you have no sponsor. How do you pay for racing?',
        ['humble', 'With my own money. It is not easy.', '{driver}: "I PAY FOR IT MYSELF"'],
        ['bold', 'With prize money. I plan to win a lot of it.', '{driver} WILL PAY WITH PRIZE MONEY'],
        ['funny', 'I sold my sofa. I am never at home anyway.', '{driver} SOLD THE SOFA TO GO RACING']);
    q('=riot weld', 'poor', 'You finished {pos} without a sponsor. What do you say to companies that read this?',
        ['humble', 'Please call us. We work hard for every part.', '{driver}: "PLEASE CALL US"'],
        ['bold', 'Call me now. Later I will cost more.', '{driver}: "LATER I WILL COST MORE"'],
        ['funny', 'There is a lot of free space on my car.', 'FREE SPACE ON THE {pos} PLACE CAR']);
    q('=sheet', 'poor', 'You finished {pos}, but no sponsor has called you. Does that make you angry?',
        ['humble', 'No. I am new. I must show more first.', '{driver}: "I MUST SHOW MORE FIRST"'],
        ['spicy', 'Yes. They only look at rich teams.', '"SPONSORS ONLY LOOK AT RICH TEAMS"'],
        ['funny', 'A little. Only my bank calls me.', '{driver}: "ONLY MY BANK CALLS ME"']);
    q('all', 'firstSponsor', 'You have a sponsor now: {sponsor}. What does that change for your team?',
        ['humble', 'We can buy parts. That helps us a lot.', '{sponsor} HELPS THE TEAM TO BUY PARTS'],
        ['bold', 'Now we can fight against the big teams.', 'WITH {sponsor} AGAINST THE BIG TEAMS'],
        ['funny', 'My crew gets a warm lunch now.', '{sponsor} PAYS FOR A WARM LUNCH']);
    q('=sheet redline', 'firstSponsor', '{sponsor} gives you money now and wants results. Do you feel more pressure?',
        ['humble', 'Yes. I do not want to disappoint them.', 'AFRAID TO DISAPPOINT {sponsor}'],
        ['bold', 'No. They chose me because I am good.', '{sponsor} "CHOSE ME BECAUSE I AM GOOD"'],
        ['spicy', 'No. It was worse without money.', '"IT WAS WORSE WITHOUT MONEY"']);

    // ---- the next race
    q('all', 'next', 'You finished {pos} today. The next race is at {nextTrack}. What do you expect there?',
        ['humble', 'A hard race. I still make mistakes.', '{nextTrack}: "A HARD RACE"'],
        ['bold', 'I will finish in the {better} there.', 'PROMISES {better} AT {nextTrack}', 'better'],
        ['funny', 'More corners than I like.', '{nextTrack} "HAS TOO MANY CORNERS"']);
    q('all', 'next', 'The next race is at {nextTrack}. After {pos} place today, are you looking forward to it?',
        ['humble', 'Yes, but I know that it will be difficult.', 'NEXT RACE "WILL BE DIFFICULT"'],
        ['bold', 'Yes. I would like to race tomorrow.', '"I WOULD LIKE TO RACE TOMORROW"'],
        ['funny', 'I am. My crew wants to sleep first.', 'CREW WANTS TO SLEEP BEFORE THE NEXT RACE']);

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
            // for the namesakes of real drivers
            gentle: { good: ['Your rival nods. The fans love it.', 'Your rival laughs. The fans cheer for you.'], fine: ['Your rival goes back to work. Nobody won this one.', 'Your rival thinks about it, then goes back to work.'], poor: ['Your rival smiles. The fans wanted more courage.', 'The fans do not like it. They wanted you to stand up.'] },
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
        MEETING[meeting.id] = latest = meeting;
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
    gently(null, { 2: ['No. That was my mechanic.', 'POLICE GOES TO SEE THE MECHANIC', 'THE PHOTO SHOWS YOUR CAR'] });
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
    gently(null, { 2: ['No. Ask the person who said that.', 'NOBODY WANTS TO SAY IT AGAIN', 'FALSE STORY COSTS YOU FANS'] });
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
    gently(null, { 2: ['A goat was standing next to it.', 'WINNER WAS RIGHT ABOUT THE GOAT', 'NOBODY FOUND A GOAT'] });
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
    gently(null, { 2: ['My name bigger than your logo.', 'SPONSOR PRINTS A SMALLER LOGO'] });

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
    gently('"Can you move your truck?" says {rival}. "I cannot get out."', { 1: ['Sorry. I will move it at once.', 'TRUCK MOVED, EVERYBODY GETS OUT'] });
    meet('hot', 'gave', '"You used weapons today," says {rival}. "Can you not win without them?"',
        ['bold', 'I can. But this is faster.', ['"I CAN WIN WITHOUT WEAPONS"', 0, 4]],
        ['humble', 'You are right. I am sorry.', ['DRIVER SORRY FOR USING WEAPONS', 0, -2]],
        ['spicy', 'Stand in front of me and find out.', ['RIVAL TOLD TO WATCH OUT', 0, 3]]);
    gently('"You used a lot of weapons today," says {rival}. "Can you win without them, too?"');
    meet('hot', 'win', '"That was only luck," says {rival}. Was it?',
        ['bold', 'No. I was faster than you.', ['WINNER: "I WAS FASTER"', 0, 4]],
        ['humble', 'Maybe. You are a very good driver.', ['WINNER SAYS IT WAS LUCK', 0, -3]],
        ['spicy', 'Is that also why you lost?', ['WINNER ANSWERS {rival}', 0, 3]]);
    gently('"Good race. A little luck, too?" says {rival}. Was it?', { 2: ['A little. You had some last time, too.', 'WINNER ANSWERS {rival}'] });
    meet('hot', 'crash', '"You drive like a beginner," says {rival}. "Look at your car!"',
        ['bold', 'I drive hard. That is why I am here.', ['DAMAGED CAR, PROUD DRIVER', 0, 4]],
        ['humble', 'Yes. It was a bad day.', ['RIVAL LAUGHS AT DAMAGED CAR', 0, -2]],
        ['funny', 'It was too clean. I fixed that.', ['CAR WAS TOO CLEAN, SAYS DRIVER', 0, 2]]);
    gently('"That was a hard day," says {rival}. "What happened to your car?"', { 0: ['I drive hard. That happened.', 'DAMAGED CAR, PROUD DRIVER'], 1: ['Too much. It was a bad day.', 'RIVAL LOOKS AT DAMAGED CAR'] });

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
    gently(null, { 2: ['It is not mine. It belongs to my dog.', 'COLLECTOR GOES TO TALK TO THE DOG', 'COLLECTOR COMES BACK ANGRY'] });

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
        const position = whole(c.position, 1, 11, 5);
        // Without word from the game, only a win over one of the great names counts as beating a favourite.
        const second = position === 1 && RTG.DRIVERS.find(function (row) { return row.name === c.rivalName; });
        return {
            classId: classId,
            raceInCup: whole(c.raceInCup, 0, 2, 0),
            position: position,
            worstPosition: whole(c.worstPosition, position, 8, position),
            favouriteName: name(c.favouriteName, 24, second && second.skill >= 0.8 ? second.name : ''),
            previousPosition: c.previousPosition > 0 ? whole(c.previousPosition, 1, 11, null) : null,
            cupPlace: whole(c.cupPlace, 1, 11, 5),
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
            rivalName: name(c.rivalName, 24, 'The Neighbour'),
            trackName: name(c.trackName, 18, ''),
            // Everything below may be missing: null, '' or an empty list then, and no question speaks of it.
            lapPositions: Array.isArray(c.lapPositions) && c.lapPositions.every(function (n) { return whole(n, 1, 11, 0) === n; }) ?
                c.lapPositions.slice() : [],
            gapAhead: position > 1 ? seconds(c.gapAhead) : null,
            gapBehind: position < RTG.fieldSize(classId) ? seconds(c.gapBehind) : null,
            gapWinner: position > 1 ? seconds(c.gapWinner) : null,
            aheadName: position > 1 ? name(c.aheadName, 24, '') : '',
            behindName: position < RTG.fieldSize(classId) ? name(c.behindName, 24, '') : '',
            winnerName: position > 1 ? name(c.winnerName, 24, '') : '',
            crashes: whole(c.crashes, 0, 999, null),
            carCrashes: whole(c.carCrashes, 0, 999, null),
            rescues: whole(c.rescues, 0, 999, null),
            fastestLap: c.fastestLap === true, startPosition: whole(c.startPosition, 1, 11, null),
            cutPenalty: whole(c.cutPenalty, 0, 999, 0),
            crasherName: name(c.crasherName, 24, ''),
            hitByName: name(c.hitByName, 24, ''), hitByTimes: whole(c.hitByTimes, 0, 999, 0),
            victimName: name(c.victimName, 24, ''), victimTimes: whole(c.victimTimes, 0, 999, 0),
            wideName: name(c.wideName, 24, ''), wideTimes: whole(c.wideTimes, 0, 999, 0), wideLapped: c.wideLapped === true, wet: c.wet === true, cars: whole(c.cars, 2, 11, 8),
            passedName: name(c.passedName, 24, ''), lostToName: name(c.lostToName, 24, ''),
            tableRivalName: name(c.tableRivalName, 24, ''), tableGap: whole(c.tableGap, 0, 99, 0),
            tablePlaces: c.tablePlaces && typeof c.tablePlaces === 'object' ? c.tablePlaces : {},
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
    // feud: the rival's id. duel: the feud that the latest race ended (won). friend: who will defend the player once.
    // known: per rival how it ended, 'friend', 'won' or 'lost'. said: words from the last interview worth quoting.
    // fools: how often each hopeless reporter has been there. sense: ordinary interviews since the last of them.
    // races: all races so far. quiet: races since the last meeting. visit: somebody is waiting after this race.
    RTG.newMedia = function () {
        return {
            fans: TUNING.startFans, asked: [], traits: {}, sponsors: [], loyalty: {},
            racing: TUNING.startFans, charm: 0, record: {}, partners: [], news: { met: null, missed: null, loyal: null },
            best: 0, levelUp: null, lastMagazine: null,
            races: 0, quiet: 0, visit: false, lastKind: null,
            promise: null, settled: null,
            feud: null, duel: null, friend: null, known: {}, said: null,
            fools: { facts: 0, soup: 0 }, sense: 0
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
        Object.keys(media.fools).forEach(function (id) { media.fools[id] = own(x.fools, id) ? whole(x.fools[id], 0, 999, 0) : 0; });
        media.sense = whole(x.sense, 0, 999, 0);
        const feud = driverWith(x.feud);
        const friend = driverWith(x.friend);
        const lately = x.duel && typeof x.duel === 'object' ? driverWith(x.duel.rivalId) : null;
        media.feud = feud ? feud.id : null;
        media.friend = friend && friend !== feud ? friend.id : null;
        media.duel = lately ? { rivalId: lately.id, rivalName: lately.name, won: x.duel.won === true } : null;
        RTG.DRIVERS.forEach(function (row) {
            if (own(x.known, row.id) && ['friend', 'won', 'lost'].indexOf(x.known[row.id]) >= 0) media.known[row.id] = x.known[row.id];
        });
        // The words come from the question table again, so a saved game cannot put any in.
        const source = x.said && typeof x.said === 'object' && knownId(QUESTION, x.said.id) ? QUESTION[x.said.id] : null;
        const words = source && source.answers[whole(x.said.key, 0, 2, 0)];
        if (words && words.quotable) {
            media.said = { id: source.id, key: source.answers.indexOf(words), text: words.text, trait: words.trait, place: whole(x.said.place, 1, 11, 5) };
        }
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
        const rivalPlace = promise && promise.type === 'beat' && own(c.places, promise.rivalName) ? whole(c.places[promise.rivalName], 1, 11, null) : null;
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

    // What a feud is about and what it is worth, or null: { rivalId, rivalName, label, win, lose }.
    // The first championship ever is over after the third race; until then nothing can be lost.
    function feudWith(id, classId, media) {
        const rival = driverWith(id);
        if (!rival) return null;
        const lose = media.races <= 3 ? TUNING.firstCupLoss : classId <= TUNING.gentleClass ? TUNING.gentleLoss : TUNING.feudLose;
        return { rivalId: rival.id, rivalName: rival.name, label: 'END ABOVE ' + rival.name.toUpperCase() + ' IN THE TABLE', win: TUNING.feudWin, lose: lose };
    }
    RTG.feudOf = function (oldMedia, classId) {
        const media = RTG.cleanMedia(oldMedia);
        return feudWith(media.feud, whole(classId, 0, 9, 0), media);
    };

    // After RTG.fansAfterRace: the last race of the championship decides a feud. feud is null while nothing is decided.
    RTG.settleFeud = function (oldMedia, ctx) {
        const media = RTG.cleanMedia(oldMedia);
        const c = cleanContext(ctx);
        const feud = feudWith(media.feud, c.classId, media);
        const place = feudPlace(c, media);
        media.duel = null;
        if (!feud || c.raceInCup !== 2) return { media: media, feud: null, won: null, fansChange: 0 };
        media.feud = null;
        if (place === null) return { media: media, feud: null, won: null, fansChange: 0 };
        const won = c.cupPlace < place;
        const before = media.fans;
        moveFans(media, won ? feud.win : -feud.lose);
        media.known[feud.rivalId] = won ? 'won' : 'lost';
        media.duel = { rivalId: feud.rivalId, rivalName: feud.rivalName, won: won };
        if (media.visit) media.quiet = TUNING.meetingGap;
        media.visit = false;
        return { media: media, feud: feud, won: won, fansChange: media.fans - before };
    };

    // One line before the start from the rival of the feud, or else from a friend: { name, first, line, feud }, or null.
    // names: everybody on the grid.
    RTG.rivalTalk = function (oldMedia, names, seed) {
        const media = RTG.cleanMedia(oldMedia);
        const here = function (id) { const row = driverWith(id); return row && names.indexOf(row.name) >= 0 ? row : null; };
        const feud = here(media.feud);
        const driver = feud || here(media.friend);
        if (!driver) return null;
        const lines = feud ? BEFORE.feud[driver.aggression >= 0.6 ? 'hot' : 'cool'] : BEFORE.friend;
        return { name: driver.name, first: firstName(driver.name), line: pick(lines, randomFrom(seed, 'before')), feud: Boolean(feud) };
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
            const rival = driverNamed(c.aheadName);
            return rival ? cleanPromise({ type: 'beat', rivalId: rival.id }) : null;
        }
        const place = kind === 'better' ? c.position - 1 : kind;
        const reach = c.position - place;
        // A winner may promise to win again.
        const fair = (reach >= 1 && reach <= 2) || (place === 1 && c.position === 1);
        return fair ? cleanPromise({ type: 'place', place: place }) : null;
    }

    // Somebody to start a feud or a friendship with, or null. One feud at a time, decided by the table of this championship,
    // so none begins after its last race. One friend at a time, until that friend has helped.
    function linkFor(answer, c, media) {
        const driver = driverNamed(peopleIn(c, media)[answer.feud || answer.friend]);
        if (!driver) return null;
        if (answer.feud) return !media.feud && !c.outcome && c.raceInCup < 2 && own(c.tablePlaces, driver.name) ? driver : null;
        return !media.friend && media.feud !== driver.id && media.known[driver.id] !== 'friend' ? driver : null;
    }

    // The first of the present sponsors who does not like this attitude, or null.
    function upsetBy(trait, media) {
        const id = media.partners.find(function (one) { return SPONSOR[one].hates === trait; });
        return id ? SPONSOR[id].name : null;
    }

    // Can this question be asked about this race? Every fact and promise in it must be there.
    function fits(question, c, media, values) {
        return question.needs.every(function (key) { return own(values, key) && values[key] !== null; }) &&
            question.only.every(function (key) { return ONLY[key](c, media); }) &&
            question.answers.every(function (answer) { return !answer.promise || promiseFor(answer.promise, c); });
    }

    // The sponsor that a question is about, if any.
    function sponsorOf(question, media) {
        return question.story === 'sponsorMet' ? media.news.met : question.story === 'sponsorMissed' ? media.news.missed :
            question.story === 'firstSponsor' ? media.partners[0] || null : null;
    }

    // Now and then the reporter is one of the hopeless ones, never on a day that decides something. Or null.
    function foolishQuestion(c, media, seed) {
        const random = randomFrom(seed, 'fool');
        if (media.sense < TUNING.foolGap || random() >= TUNING.foolChance) return null;
        if (c.outcome || c.retired || media.settled || media.duel) return null;
        const values = facts(c, media, null);
        const rows = QUESTIONS.filter(function (question) { return question.story === 'blunder' && fits(question, c, media, values); })
            .map(function (question) {
                // What only fits today, or only an old acquaintance can say, is the better joke.
                return { question: question, weight: question.only.length ? 3 : 1 };
            });
        const fresh = rows.filter(function (row) { return media.asked.indexOf(row.question.id) < 0; });
        const list = fresh.length ? fresh : notAskedLately(rows, media);
        return list.length ? pickWeighted(list, random).question : null;
    }

    // A question about the most remarkable thing in the race, or null if nothing is known about it.
    RTG.pressQuestion = function (ctx, oldMedia, seed) {
        const c = cleanContext(ctx);
        const media = RTG.cleanMedia(oldMedia);
        const random = randomFrom(seed, 'question');
        const fool = foolishQuestion(c, media, seed);
        if (fool) {
            const say = function (text) { return fill(text, c, null, media); };
            // facts: none, so that the bar above the interview shows where the player really finished.
            return { id: fool.id, magazineId: fool.magazines[0], sponsorId: null, text: say(wording(fool, c, media).text), answers: shuffledAnswers(wording(fool, c, media), random, say), facts: [] };
        }
        const lately = media.asked.slice(-TUNING.restQuestions);
        const last = lately[lately.length - 1];
        const lastStory = last && own(QUESTION, last) ? QUESTION[last].story : '';
        const told = lately.slice(-TUNING.restStories).map(function (id) { return own(QUESTION, id) ? QUESTION[id].story : ''; });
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
            else if (told.indexOf(question.story) >= 0 && score < 90) points -= 6;
            question.magazines.forEach(function (id) {
                if (c.classId < MAGAZINE[id].minClass || c.classId > MAGAZINE[id].maxClass) return;
                const total = points + random() + (question.voices.indexOf(id) >= 0 ? 3 : 0) - (id === media.lastMagazine ? 2 : 0);
                if (!chosen || total > chosen.points) chosen = { question: question, magazineId: id, sponsorId: sponsorId, points: total };
            });
        });
        if (!chosen) return null;

        const question = wording(chosen.question, c, media);
        const show = function (text) { return fill(text, c, chosen.sponsorId, media); };
        const answers = shuffledAnswers(question, random, show);
        // What an answer leads to is said on its button.
        answers.forEach(function (answer) {
            const source = question.answers[answer.key];
            const promise = promiseFor(source.promise, c);
            const link = linkFor(source, c, media);
            const upsets = upsetBy(source.trait, media);
            if (promise) answer.promise = promise;
            if (link && source.feud) answer.feud = feudWith(link.id, c.classId, media);
            if (link && source.friend) answer.friend = { id: link.id, name: link.name, first: firstName(link.name) };
            if (upsets) answer.upsets = upsets;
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
        const source = wording(QUESTION[asked.id], c, media);
        const magazine = MAGAZINE[asked.magazineId];
        media.asked = media.asked.filter(function (id) { return id !== source.id; }).concat(source.id);
        media.lastMagazine = magazine.id;
        media.promise = null;
        const words = media.said;
        media.said = null;
        media.sense = magazine.hopeless ? 0 : media.sense + 1;
        if (magazine.hopeless) media.fools[magazine.id]++;

        const shown = Array.isArray(asked.answers) ? asked.answers[answerIndex] : null;
        const answer = shown ? source.answers[shown.key] : null;
        if (!answer) return nothing; // skipped

        let score = toneScore(magazine, answer.trait);
        // Big words sound a little hollow right after a bad day.
        if (answer.trait === 'bold' && score > 1 && (c.position >= 7 || c.outcome === 'demoted')) score--;
        countTrait(media, answer.trait, 1);
        media.promise = promiseFor(answer.promise, c);
        const link = linkFor(answer, c, media);
        const headline = fill(answer.headline, c, asked.sponsorId, Object.assign({}, media, { said: words })).toUpperCase();
        // Somebody who is a friend already speaks up when an answer goes down badly, once.
        const friend = driverWith(media.friend);
        let cost = gentle(magazine.hopeless ? Math.max(-TUNING.foolLoss, Math.min(TUNING.foolWin, score)) : score, c, media);
        const saved = cost < 0 && !magazine.hopeless && friend && !(link && answer.feud && link === friend);
        if (saved) {
            cost = 0;
            media.friend = null;
        }
        if (link && answer.feud) {
            media.feud = link.id;
            if (media.friend === link.id) media.friend = null;
            delete media.known[link.id];
        }
        if (link && answer.friend) {
            media.friend = link.id;
            media.known[link.id] = 'friend';
        }
        if (answer.quotable) media.said = { id: source.id, key: shown.key, text: answer.text, trait: answer.trait, place: c.position };
        // A sponsor who dislikes the attitude takes it as a missed goal.
        media.partners.forEach(function (id) {
            if (SPONSOR[id].hates === answer.trait && !magazine.hopeless) judge(media, id, false);
        });
        const change = addFans(media, 'charm', cost);
        const mood = score > 0 ? 'good' : score < 0 ? 'poor' : 'fine';
        return {
            media: media,
            fansChange: change,
            moneyChange: 0,
            loyaltyChange: 0,
            headline: headline,
            reaction: saved ? friend.name + ' speaks up for you, as a friend. You lose no fans.' : pick(magazine.reactions[mood], randomFrom(seed, 'answer'))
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
        const meeting = wording(chosen.question, c, media);
        return {
            id: meeting.id, kind: VISITOR[meeting.visitorId].kind, who: chosen.visit.who, magazineId: null,
            sponsorId: chosen.visit.sponsorId, money: cash, text: fill(meeting.text, c, chosen.visit.sponsorId),
            answers: shuffledAnswers(meeting, random, function (text) { return fill(text, c, chosen.visit.sponsorId, media); })
        };
    };

    // What a result is worth to the player, in percent of the prize for 5th place. Decides the reaction.
    function worth(result) { return result.money + 2 * result.fans + 4 * result.loyalty; }

    function answerMeeting(asked, answerIndex, c, media, seed, nothing) {
        const meeting = wording(MEETING[asked.id], c, media);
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
        const sum = result.money ? Math.max(10, roundMoney(RTG.CLASSES[c.classId].prize[4] * Math.abs(result.money) / 100)) : 0;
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
            reaction: pick((meeting !== MEETING[asked.id] && visitor.gentle || visitor.reactions)[mood], random)
        };
    }

    // ------------------------------------------------------------------ CONTRACTS
    // Nobody pays for a logo in the first two classes. The first sponsor comes together with the first car parts.
    RTG.sponsorSlots = function (classId) { return classId >= 7 ? 3 : classId >= 3 ? 2 : classId >= 2 ? 1 : 0; };

    // Offers for the next free slot; contracts already in media.sponsors count as signed for this championship.
    // If the list is full, it is left over from the last championship and the offers start from the first slot.
    // Goals about the finishing place, hard to easy. Beating the last race counts as easier than the top three.
    const GOAL_EASE = { win: 1, podium: 2, climb: 3, top4: 4, top5: 5, top6: 6 };

    RTG.sponsorOffers = function (oldMedia, rawClassId, seed) {
        const media = RTG.cleanMedia(oldMedia);
        const classId = whole(rawClassId, 0, 9, 0);
        const slots = RTG.sponsorSlots(classId);
        if (!slots) return [];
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
        // Measured by the full prize, so the first sponsor is worth having although the prizes are still small there.
        const value = RTG.CLASSES[classId].cupPrize[4] * share * (TUNING.valueBase + TUNING.valueFame * fame) *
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
