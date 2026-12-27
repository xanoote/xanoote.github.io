// RUST TO GLORY - main loop, input, state machine, sessions and saving. The menu screens live in screens.js.
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    const STEP = 1 / 60;
    const VIEW_H = 256;
    const MIN_W = 320;
    const MAX_W = 560; // wide enough for a browser window with its bars, and for a phone on its side
    const FINALE = 29; // the last race of the last class; the go-karts have the numbers after it
    const STORAGE_KEY = 'rusttoglory';
    const SAVE_VERSION = 3;
    const MAIN_SPONSOR_FROM = 3; // class whose first sponsor goes on the car
    const START_UPGRADES = 4; // a tournament budget buys about this many level-1 parts
    const FREE_SHOTS = 2; // of each weapon in a versus race
    const TUNING_LEVELS = [0, 2, 3];
    const UPGRADE_IDS = ['engine', 'gearbox', 'tyres', 'brakes', 'armor', 'nitro'];
    const STAGES = ['garage', 'years', 'promo', 'retry', 'demote', 'finale'];
    const OLD_STAGES = { intro: 'garage', sponsors: 'garage', preview: 'garage', podium: 'promo' }; // in saves from before the short flow
    const FREE_PATCH = 0.6; // the dealer tapes a car back to this much damage for nothing
    const MAX_MONEY = 9999999;

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const { classOf, isKart } = RTG;
    const cupLength = () => RTG.raceCount(G.classId());

    // The layout counts in 256 lines; the canvas has up to this many real pixels for each of them.
    const SHARPEST = 4;
    let finest = 1;         // what this window can show
    let eased = Infinity;   // what a slow computer is asked for instead, until the next screen
    let density = 1;
    // The race is still drawn at layout size and enlarged, unless the renderer says it can do better (renderer.hd = true).
    const small = document.createElement('canvas');
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const touchPads = document.getElementById('touch');
    const live = document.getElementById('live');
    const crt = document.getElementById('crt');
    const audio = RTG.audio;
    const reducedMotion = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

    const coarse = root.matchMedia ? root.matchMedia('(any-pointer: coarse)') : { matches: false };

    // Weapons arrive from the third car on. Everything here also works with data files that do not know them.
    const armory = classId => RTG.weaponsFor ? RTG.weaponsFor(classId) : [];
    const weaponMax = id => RTG.WEAPONS.find(w => w.id === id).max;

    // ------------------------------------------------------------------ saving

    const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

    function cleanUpgrades(raw) {
        const out = {};
        for (const id of UPGRADE_IDS) out[id] = raw && isInt(raw[id], 0, 3) ? raw[id] : 0;
        return out;
    }

    // Shots on board, for the weapons this class may carry: { oil: 2, ... }.
    function cleanAmmo(raw, classId) {
        const out = {};
        for (const id of armory(classId)) if (raw && isInt(raw[id], 1, weaponMax(id))) out[id] = raw[id];
        return out;
    }

    function cleanPlayer(raw, raceIndex) {
        if (!raw || !isInt(raw.colorId, 0, RTG.PAINTS - 1)) return null;
        if (!Number.isFinite(raw.money) || raw.money < 0) return null;
        const places = Array.isArray(raw.places) ? raw.places.slice(0, RTG.TRACK_COUNT).map(p => isInt(p, 1, 11) ? p : 8) : [];
        const metals = Array.isArray(raw.trophies) ? raw.trophies : [];
        return {
            colorId: raw.colorId,
            team: RTG.teamKit.clean({ ...raw.team, colorId: raw.colorId }, 0),
            money: Math.min(MAX_MONEY, Math.round(raw.money)),
            earned: Number.isFinite(raw.earned) && raw.earned >= 0 ? Math.round(raw.earned) : 0,
            upgrades: cleanUpgrades(raw.upgrades),
            damage: Number.isFinite(raw.damage) ? clamp(raw.damage, 0, FREE_PATCH) : 0,
            ammo: cleanAmmo(raw.ammo, classOf(raceIndex)),
            places,
            // Every race won, also in championships driven again. Older saves only know the last result of each race.
            wins: isInt(raw.wins, 0, 99999) ? raw.wins : places.filter(p => p === 1).length,
            // The shelf keeps what was won higher up, also after dropping down.
            trophies: RTG.CLASSES.slice(0, Math.max(classOf(raceIndex) + 1, Math.min(metals.length, RTG.CLASSES.length)))
                .map((c, i) => ['gold', 'silver', 'bronze'].includes(metals[i]) ? metals[i] : null)
        };
    }

    // Careers from before the ladder was shortened: the junior karts, the third kart race and class 8 are gone. The driver starts
    // the next championship that is left, with the money and the cups; who was about to drop from class 8 lands in class 7.
    function rehome(raw) {
        if (!raw || !isInt(raw.raceIndex, 0, RTG.TRACK_COUNT - 1)) return raw;
        const id = classOf(raw.raceIndex), last = RTG.firstRace(id) + RTG.raceCount(id) - 1;
        if (RTG.LADDER.includes(id)) return raw.raceIndex > last ? { ...raw, raceIndex: last } : raw;
        const to = id === RTG.JUNIOR_KART ? RTG.SENIOR_KART : (OLD_STAGES[raw.stage] || raw.stage) === 'demote' ? id - 1 : id + 1;
        return { ...raw, raceIndex: RTG.firstRace(to), stage: 'garage', racing: false, cup: {}, attempt: 1,
            players: Array.isArray(raw.players) ? raw.players.map(p => ({ ...p, upgrades: null, ammo: null, damage: 0 })) : raw.players };
    }

    // Anything that does not look like a career we could have written is dropped, never repaired by guessing.
    function cleanCareer(raw) {
        if (!raw || !isInt(raw.raceIndex, 0, RTG.TRACK_COUNT - 1)) return null;
        const stage = OLD_STAGES[raw.stage] || raw.stage;
        if (!STAGES.includes(stage) || (stage === 'promo' && raw.raceIndex === FINALE) || (stage === 'years' && raw.raceIndex !== 0)) return null;
        if (!Array.isArray(raw.players) || raw.players.length !== 1) return null;
        const inCup = RTG.raceInCup(raw.raceIndex), races = RTG.raceCount(classOf(raw.raceIndex));
        const over = ['promo', 'retry', 'demote'].includes(stage);
        if (over && inCup !== races - 1) return null;
        if (stage === 'demote' && !canDrop(classOf(raw.raceIndex))) return null;
        const player = cleanPlayer(raw.players[0], raw.raceIndex);
        if (!player) return null;
        const cup = {};
        const known = new Set(RTG.DRIVERS.map(d => String(d.id)).concat('p1'));
        const run = over || stage === 'finale' ? races : inCup;
        for (const key of Object.keys(raw.cup || {})) {
            const row = raw.cup[key];
            if (!known.has(key) || !row || !Array.isArray(row.rounds)) continue;
            // Points are always worked out from the rounds, so the two can never disagree.
            const rounds = row.rounds.slice(0, run).map(n => RTG.POINTS.includes(n) ? n : 0);
            cup[key] = { rounds, points: rounds.reduce((a, b) => a + b, 0), last: isInt(row.last, 1, 11) ? row.last : 8 };
        }
        // Older saves only knew the try number of the running cup.
        const attempts = Array.from({ length: RTG.CLASSES.length }, (_, i) => isInt(raw.attempts && raw.attempts[i], 0, 9999) ? raw.attempts[i] : 0);
        const classId = classOf(raw.raceIndex);
        attempts[classId] = Math.max(1, attempts[classId], isInt(raw.attempt, 1, 9999) ? raw.attempt : 1);
        return {
            // Fans and sponsors. press.js knows what valid ones look like; without that file the career runs without press.
            media: RTG.cleanMedia ? RTG.cleanMedia(raw.media) : null,
            badge: (RTG.SPONSORS || []).some(q => q.id === raw.badge) ? raw.badge : null,
            starts: isInt(raw.starts, 0, 1e6) ? raw.starts : 0,
            light: isInt(raw.light, 0, 1e6) ? raw.light : 0,
            racing: raw.racing === true && !over && stage !== 'finale',
            ...(RTG.vax ? { vax: RTG.vax.clean(raw.vax) } : {}), // who has been here, and what he said
            attempts, seen: { disk: Boolean(raw.seen && raw.seen.disk === true) },
            mode: 'career', humans: 1, raceIndex: raw.raceIndex, stage, players: [player], cup,
            attempt: attempts[classId],
            retries: isInt(raw.retries, 0, 99999) ? raw.retries : 0,
            difficulty: isInt(raw.difficulty, 0, 2) ? raw.difficulty : 1,
            ease: RTG.cleanEase ? RTG.cleanEase(raw.ease) : 0,
            paces: RTG.oldPaces ? RTG.oldPaces(raw.paces, raw.raceIndex) : [],
            mate: RTG.TEAMS.mates.includes(raw.mate) ? raw.mate : null // who drives the second car of the team in the top class
        };
    }

    function loadSave() {
        const save = { career: null, options: { music: 7, sfx: 8, muted: false, tube: 0.35, difficulty: 1 } };
        let raw = null;
        try { raw = JSON.parse(root.localStorage.getItem(STORAGE_KEY)); } catch { /* blocked or damaged storage: start fresh */ }
        if (!raw || typeof raw !== 'object' || raw.version !== SAVE_VERSION) return save;
        try { save.career = cleanCareer(rehome(raw.career)); } catch { /* damaged career */ }
        const o = raw.options || {};
        if (isInt(o.music, 0, 10)) save.options.music = o.music;
        if (isInt(o.sfx, 0, 10)) save.options.sfx = o.sfx;
        save.options.muted = o.muted === true;
        if (isInt(o.difficulty, 0, 2)) save.options.difficulty = o.difficulty;
        // The first version only knew on and off.
        save.options.tube = [0, 0.35, 0.7].includes(o.tube) ? o.tube : o.crt === true ? 0.7 : 0.35;
        return save;
    }

    function writeSave() {
        if (G.testing) return;
        try {
            root.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: SAVE_VERSION, ...G.save }));
        } catch { /* private window or full storage: play on without saving */ }
    }

    // ------------------------------------------------------------------ shared game object, handed to every screen

    const G = {
        W: MIN_W,
        H: VIEW_H,
        ctx,
        time: 0,
        state: '',
        screen: null,
        params: null,
        hots: [],
        focus: null,
        pressed: null,
        session: null,
        race: null,
        lastRace: null,
        save: null,
        paused: false,
        testing: false,
        touched: root.matchMedia ? root.matchMedia('(pointer: coarse)').matches : false,
        padSeen: false,
        racesSeen: 0,
        reducedMotion: () => reducedMotion.matches,
        sfx: (name, opts) => audio.sfx(name, opts),
        music,
        go,
        writeSave,
        newCareer,
        resumeCareer,
        newVersus,
        newTournament,
        budget,
        buyUpgrade,
        partsOpen,
        buyWeapon,
        repair,
        repairCost,
        patched: false,
        loaded,
        weapons,
        leaveResults,
        leavePress,
        leavePromo,
        leaveYears,
        leaveRetry,
        leaveDemote,
        canDrop,
        needsSponsor,
        signSponsors,
        answerPress,
        fanLevel,
        mainSponsorFrom: MAIN_SPONSOR_FROM,
        leftRace: false,
        outlook,
        goal,
        promise,
        feud,
        rivalTalk,
        movesUp,
        startRace,
        warmUp: () => warmUp(null),
        resumeRace,
        restartRace,
        retire,
        quitToTitle,
        quitRace,
        standings,
        startPlace,
        rivals: () => opponents(G.session.raceIndex),
        track: () => RTG.getTrack(G.session.raceIndex, G.session.light * 31 + G.session.attempt), // by day or by night
        classId: () => classOf(G.session.raceIndex),
        playerName: i => G.session.players[i].team.driverName,
        applyOptions,
        drawRace: () => drawRace(0),
        toggleFullscreen,
        canFullscreen: () => Boolean(document.documentElement.requestFullscreen)
    };

    function applyOptions() {
        const o = G.save.options;
        audio.setMusicVolume(o.music / 10);
        audio.setSfxVolume(o.sfx / 10);
        audio.setMuted(o.muted);
        if (renderer && renderer.setTube) renderer.setTube(o.tube);
        showCrt();
    }

    let song = null;
    function music(name) {
        if (name === song) return;
        song = name;
        if (name) audio.playMusic(name);
        else audio.stopMusic(0.4);
    }

    function toggleFullscreen() {
        const el = document.documentElement;
        try {
            const done = document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen();
            if (done && done.catch) done.catch(() => {});
        } catch { /* not allowed here */ }
    }

    // ------------------------------------------------------------------ state machine

    let fade = 0;
    let since = 0; // when this screen came up, in G.time
    let fresh = false; // a new screen has come up since the last frame
    // A key press meant for the last screen must not also press something on the next one.
    let lockedUntil = 0;
    const locked = () => performance.now() < lockedUntil;
    let hurried = false;
    let early = null; // a confirm pressed during that moment: done as soon as it is over

    function go(state, params) {
        // Now and then somebody is standing in the garage already (vax.js).
        if (state === 'garage' && !params && RTG.topClass && RTG.topClass.asks(G)) state = 'mate';
        else if ((state === 'garage' || state === 'finale') && !params && RTG.vax) state = RTG.vax.door(G) || state;
        const fromRace = G.state === 'race' && state !== 'pause';
        const kart = G.session && isKart(G.classId());
        if (state !== 'race' && state !== 'pause' && !(params && params.keepRace)) dropRace();
        G.state = state;
        G.params = params || {};
        // The go-karts have simpler screens of their own: no parts, no money.
        G.screen = state === 'race' ? raceScreen : kart && RTG.screens.kart[state] || RTG.screens[state];
        G.hots = [];
        G.focus = null;
        G.pressed = null;
        downOn = null;
        fade = 1;
        since = G.time;
        fresh = true;
        showCrt();
        // Straight from a race the thumb may still be hammering the nitro key.
        lockedUntil = performance.now() + (fromRace ? 600 : 120);
        hurried = !fromRace;
        early = null;
        RTG.screens.changed(G);
        // Steam is seen at every change of screen, but heard only at the big ones.
        if (['garage', 'promo', 'demote', 'podium', 'cheers', 'finale'].includes(state)) audio.sfx('steam', { vol: 0.6 });
        if (G.screen.enter) G.screen.enter(G, G.params);
        if (state !== 'pause' && !(params && params.keepRace)) audio.ambience(placeOf(state));
        const spoken = G.screen.say ? G.screen.say(G) : '';
        if (spoken) live.textContent = spoken;
        showTouchPads();
    }

    // Which room a screen is in, for the sounds of that place.
    function placeOf(state) {
        if (state === 'race' || state === 'loading') return null;
        if (['title', 'options', 'controls', 'slot'].includes(state)) return 'title';
        if (['podium', 'cheers', 'finale'].includes(state)) return 'podium';
        const { session } = G;
        if (!session || session.mode !== 'career' || !['garage', 'years', 'promo', 'retry', 'demote', 'disk', 'vax', 'mate'].includes(state)) return state !== 'garage' ? 'lobby' : isKart(G.classId()) ? 'kartbay' : 'garage' + G.classId();
        const to = state === 'promo' ? RTG.classAbove(G.classId()) : state === 'demote' ? RTG.classBelow(G.classId()) : G.classId();
        return isKart(to) ? 'kartbay' : 'garage' + to;
    }

    function dropRace() {
        if (G.race) audio.silenceEngines();
        if (G.paused) { G.paused = false; audio.setPaused(false); }
        G.race = null;
    }

    // ------------------------------------------------------------------ sessions: career, versus race or tournament
    //
    // Every mode is the same object with another `mode`, so all of them share the race, garage and table screens.
    // Only the career session is ever put into the save.

    function makeSession(mode, teams, raceIndex, money, extra) {
        return {
            mode,
            humans: teams.length,
            raceIndex,
            stage: 'preview',
            attempt: 1,
            attempts: Array.from({ length: RTG.CLASSES.length }, (_, i) => i === classOf(raceIndex) ? 1 : 0),
            seen: { disk: false },
            media: null,
            badge: null,
            starts: 0,
            light: Math.floor(Math.random() * 1e6), // seed for RTG.dayPlan: which races are by day
            racing: false,
            retries: 0,
            difficulty: 1,  // 0 easy, 1 normal, 2 hard; only the career can change it
            ease: 0,        // kept by RTG.nextEase, read by RTG.opponents
            paces: [],      // what RTG.learnPace knows about the player's lap times, for RTG.opponents
            players: teams.map((team, i) => {
                team = RTG.teamKit.clean(team, i);
                return {
                    colorId: team.colorId, team, money, earned: 0, damage: 0, upgrades: cleanUpgrades(null), ammo: {},
                    places: [], wins: 0, trophies: RTG.CLASSES.slice(0, classOf(raceIndex) + 1).map(() => null)
                };
            }),
            cup: {},
            // VS and tournament draw their field from all drivers of the world; the career has fixed ones per class.
            world: mode === 'career' ? undefined : Math.floor(Math.random() * 1e6),
            ...extra
        };
    }

    // A career begins in the go-karts, unless the player has done them before and wants to go straight to the cars.
    function newCareer(team, difficulty = G.save.options.difficulty, skipKarts = false) {
        G.testing = false;
        G.session = G.save.career = makeSession('career', [team], RTG.firstRace(skipKarts ? 0 : RTG.LADDER[0]), RTG.START_MONEY, { stage: 'garage', difficulty, media: RTG.newMedia ? RTG.newMedia() : null });
        writeSave();
        go('garage');
    }

    // Is somebody on the grid of a running championship without a result from the races already driven?
    function strangers() {
        const { raceIndex, stage, cup } = G.session;
        const run = stage === 'garage' ? RTG.raceInCup(raceIndex) : stage === 'retry' ? cupLength() : 0;
        return run > 0 && standings(raceIndex).some(r => !cup[r.key] || cup[r.key].rounds.length !== run);
    }

    function resumeCareer() {
        G.testing = false;
        G.session = G.save.career;
        if (strangers()) {
            // Saved before the drivers of the world arrived: the table is about people who no longer race here.
            const { session } = G;
            session.raceIndex -= RTG.raceInCup(session.raceIndex);
            session.cup = {};
            session.racing = false;
            session.stage = 'garage';
            writeSave();
            go('garage');
            toast('NEW RIVALS. THIS CHAMPIONSHIP STARTS AGAIN.', 4);
            return;
        }
        if (G.session.racing) {
            // The page was left in the middle of a race: that race counts as given up, like in the pause menu.
            G.race = newRace(1);
            G.leftRace = true;
            finishRace(true);
            return;
        }
        go(G.session.stage);
    }

    // config = { classId, track 0..2, laps, rivals 0|4|7, strength 0..2, tuning 0..2, weapons true|false }
    function newVersus(config, teams, light) {
        G.testing = false;
        if (isKart(config.classId)) config = { ...config, tuning: 0, weapons: false };
        const session = G.session = makeSession('versus', teams, RTG.firstRace(config.classId) + config.track, 0, { config: { ...config }, wins: teams.map(() => 0), ...(light === undefined ? {} : { light }) });
        for (const player of session.players) {
            player.upgrades = tuned(config.tuning);
            player.ammo = freeAmmo();
        }
        startRace();
    }

    function newTournament(config, teams, light) {
        G.testing = false;
        G.session = makeSession('tournament', teams, RTG.firstRace(config.classId), budget(config.classId), { config: { ...config }, ...(light === undefined ? {} : { light }) });
        go('garage');
    }

    // The weapons that are allowed in the running session.
    function weapons() {
        const { config } = G.session;
        return config && config.weapons === false ? [] : armory(G.classId());
    }

    // What everybody gets for nothing in a versus race.
    function freeAmmo() {
        const out = {};
        for (const id of weapons()) out[id] = Math.min(FREE_SHOTS, weaponMax(id));
        return out;
    }

    function tuned(tuning) {
        const out = {};
        for (const id of UPGRADE_IDS) out[id] = TUNING_LEVELS[tuning];
        return out;
    }

    function budget(classId) {
        if (isKart(classId)) return 0;
        const all = UPGRADE_IDS.reduce((sum, id) => sum + RTG.upgradeCost(classId, id, 1), 0);
        const exact = all / UPGRADE_IDS.length * START_UPGRADES;
        const step = exact < 1000 ? 10 : exact < 10000 ? 100 : 1000;
        return Math.ceil(exact / step) * step;
    }

    // The rivals of a race. In a versus race their number, strength and tuning follow the players' choice.
    function opponents(raceIndex) {
        const session = G.session;
        const field = RTG.opponents(raceIndex, session.humans, session.players.map(p => p.colorId), session.attempt, session.world,
            { difficulty: session.mode === 'versus' ? session.config.strength : session.difficulty, ease: session.ease, weather: RTG.getTrack(raceIndex, session.light * 31 + session.attempt).weather, old: RTG.oldField(session.cup), grid: RTG.fieldSize(classOf(raceIndex)), mate: session.mate, ...(session.mode === 'career' ? { paces: session.paces } : {}) });
        if (session.mode !== 'versus') return field;
        const { rivals, tuning } = session.config;
        const count = Math.min(rivals, field.length);
        // A smaller field still runs from the strongest to the slowest.
        const chosen = count === field.length ? field : Array.from({ length: count }, (_, i) => field[Math.round(i * (field.length - 1) / (count - 1))]);
        return chosen.map(o => ({ ...o, upgrades: tuned(tuning) }));
    }

    function setStage(stage) {
        G.session.stage = stage;
        if (G.session.mode === 'career') writeSave();
    }

    function partsOpen() {
        return G.session.mode !== 'career' || G.classId() >= (RTG.PARTS_FROM || 0);
    }

    function buyUpgrade(playerIndex, upgradeId) {
        const player = G.session.players[playerIndex];
        if (!partsOpen()) return { ok: false, reason: 'later' };
        const next = player.upgrades[upgradeId] + 1;
        if (next > 3) return { ok: false, reason: 'max' };
        const cost = RTG.upgradeCost(G.classId(), upgradeId, next);
        if (cost > player.money) return { ok: false, reason: 'money', missing: cost - player.money };
        player.money -= cost;
        player.upgrades[upgradeId] = next;
        if (G.session.mode === 'career') writeSave();
        return { ok: true, cost, level: next };
    }

    // Damage stays with a career car until it is paid for. The worst of it is taped up for free, so nobody gets stuck.
    function wearCar(player, car) {
        const damage = Math.round(clamp(Number(car.damage) || 0, 0, 1) * 100) / 100;
        G.patched = damage > FREE_PATCH;
        player.damage = Math.min(FREE_PATCH, damage);
    }

    function repairCost(player) {
        if (!player.damage) return 0;
        if (RTG.repairCost) return RTG.repairCost(G.classId(), player.damage);
        // Stand-in until data.js has a price: a fifth of a midfield prize for a wreck.
        return Math.max(10, Math.round(RTG.CLASSES[G.classId()].prize[3] * 0.2 * player.damage / 10) * 10);
    }

    function repair(playerIndex) {
        const player = G.session.players[playerIndex];
        if (!player.damage) return { ok: false, reason: 'max' };
        const cost = repairCost(player);
        if (cost > player.money) return { ok: false, reason: 'money', missing: cost - player.money };
        player.money -= cost;
        player.damage = 0;
        writeSave();
        return { ok: true, cost };
    }

    function buyWeapon(playerIndex, id) {
        const player = G.session.players[playerIndex];
        const have = player.ammo[id] || 0;
        if (have >= weaponMax(id)) return { ok: false, reason: 'max' };
        const cost = RTG.weaponCost(G.classId(), id);
        if (cost > player.money) return { ok: false, reason: 'money', missing: cost - player.money };
        player.money -= cost;
        player.ammo[id] = have + 1;
        if (G.session.mode === 'career') writeSave();
        return { ok: true, cost, count: have + 1 };
    }

    // Every championship starts in the garage, from class 3 on with the sponsors' offers on the table.
    function startCup() {
        G.session.badge = null;
        setStage('garage');
        go('garage');
    }

    function needsSponsor() {
        const { session } = G;
        return hasPress() && Boolean(RTG.sponsorOffers) && RTG.sponsorSlots(G.classId()) > 0 && RTG.raceInCup(session.raceIndex) === 0 && !session.media.sponsors.length;
    }

    function signSponsors(offers) {
        const { session } = G;
        session.media = RTG.signSponsors(session.media, offers);
        if (G.classId() >= MAIN_SPONSOR_FROM) session.badge = offers[0].sponsorId;
        writeSave();
    }

    function hasPress() {
        return Boolean(G.session && G.session.mode === 'career' && G.session.media && !G.testing && !isKart(G.classId())); // nobody writes about children in karts
    }

    function fanLevel() {
        return hasPress() && RTG.fanLevel ? RTG.fanLevel(G.session.media.fans) : null;
    }

    // What a journalist, a fan or a sponsor wants to know about the race that just ended.
    function pressContext(lastRace, me) {
        const { session, race } = G;
        const { rows, table } = lastRace;
        const player = session.players[0];
        const raceInCup = RTG.raceInCup(session.raceIndex);
        const before = session.cup.p1.rounds[raceInCup - 1];
        const near = rows[me.position === 1 ? 1 : me.position - 2];
        const ace = rows.find(r => r.entry === favourites(race)[0]);
        const car = race.cars[me.car];
        const other = n => rows.find(r => r.position === n);
        const nameOf = row => row ? row.entry.name : '';
        // Seconds to another car, or null when one of the two has no time to compare.
        const gapTo = row => row && row !== me && !row.retired && !me.retired && row.time > 0 && me.time > 0 ? Math.round(Math.abs(row.time - me.time) * 10) / 10 : null;
        const { aim } = lastRace;
        // Who changed places with the player on the last lap; seconds added by the judges do not count as passing.
        const ahead = other(me.position - 1);
        const behind = other(me.position + 1);
        const fair = row => row && !row.penalty && !row.cutPenalty;
        const wasBehind = row => diary.lastLap[row.car] > diary.lastLap[me.car];
        const swapped = diary.lastLap.length > 0 && !me.retired;
        const most = who => Object.keys(who).sort((a, b) => who[b] - who[a])[0] || '';
        // The player's neighbour in the table: the one above, or the second if the player leads.
        const mine = table.findIndex(r => r.human);
        const next = table[mine === 0 ? 1 : mine - 1];
        // A driver who is slow by nature, came in last and got some bends wrong: a story for the press.
        const wide = rows.find(r => r.position === rows.length && !r.retired && (race.cars[r.car].slips || 0) > 1 && (RTG.DRIVERS.find(d => d.id === r.entry.driverId) || {}).slow);
        // The line itself is the last lap; a race that was left has no such place.
        const lapPositions = me.retired ? diary.laps.slice() : diary.laps.slice(0, race.laps - 1).concat(me.position);
        return {
            classId: G.classId(), raceInCup, position: me.position, previousPosition: before ? RTG.POINTS.indexOf(before) + 1 : null,
            cupPlace: table.findIndex(r => r.human) + 1, hitsGiven: tally[0].given, hitsTaken: tally[0].taken,
            // What this race cost. Old dents are not news.
            damage: Math.max(0, (race.cars[me.car].damage || 0) - (me.entry.damage || 0)),
            jokerPenalty: me.penalty || 0, outcome: lastRace.outcome || null, attempt: session.attempt, retired: me.retired,
            teamName: player.team.teamName, driverName: player.team.driverName, carName: RTG.CLASSES[G.classId()].carName,
            trackName: race.track.name, rivalName: near ? near.entry.name : '',
            // For the press, which loves an underdog: the favourite if they were beaten, and how far back it all began.
            favouriteName: ace && ace.position > me.position ? ace.entry.name : '', worstPosition: Math.max(me.position, ...diary.laps, diary.worst),
            bestPosition: Math.min(me.position, ...diary.laps), startPosition: diary.start || rows.length, lapPositions,
            gapAhead: gapTo(other(me.position - 1)), gapBehind: gapTo(other(me.position + 1)), gapWinner: gapTo(other(1)),
            aheadName: nameOf(other(me.position - 1)), behindName: nameOf(other(me.position + 1)), winnerName: nameOf(other(1)),
            crashes: diary.crashes, carCrashes: diary.carCrashes, crashThings: { ...diary.things }, rescues: diary.rescues, bestLap: car.bestLap > 0 ? car.bestLap : null,
            fastestLap: car.bestLap > 0 && rows.every(r => !(r.bestLap > 0) || r.bestLap >= car.bestLap),
            cuts: car.cuts || 0, cutPenalty: me.cutPenalty,
            goalPlace: aim ? aim.place : null, goalReached: aim ? Boolean(me.goalPaid) : null,
            crasherName: diary.crasher.name, hitByName: most(diary.hitBy), hitByTimes: diary.hitBy[most(diary.hitBy)] || 0,
            victimName: most(diary.victims), victimTimes: diary.victims[most(diary.victims)] || 0,
            lostToName: swapped && ahead && fair(me) && wasBehind(ahead) ? nameOf(ahead) : '',
            passedName: swapped && behind && fair(behind) && !behind.retired && !wasBehind(behind) ? nameOf(behind) : '',
            cars: rows.length, wet: race.track.weather === 'rain', wideName: nameOf(wide), wideTimes: wide ? race.cars[wide.car].slips : 0, wideLapped: Boolean(wide && race.cars[wide.car].lap < race.laps - 1),
            tableRivalName: next ? next.name : '', tableGap: next ? Math.abs(next.points - table[mine].points) : 0,
            tablePlaces: Object.fromEntries(table.map((r, i) => [r.name, i + 1]).filter((row, i) => !table[i].human)),
            places: Object.fromEntries(rows.filter(r => !r.entry.human).map(r => [r.entry.name, r.position]))
        };
    }

    // The two strongest rivals of the race, best first. They carry the other skull.
    function favourites(race) {
        return race.cars.map(car => car.entry).filter(e => !e.human).sort((a, b) => b.skill - a.skill).slice(0, 2);
    }

    // Fans react to the result, sponsors pay, and a journalist gets a question ready.
    function pressAfterRace(lastRace) {
        const { session } = G;
        const player = session.players[0];
        const context = pressContext(lastRace, lastRace.rows.find(r => r.entry.human));
        const news = lastRace.press = { context, fansBefore: session.media.fans };
        session.media = RTG.fansAfterRace(session.media, context);
        news.newLevel = newLevel();
        settlePromise(news);
        const done = RTG.settleFeud(session.media, context);
        session.media = done.media;
        if (done.feud) {
            news.feud = { name: done.feud.rivalName, won: done.won, fansChange: done.fansChange };
            news.newLevel = newLevel() || news.newLevel;
        }
        const settled = RTG.settleSponsors(session.media, context);
        session.media = settled.media;
        news.fansNow = session.media.fans;
        news.payments = settled.payments;
        news.total = settled.payments.reduce((sum, q) => sum + q.base + q.bonus, 0);
        player.money = Math.min(MAX_MONEY, player.money + news.total);
        player.earned += news.total;
        // Now and then somebody else is waiting instead of the press.
        news.question = RTG.encounter && RTG.encounter(context, session.media, player.money, session.starts)
            || (worthAsking(context, news) ? RTG.pressQuestion(context, session.media, session.starts) : null);
    }

    // A quiet race in the middle of the field goes straight back to the garage: no story, no journalist.
    function worthAsking(context, news) {
        const middle = context.position > 3 && context.position < 7;
        return !middle || Boolean(context.outcome || context.retired || context.jokerPenalty || news.promise) || context.damage > 0.3;
    }

    // What the driver promised the press after the race before is kept or broken now.
    function settlePromise(news) {
        const { session } = G;
        const { context } = news;
        context.promiseKept = null;
        context.promiseLabel = '';
        if (!RTG.settlePromise) return;
        const done = RTG.settlePromise(session.media, context);
        session.media = done.media;
        if (!done.promise) return;
        news.promise = { label: done.promise.label, kept: Boolean(done.kept), fansChange: done.fansChange || 0 };
        context.promiseKept = news.promise.kept;
        context.promiseLabel = done.promise.label;
        news.newLevel = newLevel() || news.newLevel;
    }

    // The promise that the next race has to keep, or null.
    function promise() {
        const { session } = G;
        return session && session.mode === 'career' && !G.testing && session.media && session.media.promise || null;
    }

    // The feud that the table of this championship will decide, or null.
    function feud() {
        return hasPress() ? RTG.feudOf(G.session.media, G.classId()) : null;
    }

    // What a rival or a friend on the grid calls over before the start, or null.
    function rivalTalk() {
        return hasPress() && G.race ? RTG.rivalTalk(G.session.media, G.race.cars.map(car => car.entry.name), G.session.starts) : null;
    }

    // The answer to the journalist's question, by number. Returns the headline and what it did to the fans.
    function answerPress(index) {
        const { session } = G;
        const news = G.lastRace.press;
        const result = RTG.answerPress(news.question, index, news.context, session.media, session.starts);
        session.media = result.media;
        const player = session.players[0];
        player.money = clamp(player.money + (result.moneyChange || 0), 0, MAX_MONEY);
        result.newLevel = newLevel();
        writeSave();
        return result;
    }

    // The fan level reached by the latest change, or null. press.js celebrates each level only once.
    function newLevel() {
        return Number.isInteger(G.session.media.levelUp) ? fanLevel() : null;
    }

    // After a race: the result, then the press, then the garage (or what the final table decided).
    function leaveResults() {
        const news = G.lastRace.press;
        if (news && news.question) go('press');
        else leavePress();
    }

    function leavePress() {
        // The first three of a championship are cheered first.
        const { cheers } = RTG.screens;
        go(cheers && cheers.due(G) ? 'cheers' : G.session.stage);
    }

    function movesUp(table, row) {
        return table.indexOf(row) < (RTG.QUALIFY_PLACE || 3) || allPodiums(row, cupLength());
    }

    // On the podium in every race so far. All of them always move a career driver up, whatever the points say.
    function allPodiums(row, races) {
        const least = RTG.POINTS[(RTG.QUALIFY_PLACE || 3) - 1];
        return Boolean(row.human) && G.session.mode === 'career' && row.rounds.length === races && row.rounds.every(n => n >= least);
    }

    // Only the upper classes of a career can be lost again.
    function canDrop(classId) {
        return !isKart(classId) && classId >= (RTG.DEMOTE_FROM_CLASS || 3);
    }

    // What the final table of a career championship means for one of its rows.
    function fate(table, row, classId) {
        if (movesUp(table, row)) return 'promoted';
        return canDrop(classId) && table.indexOf(row) >= safePlaces() ? 'demoted' : 'stay';
    }
    function safePlaces() {
        return (RTG.DEMOTE_PLACE || 7) - 1 + RTG.fieldSize(G.classId()) - 8;
    }

    const wins = rounds => rounds.filter(n => n === RTG.POINTS[0]).length;
    // Table order: points, then most wins, then the best latest result.
    const byStanding = (a, b) => b.points - a.points || wins(b.rounds) - wins(a.rounds) || a.last - b.last;
    const afterFinish = (row, place) => ({ points: row.points + RTG.POINTS[place - 1], rounds: row.rounds.concat(RTG.POINTS[place - 1]), last: place });

    // Can a player be inside the top `limit` places after the next race? `sure` is the worst finish that guarantees it whatever
    // the rivals do, `maybe` the worst finish that can still do it if they slip. 0 = no finish does.
    function chances(table, me, limit) {
        const others = table.filter(row => row !== me);
        let sure = 0;
        let maybe = 0;
        for (let place = 1; place <= table.length; place++) {
            const mine = afterFinish(me, place);
            const open = RTG.POINTS.map((_, i) => i + 1).slice(0, table.length).filter(p => p !== place);
            // For each rival: how many of the open places would put it ahead of me? (They are always the best ones.)
            const needs = others.map(row => open.filter(p => byStanding(afterFinish(row, p), mine) < 0).length).sort((a, b) => a - b);
            // Most rivals that can be ahead together, and most that can be behind together: hand out places greedily.
            let ahead = 0;
            for (const n of needs) if (n > ahead) ahead++;
            let behind = 0;
            for (const n of needs.map(n => open.length - n).sort((a, b) => a - b)) if (n > behind) behind++;
            if (ahead < limit) sure = place;
            if (others.length - behind < limit) maybe = place;
        }
        return { sure, maybe };
    }

    function withPodiums(chance, me, limit) {
        if (!allPodiums(me, cupLength() - 1)) return chance;
        return { sure: Math.max(chance.sure, limit), maybe: Math.max(chance.maybe, limit) };
    }

    // Where a player stands in the championship and what the next race has to bring.
    function outlook(playerIndex) {
        const limit = RTG.QUALIFY_PLACE || 3;
        const table = standings(G.session.raceIndex);
        const me = table.find(row => row.human === playerIndex + 1);
        const place = table.indexOf(me) + 1;
        const inside = movesUp(table, me);
        const racesRun = me.rounds.length;
        const rival = table[inside ? limit : limit - 1];
        return {
            place, inside, racesRun, racesLeft: cupLength() - racesRun, points: me.points, limit, field: table.length,
            gap: inside && place > limit ? 0 : Math.abs(me.points - rival.points),
            ...(racesRun < cupLength() ? withPodiums(chances(table, me, limit), me, limit) : { sure: 0, maybe: 0 }),
            ...danger(table, me, racesRun)
        };
    }

    // The next step for a career driver who is not among the best yet: a place within reach, and a little money for it.
    // Null when the top three are the better thing to talk about.
    function goal() {
        const session = G.session;
        if (session.mode !== 'career' || session.stage !== 'garage' || isKart(G.classId())) return null;
        const player = session.players[0];
        const classId = G.classId();
        const o = outlook(0);
        const first = o.racesRun === 0;
        const last = first ? 0 : player.places[session.raceIndex - 1] || 8;
        const place = first ? 6 : last - 1;
        const hopeless = o.racesLeft === 1 && !o.sure && !o.maybe && !(o.risk && (o.risk.sure || o.risk.maybe));
        if (first ? classId > 2 : last <= 4 && !hopeless || classId > 2 && !hopeless || o.sure === o.field) return null;
        return { place: Math.max(1, place), first, pay: Math.max(10, Math.round(RTG.CLASSES[classId].prize[0] * 0.01) * 10) };
    }

    // How far a career driver is from losing the class: null where nobody drops or nothing has been raced yet.
    function danger(table, me, racesRun) {
        const falls = G.session.mode === 'career' && canDrop(G.classId());
        if (!falls || !racesRun) return { falls, risk: null };
        const safe = safePlaces();
        const low = table.indexOf(me) >= safe;
        const next = racesRun < cupLength() ? chances(table, me, safe) : { sure: 0, maybe: 0 };
        return { falls, risk: { low, gap: Math.abs(me.points - table[low ? safe - 1 : safe].points), sure: next.sure, maybe: next.maybe } };
    }

    // Cup table for the class of `raceIndex`: this race's eight drivers, best first.
    function standings(raceIndex) {
        const session = G.session;
        const rows = session.players.map((p, i) => ({ key: 'p' + (i + 1), human: i + 1, name: G.playerName(i), colorId: p.colorId, country: p.team.country }))
            .concat(opponents(raceIndex).map(o => ({ key: String(o.driverId), human: 0, driverId: o.driverId, name: o.name, colorId: o.colorId, country: o.country })));
        for (const row of rows) {
            const saved = session.cup[row.key];
            row.rounds = saved ? saved.rounds : [];
            row.points = saved ? saved.points : 0;
            row.last = saved ? saved.last : 9;
        }
        return rows.sort(byStanding);
    }

    // The order in `gridEntries` is the order on the grid, pole first. A championship starts with the humans at the back; from
    // its second race on everybody stands as in the table. Versus always has the humans at the back.
    function gridEntries() {
        const session = G.session;
        const classId = G.classId();
        const humans = session.players.map((p, i) => ({
            name: G.playerName(i), classId, upgrades: { ...p.upgrades }, weapons: { ...p.ammo }, colorId: p.colorId, country: p.team.country, human: i + 1, number: p.team.number, damage: p.damage,
            driverId: null, skill: debug.skill, aggression: 0.5, consistency: 0.95
        }));
        // The one who is behind on wins starts ahead of the other.
        if (humans.length === 2 && session.mode === 'versus' && session.wins[0] > session.wins[1]) humans.reverse();
        // Every rival has a start number of its own, the same all career long.
        // A driver with a number for life keeps it. A player who has the same one gets it with its figures turned round (69 and 96).
        const fixed = G.rivals().map(o => (RTG.DRIVERS.find(d => d.id === o.driverId) || {}).number).filter(Boolean);
        for (const h of humans) if (fixed.includes(Number(h.number))) h.number = Number(String(h.number).split('').reverse().join(''));
        const taken = humans.map(h => h.number).concat(fixed);
        const numberOf = id => {
            const own = (RTG.DRIVERS.find(d => d.id === id) || {}).number;
            if (own) return own;
            let n = (RTG.DRIVERS.findIndex(d => d.id === id) * 7 + 11) % 97 + 1;
            while (taken.includes(n) || RTG.teamKit.avoided.includes(n)) n = n % 99 + 1;
            taken.push(n);
            return n;
        };
        // Everything data.js says about a rival goes along: the driver in ai.js may need it.
        const rivals = G.rivals().map(o => ({ ...o, classId, weapons: o.weapons || {}, human: 0, number: numberOf(o.driverId) }));
        const grid = rivals.concat(humans);
        if (!tableOnGrid()) return grid;
        const keyOf = e => e.human ? 'p' + e.human : String(e.driverId);
        const order = standings(session.raceIndex).map(row => row.key);
        return grid.sort((a, b) => order.indexOf(keyOf(a)) - order.indexOf(keyOf(b)));
    }
    G.gridEntries = gridEntries;

    // Has this championship a table that the grid of the next race can follow?
    function tableOnGrid() {
        const session = G.session;
        return session.mode !== 'versus' && RTG.raceInCup(session.raceIndex) > 0 && Object.keys(session.cup).length > 0;
    }

    // Where a player starts the next race, 1 = pole.
    function startPlace(playerIndex) {
        return gridEntries().findIndex(e => e.human === playerIndex + 1) + 1;
    }

    function finishRace(retired, forced) {
        const race = G.race;
        const session = G.session;
        const raceIndex = session.raceIndex;
        const classId = classOf(raceIndex);
        const aim = goal();
        let rows = RTG.raceResults(race).map(r => ({ ...r, entry: race.cars[r.car].entry, retired: !!r.out }));
        if (retired) {
            // Giving up counts as last, with nobody else losing the place they had.
            const quitters = rows.filter(r => r.entry.human && !race.cars[r.car].finished);
            quitters.forEach(r => { r.retired = true; });
            rows = rows.filter(r => !quitters.includes(r)).concat(quitters);
            rows.forEach((r, i) => { r.position = i + 1; r.points = RTG.POINTS[i]; });
        }
        if (forced) {
            const humanRows = rows.filter(r => r.entry.human);
            rows = rows.filter(r => !r.entry.human);
            humanRows.map(r => ({ r, place: forced[r.entry.human - 1] || race.cars.length })).sort((a, b) => a.place - b.place)
                .forEach(({ r, place }) => rows.splice(place - 1, 0, r));
            rows.forEach((r, i) => { r.position = i + 1; r.points = RTG.POINTS[i]; });
        }
        const versus = session.mode === 'versus';
        const before = versus ? [] : standings(raceIndex).map(r => r.key);
        for (const row of rows) {
            row.key = row.entry.human ? 'p' + row.entry.human : String(row.entry.driverId);
            if (versus) continue;
            const cup = session.cup[row.key] || (session.cup[row.key] = { rounds: [], points: 0, last: 9 });
            cup.rounds.push(row.points);
            cup.points += row.points;
            cup.last = row.position;
            row.prize = RTG.CLASSES[classId][session.mode === 'career' ? 'prize' : 'cupPrize'][row.position - 1];
            if (row.entry.human) {
                const player = session.players[row.entry.human - 1];
                const total = Math.round(row.prize + (row.cashWon || 0));
                player.money = Math.min(MAX_MONEY, player.money + total);
                player.earned += total;
                player.places[raceIndex] = row.position;
                if (row.position === 1) player.wins = (player.wins || 0) + 1;
                const second = RTG.topClass && RTG.topClass.matePay(session, rows, RTG.CLASSES[classId].prize);
                if (second) {
                    row.mate = second;
                    player.money = Math.min(MAX_MONEY, player.money + second.pay);
                    player.earned += second.pay;
                }
                if (aim && !row.retired && row.position <= aim.place) {
                    row.goalPaid = aim.pay;
                    player.money = Math.min(MAX_MONEY, player.money + aim.pay);
                    player.earned += aim.pay;
                }
                if (session.mode === 'career' && RTG.nextEase) session.ease = RTG.nextEase(session.ease, row.position);
                if (session.mode === 'career' && RTG.learnPace) session.paces = RTG.learnPace(session.paces, raceIndex, race.cars[row.car].laps);
                if (session.mode === 'career' && !isKart(classId)) wearCar(player, race.cars[row.car]);
                // Shots used in the race are not taken from player.ammo: what was bought is loaded again for the next one.
            }
        }
        session.racing = false;
        const lastRace = G.lastRace = { raceIndex, classId, rows, before, aim };
        if (coach) lastRace.kart = { ...coach.seen, crashes: diary.crashes, rescues: diary.rescues }; // for the coach's word
        if (versus) {
            // The first human home wins the round, unless nobody saw it through.
            const best = rows.find(r => r.entry.human && !r.retired);
            if (best) session.wins[best.entry.human - 1] += 1;
        } else {
            const table = lastRace.table = standings(raceIndex);
            lastRace.lastOfCup = RTG.raceInCup(raceIndex) === cupLength() - 1;
            if (lastRace.lastOfCup) {
                for (const row of table.filter(r => r.human && movesUp(table, r))) {
                    // Coming back to a class after a demotion must not cost a better trophy won there before.
                    const metals = ['gold', 'silver', 'bronze'];
                    const shelf = session.players[row.human - 1].trophies;
                    const had = metals.indexOf(shelf[classId]);
                    const won = Math.min(table.indexOf(row), 2);    // three podiums and still fourth: bronze
                    shelf[classId] = metals[had < 0 ? won : Math.min(had, won)];
                    lastRace.qualified = true;
                }
                // Only the career has a next class to reach, and so a cup to repeat.
                lastRace.outcome = session.mode === 'career' ? fate(table, table.find(r => r.human), classId) : 'promoted';
            }
            if (hasPress()) pressAfterRace(lastRace);
            if (lastRace.lastOfCup) setStage(session.mode !== 'career' ? 'podium' : lastRace.outcome === 'promoted' && raceIndex === FINALE ? 'finale' : { promoted: 'promo', stay: 'retry', demoted: 'demote' }[lastRace.outcome]);
            else {
                session.raceIndex += 1;
                setStage('garage');
            }
        }
        go('results');
    }

    function leavePromo() {
        const session = G.session;
        const from = G.classId();
        enterClass(RTG.classAbove(from));
        if (isKart(from) && !isKart(G.classId())) {
            // The young driver grows up between the karts and the first car.
            session.media = RTG.newMedia ? RTG.newMedia() : null;
            session.ease = 0; // no mercy left over; how fast the player is stays known, so folkrace is a fight from the first race
            setStage('years');
            go('years');
            return;
        }
        // The disk joke, once per career and only on the way up.
        const joke = G.classId() === 5 && !session.seen.disk;
        if (joke) session.seen.disk = true;
        startCup();
        if (joke) go('disk');
    }

    function leaveYears() {
        startCup();
    }

    // Another car, up or down: upgrades stay with the old one, money and weapons come along, as far as the class allows weapons.
    function enterClass(classId) {
        const session = G.session;
        session.raceIndex = RTG.firstRace(classId);
        session.cup = {};
        session.mate = null;
        countAttempt(classId);
        for (const player of session.players) {
            player.upgrades = cleanUpgrades(null);
            player.ammo = cleanAmmo(player.ammo, classId);
            player.damage = 0;
            player.trophies[classId] = player.trophies[classId] || null;
        }
    }

    // Tries are counted per class for the whole career, so the rivals' mercy survives a trip down and up again.
    function countAttempt(classId) {
        const session = G.session;
        session.attempts[classId] += 1;
        session.attempt = session.attempts[classId];
    }

    function leaveDemote() {
        G.session.retries += 1;
        enterClass(RTG.classBelow(G.classId()));
        startCup();
    }

    // Same cup again from its first race: points are wiped, but car, upgrades, weapons and money stay.
    function leaveRetry() {
        const session = G.session;
        session.raceIndex = RTG.firstRace(G.classId());
        session.cup = {};
        countAttempt(G.classId());
        session.mate = null; // another try, another choice
        session.retries += 1;
        startCup();
    }

    function quitToTitle() {
        G.testing = false;
        G.session = null;
        go('title');
        G.lastRace = null;      // a tournament result says nothing about the career
    }

    // A career race that is over counts, also when the page is closed before the result is on the screen.
    function keepFinish() {
        if (G.state === 'race' && G.race && G.race.phase === 'finished' && G.session.mode === 'career' && !G.testing) finishRace(false);
    }

    // Another tab saved: take over what it wrote, so that this one never writes an old career over a newer one.
    function otherTab(e) {
        if (e.key !== STORAGE_KEY && e.key !== null) return;
        const careerOf = str => { try { return JSON.stringify(JSON.parse(str).career || null); } catch { return 'null'; } };
        const { options } = loadSave();
        if (careerOf(e.oldValue) === careerOf(e.newValue)) {
            Object.assign(G.save.options, options);
            applyOptions();
            return;
        }
        const inside = G.session && G.session === G.save.career;
        Object.assign(G.save, loadSave());
        applyOptions();
        if (!inside) return;
        G.race = null;
        quitToTitle();
        toast('THE CAREER GOES ON IN ANOTHER TAB', 5);
    }

    // ------------------------------------------------------------------ the race itself

    let renderer = null;
    let humanCars = [];
    let drivers = [];
    let overTime = 0;
    let skidWait = [0, 0];
    let hornWait = [0, 0];
    let bigMap = [false, false];
    let bumpWait = 0;
    // What player 1 went through, for the questions afterwards. Places count from the end of the first lap.
    let diary = newDiary();
    function newDiary(start = 0) {
        return { start, laps: [], worst: 0, crashes: 0, carCrashes: 0, things: {}, rescues: 0, calm: 0,
            lastLap: [], crasher: { name: '', force: 0 }, hitBy: {}, victims: {} };
    }
    let slowed = 0;     // seconds of slow motion left: the moment a race is won
    let runs = 0;

    // The first visit to a landscape takes the renderer a few tenths of a second. The preview and grid screens
    // call this ahead of time, so that the lights can start without a hitch.
    // Weapon hits by and on each human, for the press.
    let tally = [{ given: 0, taken: 0 }, { given: 0, taken: 0 }];
    let warmFor = null;
    function warmUp(race) {
        const track = G.track();
        if (!race && warmFor === track) return;
        warmFor = track;
        renderer = renderer || RTG.createRenderer();
        if (renderer.setTube) renderer.setTube(G.save.options.tube);
        const level = fanLevel();
        // Fans show up at the track: the renderer fills the crowd with them.
        renderer.begin(race || newRace(1), level ? { fanLevel: level.index } : undefined);
        skipStall = true;
    }

    function newRace(seed) {
        const race = RTG.createRace({ track: G.track(), entries: gridEntries(), weapons: weapons().length > 0, seed });
        if (G.session.mode === 'career' && G.classId() < RTG.BRAKE_FROM && !isKart(G.classId())) race.driftOnly = true;
        // The very first race shows the way: the new view paints arrows on the road before the bends.
        if (G.session.mode === 'career' && G.session.raceIndex === 0) race.guide = true;
        return race;
    }

    function startRace() {
        const race = G.race = newRace(1000 + G.session.raceIndex * 77 + runs++);
        tally = [{ given: 0, taken: 0 }, { given: 0, taken: 0 }];
        if (G.session.config && G.session.config.laps) race.laps = G.session.config.laps;
        warmUp(race);
        G.racesSeen += 1;
        G.leftRace = false;
        G.session.starts += 1;
        if (G.session.mode === 'career' && !G.testing) {
            // Remembered until the finish, so that closing the page is no way out of a bad race.
            G.session.racing = true;
            writeSave();
        }
        humanCars = [];
        race.cars.forEach((car, i) => { if (car.entry.human) humanCars[car.entry.human - 1] = i; });
        // Every car gets a driver: AI for rivals, and a stand-in for humans under autoplay or after the flag.
        drivers = race.cars.map((car, i) => RTG.createDriver(race, i, 500 + i * 31 + G.session.raceIndex));
        overTime = 0;
        diary = newDiary(race.cars[humanCars[0]].position);
        slowed = 0;
        favourites(race).forEach(entry => { entry.mark = 'rival'; });
        skidWait = [0, 0];
        hornWait = [0, 0];
        bigMap = [false, false];
        if (renderer.setBigMap) [0, 1].forEach(i => renderer.setBigMap(i, false));
        go('race');
        // The go-karts race to the lighter tunes of the early cars, with engines of their own.
        music('race' + (isKart(G.classId()) ? 2 : G.classId()));
        if (isKart(G.classId())) [0, 1].forEach(i => audio.setEngineType(i, G.classId()));
        lastLap = false;
        audio.setIntensity(0);
        fanfare = false;
        passWait = 0;
        lastPlace = [];
        coach = isKart(G.classId()) && RTG.karts && G.session.humans === 1 ? RTG.karts.coach(race, race.cars[humanCars[0]]) : null;
        G.praise = 0;
        audio.sfx('start', { classId: G.classId(), power: G.session.players[0].upgrades.engine || 0 });
    }

    function humanInput(player) {
        const one = G.session.humans === 1;
        const set = keySet(player);
        const held = codes => codes.some(code => keys.has(code) || tapped.has(code));
        const input = {
            throttle: held(set.up) ? 1 : 0, brake: held(set.down) ? 1 : 0, steer: (held(set.right) ? 1 : 0) - (held(set.left) ? 1 : 0),
            nitro: held(set.nitro), handbrake: held(set.handbrake), fire: held(set.fire), drop: held(set.drop), cycle: held(set.cycle)
        };
        let horn = held(set.horn);
        const kart = isKart(G.classId());
        for (const pad of one ? padStates : [padStates[player]]) {
            if (!pad) continue;
            input.throttle = Math.max(input.throttle, pad.throttle);
            input.brake = Math.max(input.brake, pad.brake);
            if (pad.steer) input.steer = pad.steer;
            for (const name of ['nitro', 'handbrake', 'fire', 'drop', 'cycle']) input[name] = input[name] || pad[name];
            horn = horn || pad.horn;
        }
        if (one && G.touched) {
            if (touchHeld.has('left')) input.steer -= 1;
            if (touchHeld.has('right')) input.steer += 1;
            if (touchHeld.has('nitro')) input.nitro = true;
            if (touchHeld.has('hand')) input.handbrake = true;
            if (touchHeld.has('fire')) input.fire = true;
            if (touchHeld.has('drop')) input.drop = true;
            if (touchHeld.has('cycle')) input.cycle = true;
            if (kart) input.throttle = Math.max(input.throttle, touchHeld.has('gas') ? 1 : 0);
            else if (touchHeld.has('brake')) input.brake = 1;
            // Two thumbs are busy steering and braking, so the throttle looks after itself.
            else if (!input.brake) input.throttle = 1;
        }
        if (kart) { input.brake = 0; input.handbrake = false; } // gas and steering, nothing else
        input.steer = clamp(input.steer, -1, 1);
        if (horn && hornWait[player] <= 0) {
            hornWait[player] = 0.4;
            audio.sfx('horn', { classId: G.classId(), pan: one ? 0 : player ? -0.45 : 0.45 });
        }
        return input;
    }

    // The big map belongs to one player's view. Views are listed from left to right, so player 2 has the first one.
    function toggleMap(player) {
        if (!renderer.setBigMap) return;
        bigMap[player] = !bigMap[player];
        renderer.setBigMap(G.session.humans === 1 ? 0 : 1 - player, bigMap[player]);
    }

    let coach = null;     // go-karts: sees when a bend was taken well
    let lastInputs = [];
    let fanfare = false;  // the finish line has had its music
    let passWait = 0;     // seconds until the next growl of a passed rival
    let lastPlace = [];   // place of each human one step ago

    function stepRace() {
        const race = G.race;
        hornWait = hornWait.map(t => t - STEP);
        const inputs = race.cars.map((car, i) => {
            if (car.entry.human && !debug.autoplay && !car.finished) return humanInput(car.entry.human - 1);
            const input = drivers[i].update();
            // The stand-in that rolls a finished player home must not spend the shots they saved.
            return car.entry.human && !debug.autoplay ? { ...input, fire: false, drop: false } : input;
        });
        tapped.clear();
        lastInputs = inputs;
        race.step(inputs);
        renderer.consume(race.events, race);
        soundEvents(race);
        const me = race.cars[humanCars[0]];
        if (me) writeDiary(race, me);
        G.praise = Math.max(0, (G.praise || 0) - STEP);
        if (coach && coach()) { G.praise = 1.3; audio.sfx('lap', { vol: 0.5 }); }
        if (G.session.humans === 1 && !debug.autoplay && race.events.some(e => e.type === 'finish' && e.position === 1 && race.cars[e.car] === me)) slowed = 0.9;
        if (race.phase === 'finished') {
            overTime += STEP;
            if (overTime > (debug.autoplay ? 1 : 3.2)) finishRace(false);
        }
    }

    function writeDiary(race, me) {
        diary.calm = Math.max(0, diary.calm - STEP);
        if (me.lap >= 1 && !me.finished) diary.worst = Math.max(diary.worst, me.position);
        for (const e of race.events) {
            if (e.type === 'lap' && e.car === me.index) {
                diary.laps.push(me.position);
                // The order in which everybody goes into the player's last lap.
                if (diary.laps.length === race.laps - 1) diary.lastLap = race.cars.map(car => car.position);
            } else if (e.type === 'hit' && e.by >= 0 && e.by !== e.car && (e.car === me.index || e.by === me.index)) {
                const who = e.car === me.index ? diary.hitBy : diary.victims;
                const { name } = race.cars[e.car === me.index ? e.by : e.car].entry;
                who[name] = (who[name] || 0) + 1;
            }
            else if (e.type === 'reset' && e.car === me.index) diary.rescues += 1;
            else if (e.type === 'bump' && e.force > 0.55 && !me.finished && diary.calm === 0 && (e.car === me.index || e.other === me.index)) {
                // One pile-up is one crash, however often the cars touch in it.
                diary.crashes += 1;
                diary.calm = 1;
                const what = e.other >= 0 ? '' : thingAt(race, e.x, e.y);
                if (e.other >= 0) {
                    diary.carCrashes += 1;
                    if (e.force > diary.crasher.force) diary.crasher = { name: race.cars[e.car === me.index ? e.other : e.car].entry.name, force: e.force };
                }
                else if (what) diary.things[what] = (diary.things[what] || 0) + 1;
            }
        }
    }

    // What a car ran into: the reported point lies on the edge of the thing it hit. '' when that is not certain.
    function thingAt(race, x, y) {
        const types = new Set(race.track.props.filter(q => q.r > 0 && Math.abs(Math.hypot(q.x - x, q.y - y) - q.r) < 0.2).map(q => q.type));
        return types.size === 1 ? [...types][0] : '';
    }

    // How loud something at a car is, heard from the nearest human car. reach: how far it carries, px.
    function hear(race, x, y, reach = 380) {
        let vol = 0;
        let pan = 0;
        humanCars.forEach((ci, i) => {
            const me = race.cars[ci];
            const v = 1 - Math.hypot(me.x - x, me.y - y) / reach;
            if (v > vol) {
                vol = v;
                pan = humanCars.length === 2 ? (i ? -0.45 : 0.45) : clamp((x - me.x) / 260, -0.8, 0.8);
            }
        });
        return { vol, pan };
    }

    function soundEvents(race) {
        bumpWait = Math.max(0, bumpWait - STEP);
        for (const e of race.events) {
            const car = race.cars[e.car];
            const human = car && car.entry.human;
            const near = car ? hear(race, car.x, car.y) : e.x !== undefined ? hear(race, e.x, e.y) : { vol: 1, pan: 0 };
            switch (e.type) {
                case 'count': audio.sfx('count'); break;
                case 'go': audio.sfx('go'); break;
                case 'bump':
                    if (e.force > 0.05 && bumpWait === 0 && near.vol > 0.05) {
                        audio.sfx(e.force > 0.55 ? 'crash' : 'bump', { vol: near.vol * (0.35 + 0.65 * e.force), pan: near.pan });
                        bumpWait = 0.07;
                    }
                    break;
                case 'train': {
                    // The horn is heard on the whole map, the bell and the wheels near the crossing
                    const far = hear(race, e.x, e.y, e.what === 'horn' ? 1500 : 720);
                    if (e.what === 'horn') audio.sfx('trainhorn', { vol: 0.12 + 0.88 * far.vol, pan: far.pan });
                    else if (e.what === 'bell' && far.vol > 0.08) audio.sfx('trainbell', { vol: 0.75 * far.vol ** 1.5, pan: far.pan });
                    else if (e.what === 'clack' && far.vol > 0.08) audio.sfx('trainclack', { vol: far.vol ** 1.6, pan: far.pan });
                    else if (e.what === 'hit') audio.sfx('parts', { vol: near.vol, pan: near.pan });
                    break;
                }
                case 'lap': if (human) audio.sfx(e.best ? 'bestlap' : 'lap', { pan: near.pan }); break;
                case 'finish':
                    if (human) {
                        // One fanfare per race: with two players it belongs to the first of them.
                        if (!fanfare) audio.sting(e.position <= 3 ? 'win' + e.position : 'badday');
                        else audio.sfx('finish', { pan: near.pan });
                        fanfare = true;
                    }
                    break;
                case 'out':
                    if (near.vol > 0.05) audio.sfx('explode', { vol: near.vol * 0.7, pan: near.pan });
                    if (human) {
                        if (!fanfare) audio.sting('badday');
                        fanfare = true;
                    }
                    break;
                case 'dying': if (human) audio.sfx('denied', { pan: near.pan }); break;
                case 'cash': case 'nitro': case 'joker':
                    if (human) audio.sfx(e.type, { pan: near.pan });
                    else if (e.type === 'nitro' && near.vol > 0.2) audio.sfx('nitro', { vol: near.vol * 0.4, pan: near.pan });
                    break;
                // A cut corner: quiet as a warning, louder when it costs time.
                case 'cut': if (human) audio.sfx('denied', { vol: e.penalty ? 1 : 0.6, pan: near.pan }); break;
                case 'boost': if (near.vol > 0.1) audio.sfx('nitro', { vol: near.vol * (human ? 0.8 : 0.3), pan: near.pan }); break;
                case 'jump': case 'land': case 'splash':
                    if (near.vol > 0.1) audio.sfx(e.type, { vol: near.vol * (human ? 0.9 : 0.4), pan: near.pan });
                    break;
                case 'fire': case 'drop':
                    if (near.vol > 0.08) audio.sfx(e.type, { weapon: e.weapon, vol: near.vol * (human ? 0.9 : 0.6), pan: near.pan });
                    break;
                case 'explode': if (near.vol > 0.05) audio.sfx('explode', { vol: near.vol, pan: near.pan }); break;
                case 'flat': if (near.vol > 0.08) audio.sfx('spikes', { vol: near.vol, pan: near.pan }); break;
                case 'hit': {
                    const by = race.cars[e.by];
                    if (human) tally[human - 1].taken += 1;
                    if (by && by !== car && by.entry.human) tally[by.entry.human - 1].given += 1;
                    break;
                }
                case 'lock': case 'empty': if (human) audio.sfx(e.type, { pan: near.pan }); break;
                case 'oil': if (near.vol > 0.1) audio.sfx('skid', { vol: near.vol, pan: near.pan }); break;
            }
        }
        // The growl of somebody who has just been passed. Not in the crush after the start, and not at every wheel-to-wheel swap.
        passWait = Math.max(0, passWait - STEP);
        humanCars.forEach((ci, i) => {
            const me = race.cars[ci];
            const gained = lastPlace[i] && me.position < lastPlace[i];
            lastPlace[i] = me.position;
            if (!gained || passWait > 0 || race.time < 3 || me.finished) return;
            const beaten = race.cars.find(car => car.position === me.position + 1);
            if (!beaten || beaten.entry.human || beaten.finished) return;
            const near = hear(race, beaten.x, beaten.y);
            if (near.vol < 0.1) return;
            audio.sfx('pass', { classId: G.classId(), vol: near.vol, pan: near.pan });
            passWait = 0.8;
        });
        humanCars.forEach((ci, i) => {
            const car = race.cars[ci];
            skidWait[i] = Math.max(0, skidWait[i] - STEP);
            const surface = RTG.SURFACES[car.surface];
            if (surface && surface.skid && !car.z && Math.abs(car.slip) > 55 && skidWait[i] === 0) {
                audio.sfx('skid', { vol: clamp(Math.abs(car.slip) / 260, 0.15, 0.6), pan: hear(race, car.x, car.y).pan });
                skidWait[i] = 0.24;
            }
        });
    }

    function soundEngines() {
        const race = G.race;
        if (!race || G.paused || G.state !== 'race') return;
        const two = humanCars.length === 2;
        // The tune goes for its big finish when the first human starts the last lap.
        if (!lastLap && race.laps > 1 && humanCars.some(ci => race.cars[ci].lap >= race.laps - 1)) {
            lastLap = true;
            audio.setIntensity(1);
        }
        humanCars.forEach((ci, i) => {
            const at = race.cars[ci];
            const tile = RTG.track.tileAt(race.track, at.x, at.y, at.level);
            audio.setSpace(i, tile && tile.tunnel ? 'tunnel' : tile && tile.over && !at.level ? 'bridge' : 'open');
            const input = lastInputs[ci] || {};
            audio.engine(i, { rpm: race.cars[ci].rpm, load: input.throttle || 0, power: at.entry.upgrades.engine || 0, vol: two ? 0.6 : 0.8, pan: two ? (i ? -0.45 : 0.45) : 0 });
        });
        const cars = [];
        race.cars.forEach((car, id) => {
            if (car.entry.human) return;
            const near = hear(race, car.x, car.y);
            if (near.vol > 0.02) cars.push({ id, rpm: car.rpm, load: (lastInputs[id] || {}).throttle || 0, vol: near.vol * 0.6, pan: near.pan });
        });
        audio.pack({ cars });
        // Of all homing missiles in the air only the nearest one is heard.
        let missile = null;
        for (const o of race.objects || []) {
            if (o.type !== 'homing') continue;
            const near = hear(race, o.x, o.y);
            if (near.vol > 0.05 && (!missile || near.vol > missile.vol)) missile = near;
        }
        if (missile) audio.sfx('homing', missile);
    }

    function views() {
        if (humanCars.length < 2) return [{ car: humanCars[0], x: 0, y: 0, w: G.W, h: G.H }];
        // Seating order: player 2 has WASD on the left of the keyboard and so the left half of the screen.
        const w = (G.W - 2) / 2;
        return [{ car: humanCars[1], x: 0, y: 0, w, h: G.H }, { car: humanCars[0], x: w + 2, y: 0, w, h: G.H }];
    }

    function drawRace(dt) {
        const race = G.race;
        const list = views();
        if (renderer.hd) renderer.frame(ctx, race, list, dt, G.W, G.H);
        else {
            if (small.width !== G.W || small.height !== G.H) {
                small.width = G.W;
                small.height = G.H;
            }
            const plain = small.getContext('2d');
            plain.imageSmoothingEnabled = false;
            renderer.frame(plain, race, list, dt, G.W, G.H);
            ctx.drawImage(small, 0, 0);
        }
        RTG.screens.raceOverlay(G, race, list, overTime, renderer);
    }

    const raceScreen = {
        say: () => 'Race ' + (RTG.raceInCup(G.session.raceIndex) + 1) + ': ' + G.race.track.name,
        update: stepRace,
        draw: (g, c, dt) => drawRace(dt),
        key(g, act) {
            if (act === 'back') pauseRace();
            else if (act === 'ok' && G.race.phase === 'finished' && overTime > 1) finishRace(false);
        }
    };

    function pauseRace() {
        if (G.state !== 'race' || G.race.phase === 'finished') return;
        G.paused = true;
        audio.silenceEngines();
        audio.setPaused(true);
        go('pause');
    }

    function resumeRace() {
        G.paused = false;
        audio.setPaused(false);
        releaseKeys();
        touchHeld.clear();
        go('race');
    }

    function restartRace() {
        dropRace();
        song = null;
        startRace();
    }

    function retire() {
        G.paused = false;
        audio.setPaused(false);
        audio.silenceEngines();
        finishRace(true);
    }

    // Leaving a career race counts like giving it up, or quitting would be a free restart.
    function quitRace() {
        if (G.session.mode === 'career' && !G.testing) retire();
        quitToTitle();
    }

    // ------------------------------------------------------------------ keyboard

    // Physical key positions (event.code), so that every keyboard layout works the same.
    const ARROWS = { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] };
    const SOLO_KEYS = {
        ...ARROWS, nitro: ['Space', 'Enter', 'NumpadEnter'], fire: ['KeyQ'], drop: ['KeyW'], cycle: ['KeyE'],
        horn: ['KeyA'], handbrake: ['KeyS'], map: ['KeyD']
    };
    // No Ctrl, Shift or Alt: Ctrl+W closes the tab and tapping Shift wakes the Sticky Keys window.
    const DUO_KEYS = [
        {
            ...ARROWS, nitro: ['Enter', 'NumpadEnter'], fire: ['Slash'], drop: ['Period'], cycle: ['Comma'],
            horn: [], handbrake: ['Semicolon'], map: []
        },
        {
            up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], nitro: ['Space'], fire: ['KeyQ'], drop: ['KeyE'], cycle: ['KeyR'],
            horn: [], handbrake: ['KeyF'], map: []
        }
    ];
    const DRIVE_KEYS = new Set([SOLO_KEYS, ...DUO_KEYS].flatMap(set => Object.values(set).flat()));
    const keySet = player => G.session.humans === 1 ? SOLO_KEYS : DUO_KEYS[player];
    const MENU_KEYS = {
        ArrowUp: ['up', 1], ArrowDown: ['down', 1], ArrowLeft: ['left', 1], ArrowRight: ['right', 1], Enter: ['ok', 1], NumpadEnter: ['ok', 1],
        KeyW: ['up', 2], KeyS: ['down', 2], KeyA: ['left', 2], KeyD: ['right', 2], Space: ['ok', 2],
        Escape: ['back', 0], Backspace: ['back', 0], KeyP: ['pause', 0]
    };
    const keys = new Set();
    // Pressed since the last step, so that even the shortest tap counts.
    const tapped = new Set();

    function releaseKeys() {
        keys.clear();
        tapped.clear();
    }

    // The page behind the loading bar waits for the first key or click, whichever it is. Esc does not count for a browser.
    function firstTouch() {
        if (G.state !== 'loading' || !G.params.ready) return false;
        releaseKeys();
        go('title');
        return true;
    }

    function onKeyDown(e) {
        audio.unlock();
        if (e.altKey || e.metaKey) return;
        if (!e.repeat && !['Escape', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'].includes(e.code) && firstTouch()) {
            e.preventDefault();
            return;
        }
        // While a name is being typed, letters are letters: no steering, no pause, no mute.
        if (G.screen.typing && G.screen.typing(G) && !e.ctrlKey) {
            const typed = e.key === 'Backspace' ? 'delete' : e.key.length === 1 ? e.key : null;
            if (typed && !locked()) {
                redraw();
                if (G.screen.type(G, typed)) {
                    e.preventDefault();
                    return;
                }
            }
        }
        const known = MENU_KEYS[e.code] || DRIVE_KEYS.has(e.code);
        if (e.ctrlKey && !(G.state === 'race' && known)) return;
        if (known) e.preventDefault();
        if (e.code === 'KeyM' && !e.repeat) {
            G.save.options.muted = !G.save.options.muted;
            applyOptions();
            writeSave();
            toast(G.save.options.muted ? 'SOUND OFF' : 'SOUND ON');
            return;
        }
        G.touched = false;
        showTouchPads();
        if (G.state === 'race') {
            if (!e.repeat) {
                for (let i = 0; i < G.session.humans; i++) if (keySet(i).map.includes(e.code)) toggleMap(i);
            }
            keys.add(e.code);
            if (!e.repeat) tapped.add(e.code);
        }
        const menu = MENU_KEYS[e.code];
        if (!menu || (e.repeat && !['up', 'down', 'left', 'right'].includes(menu[0]))) return;
        act(menu[0] === 'pause' ? (G.state === 'race' || G.state === 'pause' ? 'back' : null) : menu[0], menu[1]);
    }

    let toastText = '';
    let toastTime = 0;
    function toast(text, time = 1.4) {
        toastText = text;
        toastTime = time;
    }

    // One menu action from any device. `player` is 1 or 2 when the device belongs to one of them, else 0.
    function act(action, player) {
        if (!action) return;
        if (locked()) {
            if (action === 'ok' && hurried) early = player || 0;
            return;
        }
        const screen = G.screen;
        if (screen === raceScreen) { screen.key(G, action); return; }
        redraw();
        if (screen.key && screen.key(G, action, player)) return;
        if (action === 'ok') {
            if (G.focus !== null) press(G.focus);
        } else if (action !== 'back') {
            moveFocus(action);
        }
    }

    function press(id) {
        if (locked()) return;
        G.pressed = id;
        pressedUntil = performance.now() + 80;
        G.screen.press(G, id);
    }
    let pressedUntil = 0;

    // Focus moves to the nearest button in the pressed direction, so screens only have to draw their buttons.
    function moveFocus(dir) {
        const from = G.hots.find(h => h.id === G.focus);
        if (!from) {
            if (G.hots.length) G.focus = G.hots[0].id;
            return;
        }
        const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
        const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
        let best = null;
        let bestScore = Infinity;
        for (const h of G.hots) {
            if (h === from) continue;
            const ahead = dx ? (dx > 0 ? h.x - (from.x + from.w) : from.x - (h.x + h.w)) : (dy > 0 ? h.y - (from.y + from.h) : from.y - (h.y + h.h));
            if (ahead < -2) continue;
            const side = dx ? Math.max(0, h.y - (from.y + from.h), from.y - (h.y + h.h)) + Math.abs(h.y + h.h / 2 - from.y - from.h / 2) * 0.2
                : Math.max(0, h.x - (from.x + from.w), from.x - (h.x + h.w)) + Math.abs(h.x + h.w / 2 - from.x - from.w / 2) * 0.2;
            if (dx && Math.max(0, h.y - (from.y + from.h), from.y - (h.y + h.h)) > 0) continue;
            const score = ahead + side * 2;
            if (score < bestScore) { bestScore = score; best = h; }
        }
        if (best) {
            G.focus = best.id;
            G.sfx('move');
            live.textContent = best.label || '';
        }
    }

    // ------------------------------------------------------------------ pointer and touch

    let box = { left: 0, top: 0, scale: 1 };
    let downOn = null;

    function hotAt(e) {
        const x = (e.clientX - box.left) / box.scale;
        const y = (e.clientY - box.top) / box.scale;
        const grow = e.pointerType === 'mouse' ? 0 : 5;
        let best = null;
        let bestDistance = Infinity;
        for (const h of G.hots) {
            if (x < h.x - grow || x > h.x + h.w + grow || y < h.y - grow || y > h.y + h.h + grow) continue;
            const d = Math.max(h.x - x, x - h.x - h.w, 0) + Math.max(h.y - y, y - h.y - h.h, 0);
            if (d <= bestDistance) { bestDistance = d; best = h; }
        }
        return best;
    }

    function onPointerMove(e) {
        if (G.state === 'race' || e.pointerType === 'touch') return;
        const hot = hotAt(e);
        canvas.style.cursor = hot ? 'pointer' : 'default';
        if (hot && hot.id !== G.focus) G.focus = hot.id;
    }

    function onPointerDown(e) {
        audio.unlock();
        canvas.focus({ preventScroll: true });
        const touched = e.pointerType === 'touch' || e.pointerType === 'pen';
        G.touched = touched;
        showTouchPads();
        if (G.state === 'race') {
            if (G.race.phase === 'finished') raceScreen.key(G, 'ok');
            else if (touched && G.session.humans === 2) pauseRace(); // no pads for two, so a tap is the way out
            return;
        }
        redraw();
        downOn = hotAt(e);
        if (downOn) G.focus = downOn.id;
        heldAt = performance.now() + 450;
        heldX = (e.clientX - box.left) / box.scale;
        ranOn = false;
    }

    // A button for a long list (hot.repeat) goes on while the mouse or a finger stays down on it.
    let heldAt = 0;
    let heldX = 0;
    let ranOn = false;
    function holdPointer() {
        if (!downOn || !downOn.repeat || performance.now() < heldAt) return;
        heldAt = performance.now() + 110;
        ranOn = true;
        pressAt(downOn.id, heldX);
    }

    function pressAt(id, x) {
        G.pointerX = x;
        press(id);
        G.pointerX = null;
    }

    function onPointerUp(e) {
        audio.unlock();
        if (firstTouch()) return;
        const hot = hotAt(e);
        const id = downOn && hot && hot.id === downOn.id ? hot.id : null;
        downOn = null;
        if (id === null || ranOn || G.state === 'race' || locked()) return;
        pressAt(id, (e.clientX - box.left) / box.scale);
    }

    const touchHeld = new Set();
    const fingers = new Map();

    function readFinger(e) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const pad = el && el.closest ? el.closest('[data-touch]') : null;
        fingers.set(e.pointerId, pad ? pad.dataset.touch : null);
        syncFingers();
    }

    // Tablets sometimes never tell when a finger was lifted (swipes from the edge, a notification, a palm), and its
    // button stayed down. Every touch event lists the fingers that are really there, so the buttons follow that list.
    function countFingers(e) {
        if (touchPads.hidden) return;
        fingers.clear();
        for (const t of e.touches) {
            const el = document.elementFromPoint(t.clientX, t.clientY);
            const pad = el && el.closest ? el.closest('[data-touch]') : null;
            fingers.set('touch' + t.identifier, pad ? pad.dataset.touch : null);
        }
        syncFingers();
    }

    function dropFingers() {
        fingers.clear();
        syncFingers();
    }

    function syncFingers() {
        touchHeld.clear();
        for (const name of fingers.values()) if (name) touchHeld.add(name);
        for (const pad of touchPads.children) pad.classList.toggle('on', touchHeld.has(pad.dataset.touch));
    }

    // An upright phone has a lot of room below the race: the garage of the class shows there, behind the controls.
    const bay = document.getElementById('bay');
    let bayDrawn = '';
    function showBay() {
        const top = Math.round(box.top + VIEW_H * box.scale);
        const w = root.innerWidth;
        const h = root.innerHeight - top;
        const show = G.touched && (G.state === 'race' || G.state === 'pause') && G.session.humans === 1 && h > 200;
        if (!show) { bay.hidden = true; return; }
        const fine = Math.min(2, root.devicePixelRatio || 1);
        const key = [G.classId(), w, h, fine].join();
        if (key !== bayDrawn) {
            bay.width = Math.round(w * fine);
            bay.height = Math.round(h * fine);
            bay.style.cssText = 'left:0;top:' + top + 'px;width:' + w + 'px;height:' + h + 'px';
            bayDrawn = RTG.art.bay(G.classId(), bay) ? key : '';
        }
        bay.hidden = !bayDrawn;
    }

    function showTouchPads() {
        const show = G.touched && G.state === 'race' && G.session.humans === 1;
        showBay();
        if (RTG.raceHud) RTG.raceHud.pads = Boolean(show);
        if (touchPads.hidden === !show) return;
        if (show) letterPads();
        touchPads.hidden = !show;
        dropFingers();
        measurePads();
    }

    // The words on the pads in the game's own stencil letters. The buttons keep their names for screen readers.
    function letterPads() {
        const letters = RTG.screens.letters;
        for (const pad of touchPads.children) {
            const word = pad.textContent.trim();
            if (!word) continue;
            const from = letters.picture(word, { font: 'plate', scale: 3, color: '#d9cbb6' });
            const sign = document.createElement('canvas');
            sign.width = from.width;
            sign.height = from.height;
            sign.getContext('2d').drawImage(from, 0, 0);
            pad.replaceChildren(sign);
        }
    }

    // What the pads leave free of the picture's width, for messages at their height; null = all of it.
    function measurePads() {
        if (!RTG.raceHud) return;
        const at = name => touchPads.querySelector('[data-touch="' + name + '"]').getBoundingClientRect();
        RTG.raceHud.free = touchPads.hidden || at('right').top >= box.top + VIEW_H * box.scale ? null
            : [(at('right').right - box.left) / box.scale, (at(touchPads.classList.contains('kart') ? 'gas' : 'hand').left - box.left) / box.scale];
    }

    // FIRE and DROP are only there while the car has something to use.
    const weaponPads = ['fire', 'drop', 'cycle'].map(name => touchPads.querySelector('[data-touch="' + name + '"]'));
    const nitroPad = touchPads.querySelector('[data-touch="nitro"]');
    function showWeaponPads() {
        if (touchPads.hidden || !G.race) return;
        const car = G.race.cars[humanCars[0]];
        const kinds = Object.values(car.ammo || {}).filter(n => n > 0).length;
        const bottles = car.stats.nitro > 0;
        const simple = Boolean(G.race.driftOnly);
        if (touchPads.classList.contains('driftonly') !== simple) { touchPads.classList.toggle('driftonly', simple); measurePads(); }
        const kart = isKart(G.classId());
        if (touchPads.classList.contains('kart') !== kart) { touchPads.classList.toggle('kart', kart); measurePads(); }
        if (nitroPad.hidden === bottles) nitroPad.hidden = !bottles;
        [car.front, car.rear, kinds > 1].forEach((there, i) => { if (weaponPads[i].hidden === Boolean(there)) weaponPads[i].hidden = !there; });
    }

    touchPads.addEventListener('pointerdown', e => {
        e.preventDefault();
        audio.unlock();
        if (e.target.hasPointerCapture && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
        if (G.state === 'race' && G.race.phase === 'finished') { raceScreen.key(G, 'ok'); return; }
        if (e.pointerType !== 'touch') readFinger(e);
        const pad = e.target.closest ? e.target.closest('[data-touch]') : null;
        if (pad && pad.dataset.touch === 'map') toggleMap(0);
        if (pad && pad.dataset.touch === 'pause') { dropFingers(); pauseRace(); }
    });
    touchPads.addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) readFinger(e); });
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) root.addEventListener(type, countFingers, { capture: true, passive: true });
    root.addEventListener('blur', dropFingers);
    for (const type of ['pointerup', 'pointercancel']) {
        root.addEventListener(type, e => { if (fingers.delete(e.pointerId)) syncFingers(); });
    }
    // A held pad must not open the copy and mark menu of phones. Only a stopped touchstart does that on iPhones and iPads.
    touchPads.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    for (const type of ['contextmenu', 'selectstart']) document.addEventListener(type, e => e.preventDefault());

    // ------------------------------------------------------------------ gamepads

    const padStates = [null, null];
    const padHeld = [{}, {}];
    const padRepeat = [0, 0];
    const padMap = [false, false];

    function pollPads(dt) {
        let list = [];
        try { list = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(p => p && p.connected) : []; } catch { /* blocked by policy */ }
        for (let i = 0; i < 2; i++) {
            const pad = list[i];
            if (!pad) { padStates[i] = null; padHeld[i] = {}; continue; }
            const b = n => pad.buttons[n] ? pad.buttons[n].value || (pad.buttons[n].pressed ? 1 : 0) : 0;
            const ax = pad.axes[0] || 0;
            const ay = pad.axes[1] || 0;
            const steer = b(14) ? -1 : b(15) ? 1 : Math.abs(ax) > 0.2 ? clamp((Math.abs(ax) - 0.2) / 0.7, 0, 1) * Math.sign(ax) : 0;
            // Triggers drive; the stick or the cross pushed forward does too, for pads without them.
            padStates[i] = {
                throttle: Math.max(b(7), b(12), ay < -0.6 ? 1 : 0), brake: Math.max(b(6), b(13), ay > 0.6 ? 1 : 0), steer,
                nitro: b(0) > 0.5, fire: b(2) > 0.5, drop: b(1) > 0.5, cycle: b(3) > 0.5, handbrake: b(5) > 0.5, horn: b(4) > 0.5
            };
            const map = b(8) > 0.5;
            if (map && !padMap[i] && G.state === 'race') toggleMap(G.session.humans === 1 ? 0 : i);
            padMap[i] = map;
            const now = { ok: b(0) > 0.5, back: G.state === 'race' || G.state === 'pause' ? b(9) > 0.5 : b(1) > 0.5 || b(9) > 0.5, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6, up: b(12) || ay < -0.6, down: b(13) || ay > 0.6 };
            const was = padHeld[i];
            padHeld[i] = now;
            padRepeat[i] -= dt;
            for (const name of Object.keys(now)) {
                if (!now[name]) continue;
                const fresh = !was[name];
                const direction = name !== 'ok' && name !== 'back';
                if (!fresh && !(direction && padRepeat[i] <= 0)) continue;
                padRepeat[i] = fresh ? 0.4 : 0.14;
                if (fresh) { audio.unlock(); G.padSeen = true; if (G.touched) { G.touched = false; showTouchPads(); } }
                act(name, i + 1);
            }
        }
    }

    // ------------------------------------------------------------------ canvas size

    function layout() {
        const cssW = root.innerWidth || MIN_W;
        const cssH = root.innerHeight || VIEW_H;
        const ratio = root.devicePixelRatio || 1;
        const exact = Math.min(cssW / MIN_W, cssH / VIEW_H) * ratio;
        // From two device pixels per line on, everything is drawn in the pixels of the screen itself, so any size is sharp and
        // the picture fills the window. Below that, whole pixels look best unless they would waste a lot of the window.
        const whole = Math.floor(exact);
        const fine = exact >= 2;
        const scale = fine ? exact : whole >= 1 && whole / exact >= 0.8 ? whole : exact;
        const columns = cssW * ratio / scale / 2;
        const w = clamp((fine ? Math.ceil(columns - 0.1) : Math.floor(columns)) * 2, MIN_W, MAX_W);
        if (fine) {
            // On very fine screens every second or third pixel.
            const share = [1, 2, 3].map(n => scale / n).find(v => v <= SHARPEST + 0.5);
            finest = share && share > SHARPEST * 0.6 ? share : Math.min(scale, SHARPEST);
        } else finest = clamp(Math.ceil(scale - 0.01), 1, SHARPEST);
        density = Math.min(finest, eased);
        canvas.style.imageRendering = Math.abs(scale / density - Math.round(scale / density)) < 0.001 && !fine ? 'pixelated' : 'auto';
        const pw = Math.round(w * density);
        const ph = Math.round(VIEW_H * density);
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
        G.W = w;
        RTG.screens.density = density;
        box.scale = scale / ratio;
        // The size on the page follows the canvas, so that its pixels fall exactly on those of the screen.
        const width = pw / density * box.scale;
        const height = ph / density * box.scale;
        box.left = Math.round((cssW - width) / 2 * ratio) / ratio;
        const spare = cssH - height;
        // On an upright phone the picture sits high so that thumbs have the space below.
        box.top = Math.max(0, Math.round((spare > 200 && coarse.matches ? 60 : spare / 2) * ratio) / ratio);
        canvas.style.width = width + 'px';
        canvas.style.height = height + 'px';
        canvas.style.left = box.left + 'px';
        canvas.style.top = box.top + 'px';
        showCrt();
        measurePads();
        showBay();
        redraw();
    }

    // Dark gaps between the picture lines, like an old television. Too fine to work below two device pixels per line.
    function showCrt() {
        // The new race view bends and lines its own picture; twice would be too much.
        const own = G.race && G.state === 'race' && renderer && renderer.setTube && (!renderer.view || renderer.view());
        crt.style.opacity = G.save.options.tube;
        crt.hidden = !G.save.options.tube || own || box.scale * (root.devicePixelRatio || 1) < 2;
        for (const side of ['left', 'top', 'width', 'height']) crt.style[side] = canvas.style[side];
        crt.style.setProperty('--px', box.scale + 'px');
    }

    // ------------------------------------------------------------------ main loop

    function redraw(dt = 0) {
        if (G.state !== 'race') RTG.screens.paintFace();
        if (!G.screen) return;
        ctx.setTransform(density, 0, 0, density, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.globalAlpha = 1;
        G.hots = [];
        if (G.pressed !== null && performance.now() > pressedUntil) G.pressed = null;
        G.screen.draw(G, ctx, dt);
        if (G.hots.length && !G.hots.some(h => h.id === G.focus)) {
            const main = G.hots.find(h => h.main) || G.hots[0];
            G.focus = main.id;
        }
        if (fade > 0 && !G.reducedMotion()) RTG.screens.shutter(G, fade);
        RTG.screens.steam(G);
        if (toastTime > 0) RTG.screens.toast(G, toastText);
    }

    // Quick copper-bar style wipe between screens.

    function tick() {
        if (early !== null && !locked()) {
            const player = early;
            early = null;
            act('ok', player);
        }
        G.time += STEP;
        fade = Math.max(0, fade - STEP * 3.5);
        toastTime = Math.max(0, toastTime - STEP);
        if (G.screen.update) G.screen.update(G, STEP);
    }

    let lastStamp = 0;
    let owed = 0;
    let held = 0; // since when (ms) the lights have waited for the pictures of this race

    // The new race view makes its pictures while it draws. The countdown waits for them, so that nobody misses the first light,
    // but never for more than HOLD seconds.
    const HOLD = 20;
    function stillLoading() {
        const race = G.race;
        if (!race || G.state !== 'race' || race.phase !== 'countdown') { held = 0; return false; }
        const view = renderer && renderer.view && renderer.view();
        if (!view || !view.loading || !(view.loading() > 0)) return false;
        held = held || performance.now();
        return performance.now() - held < HOLD * 1000;
    }

    let skipStall = false;
    let lastLap = false;
    let drawCost = 0;
    let pace = STEP;
    let keptUp = false;
    let gaps = 0; // frames in a row that came about a second apart
    let stepped = false; // debug.step() ran since the last frame

    let beat = STEP;        // average time between two pictures

    function frame(stamp) {
        root.requestAnimationFrame(frame);
        let dt = (stamp - lastStamp) / 1000;
        const raw = dt;
        lastStamp = stamp;
        if (!(dt > 0)) return;
        // A covered window gets one frame a second and no message about it. Whoever drives alone should not lose the race that way.
        gaps = raw > 0.7 && !skipStall ? gaps + 1 : 0;
        if (gaps >= 3 && G.race && G.state === 'race' && G.session.humans === 1 && !stillLoading()) {
            gaps = 0;
            releaseKeys();
            pauseRace();
        }
        // Time spent building a track is not playing time: never catch up on it.
        if (skipStall) {
            skipStall = false;
            dt = STEP;
            owed = 0;
        }
        // After a hidden tab or a long stall we simply continue: that time never happened.
        dt = Math.min(dt, 0.1);
        // On a 60 Hz display treat jittery frame times as exactly one step, so motion stays even. The average tells a 60 Hz
        // display from one with 75 or 50, where this would make the whole game too fast or too slow.
        beat += (Math.min(raw, 0.05) - beat) * 0.05;
        if (Math.abs(beat - STEP) < 0.0008 && Math.abs(dt - STEP) < 0.004) dt = STEP;
        // Every new screen starts at full sharpness.
        if (fresh) {
            fresh = false;
            slowFor = wellFor = drawCost = 0;
            pace = STEP;
            if (eased < Infinity) setEased(Infinity);
        }
        pollPads(dt);
        holdPointer();
        slowed = Math.max(0, slowed - dt);
        // The new race view decides how slow a won race ends; the old one gets a plain slow motion.
        const racing = G.state === 'race' && !G.paused;
        if (!stillLoading()) owed += dt * (!racing ? 1 : renderer && renderer.pace ? renderer.pace() : slowed && !G.reducedMotion() ? 0.3 : 1);
        while (owed >= STEP - 1e-6) {
            tick();
            owed -= STEP;
        }
        soundEngines();
        showWeaponPads();
        const from = performance.now();
        redraw(dt);
        watchSpeed(dt, raw, performance.now() - from);
    }

    // A computer that stays slow gets fewer pixels, and gets them back as soon as it keeps up. Only a long, steady slowness counts:
    // not the first seconds of a screen or pictures that are still arriving, not a hidden tab or a screenshot, not frames in which
    // a test played ahead, and never a race in the new view, which looks after its own quality.
    const SLOW_FOR = 4;     // seconds in a row before the picture gets coarser
    let slowFor = 0;
    let calmFrom = 0;       // a long gap says nothing about the speed, nor do the two seconds after it
    let wellTried = false;
    let wellFor = 0;
    let trust = 10;         // seconds of good speed before it gets sharp again; longer after every try that failed
    function watchSpeed(dt, raw, cost) {
        const now = performance.now();
        if (stepped || raw > 0.25 || document.hidden) { stepped = false; slowFor = 0; calmFrom = now + 2000; return; }
        if (now < calmFrom || G.state === 'loading' || G.time - since < 3 || G.race && renderer && renderer.view && renderer.view()) return;
        drawCost += (Math.min(40, cost) - drawCost) * 0.02;
        pace += (dt - pace) * 0.02;
        if (pace < 0.018) keptUp = true;
        // A slow display alone is no reason: only drawing that eats the frame, or a rate that used to be better.
        const slow = drawCost > 13 || keptUp && pace > 0.024;
        slowFor = slow ? slowFor + dt : 0;
        wellFor = !slow && eased < Infinity && drawCost < 9 && pace < 0.019 ? wellFor + dt : 0;
        // Small letters must stay readable: two thirds of the window in the menus, two pixels per line at the very least.
        const least = Math.min(finest, G.state === 'race' ? 2 : Math.max(2, finest * 2 / 3));
        if (slowFor > SLOW_FOR && density > least + 0.05) {
            if (wellTried) trust = Math.min(120, trust * 2);
            wellTried = false;
            setEased(Math.max(least, density * 0.8));
        } else if (wellFor > trust) {
            wellTried = true;
            setEased(Infinity);
        }
    }

    function setEased(value) {
        eased = value;
        slowFor = wellFor = drawCost = 0;
        pace = STEP;
        since = G.time; // everything is drawn anew at this size, which takes a moment
        layout();
    }

    // ------------------------------------------------------------------ debugging and tests

    const debug = RTG.debug = {
        autoplay: false,
        skill: 0.95,
        game: G,
        get state() { return G.state; },
        get session() { return G.session; },
        get career() { return G.session && G.session.mode === 'career' ? G.session : G.save.career; },
        get race() { return G.race; },
        // Jumps straight into a race with a throwaway career, leaving any real save alone.
        startRace(raceIndex, humans = 1, upgrades = null, ammo = null) {
            G.testing = true;
            G.session = makeSession('career', [{ colorId: 0 }, { colorId: 1 }].slice(0, humans), raceIndex, 0, { light: 0 });
            for (const player of G.session.players) {
                player.upgrades = cleanUpgrades(upgrades);
                player.ammo = ammo ? cleanAmmo(ammo, classOf(raceIndex)) : freeAmmo();
            }
            startRace();
            return G.race;
        },
        // Ends the running race (starting it first if need be) with the humans in these places, e.g. finish([1, 4]).
        finish(places) {
            if (!G.race) startRace();
            finishRace(false, [].concat(places));
        },
        step(n = 1) {
            stepped = true;
            for (let i = 0; i < n; i++) tick();
            redraw(STEP);
        }
    };

    // ------------------------------------------------------------------ start

    // How much of the pictures is there, 0..1. art.js may keep it as a number or a function.
    function loaded() {
        const { progress } = RTG.art;
        return Number(typeof progress === 'function' ? progress() : progress) || 0;
    }

    function start() {
        G.save = loadSave();
        RTG.art.init();
        applyOptions();
        root.addEventListener('keydown', onKeyDown);
        root.addEventListener('keyup', e => keys.delete(e.code));
        root.addEventListener('blur', () => { releaseKeys(); fingers.clear(); syncFingers(); pauseRace(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseKeys(); pauseRace(); keepFinish(); } });
        root.addEventListener('pagehide', keepFinish);
        root.addEventListener('storage', otherTab);
        root.addEventListener('resize', layout);
        // Leaving now would lose a tournament or count as giving up a career race, so ask first.
        root.addEventListener('beforeunload', e => {
            if (G.race && G.race.phase !== 'finished' && !G.testing && G.session.mode !== 'versus') e.preventDefault();
        });
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', () => { downOn = null; });
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        layout();
        canvas.focus({ preventScroll: true });
        // Never start with missing pictures: they are unpacked first, behind a bar.
        if (RTG.art.ready && RTG.art.ready.then) {
            go('loading');
            RTG.art.ready.then(() => audio.allowed()).then(allowed => {
                // The title and its song start together, so the first key or click comes before them.
                if (allowed) go('title');
                else G.params.ready = true;
            }, error => {
                document.getElementById('oops').hidden = false;
                throw error;
            });
        } else go('title');
        root.requestAnimationFrame(stamp => { lastStamp = stamp; root.requestAnimationFrame(frame); });
    }

    try {
        start();
    } catch (error) {
        document.getElementById('oops').hidden = false;
        throw error;
    }
})(window);
