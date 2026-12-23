// Dash Jam - drawing, controls, screens and scoring.
(function (root) {
    'use strict';
    const { T, World, POWERS, POWER_TICKS, POWER_HUES, TOP_LAYER, MAX_CHARGES, METER_FULL, LEVELS, getLevel, buildMap, Sound, hsl, hash, drawText, textWidth, makeSprites } = root.DashJam;

    const TILE = 16;
    const HUD = 22;
    const LIVES = 5;
    const STORAGE_KEY = 'dashjam';
    const COMBO_TICKS = 16; // one bar of music to reach the next gem
    const LAYERS = ['BASS', 'DRUMS', 'CHORDS', 'ARP', 'LEAD', 'COUNTER', 'HARMONY'];
    const POWER_TIPS = ['SURVIVE ONE HIT', 'PULLS IN GEMS', 'ENDLESS DASHES', 'STOPS ENEMIES + TIME', 'ROCKS TO COINS'];
    const EXTRA_LIFE = 2500;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const canvas = document.getElementById('game');
    const g = canvas.getContext('2d');
    const sound = new Sound();
    let W = 320, H = 200;

    // --- Saved progress ---
    const save = { best: 0, unlocked: 0, muted: false, records: [] };
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
        for (const k of ['best', 'unlocked']) if (Number.isInteger(saved[k]) && saved[k] >= 0) save[k] = saved[k];
        save.muted = saved.muted === true;
        if (Array.isArray(saved.records)) save.records = saved.records.filter(Number.isInteger);
    } catch { /* start fresh */ }
    const store = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); } catch { /* play on without saving */ } };
    sound.setMuted(save.muted);

    // --- Game state ---
    let state = 'title';   // title, intro, play, dead, win, over
    let paused = false;
    let world, cfg, S;
    let level = 0, menuLevel = Math.min(save.unlocked, LEVELS.length), score = 0, lives = LIVES;
    let combo = 0, lastGem = -99, layers = TOP_LAYER, beatStep = 0;
    let stateTime = 0, acc = 0, clock = 0, shake = 0, flash = 0, dissolve = 1;
    let camX = 0, camY = 0;
    let door = 0; // 0 shut, 1 fully open
    let particles = [], popups = [], trails = [], rings = [], toast = null;

    function load(index, demo) {
        cfg = demo ? { ...getLevel(LEVELS.length - 1), demo: true, seed: 700 + ((Math.random() * 999) | 0), h: 26, w: 46 } : getLevel(index);
        world = new World(buildMap(cfg));
        S = makeSprites(cfg.hues);
        sound.setSong(cfg);
        particles = []; popups = []; trails = []; rings = []; toast = null; door = 0;
        combo = 0; lastGem = -99; beatStep = 0; acc = 0; dissolve = 1; shake = 0; flash = 0;
        layers = demo ? TOP_LAYER : 1;
        const [x, y] = focus();
        camX = x; camY = y;
    }

    function setState(next) {
        state = next;
        stateTime = 0;
        sound.setMuffled(next === 'dead' || next === 'over');
    }

    function goTitle() {
        load(0, true);
        setState('title');
    }

    function startLevel(index) {
        level = index;
        load(index);
        setState('intro');
    }

    function newGame() {
        score = 0;
        lives = LIVES;
        startLevel(menuLevel);
    }

    function confirmKey() {
        if (paused) { setPaused(false); return; }
        if (state === 'title') newGame();
        else if (state === 'over' && stateTime > .6) goTitle();
        else if (state === 'dead' && stateTime > .8) afterDeath();
        else if (state === 'win' && stateTime > 1) startLevel(level + 1);
        else if (state === 'intro') setState('play');
    }

    function afterDeath() {
        if (lives > 0) startLevel(level);
        else setState('over');
    }

    function setPaused(on) {
        if (on && state !== 'play' && state !== 'intro') return;
        paused = on;
        sound.setMuffled(on);
        clearInput();
    }

    function addScore(points, x, y, label) {
        if (Math.floor((score + points) / EXTRA_LIFE) > Math.floor(score / EXTRA_LIFE)) {
            lives++;
            toast = { text: 'EXTRA LIFE!', life: 2 };
            sound.play('life', now());
        }
        score += points;
        if (score > save.best) save.best = score;
        if (x !== undefined) popups.push({ x: x * TILE + 8, y: y * TILE, text: label || `+${points}`, life: 1 });
    }

    // --- Input: keyboard, touch and gamepad all end up here ---
    const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    const KEYS = {
        ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
        ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down'
    };
    let held = [], tapped = null, dashQueued = false, lastDir = 'right';

    function clearInput() { held = []; tapped = null; dashQueued = false; }
    function press(dir) {
        if (!held.includes(dir)) held.push(dir);
        tapped = lastDir = dir;
        if (state === 'intro' && !paused) setState('play');
        if (state === 'title') {
            const max = save.unlocked;
            const next = Math.max(0, Math.min(max, menuLevel + (DIRS[dir][0] || -DIRS[dir][1])));
            if (next !== menuLevel) { menuLevel = next; sound.play('menu', now(), next); }
        }
    }
    function release(dir) { held = held.filter(d => d !== dir); }
    function dash() {
        if (state === 'play' && !paused) dashQueued = true;
        else confirmKey();
    }
    function readInput() {
        // A quick tap counts even if the key was let go before the next tick
        const dir = tapped && !held.includes(tapped) ? tapped : held[held.length - 1];
        const use = dir || (dashQueued ? lastDir : null);
        const input = use ? { dx: DIRS[use][0], dy: DIRS[use][1], dash: dashQueued } : {};
        tapped = null;
        dashQueued = false;
        return input;
    }
    const now = () => sound.ctx ? sound.ctx.currentTime + .01 : 0;

    function toggleMute() {
        save.muted = !save.muted;
        sound.setMuted(save.muted);
        store();
    }
    function restart() {
        if (state !== 'play' || paused || !world.alive) return;
        world.events = [];
        world.kill();
        handle(world.events, now());
        world.events = [];
    }

    addEventListener('keydown', e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const dir = KEYS[e.code];
        const known = dir || ['Space', 'Enter', 'ShiftLeft', 'ShiftRight', 'Escape', 'KeyP', 'KeyM', 'KeyR', 'KeyQ'].includes(e.code);
        if (!known) return;
        e.preventDefault();
        if (e.repeat) return;
        sound.start();
        if (dir) press(dir);
        else if (e.code === 'Enter') confirmKey();
        else if (e.code === 'Space' || e.code.startsWith('Shift')) dash();
        else if (e.code === 'KeyM') toggleMute();
        else if (e.code === 'KeyR') restart();
        else if (e.code === 'KeyQ') { if (paused) { paused = false; goTitle(); } }
        else setPaused(!paused);
    });
    addEventListener('keyup', e => { if (KEYS[e.code]) release(KEYS[e.code]); });
    addEventListener('blur', () => { clearInput(); setPaused(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

    let touchUsed = false, stick = null;
    const toGame = e => [e.clientX * W / canvas.clientWidth, e.clientY * H / canvas.clientHeight];
    const dashButton = () => ({ x: W - 34, y: H - 38, r: 24 });

    canvas.addEventListener('pointerdown', e => {
        e.preventDefault();
        sound.start();
        canvas.focus();
        if (e.pointerType !== 'mouse') touchUsed = true;
        const [x, y] = toGame(e);
        if (state === 'title') {
            // Tapping the level name row changes level; anywhere else starts
            if (Math.abs(y - menuY()) < 14 && Math.abs(x - W / 2) > 40) {
                press(x < W / 2 ? 'left' : 'right');
                clearInput();
            } else newGame();
            return;
        }
        if (paused) {
            if (y > H / 2 + 28) { paused = false; goTitle(); } else setPaused(false);
            return;
        }
        if (y < HUD && (state === 'play' || state === 'intro')) {
            if (x > W - 14) toggleMute(); else setPaused(true);
            return;
        }
        const b = dashButton();
        if (touchUsed && state === 'play' && Math.hypot(x - b.x, y - b.y) < b.r + 10) { dash(); return; }
        if (state === 'dead' || state === 'win' || state === 'over') { confirmKey(); return; }
        if (touchUsed && !stick) {
            stick = { id: e.pointerId, x, y, dir: null };
            canvas.setPointerCapture(e.pointerId);
        } else if (state === 'intro') confirmKey();
    });
    canvas.addEventListener('pointermove', e => {
        if (!stick || e.pointerId !== stick.id) return;
        const [x, y] = toGame(e);
        const dx = x - stick.x, dy = y - stick.y, dist = Math.hypot(dx, dy);
        if (dist < 9) return;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
        if (dir !== stick.dir || !held.includes(dir)) {
            if (stick.dir) release(stick.dir);
            stick.dir = dir;
            press(dir);
        }
        // Drag the centre along so changing direction is always a short move
        if (dist > 22) { stick.x = x - dx / dist * 22; stick.y = y - dy / dist * 22; }
    });
    const endStick = e => {
        if (!stick || e.pointerId !== stick.id) return;
        if (stick.dir) release(stick.dir);
        stick = null;
    };
    canvas.addEventListener('pointerup', endStick);
    canvas.addEventListener('pointercancel', endStick);
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    let padWas = {};
    function pollGamepad() {
        const pad = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean);
        if (!pad) return;
        const [ax = 0, ay = 0] = pad.axes, b = i => !!(pad.buttons[i] && pad.buttons[i].pressed);
        const is = {
            left: b(14) || ax < -.5, right: b(15) || ax > .5, up: b(12) || ay < -.5, down: b(13) || ay > .5,
            dash: b(0) || b(1) || b(7), pause: b(9)
        };
        for (const k in is) {
            if (is[k] === !!padWas[k]) continue;
            if (DIRS[k]) is[k] ? press(k) : release(k);
            else if (is[k]) k === 'dash' ? dash() : state === 'title' ? confirmKey() : setPaused(!paused);
        }
        padWas = is;
    }

    // --- One 16th note ---
    function tick(late) {
        const at = sound.ctx ? Math.max(sound.ctx.currentTime, sound.ctx.currentTime + .045 - late) : 0;
        if (state === 'play') {
            handle(world.step(readInput()), at);
            const seconds = world.time * sound.stepTime;
            if (world.alive && !world.won && seconds < 10 && world.tick % 4 === 0) sound.play('tick', at);
        } else if (state === 'title' || state === 'dead' || state === 'over') {
            handle(world.step({}), at);
        }
        if (!(state === 'dead' && stateTime < .5)) sound.step(beatStep, layers, at, world.turbo > 0);
        beatStep++;
        if (state === 'title' && beatStep > 700) goTitle();
    }

    function handle(events, at) {
        const quiet = state !== 'play'; // the title screen's cave makes no noise
        const landed = { rock: 0, gem: 0 };
        for (const e of events) {
            const px = e.x * TILE + 8, py = e.y * TILE + 8;
            const loud = (name, arg) => { if (!quiet) sound.play(name, at, arg); };
            switch (e.kind) {
                case 'gem': case 'coin': {
                    const gem = e.kind === 'gem';
                    combo = world.tick - lastGem <= COMBO_TICKS ? combo + 1 : 0;
                    lastGem = world.tick;
                    const mult = Math.min(8, 1 + ((combo / 3) | 0)), points = (gem ? 10 : 5) * mult;
                    addScore(points, e.x, e.y, mult > 1 ? `${points} X${mult}` : `+${points}`);
                    sound.play(e.kind, at, combo);
                    burst(px, py, 12, gem ? [hsl(gemHue(e.x, e.y) * 45, 100, 75), '#ffffff'] : ['#ffe066', '#ffb52e'], 70);
                    if (!gem) break;
                    const next = world.open ? TOP_LAYER : 1 + Math.min(TOP_LAYER - 2, Math.floor(world.got / world.total * (TOP_LAYER - 1)));
                    if (next > layers) {
                        layers = next;
                        ring(px, py, layers * 50);
                        if (!world.open) toast = { text: `+${LAYERS[layers - 1]}`, life: 1.6 };
                    }
                    break;
                }
                case 'power':
                    toast = { text: POWERS[e.power], sub: POWER_TIPS[e.power], life: 2.2 };
                    loud('power', e.power);
                    ring(px, py, POWER_HUES[e.power]);
                    burst(px, py, 26, [hsl(POWER_HUES[e.power], 100, 70), '#ffffff'], 120);
                    if (e.power === 4) { loud('boom'); bump(8); }
                    break;
                case 'record':
                    addScore(250, e.x, e.y);
                    if (!save.records.includes(level)) save.records.push(level);
                    store();
                    toast = { text: 'GOLDEN RECORD!', life: 2.2 };
                    loud('record');
                    ring(px, py, 48);
                    burst(px, py, 40, ['#ffcf33', '#fffbe0', '#ff4fa3'], 130);
                    break;
                case 'zap':
                    loud('zap');
                    if (world.p >= 0) trails.push({ x: e.x, y: e.y, tx: world.p % world.w, ty: (world.p / world.w) | 0, life: .7, thin: true });
                    break;
                case 'shielded':
                    loud('shielded');
                    toast = { text: 'SHIELD BROKEN', life: 1.4 };
                    ring(px, py, 195);
                    bump(6);
                    break;
                case 'open':
                    layers = TOP_LAYER;
                    flash = calm ? 0 : .4;
                    toast = { text: 'SHAFT OPEN!', sub: 'GET TO THE DOOR', life: 2.8 };
                    loud('open');
                    ring(px, py, 48);
                    if (world.p >= 0) ring((world.p % world.w) * TILE + 8, ((world.p / world.w) | 0) * TILE + 8, 320);
                    break;
                case 'dig': loud('dig', world.tick % 7); burst(px, py, 5, S.strata[stratum(e.x, e.y)].bits, 40); break;
                case 'push': loud('push'); break;
                case 'land': landed[e.gem ? 'gem' : 'rock']++; if (!e.gem) burst(px, py + 7, 3, S.rockBits, 25); break;
                case 'smash': loud('smash'); addScore(5, e.x, e.y); burst(px, py, 22, S.rockBits, 110); bump(4); break;
                case 'dash':
                    loud('dash');
                    trails.push({ x: e.x, y: e.y, tx: e.to % world.w, ty: (e.to / world.w) | 0, life: 1 });
                    bump(2);
                    break;
                case 'splat': loud('splat'); burst(px, py, 10, ['#ff3b6b', '#ff7a9c', '#b3123f'], 80); break;
                case 'squash': if (!quiet) addScore(e.flutter ? 75 : 50, e.x, e.y); break;
                case 'boom':
                    loud('boom');
                    burst(px, py, 30, e.coins ? ['#ff6fd0', '#7af0ff', '#ffffff', '#ffd23f'] : ['#ffd23f', '#ff6b2e', '#ffffff'], 130);
                    bump(6);
                    break;
                case 'mixon': case 'mix': loud('mix'); burst(px, py + 8, 6, ['#ff4fa3', '#23e5db', '#ffd23f'], 50); break;
                case 'charge': if (!quiet) sound.play('charge', at + sound.stepTime); break;
                case 'jamset': if (!quiet) toast = { text: e.coins ? 'JAM SET!' : 'JAM TURNED TO STONE', life: 2 }; break;
                case 'timeup': toast = { text: 'TIME\'S UP', life: 2 }; break;
                case 'die':
                    if (quiet) break;
                    lives--;
                    sound.play('die', at + sound.stepTime);
                    store();
                    setState('dead');
                    break;
                case 'win': {
                    const bonus = Math.ceil(world.time * sound.stepTime) * 5;
                    addScore(bonus);
                    toast = null;
                    loud('win');
                    save.unlocked = Math.max(save.unlocked, level + 1);
                    menuLevel = level + 1;
                    store();
                    setState('win');
                    world.bonus = bonus;
                    break;
                }
            }
        }
        if (!quiet && landed.rock) sound.play('land', at, Math.min(1, .6 + landed.rock * .15));
        if (!quiet && landed.gem) sound.play('clink', at, Math.min(2, landed.gem));
    }

    function bump(amount) { if (!calm && state !== 'title') shake = Math.max(shake, amount); }
    function ring(x, y, hue) { if (state !== 'title') rings.push({ x, y, hue, r: 0 }); }
    function burst(x, y, count, colors, speed) {
        for (let i = 0; i < count && particles.length < 500; i++) {
            const a = Math.random() * Math.PI * 2, v = speed * (.3 + Math.random() * .7);
            particles.push({
                x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * .3, life: .3 + Math.random() * .5,
                size: Math.random() < .3 ? 3 : 2, color: colors[(Math.random() * colors.length) | 0]
            });
        }
    }

    // --- Drawing ---
    const gemHue = (x, y) => (x + y * 3) & 7;
    const stratum = (x, y) => Math.max(0, Math.min(3, Math.floor((y + Math.sin(x * .7) * .9 + hash(x, 9)) / world.h * 4)));
    const menuY = () => Math.round(H * .56);

    function resize() {
        const ratio = window.devicePixelRatio || 1;
        const dw = innerWidth * ratio, dh = innerHeight * ratio;
        const zoom = Math.max(1, Math.floor(Math.min(dw / 220, dh / 200)));
        W = Math.ceil(dw / zoom);
        H = Math.ceil(dh / zoom);
        canvas.width = W;
        canvas.height = H;
        canvas.style.width = `${W * zoom / ratio}px`;
        canvas.style.height = `${H * zoom / ratio}px`;
    }
    addEventListener('resize', resize);

    function focus() {
        const alpha = Math.min(1, acc / (sound.stepTime * 1000));
        let x, y;
        if (world.p >= 0) {
            x = (world.p % world.w) + world.ox[world.p] * (1 - alpha);
            y = ((world.p / world.w) | 0) + world.oy[world.p] * (1 - alpha);
        } else {
            x = world.w / 2 + Math.sin(clock * .12) * world.w * .3;
            y = world.h / 2 + Math.cos(clock * .17) * world.h * .25;
        }
        const clampTo = (v, view, size) => size <= view ? (size - view) / 2 : Math.max(0, Math.min(size - view, v));
        return [
            clampTo(x * TILE + 8 - W / 2, W, world.w * TILE),
            clampTo(y * TILE + 8 - (H - HUD) / 2, H - HUD, world.h * TILE)
        ];
    }

    const add = (img, x, y, size, alpha) => {
        g.globalAlpha = alpha;
        g.drawImage(img, x - size / 2, y - size / 2, size, size);
    };

    function drawBackdrop(beat) {
        const hue = cfg.hues[3] + Math.sin(clock * .25) * 35 + camY / 12;
        g.fillStyle = hsl(hue, 55, 8);
        g.fillRect(0, 0, W, H);
        // A music visualiser that shows through every tunnel you dig
        const levels = sound.levels(), bars = Math.ceil(W / 12);
        for (let i = 0; i < bars; i++) {
            const v = levels ? levels[2 + Math.floor(i / bars * 34)] / 255
                : .3 + .25 * Math.sin(clock * 2 + i * .7) + .15 * beat * hash(i, beatStep >> 2);
            const n = Math.round(v * (H - HUD) / 6);
            for (let k = 0; k < n; k++) {
                g.fillStyle = hsl(hue + k * 7 + i * 4, 75, 15 + Math.min(15, k * .7));
                g.fillRect(i * 12, H - k * 6 - 5, 10, 4);
            }
        }
    }

    function drawWorld(alpha, beat) {
        const { t, w, h, ox, oy } = world;
        const x0 = Math.max(0, Math.floor(camX / TILE) - 1), x1 = Math.min(w - 1, Math.ceil((camX + W) / TILE) + 1);
        const y0 = Math.max(0, Math.floor(camY / TILE) - 1), y1 = Math.min(h - 1, Math.ceil((camY + H) / TILE) + 1);
        const slow = (clock * 9) | 0;
        const glows = [];

        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const i = y * w + x, tile = t[i], px = x * TILE, py = y * TILE;
            if (tile === T.DIRT) {
                const layer = S.strata[stratum(x, y)];
                g.drawImage(layer.dirt[(hash(x, y) * 4) | 0], px, py);
                const gap = n => t[n] !== T.DIRT && t[n] !== T.WALL && t[n] !== T.STEEL;
                g.fillStyle = layer.dark;
                if (gap(i + w)) g.fillRect(px, py + 14, 16, 2);
                if (gap(i + 1)) g.fillRect(px + 15, py, 1, 16);
                g.fillStyle = layer.light;
                if (gap(i - w)) g.fillRect(px, py, 16, 2);
                if (gap(i - 1)) g.fillRect(px, py, 1, 16);
            } else if (tile === T.WALL) g.drawImage(S.wall, px, py);
            else if (tile === T.STEEL) g.drawImage(S.steel, px, py);
            else if (tile === T.MIXER) {
                g.drawImage(S.mixer[world.mixer === 1 ? slow & 7 : 0], px, py);
                if (world.mixer === 2) { g.fillStyle = 'rgba(11,7,22,.65)'; g.fillRect(px, py, 16, 16); }
            } else if (tile === T.JAM) drawJam(x, y, px, py, beat);
            else if (tile === T.EXIT) { drawExit(px, py, beat); if (world.open) glows.push(['gold', px + 8, py + 8, 70 + beat * 24, 1]); }
        }

        // Rings of colour sweep through the cave when something good happens
        for (const o of rings) {
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
                const off = Math.abs(Math.hypot(x * TILE + 8 - o.x, y * TILE + 8 - o.y) - o.r);
                if (off > 30) continue;
                g.fillStyle = hsl(o.hue + o.r * .6, 100, 65);
                g.globalAlpha = (1 - off / 30) * .5 * Math.max(0, 1 - o.r / 420);
                g.fillRect(x * TILE, y * TILE, 16, 16);
            }
            g.globalAlpha = 1;
        }

        for (const tr of trails) {
            for (let k = 0; k <= 8; k++) {
                g.globalAlpha = tr.life * k / 12;
                g.fillStyle = hsl(k * 40 + clock * 300, 100, 65);
                const size = tr.thin ? 3 : 12, o = 8 - size / 2;
                g.fillRect(Math.round((tr.x + (tr.tx - tr.x) * k / 8) * TILE + o), Math.round((tr.y + (tr.ty - tr.y) * k / 8) * TILE + o), size, size);
            }
            g.globalAlpha = 1;
        }

        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const i = y * w + x, tile = t[i];
            if (tile < T.ROCK || tile === T.JAM || tile === T.MIXER || tile === T.EXIT) continue;
            const px = Math.round((x + ox[i] * (1 - alpha)) * TILE), py = Math.round((y + oy[i] * (1 - alpha)) * TILE);
            switch (tile) {
                case T.ROCK: {
                    const leaning = world.push === 1 && world.p === i - world.face && !ox[i];
                    g.drawImage(S.rock[(Math.round(px / 5.5) + y * 3) & 7], px + (leaning && !calm ? (slow & 1) : 0), py);
                    break;
                }
                case T.GEM: {
                    const hue = gemHue(x, y);
                    g.drawImage(S.gem[hue][(slow + x * 5 + y * 3) % 24 < 8 ? (slow + x * 5 + y * 3) % 24 : 7], px, py);
                    glows.push(['white', px + 8, py + 8, 26, .25 + beat * .3]);
                    break;
                }
                case T.COIN:
                    g.drawImage(S.coin[(slow + x) & 3], px, py);
                    glows.push(['gold', px + 8, py + 8, 26, .3 + beat * .3]);
                    break;
                case T.RECORD:
                    g.drawImage(S.record[slow & 7], px, py);
                    glows.push(['gold', px + 8, py + 8, 48, .5 + beat * .4]);
                    break;
                case T.POWER: {
                    const kind = world.d[i];
                    g.drawImage(S.power[kind][beat > .6 ? 1 : 0], px, py - Math.round(beat * 2));
                    glows.push([['cyan', 'pink', 'gold', 'cyan', 'pink'][kind], px + 8, py + 8, 52, .5 + beat * .5]);
                    break;
                }
                case T.BUZZ: {
                    const hop = ox[i] || oy[i] ? Math.round(Math.sin(alpha * Math.PI) * 3) : 0;
                    g.drawImage(S.buzz[beat > .5 ? 1 : 0], px + 1, py + 2 - hop);
                    glows.push(['gold', px + 8, py + 8 - hop, 40, .5 + beat * .4]);
                    break;
                }
                case T.FLUTTER: {
                    const flap = 3 + Math.round(Math.abs(Math.sin(clock * 11 + x)) * 4);
                    g.drawImage(S.wing, px + 8 - flap, py + 2, flap, 11);
                    g.save();
                    g.translate(px + 8, 0);
                    g.scale(-1, 1);
                    g.drawImage(S.wing, -flap, py + 2, flap, 11);
                    g.restore();
                    g.fillStyle = '#ffd23f';
                    g.fillRect(px + 7, py + 3, 2, 10);
                    g.fillRect(px + 5, py + 1, 1, 2);
                    g.fillRect(px + 10, py + 1, 1, 2);
                    glows.push(['pink', px + 8, py + 8, 40, .5 + beat * .4]);
                    break;
                }
                case T.PLAYER: drawHero(i, px, py, beat); glows.push(['cyan', px + 8, py + 8, 90, .55]); break;
                case T.BOOM: {
                    const k = (world.f[i] - alpha) / 4, r = Math.max(1, Math.round(k * 9));
                    g.fillStyle = k > .7 ? '#ffffff' : world.d[i] ? hsl(clock * 400 + x * 40, 100, 70) : k > .4 ? '#ffd23f' : '#ff6b2e';
                    g.fillRect(px + 8 - r, py + 8 - r, r * 2, r * 2);
                    glows.push([world.d[i] ? 'pink' : 'gold', px + 8, py + 8, 48, Math.max(0, k)]);
                    break;
                }
            }
        }

        if (world.freeze) {
            g.fillStyle = `rgba(150,225,255,${world.freeze < 20 && slow & 1 ? .25 : .55})`;
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
                const tile = t[y * w + x];
                if (tile === T.BUZZ || tile === T.FLUTTER || tile === T.JAM) g.fillRect(x * TILE, y * TILE, 16, 16);
            }
        }

        g.globalCompositeOperation = 'lighter';
        for (const [name, x, y, size, a] of glows) add(S.glow[name], x, y, size, Math.min(1, a));
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';

        for (const p of particles) {
            g.fillStyle = p.color;
            g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        }
        for (const p of popups) drawText(g, p.text, p.x, p.y - (1 - p.life) * 14, p.life > .5 ? '#ffffff' : '#ffd23f', { align: 'center' });
    }

    function drawHero(i, px, py, beat) {
        const moving = world.ox[i] || world.oy[i] || world.push;
        const legs = moving ? 1 + (world.tick & 1) : 0;
        const blink = !moving && clock % 3 < .12 ? 1 : 0;
        const bob = !moving && beat > .6 ? 1 : 0; // nods along to the beat
        const img = S.hero[legs * 2 + blink];
        const orbit = (count, radius, speed, color) => {
            for (let k = 0; k < count; k++) {
                const a = clock * speed + k * Math.PI * 2 / count;
                g.fillStyle = typeof color === 'function' ? color(k) : color;
                g.fillRect(Math.round(px + 7 + Math.cos(a) * radius), Math.round(py + 7 + Math.sin(a) * radius), 2, 2);
            }
        };
        if (world.shield) orbit(14, 11, 2, k => k % 3 ? '#23e5db' : '#ffffff');
        if (world.turbo) orbit(8, 9, 9, k => hsl(k * 45 + clock * 300, 100, 65));
        if (world.magnet) orbit(10, 14 + Math.sin(clock * 8) * 6, -3, '#ff5c7a');
        if (world.face < 0) {
            g.save();
            g.translate(px + 14, py + 1 + bob);
            g.scale(-1, 1);
            g.drawImage(img, 0, 0, 12, 15 - bob);
            g.restore();
        } else g.drawImage(img, px + 2, py + 1 + bob, 12, 15 - bob);
    }

    function drawJam(x, y, px, py, beat) {
        const { t, w } = world, i = y * w + x;
        const is = n => t[n] === T.JAM;
        const swell = Math.round(beat * 1.5 + Math.sin(clock * 4 + x + y));
        const l = is(i - 1) ? 0 : 1 - swell, r = is(i + 1) ? 0 : 1 - swell;
        const u = is(i - w) ? 0 : 1 - swell, d = is(i + w) ? 0 : 1 - swell;
        g.fillStyle = '#a80f3c';
        g.fillRect(px + l, py + u, 16 - l - r, 16 - u - d);
        g.fillStyle = '#f0285f';
        g.fillRect(px + l + (l ? 1 : 0), py + u + (u ? 1 : 0), 16 - l - r - (l ? 1 : 0), 14 - u - d);
        g.fillStyle = '#ff86a6';
        if (!is(i - w)) g.fillRect(px + 3, py + u + 2, 7, 1);
        const seed = hash(x * 3, y * 7);
        if (seed < .3) { // some of it is watching you
            const shut = (clock + seed * 20) % 4 < .15;
            const look = world.p >= 0 ? Math.sign((world.p % w) - x) : 0;
            g.fillStyle = shut ? '#a80f3c' : '#ffffff';
            g.fillRect(px + 3, py + 6, 4, shut ? 1 : 4);
            g.fillRect(px + 9, py + 6, 4, shut ? 1 : 4);
            g.fillStyle = '#2a0f2e';
            if (!shut) { g.fillRect(px + 4 + look, py + 7, 2, 2); g.fillRect(px + 10 + look, py + 7, 2, 2); }
        } else {
            g.fillStyle = '#ffd9a0';
            g.fillRect(px + 4 + ((seed * 8) | 0), py + 5, 1, 2);
            g.fillRect(px + 3 + ((seed * 53) % 9 | 0), py + 10, 1, 2);
        }
    }

    // The shaft door shows how many gems are left. Collect them all and it slides open.
    function drawExit(px, py, beat) {
        const left = world.total - world.got, gap = Math.round(door * 6);
        g.fillStyle = world.open ? '#ffd23f' : '#8d82b5';
        g.fillRect(px, py, 16, 16);
        g.fillStyle = '#120a26';
        g.fillRect(px + 2, py + 2, 12, 14);
        if (gap) {
            for (let k = 0; k < 7; k++) { // light streaming up the shaft
                g.fillStyle = hsl(clock * 200 + k * 40, 100, 45 + beat * 20);
                g.fillRect(px + 8 - gap, py + 2 + ((k * 2 + clock * 20) % 14 | 0), gap * 2, 1);
            }
        }
        for (const side of [0, 1]) {
            const x = side ? px + 8 + gap : px + 2;
            g.fillStyle = '#5d5287';
            g.fillRect(x, py + 2, 6 - gap, 14);
            g.fillStyle = '#7b6fae';
            if (gap < 6) g.fillRect(side ? x : x + 5 - gap, py + 2, 1, 14);
        }
        if (!world.open) {
            g.fillStyle = beat > .5 ? '#ff5c7a' : '#a32a48';
            g.fillRect(px + 6, py, 4, 1);
            if (world.p >= 0) drawText(g, left, px + 8, py + 6, '#ffffff', { align: 'center' });
        }
    }

    // Between levels you drop down the shaft
    function drawShaft(beat) {
        const mid = W / 2, half = Math.min(W * .32, 90);
        g.fillStyle = hsl(cfg.hues[0] + stateTime * 40, 60, 12);
        g.fillRect(0, 0, W, H);
        for (let k = 0; k < 26; k++) {
            const y = ((k * 26 - stateTime * 340) % (26 * 26) + 26 * 26) % (26 * 26) - 26;
            const hue = k * 28 + stateTime * 90;
            g.fillStyle = hsl(hue, 85, 30 + beat * 8);
            g.fillRect(0, y, mid - half, 22);
            g.fillRect(mid + half, y, W, 22);
            g.fillStyle = hsl(hue, 95, 65);
            g.fillRect(mid - half - 4, y, 4, 22);
            g.fillRect(mid + half, y, 4, 22);
        }
        for (let k = 0; k < 34; k++) {
            const y = H - ((stateTime * (260 + hash(k, 2) * 300) + hash(k, 5) * 900) % (H + 40));
            g.fillStyle = hsl(k * 40, 90, 75);
            g.fillRect(Math.round(mid - half + hash(k, 1) * half * 2), Math.round(y), 1, 10);
        }
        const x = Math.round(mid - 18 + Math.sin(stateTime * 3) * 14);
        const y = Math.round(Math.min(H * .74, stateTime * 260) + Math.sin(stateTime * 5) * 4);
        g.globalCompositeOperation = 'lighter';
        add(S.glow.cyan, x + 18, y + 22, 150, .7);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        g.drawImage(S.hero[2 + (((stateTime * 8) | 0) & 1) * 2], x, y, 36, 45);
    }

    function drawHud(beat) {
        g.fillStyle = '#0b0716';
        g.fillRect(0, 0, W, HUD);
        g.fillStyle = hsl(cfg.hues[0], 70, 45);
        g.fillRect(0, HUD - 1, W, 1);

        const done = world.open;
        const wide = W > 270;
        drawText(g, `*${world.got}/${world.total}`, 4, 4, done ? '#7dff8a' : '#ff8ed0');
        const seconds = Math.max(0, Math.ceil(world.time * sound.stepTime));
        drawText(g, String(seconds), wide ? W * .36 : W * .37, 4, seconds < 15 && beat > .4 ? '#ff4d4d' : '#ffffff', { align: 'center' });
        drawText(g, `#${lives}`, wide ? W * .5 : W * .52, 4, '#ff5c7a', { align: 'center' });
        drawText(g, String(score).padStart(6, '0'), W - 18, 4, '#ffd23f', { align: 'right' });
        drawText(g, save.muted ? 'X' : '*', W - 4, 4, save.muted ? '#6b6085' : '#23e5db', { align: 'right' });

        drawText(g, 'DASH', 4, 13, '#8f83ad');
        for (let k = 0; k < MAX_CHARGES; k++) {
            g.fillStyle = '#2b2145';
            g.fillRect(31 + k * 14, 13, 12, 5);
            const fill = k < world.charges ? 1 : k === world.charges ? world.meter / METER_FULL : 0;
            g.fillStyle = fill === 1 ? '#23e5db' : '#1f7d8c';
            g.fillRect(31 + k * 14, 13, Math.floor(12 * fill), 5);
        }
        // One lamp for each instrument in the song so far
        for (let k = 0; k < TOP_LAYER; k++) {
            const on = k < layers;
            const height = on ? 2 + Math.round((k % 2 ? beat : 1 - beat) * 3) : 2;
            g.fillStyle = on ? hsl(330 + k * 50, 95, 65) : '#2b2145';
            g.fillRect(W - 46 + k * 6, 18 - height, 5, height);
        }
        if (wide) drawText(g, cfg.name, W / 2 + 10, 13, '#8f83ad', { align: 'center' });
        else drawText(g, `L${level + 1}`, W / 2 + 8, 13, '#8f83ad', { align: 'center' });
    }

    // Active power-ups, with a bar for the time left
    function drawPowers() {
        let y = HUD + 5;
        const active = [world.shield ? 1 : 0, world.magnet / POWER_TICKS, world.turbo / POWER_TICKS, world.freeze / POWER_TICKS];
        active.forEach((left, kind) => {
            if (!left) return;
            g.fillStyle = 'rgba(11,7,22,.75)';
            g.fillRect(3, y - 2, kind ? 40 : 14, 12);
            g.drawImage(S.icons[kind], 6, y);
            if (kind) {
                g.fillStyle = hsl(POWER_HUES[kind], 95, 65);
                g.fillRect(17, y + 2, Math.ceil(left * 23), 4);
            }
            y += 14;
        });
    }

    // Points to the open door, or to the last few gems, when they are off screen
    function drawArrows() {
        if (state !== 'play') return;
        const targets = [];
        if (world.open) targets.push(world.t.indexOf(T.EXIT));
        else if (world.total - world.got <= 4) world.t.forEach((tile, i) => { if (tile === T.GEM) targets.push(i); });
        for (const i of targets) {
            const x = (i % world.w) * TILE + 8 - camX, y = ((i / world.w) | 0) * TILE + 8 - camY + HUD;
            if (i < 0 || (x > 0 && x < W && y > HUD && y < H)) continue;
            const ax = Math.max(12, Math.min(W - 12, x)), ay = Math.max(HUD + 12, Math.min(H - 12, y));
            const angle = Math.atan2(y - ay, x - ax);
            g.fillStyle = world.open ? hsl(clock * 200, 100, 65) : '#ff8ed0';
            for (let k = 0; k < 6; k++) {
                const size = 6 - k;
                g.fillRect(Math.round(ax + Math.cos(angle) * (k * 2 - 4) - size / 2), Math.round(ay + Math.sin(angle) * (k * 2 - 4) - size / 2), size, size);
            }
        }
    }

    function drawTouch() {
        if (!touchUsed || paused || (state !== 'play' && state !== 'intro')) return;
        const b = dashButton();
        g.globalAlpha = world.charges ? .75 : .3;
        g.fillStyle = '#1b1033';
        g.fillRect(b.x - 20, b.y - 16, 40, 32);
        g.fillStyle = '#23e5db';
        g.fillRect(b.x - 20, b.y - 16, 40, 2);
        g.fillRect(b.x - 20, b.y + 14, 40, 2);
        drawText(g, 'DASH', b.x, b.y - 2, '#ffffff', { align: 'center' });
        if (stick) {
            g.globalAlpha = .4;
            g.fillStyle = '#ffffff';
            g.fillRect(stick.x - 12, stick.y - 2, 24, 4);
            g.fillRect(stick.x - 2, stick.y - 12, 4, 24);
        }
        g.globalAlpha = 1;
    }

    function wrap(str, width) {
        const lines = [''];
        for (const word of str.split(' ')) {
            const line = lines[lines.length - 1];
            if (line && textWidth(`${line} ${word}`) > width) lines.push(word);
            else lines[lines.length - 1] = line ? `${line} ${word}` : word;
        }
        return lines;
    }

    // Big letters that bounce to the music
    function bigText(str, y, scale, beat) {
        const total = textWidth(str, scale);
        [...str].forEach((c, i) => {
            const lift = calm ? 0 : Math.sin(clock * 4 - i * .6) * scale * .5 + beat * scale * .4 * ((i + (beatStep >> 2)) & 1);
            const x = W / 2 - total / 2 + i * 6 * scale;
            drawText(g, c, x, y - lift + scale, '#0b0716', { scale, shadow: '#0b0716' });
            drawText(g, c, x, y - lift, hsl(clock * 60 + i * 38, 95, 66), { scale, shadow: null });
        });
    }

    function panel(lines, y, pad = 10) {
        const width = Math.max(...lines.map(l => textWidth(l[0]))) + pad * 2, height = lines.length * 11 + pad * 2 - 6;
        g.fillStyle = 'rgba(11,7,22,.86)';
        g.fillRect(Math.round(W / 2 - width / 2), y, width, height);
        lines.forEach(([str, color], i) => drawText(g, str, W / 2, y + pad + i * 11, color, { align: 'center' }));
        return y + height;
    }

    function drawScreens(beat) {
        const mid = Math.round(H / 2);
        const blink = clock % 1 < .65;
        const go = touchUsed ? 'TAP' : 'PRESS ENTER';
        if (state === 'title') {
            g.fillStyle = 'rgba(11,7,22,.45)';
            g.fillRect(0, 0, W, H);
            const scale = Math.max(3, Math.floor((W - 24) / textWidth('DASH JAM')));
            bigText('DASH JAM', Math.round(H * .2), Math.min(scale, 7), beat);
            drawText(g, 'DIG. DASH. PLAY THE CAVE.', W / 2, H * .2 + Math.min(scale, 7) * 5 + 16, '#ffffff', { align: 'center' });
            const y = menuY(), name = getLevel(menuLevel).name;
            g.fillStyle = 'rgba(11,7,22,.85)';
            g.fillRect(W / 2 - 88, y - 9, 176, 23);
            drawText(g, `${menuLevel + 1}. ${name}`, W / 2, y, '#ffd23f', { align: 'center' });
            if (menuLevel > 0) drawText(g, '<', W / 2 - 82, y, '#23e5db');
            if (menuLevel < save.unlocked) drawText(g, '>', W / 2 + 82, y, '#23e5db', { align: 'right' });
            if (save.records.includes(menuLevel)) g.drawImage(S.record[(clock * 9 | 0) & 7], W / 2 + 60, y - 6);
            if (blink) drawText(g, touchUsed ? 'TAP TO PLAY' : 'PRESS ENTER TO PLAY', W / 2, y + 24, '#ffffff', { align: 'center' });
            drawText(g, `BEST ${save.best}  RECORDS ${save.records.length}`, W / 2, y + 38, '#ff8ed0', { align: 'center' });
            const help = touchUsed ? ['DRAG TO MOVE', 'TAP THE BUTTON TO DASH'] : ['ARROWS OR WASD: MOVE', 'SPACE: DASH  P: PAUSE  M: SOUND'];
            help.forEach((line, i) => drawText(g, line, W / 2, H - 24 + i * 10, '#b8add6', { align: 'center' }));
        } else if (paused) {
            g.fillStyle = 'rgba(11,7,22,.6)';
            g.fillRect(0, HUD, W, H - HUD);
            bigText('PAUSED', mid - 40, 4, 0);
            drawText(g, touchUsed ? 'TAP TO CONTINUE' : 'ENTER: CONTINUE', W / 2, mid + 8, '#ffffff', { align: 'center' });
            drawText(g, touchUsed ? 'TAP HERE TO QUIT' : 'Q: QUIT TO TITLE', W / 2, mid + 36, '#b8add6', { align: 'center' });
            if (!touchUsed) drawText(g, 'R: RESTART LEVEL (COSTS A LIFE)'.replace(/[()]/g, ''), W / 2, mid + 22, '#b8add6', { align: 'center' });
        } else if (state === 'intro') {
            const tip = wrap(cfg.tip, Math.min(W - 40, 230)).map(l => [l, '#ffffff']);
            panel([[`${level + 1}. ${cfg.name}`, '#ffd23f'], ['', ''], ...tip, ['', ''],
                [`COLLECT ALL ${world.total} GEMS`, '#ff8ed0'], [blink ? (touchUsed ? 'DRAG TO START' : 'MOVE TO START') : ' ', '#23e5db']], Math.round(H * .36));
        } else if (state === 'win') {
            bigText('LEVEL CLEAR!', Math.round(H * .24), Math.min(4, Math.floor((W - 16) / textWidth('LEVEL CLEAR!'))), beat);
            panel([[`TIME BONUS ${world.bonus}`, '#ffffff'], [`SCORE ${score}`, '#ffd23f'],
                [level === LEVELS.length - 1 ? 'YOU BEAT THEM ALL! REMIXES AWAIT' : ' ', '#23e5db'],
                [world.record ? 'GOLDEN RECORD FOUND!' : 'YOU MISSED THE GOLDEN RECORD', world.record ? '#ffcf33' : '#8f83ad']], Math.round(H * .24) + 34);
        } else if (state === 'dead' && stateTime > .8) {
            panel([[lives > 0 ? `OUCH! ${lives} ${lives === 1 ? 'LIFE' : 'LIVES'} LEFT` : 'THE MUSIC STOPPED', '#ff8ed0'], [blink ? go : ' ', '#ffffff']], mid - 14);
        } else if (state === 'over') {
            g.fillStyle = 'rgba(11,7,22,.6)';
            g.fillRect(0, HUD, W, H - HUD);
            bigText('GAME OVER', mid - 40, Math.min(4, Math.floor((W - 16) / textWidth('GAME OVER'))), 0);
            panel([[`SCORE ${score}`, '#ffd23f'], [`BEST ${save.best}`, '#ff8ed0'], [blink ? go : ' ', '#ffffff']], mid + 2);
        }

        if (toast && !paused && (state === 'play' || state === 'dead')) {
            const scale = textWidth(toast.text, 2) < W - 10 ? 2 : 1;
            drawText(g, toast.text, W / 2, HUD + 14 - Math.max(0, toast.life - 1.4) * 20, hsl(clock * 200, 95, 72), { scale, align: 'center' });
            if (toast.sub) drawText(g, toast.sub, W / 2, HUD + 30, '#ffffff', { align: 'center' });
        }
    }

    function draw() {
        const alpha = state === 'intro' || state === 'win' ? 1 : Math.min(1, acc / (sound.stepTime * 1000));
        const beat = Math.max(0, 1 - ((((beatStep + 3) % 4) + acc / (sound.stepTime * 1000)) / 4)) ** 1.5;
        g.imageSmoothingEnabled = false;
        drawBackdrop(beat);
        const sx = shake > .3 ? (Math.random() - .5) * shake : 0, sy = shake > .3 ? (Math.random() - .5) * shake : 0;
        const top = state === 'title' ? 0 : HUD;
        g.save();
        g.translate(-Math.round(camX + sx), -Math.round(camY + sy) + top);
        if (state !== 'win') drawWorld(alpha, beat);
        g.restore();
        if (state === 'win') drawShaft(beat);
        if (flash > 0) { g.fillStyle = `rgba(255,255,255,${flash})`; g.fillRect(0, top, W, H - top); }
        drawArrows();
        if (dissolve > 0) {
            g.fillStyle = '#0b0716';
            for (let y = 0; y < H; y += 16) for (let x = 0; x < W; x += 16) if (hash(x, y) < dissolve) g.fillRect(x, y, 16, 16);
        }
        if (state !== 'title') { drawHud(beat); if (state !== 'win') drawPowers(); }
        drawScreens(beat);
        drawTouch();
    }

    // --- Main loop ---
    let last = 0;
    function update(dt) {
        pollGamepad();
        clock += dt;
        const stepMs = sound.stepTime * 1000;
        if (!paused) {
            stateTime += dt;
            acc += dt * 1000;
            while (acc >= stepMs) {
                acc -= stepMs;
                tick(acc / 1000);
            }
            if (toast && (toast.life -= dt) <= 0) toast = null;
            for (const p of particles) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
            particles = particles.filter(p => p.life > 0);
            for (const p of popups) p.life -= dt * 1.3;
            popups = popups.filter(p => p.life > 0);
            for (const p of trails) p.life -= dt * 4;
            trails = trails.filter(p => p.life > 0);
            for (const o of rings) o.r += dt * 330;
            rings = rings.filter(o => o.r < 420);
            door += ((world.open ? 1 : 0) - door) * Math.min(1, dt * 5);
            if (state === 'dead' && stateTime > 6) afterDeath();
            if (state === 'win' && stateTime > 4.5) startLevel(level + 1);
        }
        shake *= Math.exp(-dt * 9);
        flash = Math.max(0, flash - dt * 1.5);
        dissolve = Math.max(0, dissolve - dt * 2.2);
        const [x, y] = focus(), ease = 1 - Math.exp(-dt * 9);
        camX += (x - camX) * ease;
        camY += (y - camY) * ease;
    }
    function frame(time) {
        const dt = Math.min(.1, (time - last) / 1000);
        last = time;
        update(dt);
        draw();
        requestAnimationFrame(frame);
    }

    // Lets an automated test look inside; the game itself doesn't use it
    root.DashJam.debug = {
        get state() { return state; }, get world() { return world; }, get score() { return score; }, get lives() { return lives; },
        get paused() { return paused; }, get level() { return level; }, get layers() { return layers; }, update, draw, startLevel
    };

    resize();
    goTitle();
    requestAnimationFrame(t => { last = t; frame(t); });
})(window);
