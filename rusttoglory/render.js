(function (root) {
    'use strict';

    const RTG = root.RTG = root.RTG || {};

    // The world is painted once into chunk canvases. Everything that moves is drawn on top of those each frame.
    const CHUNK_TILES = 4;
    // Bridges and tunnel roofs are pictures of one tile with a margin for walls and shadows.
    const EDGE = 32;
    const OVERHANG = 20;
    // Where a ramp or tunnel begins, its rails stand wider and close in like a funnel (same numbers as in physics.js).
    const FLARE_LONG = 40;
    const FLARE_WIDE = 18;
    const TAU = Math.PI * 2;
    const MAX_PARTICLES = 900;
    const TILE_BUDGET_MS = 3;

    // Particle kinds
    const PUFF = 0;
    const SPARK = 1;
    const DROP = 2;
    const FLAME = 3;
    const CLOD = 4;
    const RING = 5;

    // Explosion strip: one row of frames
    const BLAST_CELL = 56;
    const BLAST_FRAMES = 9;
    const BLAST_TIME = 0.55;

    // Smoke is painted at twice the layout resolution, so it stays soft on a fine screen.
    const PUFF_FINE = 2;
    const PUFF_CELL = 26;
    const PUFF_HALF = PUFF_CELL / 2;
    const PUFF_FRAMES = 6;
    const PUFF_SIZES = 4;
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

    const DUST = {
        asphalt: '#99a', gravel: '#ba9', dirt: '#a75', mud: '#653', sand: '#eb7',
        snow: '#eff', ice: '#cef', rock: '#a98', grass: '#896', water: '#8cf'
    };
    // How tyre marks look in each surface: colour, and whether a rolling tyre leaves a faint rut as well.
    const MARKS = {
        asphalt: { color: 'rgba(8,8,20,0.42)', rut: false },
        gravel: { color: 'rgba(40,24,12,0.34)', rut: true },
        dirt: { color: 'rgba(36,18,8,0.34)', rut: true },
        mud: { color: 'rgba(20,10,4,0.36)', rut: true },
        sand: { color: 'rgba(100,50,12,0.32)', rut: true },
        snow: { color: 'rgba(60,86,150,0.32)', rut: true },
        ice: { color: 'rgba(255,255,255,0.30)', rut: false },
        rock: { color: 'rgba(24,16,16,0.32)', rut: false },
        grass: { color: 'rgba(60,40,10,0.26)', rut: true }
    };
    const OIL_DROP = { color: 'rgba(8,6,14,0.6)', rut: false };
    const LOOSE = { gravel: 1, dirt: 1, mud: 0.7, sand: 1.3, snow: 1.3, ice: 0.35, rock: 0.5, grass: 0.6 };
    // The colour that the land and the road keep without any lamp: dusk, storm or low sun.
    // The road is always clearly lighter than the land, so the way ahead can be read on a dim screen too.
    const MOODS = {
        forest: { land: '#64729a', road: '#a79fae' }, farm: { land: '#7a6480', road: '#b89c92' }, field: { land: '#6c5c88', road: '#b094a4' },
        club: { land: '#4e5a88', road: '#acaccc' }, circuit: { land: '#b4a88c', road: '#dcd4c4' }, quarry: { land: '#64586c', road: '#ac948c' }, stadium: { land: '#4a5284', road: '#9894b8' },
        mountain: { land: '#4c5874', road: '#b8c0d4' }, winter: { land: '#4c5c98', road: '#8c98c8' }, alpine: { land: '#404e92', road: '#8e9ad0' },
        desert: { land: '#5e3e4e', road: '#eab49c' }
    };
    const NIGHT_MOOD = { land: '#323a70', road: '#7880bc' };
    // Races by daylight (track.time in tracks.js): the pictures keep nearly all of their colours.
    const DAY_MOODS = {
        day: { land: '#fffae8', road: '#fff6e6' }, highsun: { land: '#fffcee', road: '#fffaee' }, longday: { land: '#fff0d0', road: '#fff0d8' }, overcast: { land: '#e4e8ec', road: '#e2e6ea' },
        rainday: { land: '#bcc4cc', road: '#c4ccd4' }, gold: { land: '#f4c088', road: '#ffd8a4' }, snowday: { land: '#e0e6f0', road: '#e6eaf0' }, dustday: { land: '#e8cca0', road: '#f4d8ac' }
    };
    function moodOf(track) {
        return DAY_MOODS[track.time] || (track.darkNight ? NIGHT_MOOD : MOODS[track.theme] || MOODS.club);
    }
    const MOOD_CELL = 8; // px of the world per pixel of the ambient light map

    // How far a prop bends when something fast passes or explodes nearby. Not listed = it stands firm.
    const SWAY = { tree: 1, pine: 0.8, snowpine: 0.8, palm: 1.3, flag: 1.4, lamp: 0.7, sign: 0.4, tent: 0.35, cactus: 0.25, billboard: 0.2 };
    const LEAVES = { tree: ['#463', '#694'], pine: ['#253', '#375'], snowpine: ['#eff', '#cdf'], palm: ['#583', '#7a4'], tent: ['#ccb'] };
    const MAX_WRECKAGE = 170;
    const LOW_PROPS = { tyres: 1, cone: 1, bale: 1, barrel: 1, fence: 1, crowd: 1, bush: 1 };
    const ORDINALS = ['', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH'];

    const C = {
        white: '#fff', grey: '#aab', yellow: '#fd2', orange: '#f82', red: '#f33', green: '#4e4', cyan: '#5df', dark: '#113'
    };

    // ---- corner cuts: physics.js counts them and adds the seconds, both views show them
    const CUT_TIME = 1.8;
    const CUT_COST = 2;     // the least that a cut after the warning costs

    function secondsText(n) {
        return '+' + Number(n.toFixed(1));
    }

    function penaltyText(n) {
        return n > 0 ? secondsText(n) : '';
    }

    // away: 1..0 while the plate slides in from the edge
    function cutWords(cut) {
        const bad = cut.penalty > 0;
        return {
            bad: bad, away: Math.pow(Math.max(0, 1 - cut.age * 5), 2),
            text: bad ? 'CORNER CUT ' + secondsText(cut.penalty) + ' S' : 'CORNER CUT!', sub: bad ? '' : 'NEXT ONE: ' + secondsText(CUT_COST) + ' S OR MORE'
        };
    }

    function makeCanvas(w, h) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        return canvas;
    }

    function context(canvas) {
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        return ctx;
    }

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function mod(v, n) {
        return ((v % n) + n) % n;
    }

    // Effects are cosmetic, so a private cheap generator keeps them away from the simulation's seeded random.
    let randomState = 0x2f6e2b1;
    function rnd() {
        randomState ^= randomState << 13;
        randomState ^= randomState >>> 17;
        randomState ^= randomState << 5;
        return (randomState >>> 0) / 4294967296;
    }

    function parseColor(color) {
        const hex = color.replace('#', '');
        const step = hex.length < 6 ? 1 : 2;
        const out = [];
        for (let i = 0; i < 3; i++) {
            const part = hex.substr(i * step, step);
            out.push(parseInt(step === 1 ? part + part : part, 16) || 0);
        }
        return out;
    }

    // Moves a colour towards white (amount > 0) or black (amount < 0), snapped to the Amiga's 12-bit steps.
    function shade(color, amount) {
        const target = amount > 0 ? 255 : 0;
        const k = Math.abs(amount);
        return '#' + parseColor(color).map(function (v) {
            return Math.round((v + (target - v) * k) / 17).toString(16);
        }).join('');
    }

    function formatTime(seconds, decimals) {
        const unit = decimals === 1 ? 10 : 100;
        // A running clock counts whole tenths; a result is rounded to the nearest hundredth, as in the results table.
        const total = Math.floor(Math.max(0, seconds) * unit + (unit === 100 ? 0.5 : 1e-6));
        const m = Math.floor(total / (60 * unit));
        const s = Math.floor(total / unit) % 60;
        const f = total % unit;
        return m + ':' + (s < 10 ? '0' : '') + s + '.' + (unit === 100 && f < 10 ? '0' : '') + f;
    }

    function carFrame(a) {
        return Math.round(a / TAU * 32) & 31;
    }

    // options.fanLevel 0..5: how well known the human team is. It can also be passed to begin(), as it grows between races.
    RTG.createRenderer = function (options) {
        const motionQuery = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
        const sprites = { puffs: new Map(), pools: new Map(), streaks: new Map(), frames: new Map(), junk: new Map(), text: new Map(), cones: [], lampPool: null, smallPool: null, blast: null, scorch: [], signs: new Map(), plates: new Map(), banners: new Map() };

        let race = null;
        let track = null;
        let time = 0;
        let TILE = 96;
        let CHUNK = 384;
        let mapW = 0;
        let mapH = 0;
        let chunkCols = 0;
        let chunks = [];
        let tileDone = new Uint8Array(0);
        let tileDecals = [];
        let tileQueue = [];
        let tileQueuePos = 0;
        let markCount = new Uint8Array(0);
        let markCols = 0;
        let props = [];
        let propUp = 0;
        let propDown = 0;
        let crowd = [];
        let lamps = [];
        let cars = [];
        let hudOnly = false;
        let carOrder = [];
        let cameras = [];
        let minimaps = new Map();
        let floaters = [];
        let blasts = [];
        let bends = new Map();
        let decks = [];
        let roofs = [];
        let coverAt = new Uint8Array(0);
        let deckAt = new Map();
        let tunnelLamps = [];
        let endWalls = [];
        let emitHigh = 0;
        // Canvas pixels per layout pixel, read from the context every frame, and how much of the extra beauty is on:
        // 2 everything, 1 without reflections and blast shadows, 0 only the light that helps the players.
        let zoom = 1;
        let quality = 2;
        let qualityLocked = false;
        let slowFor = 0;
        let lastFrameAt = 0;
        let lights = [];
        let flares = [];
        let swaying = [];
        let wreckage = [];
        let wreckageCount = 0;
        let sun = null;
        let ambient = null;
        let boards = [];
        let vents = [];
        let fires = [];
        let clearSpots = [];
        let lastObjects = [];
        let fanLevel = (options && options.fanLevel) || 0;
        let teams = [];
        const bigMaps = [false, false];

        // Particles: struct of arrays in a ring, so nothing is allocated while racing.
        const pKind = new Uint8Array(MAX_PARTICLES);
        const pSize = new Uint8Array(MAX_PARTICLES);
        const pLife = new Float32Array(MAX_PARTICLES);
        const pMax = new Float32Array(MAX_PARTICLES);
        const pX = new Float32Array(MAX_PARTICLES);
        const pY = new Float32Array(MAX_PARTICLES);
        const pZ = new Float32Array(MAX_PARTICLES);
        const pVX = new Float32Array(MAX_PARTICLES);
        const pVY = new Float32Array(MAX_PARTICLES);
        const pVZ = new Float32Array(MAX_PARTICLES);
        const pColor = new Array(MAX_PARTICLES).fill('#fff');
        const pSprite = new Array(MAX_PARTICLES).fill(null);
        const pHigh = new Uint8Array(MAX_PARTICLES);
        let pNext = 0;

        const weatherSeeds = new Float32Array(3 * 160);
        for (let i = 0; i < weatherSeeds.length; i++) {
            weatherSeeds[i] = rnd();
        }

        // Nearest canvas pixel. On a fine screen things glide in thirds of a layout pixel instead of whole ones.
        function snap(v) {
            return Math.round(v * zoom) / zoom;
        }

        // Draws a picture around its middle, at the size its own resolution says.
        function putCentred(ctx, image, x, y) {
            const hd = image.hd || 1;
            const w = image.width / hd;
            const h = image.height / hd;
            const finer = hd > zoom;
            if (finer) {
                ctx.imageSmoothingEnabled = true;
            }
            ctx.drawImage(image, snap(x - w / 2), snap(y - h / 2), w, h);
            if (finer) {
                ctx.imageSmoothingEnabled = false;
            }
        }

        function reducedMotion() {
            return !!(motionQuery && motionQuery.matches);
        }

        // ---------------------------------------------------------------- sprites made here

        // Dithered puff strip: growing, thinning balls. Dithering instead of alpha keeps the 32-colour look.
        function puffStrip(color) {
            let strip = sprites.puffs.get(color);
            if (strip) {
                return strip;
            }
            const cell = PUFF_CELL * PUFF_FINE;
            strip = makeCanvas(cell * PUFF_FRAMES, cell * PUFF_SIZES);
            const ctx = context(strip);
            const image = ctx.createImageData(strip.width, strip.height);
            const tones = [0.5, 0.2, 0, -0.2, -0.42].map(function (k) {
                return parseColor(shade(color, k));
            });
            for (let size = 0; size < PUFF_SIZES; size++) {
                for (let f = 0; f < PUFF_FRAMES; f++) {
                    const radius = (1.5 + size * 0.95 + f * (0.55 + size * 0.36)) * PUFF_FINE;
                    const cover = 15.5 - f * 2.5;
                    const mid = cell / 2;
                    for (let y = 0; y < cell; y++) {
                        for (let x = 0; x < cell; x++) {
                            const dx = x + 0.5 - mid;
                            const dy = y + 0.5 - mid;
                            const turn = Math.atan2(dy, dx);
                            // Billows: the outline bulges, and every bulge has a light and a dark side.
                            const bulge = Math.sin(turn * 5 + size * 2 + f * 0.4) * 0.09 + Math.sin(turn * 3 - f * 0.3) * 0.07;
                            const d = Math.sqrt(dx * dx + dy * dy) / (radius * (0.86 + bulge));
                            const grain = BAYER[(y & 3) * 4 + (x & 3)];
                            if (d > 1 || grain > cover * (1.25 - d * 0.6)) {
                                continue;
                            }
                            const light = (dx + dy) / radius * 1.5 - Math.cos(turn * 5 + size * 2 + f * 0.4) * d * 0.5 + (grain - 7.5) / 26;
                            const tone = tones[clamp(Math.floor(light * 1.4 + 2), 0, 4)];
                            const i = ((size * cell + y) * strip.width + f * cell + x) * 4;
                            image.data[i] = tone[0];
                            image.data[i + 1] = tone[1];
                            image.data[i + 2] = tone[2];
                            image.data[i + 3] = 255;
                        }
                    }
                }
            }
            ctx.putImageData(image, 0, 0);
            sprites.puffs.set(color, strip);
            return strip;
        }

        // Where the light comes from: shadow offset per pixel of height, and how dark shadows are.
        function setupSun() {
            const low = { desert: 1, forest: 1, winter: 1, farm: 1, quarry: 1 }[track.theme];
            const dull = track.weather === 'rain' || track.weather === 'snow';
            sun = { x: track.darkNight ? 0.7 : low ? 1.5 : 1.15, y: track.darkNight ? 0.45 : low ? 0.7 : 0.6, dark: track.darkNight ? 0.42 : dull ? 0.38 : 0.55 };
        }

        // What light is left without lamps, for the whole track in one small picture. Drawn enlarged and softened, it gives
        // the road a pale middle that sinks into dark verges, with drifting patches of deeper shade over the land.
        function setupAmbient() {
            const mood = moodOf(track);
            const land = parseColor(mood.land);
            const road = parseColor(mood.road);
            const w = Math.ceil(mapW / MOOD_CELL);
            const h = Math.ceil(mapH / MOOD_CELL);
            ambient = makeCanvas(w, h);
            const ctx = context(ambient);
            const image = ctx.createImageData(w, h);
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const far = RTG.roadDistance ? RTG.roadDistance(track, (x + 0.5) * MOOD_CELL, (y + 0.5) * MOOD_CELL) : 0;
                    const k = clamp(1 - (far - 2) / 44, 0, 1);
                    const cloud = Math.sin(x * 0.11 + Math.sin(y * 0.07) * 2) * Math.sin(y * 0.13 + Math.sin(x * 0.05) * 2);
                    const depthOf = 1 - (1 - k) * (0.16 + 0.16 * cloud + clamp(far / 900, 0, 0.12));
                    const i = (y * w + x) * 4;
                    for (let n = 0; n < 3; n++) {
                        image.data[i + n] = (land[n] + (road[n] - land[n]) * k) * depthOf;
                    }
                    image.data[i + 3] = 255;
                }
            }
            ctx.putImageData(image, 0, 0);
        }

        // Each car keeps its own shadows, because launchers and armour change the outline. The outline is dragged away
        // from the sun: darkest right under the car, then a long shadow over the road.
        function shadowSprite(look, frame) {
            let shadow = look.shadows[frame];
            if (!shadow) {
                const image = look.frames[frame];
                const hd = image.hd || 1;
                const tall = 9;
                const pad = Math.ceil(tall * 1.2) * hd;
                shadow = look.shadows[frame] = makeCanvas(image.width + pad * 2, image.height + pad * 2);
                shadow.hd = hd;
                const ctx = context(shadow);
                for (let k = 0; k <= tall * hd; k++) {
                    ctx.drawImage(image, pad + Math.round(sun.x * k), pad + Math.round(sun.y * k));
                }
                ctx.globalCompositeOperation = 'source-in';
                ctx.fillStyle = 'rgba(8,4,24,' + sun.dark + ')';
                ctx.fillRect(0, 0, shadow.width, shadow.height);
                // Contact: nearly black where the car meets the ground
                const contact = makeCanvas(image.width, image.height);
                const c = context(contact);
                c.drawImage(image, 0, 0);
                c.globalCompositeOperation = 'source-in';
                c.fillStyle = 'rgba(4,2,14,0.5)';
                c.fillRect(0, 0, contact.width, contact.height);
                ctx.globalCompositeOperation = 'source-over';
                ctx.drawImage(contact, pad + hd, pad + 2 * hd);
            }
            return shadow;
        }

        // Shadow of something standing: its picture laid down flat, away from the sun. Painted into the ground once.
        function castShadow(art, short) {
            const key = short ? 'castShort' : 'cast';
            if (!art[key] || art[key].sun !== sun) {
                const image = art.img;
                const kx = sun.x * 0.7 * (short ? 0.6 : 1);
                const ky = sun.y * 0.7 * (short ? 0.6 : 1);
                const up = art.oy;
                const canvas = makeCanvas(image.width + Math.ceil(up * kx) + 2, Math.ceil(up * ky) + 4);
                const ctx = context(canvas);
                // Rows below the foot of the thing hold its painted ground shadow; they stay out.
                for (let row = 0; row < up; row++) {
                    const high = up - row;
                    ctx.drawImage(image, 0, row, image.width, 1, Math.round(high * kx), Math.floor(high * ky), image.width, 1);
                }
                ctx.globalCompositeOperation = 'source-in';
                ctx.fillStyle = 'rgba(8,4,26,' + (sun.dark * 0.95).toFixed(2) + ')';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                art[key] = { canvas: canvas, sun: sun };
            }
            return art[key].canvas;
        }

        // Light sprites are half resolution: chunky 2 px dither, and a quarter of the fill cost.
        function paintLight(size, brightness) {
            const canvas = makeCanvas(size, size);
            const ctx = context(canvas);
            const image = ctx.createImageData(size, size);
            const levels = 5;
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const value = clamp(brightness(x - size / 2 + 0.5, y - size / 2 + 0.5), 0, 1) * levels;
                    const step = Math.floor(value + BAYER[(y & 3) * 4 + (x & 3)] / 16);
                    if (step > 0) {
                        const i = (y * size + x) * 4;
                        const k = Math.min(1, step / levels);
                        image.data[i] = 215 * k;
                        image.data[i + 1] = 190 * k;
                        image.data[i + 2] = 105 * k;
                        image.data[i + 3] = 255;
                    }
                }
            }
            ctx.putImageData(image, 0, 0);
            return canvas;
        }

        // A pool of coloured light, added on top of the picture: it falls on road, cars and people alike.
        function colorPool(color, size) {
            const key = color + size;
            let canvas = sprites.pools.get(key);
            if (!canvas) {
                canvas = makeCanvas(size, size);
                const ctx = context(canvas);
                const image = ctx.createImageData(size, size);
                const rgb = parseColor(color);
                for (let y = 0; y < size; y++) {
                    for (let x = 0; x < size; x++) {
                        const d = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2);
                        const value = Math.max(0, 1 - d);
                        const step = Math.floor(value * value * 9 + BAYER[(y & 3) * 4 + (x & 3)] / 16);
                        const i = (y * size + x) * 4;
                        image.data[i] = rgb[0];
                        image.data[i + 1] = rgb[1];
                        image.data[i + 2] = rgb[2];
                        image.data[i + 3] = Math.min(255, step * 27);
                    }
                }
                ctx.putImageData(image, 0, 0);
                sprites.pools.set(key, canvas);
            }
            return canvas;
        }

        // The same light mirrored in a wet road: a broken streak towards the viewer.
        function streak(color) {
            let canvas = sprites.streaks.get(color);
            if (!canvas) {
                canvas = makeCanvas(10, 52);
                const ctx = context(canvas);
                const rgb = parseColor(color).join(',');
                for (let y = 0; y < 52; y++) {
                    const gap = Math.sin(y * 1.1) + Math.sin(y * 0.47);
                    if (gap > 1.1) {
                        continue;
                    }
                    const half = Math.max(1, Math.round((1 - y / 60) * 4 + gap * 0.8));
                    ctx.fillStyle = 'rgba(' + rgb + ',' + ((1 - y / 52) * 0.5).toFixed(2) + ')';
                    ctx.fillRect(5 - half, y, half * 2, 1);
                    ctx.fillStyle = 'rgba(' + rgb + ',' + ((1 - y / 52) * 0.4).toFixed(2) + ')';
                    ctx.fillRect(4, y, 2, 1);
                }
                sprites.streaks.set(color, canvas);
            }
            return canvas;
        }

        function headlight(frame) {
            if (!sprites.cones[frame]) {
                const a = frame / 32 * TAU;
                const cos = Math.cos(a);
                const sin = Math.sin(a);
                const reach = 72;
                sprites.cones[frame] = paintLight(156, function (x, y) {
                    const near = Math.sqrt(x * x + y * y);
                    const glow = 0.75 - near / 20;
                    const along = x * cos + y * sin - 3;
                    if (along <= 0) {
                        return glow;
                    }
                    const across = Math.abs(y * cos - x * sin);
                    const width = 3 + along * 0.44;
                    const edge = 1 - (across / width) * (across / width);
                    return Math.max(glow, Math.max(0, edge) * (1.25 - along / reach * 1.2));
                });
            }
            return sprites.cones[frame];
        }

        function lampPool() {
            if (!sprites.lampPool) {
                sprites.lampPool = paintLight(96, function (x, y) {
                    return 1.05 - Math.sqrt(x * x + y * y) / 44;
                });
            }
            return sprites.lampPool;
        }

        // A smaller light: around drops on the road and rockets in flight, so they are easy to see at night.
        function smallPool() {
            if (!sprites.smallPool) {
                sprites.smallPool = paintLight(44, function (x, y) {
                    return 1.25 - Math.sqrt(x * x + y * y) / 20;
                });
            }
            return sprites.smallPool;
        }

        // Fireball: white-hot core, orange lumps, then a hollow ring of soot. All in one strip.
        function blastStrip() {
            if (sprites.blast) {
                return sprites.blast;
            }
            const strip = sprites.blast = makeCanvas(BLAST_CELL * BLAST_FRAMES, BLAST_CELL);
            const ctx = context(strip);
            const tones = ['#ffe', '#fe8', '#fc3', '#f82', '#d41', '#822', '#433', '#322'];
            for (let f = 0; f < BLAST_FRAMES; f++) {
                const t = f / (BLAST_FRAMES - 1);
                const radius = 9 + 16 * Math.sqrt(t);
                for (let y = 0; y < BLAST_CELL; y++) {
                    for (let x = 0; x < BLAST_CELL; x++) {
                        const dx = x + 0.5 - BLAST_CELL / 2;
                        const dy = y + 0.5 - BLAST_CELL / 2;
                        const turn = Math.atan2(dy, dx);
                        const edge = radius * (0.86 + 0.1 * Math.sin(turn * 5 + f * 0.3) + 0.06 * Math.sin(turn * 9 - f * 0.5));
                        const d = Math.sqrt(dx * dx + dy * dy) / edge;
                        const grain = BAYER[(y & 3) * 4 + (x & 3)] / 16;
                        // From the middle of the burst it opens up from the inside and thins out.
                        if (d > 1 || d < (t - 0.45) * 1.5 || grain < (t - 0.5) * 1.7) {
                            continue;
                        }
                        const heat = d * 2.6 + t * 5.4 + (grain - 0.5) * 1.3 + Math.sin(dx * 0.5) * Math.cos(dy * 0.5) * 0.7;
                        ctx.fillStyle = tones[clamp(Math.floor(heat), 0, tones.length - 1)];
                        ctx.fillRect(f * BLAST_CELL + x, y, 1, 1);
                    }
                }
            }
            return strip;
        }

        function scorchSprite(variant) {
            if (!sprites.scorch[variant]) {
                const size = 44;
                const canvas = makeCanvas(size, size);
                const ctx = context(canvas);
                for (let y = 0; y < size; y += 2) {
                    for (let x = 0; x < size; x += 2) {
                        const dx = x + 1 - size / 2;
                        const dy = y + 1 - size / 2;
                        const turn = Math.atan2(dy, dx);
                        const rays = 0.72 + 0.2 * Math.sin(turn * 7 + variant * 2) + 0.12 * Math.sin(turn * 11 + variant);
                        const d = Math.sqrt(dx * dx + dy * dy) / (size / 2 * rays);
                        if (d < 1 && BAYER[(y >> 1 & 3) * 4 + (x >> 1 & 3)] / 16 < 1.25 - d) {
                            ctx.fillStyle = d < 0.45 ? 'rgba(12,8,12,0.62)' : 'rgba(24,14,12,0.42)';
                            ctx.fillRect(x, y, 2, 2);
                        }
                    }
                }
                sprites.scorch[variant] = canvas;
            }
            return sprites.scorch[variant];
        }

        // Burnt ground is painted into the track picture, so it stays for the rest of the race.
        function stampScorch(x, y, high) {
            const image = scorchSprite(Math.floor(rnd() * 3));
            const deck = high && deckAt.get(Math.floor(y / TILE) * track.w + Math.floor(x / TILE));
            if (deck) {
                const strip = track.roadHalf * 2;
                const side = EDGE + TILE / 2 - track.roadHalf;
                deck.ctx.save();
                deck.ctx.beginPath();
                deck.ctx.rect(deck.upright ? side : EDGE, deck.upright ? EDGE : side, deck.upright ? strip : TILE, deck.upright ? TILE : strip);
                deck.ctx.clip();
                deck.ctx.drawImage(image, Math.round(x) - deck.x - (image.width >> 1), Math.round(y) - deck.y - (image.height >> 1));
                deck.ctx.restore();
                return;
            }
            const left = (Math.round(x) - (image.width >> 1)) & ~1;
            const top = (Math.round(y) - (image.height >> 1)) & ~1;
            const right = left + image.width - 1;
            const bottom = top + image.height - 1;
            for (let r = Math.max(0, Math.floor(top / TILE)); r <= Math.min(track.h - 1, Math.floor(bottom / TILE)); r++) {
                for (let c = Math.max(0, Math.floor(left / TILE)); c <= Math.min(track.w - 1, Math.floor(right / TILE)); c++) {
                    paintTile(r * track.w + c);
                }
            }
            for (let cy = Math.max(0, Math.floor(top / CHUNK)); cy * CHUNK <= Math.min(mapH - 1, bottom); cy++) {
                for (let cx = Math.max(0, Math.floor(left / CHUNK)); cx * CHUNK <= Math.min(mapW - 1, right); cx++) {
                    chunks[cy * chunkCols + cx].ctx.drawImage(image, left - cx * CHUNK, top - cy * CHUNK);
                }
            }
        }

        // ---------------------------------------------------------------- track chunks

        function addDecal(img, x, y) {
            const decal = { img: img, x: Math.round(x), y: Math.round(y) };
            const c0 = Math.max(0, Math.floor(decal.x / TILE));
            const r0 = Math.max(0, Math.floor(decal.y / TILE));
            const c1 = Math.min(track.w - 1, Math.floor((decal.x + img.width - 1) / TILE));
            const r1 = Math.min(track.h - 1, Math.floor((decal.y + img.height - 1) / TILE));
            for (let r = r0; r <= r1; r++) {
                for (let c = c0; c <= c1; c++) {
                    tileDecals[r * track.w + c].push(decal);
                }
            }
        }

        function gridSlotMark() {
            const canvas = makeCanvas(40, 40);
            const ctx = context(canvas);
            const a = track.start.angle;
            const along = Math.round(Math.cos(a));
            const down = Math.round(Math.sin(a));
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            // A bracket in front of the car: a bar across, with two short legs pointing back.
            for (let i = -9; i <= 9; i++) {
                const legs = Math.abs(i) >= 8 ? 6 : 2;
                for (let j = 0; j < legs; j++) {
                    ctx.fillRect(20 + along * (17 - j) - down * i, 20 + down * (17 - j) + along * i, 1, 1);
                }
            }
            return canvas;
        }

        function paintTile(index) {
            if (tileDone[index]) {
                return;
            }
            tileDone[index] = 1;
            const c = index % track.w;
            const r = (index - c) / track.w;
            const chunk = chunks[Math.floor(r / CHUNK_TILES) * chunkCols + Math.floor(c / CHUNK_TILES)];
            const ctx = chunk.ctx;
            const x = (c % CHUNK_TILES) * TILE;
            const y = (r % CHUNK_TILES) * TILE;
            ctx.drawImage(RTG.art.tile(track.theme, track.grid[index], c, r, track.roadHalf, track.arena), x, y);
            // Grass and sand lose a third of their colour; what lies on the ground keeps its own.
            ctx.globalCompositeOperation = 'saturation';
            ctx.globalAlpha = 0.34;
            ctx.fillStyle = '#808080';
            ctx.fillRect(x, y, TILE, TILE);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
            const decals = tileDecals[index];
            if (decals.length) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(x, y, TILE, TILE);
                ctx.clip();
                for (const d of decals) {
                    ctx.drawImage(d.img, d.x - c * TILE + x, d.y - r * TILE + y);
                }
                ctx.restore();
            }
        }

        function paintQueuedTiles(budget) {
            const from = performance.now();
            while (tileQueuePos < tileQueue.length) {
                const index = tileQueue[tileQueuePos++];
                if (!tileDone[index]) {
                    paintTile(index);
                    if (performance.now() - from > budget) {
                        return;
                    }
                }
            }
        }

        // A treetop south of a road would hide its edge: the part over the road is seen through.
        function clearOfRoad(art, p) {
            const img = art.img;
            if (!SWAY[p.type] || art.oy <= 20 || !RTG.roadDistance) {
                return img;
            }
            const left = p.x - art.ox;
            const top = p.y - art.oy;
            const step = 4;
            const over = [];
            for (let y = 0; y < art.oy - 8; y += step) {
                for (let x = 0; x < img.width; x += step) {
                    if (RTG.roadDistance(track, left + x + step / 2, top + y + step / 2) < 3) {
                        over.push([x, y]);
                    }
                }
            }
            if (!over.length) {
                return img;
            }
            const canvas = makeCanvas(img.width, img.height);
            const ctx = context(canvas);
            ctx.drawImage(img, 0, 0);
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = 'rgba(0,0,0,0.62)';
            over.forEach(function (q) { ctx.fillRect(q[0], q[1], step, step); });
            return canvas;
        }

        // Low things that no car can hide behind become part of the ground picture. Only tall ones are drawn each frame.
        function setupProps() {
            props = [];
            crowd = [];
            propUp = 0;
            propDown = 0;
            const sorted = (track.props || []).slice().sort(function (a, b) {
                return a.y - b.y;
            });
            swaying = [];
            flares = [];
            const arts = sorted.map(function (p) {
                return RTG.art.prop(p.type, track.theme, p.a || 0);
            });
            // All shadows first, so that no shadow lies on top of a neighbour.
            sorted.forEach(function (p, i) {
                const art = arts[i];
                if (art && p.type !== 'bush' && !(p.type === 'crowd' && i & 1)) {
                    addDecal(castShadow(art, p.type === 'crowd'), p.x - art.ox, p.y - 1);
                }
            });
            for (let n = 0; n < sorted.length; n++) {
                const p = sorted[n];
                const art = arts[n];
                if (!art) {
                    continue;
                }
                if (p.type === 'crowd') {
                    crowd.push({ x: p.x, y: p.y, art: art });
                }
                if (LOW_PROPS[p.type] || art.oy <= 20) {
                    addDecal(art.img, p.x - art.ox, p.y - art.oy);
                } else {
                    props.push({ img: clearOfRoad(art, p), x: Math.round(p.x - art.ox), y: Math.round(p.y - art.oy), base: p.y,
                        type: p.type, midX: p.x, foot: art.oy, bend: 0, bendSpeed: 0, soft: SWAY[p.type] || 0 });
                    propUp = Math.max(propUp, art.oy + 1);
                    propDown = Math.max(propDown, art.img.height - art.oy + 1);
                }
            }
        }

        // ---------------------------------------------------------------- the freight train, see physics.js
        //
        // Painted once as flat pictures: rails and planks for the ground, the engine, three wagons and a warning post.

        let trainArt = null;

        function setupTrain() {
            trainArt = null;
            const line = track.train;
            if (!line) {
                return;
            }
            const cross = line.crossings[0];
            const half = track.roadHalf;
            const bed = painter(48, mapH);
            for (let y = 0; y < mapH; y += 2) {
                const planks = Math.abs(y - cross.y) < half + 4;
                for (let i = 0; i < (planks ? 0 : 9); i++) {
                    bed.box(['#2e2a2c', '#4a443f', '#3a3430', '#5a5248'][Math.floor(rnd() * 4)], 6 + Math.floor(rnd() * 36), y, 2, 2);
                }
                if (planks) {
                    bed.box('#1a1210', 3, y, 42, 2);
                    for (let i = 0; i < 9; i++) {
                        bed.box((y + i * 14) % 44 < 2 ? '#1a1210' : ['#6a5138', '#57422e', '#7a6044'][(i * 5 + (y + i * 14) / 44 | 0) % 3], 4 + i * 4.5, y, 4, 2);
                    }
                }
            }
            for (let y = 2; y < mapH; y += 8) {
                if (Math.abs(y - cross.y) >= half + 6) {
                    bed.box('#1c1512', 9, y, 30, 4);
                    bed.box('#4c3a2a', 9, y, 30, 3);
                }
            }
            for (const x of [15, 31]) {
                bed.box('#17110f', x - 1, 0, 4, mapH);
                bed.box('#8f8a88', x, 0, 2, mapH);
                bed.box('#d8d6d8', x, 0, 1, mapH);
            }
            addDecal(bed.canvas, line.x - 24, 0);
            const wagon = function (long, body, light, dark, load) {
                const p = painter(34, long + 4);
                p.box('rgba(6,4,18,0.45)', 4, 4, 30, long);
                p.box('#17110f', 14, 0, 2, long + 4);
                p.box('#17110f', 1, 2, 28, long - 1);
                p.box(body, 2, 3, 26, long - 3);
                p.box(light, 2, 3, 2, long - 3);
                p.box(dark, 25, 3, 3, long - 3);
                for (let i = 0; i < long * 1.3; i++) {
                    p.box(rnd() < 0.5 ? '#6e3a20' : '#3a1f16', 2 + Math.floor(rnd() * 25), 3 + Math.floor(rnd() * (long - 5)), 1 + Math.floor(rnd() * 3), 1);
                }
                load(p, long);
                return p.canvas;
            };
            const engine = wagon(110, '#6a2a22', '#9a4634', '#35140f', function (p) {
                p.box('#2a2628', 6, 6, 18, 60);
                for (const y of [10, 26]) {
                    p.box('#77777c', 8, y, 14, 14);
                    p.box('#0c0a0c', 10, y + 2, 10, 10);
                    p.box('#77777c', 14, y + 2, 2, 10);
                    p.box('#77777c', 10, y + 6, 10, 2);
                }
                for (let y = 44; y < 60; y += 4) {
                    p.box('#a8623a', 8, y, 5, 3);
                    p.box('#a8623a', 17, y, 5, 3);
                }
                p.box('#120c0c', 9, 61, 4, 4);
                p.box('#120c0c', 17, 61, 4, 4);
                p.box('#823428', 3, 70, 24, 20);
                p.box('#3a3638', 6, 73, 18, 13);
                p.box('#10161a', 4, 88, 22, 2);
                for (let i = 0; i < 14; i++) {
                    p.box(i & 1 ? '#b8892c' : '#161214', 2 + i * 1.9, 102 + (i < 7 ? i / 2 : (13 - i) / 2), 2, 7);
                }
                p.box('#ffe9b8', 12, 98, 6, 3);
            });
            trainArt = {
                engine: engine,
                wagons: [
                    wagon(86, '#4a4e54', '#8b9098', '#23262a', function (p, long) {
                        for (let y = 8; y < long; y += 18) { p.box('#7c4428', 2, y, 26, 2); }
                        p.box('#5a4630', 13, 5, 4, long - 8);
                        p.box('#8d8f9a', 10, 38, 10, 10);
                        p.box('#8a2f22', 12, 40, 6, 6);
                    }),
                    wagon(86, '#7c4428', '#a8683c', '#4a2818', function (p, long) {
                        p.box('#0c0a0c', 5, 6, 20, long - 9);
                        for (let i = 0; i < 190; i++) { p.box(['#1d1a1e', '#2b282d', '#3a373d'][i % 3], 5 + Math.floor(rnd() * 18), 6 + Math.floor(rnd() * (long - 11)), 2, 2); }
                    }),
                    wagon(86, '#3f4f38', '#61754f', '#212b1d', function (p, long) {
                        for (let y = 10; y < long; y += 10) { p.box('#26301f', 2, y, 26, 1); }
                        p.box('#6a5138', 13, 4, 4, long - 6);
                        p.box('#8a4a2a', 5, 20, 7, 12);
                        p.box('#0c0a0c', 19, 50, 6, 8);
                    })
                ],
                post: (function () {
                    const p = painter(21, 34);
                    p.box('#1a1216', 9, 8, 3, 25);
                    p.box('#8d8f9a', 10, 8, 1, 25);
                    for (let i = -6; i <= 6; i++) {
                        for (const s of [-1, 1]) {
                            p.box('#1a1216', 9 + i, 6 + i * s * 0.7, 4, 4);
                        }
                    }
                    for (let i = -6; i <= 6; i++) {
                        for (const s of [-1, 1]) {
                            p.box(Math.abs(i) > 3 ? '#a83222' : '#d8d0be', 9 + i, 7 + i * s * 0.7, 3, 2);
                        }
                    }
                    p.box('#1a1216', 1, 15, 19, 7);
                    return p.canvas;
                })()
            };
        }

        function trainLamp() {
            return race.train.warn ? Math.floor(race.train.clock / 0.4) % 2 : -1;
        }

        function drawTrain(ctx, cam, w, h) {
            const train = race.train;
            if (!trainArt || !train) {
                return;
            }
            const x = Math.round(train.x - 15 - cam.px);
            if (train.on && x > -40 && x < w + 40) {
                const pitch = (train.length - 114) / 5;
                for (let i = 5; i >= 0; i--) {
                    const y = Math.round(train.y - (i ? 114 + pitch * i : 112) - cam.py);
                    if (y < h && y > -120) {
                        ctx.drawImage(i ? trainArt.wagons[(i + train.pass) % 3] : trainArt.engine, x, y);
                    }
                }
            }
            const c = track.train.crossings[0];
            const lamp = trainLamp();
            for (const side of [-1, 1]) {
                const px = Math.round(c.x - c.dx * 34 - 10 - cam.px);
                const py = Math.round(c.y + side * (track.roadHalf + 17) - 32 - cam.py);
                ctx.drawImage(trainArt.post, px, py);
                for (const k of [0, 1]) {
                    ctx.fillStyle = lamp === k ? '#ff4a2c' : '#4a1410';
                    ctx.fillRect(px + 2 + k * 12, py + 16, 5, 5);
                    if (lamp === k) {
                        ctx.fillStyle = '#ffd8c0';
                        ctx.fillRect(px + 3 + k * 12, py + 17, 2, 2);
                    }
                }
            }
        }

        // Here and there somebody burns a flare, spread around the track; more of them the better known the team is.
        function setupFlares() {
            const wanted = Math.min(Math.ceil(crowd.length / 6), 3 + fanLevel * 2);
            for (let i = 0; i < wanted; i++) {
                const p = crowd[Math.floor((i + 0.5) * crowd.length / wanted)];
                flares.push({ x: p.x + 3, y: p.y - 15, color: ['#f32', '#f3a', '#3df', '#fa2'][i & 3], emit: rnd() });
            }
        }

        // ---------------------------------------------------------------- pipes, boilers and scrap walls
        //
        // Dressing for the verges, painted into the ground. It lies flat or stands well away from the road, because
        // physics knows nothing about it.

        function painter(w, h) {
            const canvas = makeCanvas(w, h);
            const ctx = context(canvas);
            return {
                canvas: canvas,
                box: function (color, x, y, bw, bh) {
                    ctx.fillStyle = color;
                    ctx.fillRect(x, y, bw, bh);
                }
            };
        }

        // A pipe on the ground, 88 px long, patched, flanged and cracked in one place.
        function pipePicture(upright, seed) {
            const p = painter(upright ? 14 : 88, upright ? 88 : 14);
            const box = function (color, a, b, long, wide) {
                if (upright) {
                    p.box(color, b, a, wide, long);
                } else {
                    p.box(color, a, b, long, wide);
                }
            };
            box('rgba(6,4,18,0.5)', 1, 8, 87, 5);
            const tones = ['#1a1216', '#a8683c', '#7c4428', '#5a2e1e', '#341a16'];
            tones.forEach(function (tone, i) {
                box(tone, 0, 2 + (i ? i : 0) + (i ? 1 : 0), 88, i ? 1 : 9);
            });
            box('#7c4428', 0, 5, 88, 2);
            box('#c98a55', 0, 3, 88, 1);
            for (let a = seed % 9; a < 88; a += 22) { // flanges with bolts
                box('#1a1216', a, 1, 5, 11);
                box('#8d8f9a', a + 1, 2, 3, 9);
                box('#d5d7de', a + 1, 2, 3, 1);
                box('#3a3c48', a + 1, 9, 3, 2);
                box('#1a1216', a + 2, 5, 1, 1);
            }
            for (let i = 0; i < 16; i++) { // rust bloom and soot
                box(i & 1 ? '#c4622a' : '#2a1614', (seed * 7 + i * 31) % 84, 3 + (i * 5 + seed) % 6, 1 + i % 3, 1);
            }
            box('#4a5a50', 50, 3, 9, 7); // welded patch
            box('#7d9080', 50, 3, 9, 1);
            box('#0a0608', 33, 4, 2, 5); // the crack
            box('#0a0608', 34, 3, 2, 3);
            return p.canvas;
        }

        // Row of welded scrap plates with spikes. Seen from the front when the road runs left to right, else from above.
        function scrapWall(upright, seed) {
            const plates = ['#5c3a2a', '#4a4f5e', '#6e4630', '#3f4a48', '#7a3b2a', '#54505c'];
            if (upright) {
                const p = painter(14, 88);
                p.box('rgba(6,4,18,0.5)', 7, 2, 7, 86);
                for (let i = 0; i < 7; i++) {
                    const color = plates[(i + seed) % 6];
                    const y = i * 12 + 1;
                    p.box('#120c12', 1 + i % 2, y, 8, 13);
                    p.box(color, 2 + i % 2, y + 1, 5, 11);
                    p.box(shade(color, 0.35), 2 + i % 2, y + 1, 1, 11);
                    p.box('#c8cad2', 3 + i % 2, y + 4, 1, 1);
                    p.box('#c8cad2', 3 + i % 2, y + 9, 1, 1);
                }
                return p.canvas;
            }
            const p = painter(90, 26);
            p.box('rgba(6,4,18,0.5)', 5, 20, 85, 5);
            for (let i = 0; i < 6; i++) {
                const color = plates[(i * 5 + seed) % 6];
                const x = i * 14 + 1;
                const top = 5 + (i * 7 + seed) % 4;
                p.box('#120c12', x, top - 1, 16, 24 - top);
                p.box(color, x + 1, top, 14, 22 - top);
                p.box(shade(color, 0.4), x + 1, top, 14, 1);
                p.box(shade(color, -0.35), x + 1, 18, 14, 4);
                for (let k = 3; k < 14 && (i + seed) % 3 === 0; k += 3) { // corrugated sheet
                    p.box(shade(color, -0.4), x + k, top + 1, 1, 20 - top);
                }
                p.box('#c8cad2', x + 2, top + 2, 1, 1);
                p.box('#c8cad2', x + 13, top + 2, 1, 1);
                p.box('#9a4a22', x + 4 + i, 16, 3, 6);
                p.box('#120c12', x + 6, top - 5, 3, 5); // spike
                p.box('#aab', x + 7, top - 4, 1, 4);
            }
            const skull = 30 + seed % 3 * 14; // painted by somebody nobody asked
            p.box('#ddd2b8', skull, 9, 9, 6);
            p.box('#ddd2b8', skull + 2, 15, 5, 3);
            p.box('#181014', skull + 1, 11, 3, 2);
            p.box('#181014', skull + 5, 11, 3, 2);
            p.box('#181014', skull + 4, 14, 1, 1);
            p.box('#181014', skull + 3, 16, 1, 2);
            p.box('#181014', skull + 5, 16, 1, 2);
            return p.canvas;
        }

        // Riveted boiler on legs with a fire door, a gauge and a stack.
        function boilerPicture() {
            const p = painter(46, 46);
            p.box('rgba(6,4,18,0.5)', 6, 34, 40, 8);
            p.box('#120c12', 28, 0, 9, 18); // stack
            p.box('#5c5f6c', 29, 1, 6, 16);
            p.box('#a4a7b2', 29, 1, 2, 16);
            p.box('#120c12', 27, 0, 11, 3);
            p.box('#8a4a2a', 28, 1, 9, 1);
            p.box('#120c12', 2, 14, 40, 22);
            const bands = ['#a8683c', '#c98a55', '#8f5030', '#7c4428', '#66361f', '#4c2618', '#34191a'];
            for (let row = 0; row < 20; row++) {
                p.box(bands[Math.min(6, Math.floor(row / 3))], 3 + (row < 2 || row > 17 ? 2 : 0), 15 + row, 38 - (row < 2 || row > 17 ? 4 : 0), 1);
            }
            for (const x of [10, 24, 36]) { // straps with rivets
                p.box('#2c1812', x, 15, 3, 20);
                for (let y = 16; y < 34; y += 4) {
                    p.box('#d9a070', x + 1, y, 1, 1);
                }
            }
            p.box('#120c12', 13, 23, 10, 10); // fire door
            p.box('#f82', 14, 24, 8, 7);
            p.box('#fe8', 15, 27, 6, 3);
            for (let x = 15; x < 22; x += 2) {
                p.box('#120c12', x, 24, 1, 8);
            }
            p.box('#120c12', 28, 19, 7, 7); // gauge
            p.box('#e8dcc0', 29, 20, 5, 5);
            p.box('#c22', 31, 21, 1, 2);
            p.box('#120c12', 6, 35, 4, 5);
            p.box('#120c12', 34, 35, 4, 5);
            return p.canvas;
        }

        function setupIndustry() {
            vents = [];
            fires = [];
            let turn = track.classId * 3 + track.path.length;
            const boiler = boilerPicture();
            const taken = [];
            track.path.forEach(function (node, i) {
                const tile = track.grid[node.r * track.w + node.c];
                const straight = tile && (tile.dirs === 5 || tile.dirs === 10);
                if (!straight || tile.over || tile.level || tile.ramp || tile.tunnel || i % 3 === 2) {
                    return;
                }
                const upright = tile.dirs === 5;
                const centre = RTG.tileCenter(node.c, node.r);
                const first = turn & 1 ? 1 : -1;
                for (const side of [first, -first]) {
                    const kind = turn % 5; // 0 and 2 pipe, 1 and 3 wall, 4 boiler
                    const out = track.roadHalf + (kind === 4 ? 44 : 20);
                    const x = centre.x + (upright ? out * side : 0);
                    const y = centre.y + (upright ? 0 : out * side);
                    const halfLong = kind === 4 ? 24 : 46;
                    let free = true;
                    for (let d = -halfLong; d <= halfLong; d += halfLong / 2) {
                        const px = x + (upright ? 0 : d);
                        const py = y + (upright ? d : 0);
                        free = free && px > 12 && py > 24 && px < mapW - 12 && py < mapH - 12 && RTG.roadDistance(track, px, py) > (kind === 4 ? 26 : 11);
                        const cell = track.grid[Math.floor(py / TILE) * track.w + Math.floor(px / TILE)];
                        free = free && !(cell && (cell.rail || cell.over || cell.level));
                    }
                    const crowded = function (q) {
                        return Math.abs(q.x - x) < (upright && kind !== 4 ? 14 : halfLong + 8) + (q.r || 0) && Math.abs(q.y - y) < (upright && kind !== 4 ? halfLong + 8 : 22) + (q.r || 0);
                    };
                    if (!free || (track.props || []).some(crowded) || taken.some(crowded)) {
                        continue;
                    }
                    taken.push({ x: x, y: y, r: 20 });
                    const image = kind === 4 ? boiler : kind & 1 ? scrapWall(upright, turn) : pipePicture(upright, turn);
                    addDecal(image, x - image.width / 2, y - image.height / 2);
                    const away = { x: upright ? side : 0.2, y: upright ? -0.3 : side < 0 ? -1 : 0.5 };
                    if (kind === 4) {
                        fires.push({ x: x - 5, y: y + 6 });
                        vents.push({ x: x + 9, y: y - 22, dx: away.x, dy: -1, color: '#445', wait: rnd() * 3, blow: 0 });
                    } else if (!(kind & 1)) {
                        vents.push({ x: x + (upright ? 0 : -10), y: y + (upright ? -10 : 0), dx: away.x, dy: away.y, color: '#cde', wait: rnd() * 3, blow: 0 });
                    }
                    turn++;
                    return;
                }
                turn++;
            });
        }

        // Cracked pipes hiss in bursts. The steam always blows away from the road.
        function blowSteam(dt) {
            for (const v of vents) {
                if (!nearAnyView(v.x, v.y)) {
                    continue;
                }
                v.wait -= dt;
                if (v.wait < 0) {
                    v.wait = 2 + rnd() * 3.5;
                    v.blow = 0.8 + rnd() * 1.2;
                }
                v.blow = Math.max(0, v.blow - dt);
                if (rnd() < dt * (v.blow > 0 ? 16 : 1.5)) {
                    const force = v.blow > 0 ? 46 : 14;
                    emitHigh = 0;
                    puff(v.x, v.y, v.dx * force + (rnd() - 0.5) * 12, v.dy * force + (rnd() - 0.5) * 12, 0.9 + rnd() * 0.5, v.color, v.blow > 0 ? 2 + (rnd() < 0.4 ? 1 : 0) : 1);
                }
            }
        }

        // First entry of a list sorted by key whose key is at least the limit.
        function firstFrom(list, key, limit) {
            let lo = 0;
            let hi = list.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (list[mid][key] < limit) {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            return lo;
        }

        // Rain leaves thin mirrors on the road. They only look wet; the real water hazards are deep blue with a rim.
        function setupPuddles() {
            if (track.weather !== 'rain') {
                return;
            }
            track.path.forEach(function (p, i) {
                for (let k = 0; k < 2; k++) {
                    const seed = i * 71 + k * 37;
                    if (seed % 5 > 2) {
                        continue;
                    }
                    const w = 22 + seed % 26;
                    const h = 9 + seed % 9;
                    const image = makeCanvas(w, h);
                    const ctx = context(image);
                    for (let y = 0; y < h; y++) {
                        const wave = Math.sin(y * 0.9 + seed) * 2 + Math.sin(y * 0.5 + seed) * 2;
                        const half = Math.sqrt(Math.max(0, 1 - Math.pow((y + 0.5 - h / 2) / (h / 2), 2))) * (w / 2 - 3) + wave * 0.6;
                        if (half < 2) {
                            continue;
                        }
                        const left = Math.round(w / 2 - half + wave * 0.5);
                        const wide = Math.round(half * 2);
                        ctx.fillStyle = 'rgba(16,22,48,0.42)';
                        ctx.fillRect(left, y, wide, 1);
                        ctx.fillStyle = 'rgba(190,215,240,0.4)';
                        ctx.fillRect(y < h / 2 ? left : left + wide - 2, y, 2, 1);
                        if (y % 3 === 1) {
                            ctx.fillStyle = 'rgba(170,200,235,0.28)';
                            ctx.fillRect(left + 4 + seed % 5, y, Math.max(1, wide >> 2), 1);
                        }
                    }
                    const centre = RTG.tileCenter(p.c, p.r);
                    addDecal(image, centre.x - w / 2 + (seed * 13 % 40) - 20, centre.y - h / 2 + (seed * 29 % 40) - 20);
                }
            });
        }

        function setupTrack() {
            TILE = RTG.TILE || 96;
            CHUNK = CHUNK_TILES * TILE;
            mapW = track.w * TILE;
            mapH = track.h * TILE;
            chunkCols = Math.ceil(track.w / CHUNK_TILES);
            const chunkRows = Math.ceil(track.h / CHUNK_TILES);
            const wanted = chunkCols * chunkRows;
            // Chunk canvases are reused from race to race.
            chunks.length = Math.min(chunks.length, wanted);
            for (let i = 0; i < wanted; i++) {
                const cx = i % chunkCols;
                const cw = Math.min(CHUNK, mapW - cx * CHUNK);
                const ch = Math.min(CHUNK, mapH - (i - cx) / chunkCols * CHUNK);
                if (!chunks[i] || chunks[i].canvas.width !== cw || chunks[i].canvas.height !== ch) {
                    const canvas = makeCanvas(cw, ch);
                    chunks[i] = { canvas: canvas, ctx: context(canvas) };
                }
            }

            setupBends();
            const count = track.w * track.h;
            tileDone = new Uint8Array(count);
            tileDecals = [];
            for (let i = 0; i < count; i++) {
                tileDecals.push([]);
            }
            markCols = mapW >> 1;
            const marks = markCols * (mapH >> 1);
            if (markCount.length === marks) {
                markCount.fill(0);
            } else {
                markCount = new Uint8Array(marks);
            }

            const line = track.path[track.start.index];
            const centre = RTG.tileCenter(line.c, line.r);
            const sideways = Math.abs(Math.cos(track.start.angle)) > 0.5;
            const lineImage = RTG.art.finishLine(sideways);
            addDecal(lineImage, centre.x - lineImage.width / 2, centre.y - lineImage.height / 2);
            const slotMark = gridSlotMark();
            for (const slot of track.slots) {
                addDecal(slotMark, slot.x - 20, slot.y - 20);
            }
            setupPuddles();
            setupIndustry();
            setupStructures();
            for (const h of track.hazards || []) {
                if (h.level) {
                    continue;
                }
                const art = RTG.art.hazard(h.type, h.a || 0);
                if (art) {
                    addDecal(art.img, h.x - art.ox, h.y - art.oy);
                }
            }

            setupProps();
            setupTrain();
            setupFlares();
            boards = props.filter(function (p) {
                return p.type === 'sign';
            });

            // Nearest to the grid first: that part is painted now, the rest during the countdown.
            tileQueue = [];
            for (let i = 0; i < count; i++) {
                tileQueue.push(i);
            }
            const focus = track.slots[0];
            const distance = function (i) {
                const c = i % track.w;
                const r = (i - c) / track.w;
                return Math.max(Math.abs((c + 0.5) * TILE - focus.x), Math.abs((r + 0.5) * TILE - focus.y));
            };
            tileQueue.sort(function (a, b) {
                return distance(a) - distance(b);
            });
            tileQueuePos = 0;
            while (tileQueuePos < tileQueue.length && distance(tileQueue[tileQueuePos]) < 260) {
                paintTile(tileQueue[tileQueuePos++]);
            }

            lamps = (track.props || []).filter(function (p) {
                return p.type === 'lamp';
            }).map(function (p) {
                // Its light swings when the lamp does.
                return { x: p.x, y: p.y, stand: props.find(function (q) { return q.type === 'lamp' && q.midX === p.x && q.base === p.y; }) };
            });
        }

        // ---------------------------------------------------------------- bridges and tunnels
        //
        // Drawing order: ground, everything on the ground, tunnel roofs and bridges, everything on the bridges. Then
        // whatever is hidden below shows as an outline.

        const DECK = 1;
        const TUNNEL = 2;

        function isHigh(o) {
            return (o.height === undefined ? o.level || 0 : o.height) >= 0.5;
        }

        // What lies over a point on the ground: 0 nothing, DECK or TUNNEL.
        function coverOver(x, y) {
            if (!coverAt.length || x < 0 || y < 0 || x >= mapW || y >= mapH) {
                return 0;
            }
            return coverAt[Math.floor(y / TILE) * track.w + Math.floor(x / TILE)];
        }

        function metal() {
            const rusty = { quarry: 1, field: 1, desert: 1, forest: 1, farm: 1 }[track.theme];
            const snowy = { winter: 1, alpine: 1 }[track.theme];
            return {
                top: snowy ? '#eef6ff' : rusty ? '#c98a55' : '#c3cad6', mid: rusty ? '#8a4a2a' : '#7c869a',
                low: rusty ? '#4c2618' : '#3c4356', wall: rusty ? '#5e3322' : '#525a6e', deep: rusty ? '#2a1510' : '#1f2434', snowy: snowy
            };
        }

        // A box given along and across the road, turned to the way the road runs. across grows to the south or the east,
        // the two sides that face away from the light.
        function boxer(ctx, across) {
            return function (color, a, b, long, wide) {
                ctx.fillStyle = color;
                if (across) {
                    ctx.fillRect(EDGE + b, EDGE + a, wide, long);
                } else {
                    ctx.fillRect(EDGE + a, EDGE + b, long, wide);
                }
            };
        }

        // The end of this tile where its rails open like a funnel: 0 none, -1 top or left, 1 bottom or right.
        // Physics owns the rails, so the answer comes from its list.
        function flareEnd(tile, c, r) {
            const upright = !(tile.dirs & 2);
            const middle = TILE / 2 - FLARE_LONG / 2;
            for (const rail of (race.layout && race.layout.railList) || []) {
                const dx = rail.x - (c + 0.5) * TILE;
                const dy = rail.y - (r + 0.5) * TILE;
                const along = upright ? dy : dx;
                const across = Math.abs(upright ? dx : dy);
                const slanted = Math.abs(Math.sin(rail.a * 2)) > 0.1;
                if (slanted && Math.abs(Math.abs(along) - middle) < 2 && Math.abs(across - track.roadHalf - FLARE_WIDE / 2 - 2) < 2) {
                    return along > 0 ? 1 : -1;
                }
            }
            return 0;
        }

        // Calls draw(a, extra) for every 2 px of the funnel: a = place along the tile, extra = distance from the road edge.
        function eachFlareStep(end, draw) {
            for (let d = 0; end && d < FLARE_LONG; d += 2) {
                draw(end < 0 ? d : TILE - 2 - d, Math.round(FLARE_WIDE * (1 - d / FLARE_LONG)));
            }
        }

        // The road strip of a bridge or ramp with rails and side walls. heightAlong(0..1) is the height along the tile.
        function roadPiece(tile, c, r, heightAlong) {
            const image = makeCanvas(TILE + EDGE * 2, TILE + EDGE * 2);
            const ctx = context(image);
            const upright = !(tile.dirs & 2);
            const box = boxer(ctx, upright);
            const R = track.roadHalf;
            const near = TILE / 2 - R;
            const far = TILE / 2 + R;
            const m = metal();
            const art = RTG.art.tile(track.theme, tile, c, r, R);
            const flare = tile.ramp ? flareEnd(tile, c, r) : 0;
            // Shadow and wall on the side away from the light grow with the height.
            for (let a = 0; a < TILE; a += 2) {
                const h = heightAlong((a + 1) / TILE);
                const wall = Math.round(2 + h * 7);
                if (tile.ramp) {
                    box('rgba(6,4,20,0.5)', a, far + 4 + wall, 2, Math.round(h * 12));
                    box('rgba(6,4,20,0.35)', a, near - 5 - Math.round(h * 3), 2, 1 + Math.round(h * 3));
                }
                box(m.wall, a, far + 4, 2, wall);
                box(m.deep, a, far + 3 + wall, 2, 1);
                if (a % 12 === 4) {
                    box(m.low, a, far + 5, 2, wall - 2);
                    box(m.top, a, far + 6, 1, 1);
                }
            }
            if (tile.ramp) {
                // Solid stone up to the end wall; beyond it the ramp hangs over the road below.
                const highEnd = heightAlong(1) > heightAlong(0);
                const open = highEnd ? TILE - OVERHANG : 0;
                box(m.deep, open, far + 5, OVERHANG, 7);
                box(m.top, highEnd ? open - 3 : OVERHANG, far + 4, 3, 9);
                box(m.low, highEnd ? open - 1 : OVERHANG + 2, far + 4, 1, 9);
            }
            if (upright) {
                ctx.drawImage(art, near, 0, R * 2, TILE, EDGE + near, EDGE, R * 2, TILE);
            } else {
                ctx.drawImage(art, 0, near, TILE, R * 2, EDGE, EDGE + near, TILE, R * 2);
            }
            if (tile.ramp) {
                // Low is dark, high is bright: the eye reads the slope at once.
                for (let a = 0; a < TILE; a += 8) {
                    const h = heightAlong((a + 4) / TILE);
                    const k = h - 0.45;
                    box(k < 0 ? 'rgba(8,4,24,' + (-k * 0.85).toFixed(2) + ')' : 'rgba(255,250,230,' + (k * 0.42).toFixed(2) + ')', a, near, 8, R * 2);
                }
                const highEnd = heightAlong(1) > heightAlong(0);
                const crest = highEnd ? TILE - 3 : 1;
                box('rgba(255,250,230,0.6)', crest, near, 1, R * 2);
                box('rgba(6,4,20,0.6)', crest + 1, near, 1, R * 2);
                const foot = highEnd ? 0 : TILE - 3;
                box('rgba(6,4,20,0.65)', foot, near, 2, R * 2);
                box('rgba(255,250,230,0.35)', foot + (highEnd ? 2 : -1), near, 1, R * 2);
            } else {
                for (const a of [23, 71]) {
                    box('rgba(6,4,20,0.45)', a, near, 1, R * 2);
                    box('rgba(255,250,230,0.22)', a + 1, near, 1, R * 2);
                }
            }
            // Rails: shadow on the road, a bright top edge, posts, and warning paint where a ramp begins.
            for (const side of [0, 1]) {
                const at = side ? far : near - 4;
                const first = flare < 0 ? FLARE_LONG : 0;
                const long = flare ? TILE - FLARE_LONG : TILE;
                box('rgba(6,4,20,0.4)', first, side ? far - 1 : near, long, side ? 1 : 3);
                box(m.low, first, at, long, 4);
                box(m.mid, first, at + 1, long, 2);
                box(m.top, first, at, long, 1);
                for (let a = first + 4; a < first + long; a += 12) {
                    box(m.low, a + 1, at, 2, 4);
                    box(m.top, a, at, 2, m.snowy ? 2 : 1);
                }
                eachFlareStep(flare, function (a, extra) {
                    const b = side ? at + extra : at - extra;
                    box('rgba(6,4,20,0.45)', a, b + 4, 2, 4);
                    box(m.low, a, b, 2, 4);
                    box(Math.floor(a / 4) & 1 ? '#151515' : '#fc2', a, b, 2, 3);
                    box(m.top, a, b, 2, 1);
                });
                if (tile.ramp && !flare) {
                    const up = heightAlong(1) > heightAlong(0);
                    for (let k = 0; k < 6; k++) {
                        box(k & 1 ? '#151515' : '#fc2', up ? k * 4 : TILE - 4 - k * 4, at, 4, 3);
                    }
                }
            }
            return image;
        }

        // Shade that a bridge throws on the ground, deepest right beside it. It lies over the cars that drive through.
        function deckShadow(tile) {
            const image = makeCanvas(TILE + EDGE * 2, TILE + EDGE * 2);
            const box = boxer(context(image), !(tile.dirs & 2));
            const near = TILE / 2 - track.roadHalf - 4;
            const far = TILE / 2 + track.roadHalf + 13;
            const steps = [0.66, 0.6, 0.54, 0.46, 0.36, 0.24];
            steps.forEach(function (alpha, i) {
                box('rgba(6,4,22,' + alpha + ')', 0, far + i * 2, TILE, 2);
                if (i > 2) {
                    box('rgba(6,4,22,' + alpha + ')', 0, near - (i - 2) * 2, TILE, 2);
                }
            });
            return image;
        }

        // Tunnel roof: a slab with ribs and vents, or a hump of the land itself where the road runs through rock or snow.
        // openLow and openHigh tell whether the tunnel ends at the top or left, or at the bottom or right border.
        function roofPiece(tile, c, r, openLow, openHigh) {
            const image = makeCanvas(TILE + EDGE * 2, TILE + EDGE * 2);
            const ctx = context(image);
            const upright = !(tile.dirs & 2);
            const box = boxer(ctx, upright);
            const near = TILE / 2 - track.roadHalf - 6;
            const wide = track.roadHalf * 2 + 12;
            const far = near + wide;
            const m = metal();
            const built = { club: 1, stadium: 1 }[track.theme];
            box('rgba(6,4,20,0.45)', 0, far + 6, TILE, 10);
            box('rgba(6,4,20,0.25)', 0, far + 16, TILE, 3);
            if (built) {
                box('#4a4f60', 0, near, TILE, wide);
                for (let a = 0; a < TILE; a += 32) {
                    box('#5d6376', a, near, 30, wide);
                    box('#6f768a', a, near, 30, 2);
                    box('#737a90', a, near, 1, wide);
                    box('#2c3040', a + 30, near, 2, wide);
                }
                // Rust streaks and patches, always the same for one tile
                for (let i = 0; i < 26; i++) {
                    const a = (i * 53 + c * 31 + r * 17) % (TILE - 6);
                    const b = near + 4 + (i * 37 + c * 13) % (wide - 14);
                    box(i & 1 ? 'rgba(120,60,30,0.35)' : 'rgba(10,8,24,0.28)', a, b, 2 + i % 4, 3 + i % 7);
                }
            } else {
                const land = RTG.art.tile(track.theme, null, c, r, track.roadHalf);
                ctx.drawImage(land, EDGE, EDGE);
                if (upright) {
                    ctx.clearRect(EDGE - 1, EDGE, near + 1, TILE);
                    ctx.clearRect(EDGE + far, EDGE, TILE - far, TILE);
                    box('rgba(6,4,20,0.45)', 0, far + 6, TILE, 10);
                } else {
                    ctx.clearRect(EDGE, EDGE - 1, TILE, near + 1);
                    ctx.clearRect(EDGE, EDGE + far, TILE, TILE - far);
                    box('rgba(6,4,20,0.45)', 0, far + 6, TILE, 10);
                }
                // The hump: bright towards the light, dark away from it
                for (let i = 0; i < 5; i++) {
                    box('rgba(255,250,235,' + (0.26 - i * 0.05).toFixed(2) + ')', 0, near + i * 3, TILE, 3);
                    box('rgba(6,4,24,' + (0.42 - i * 0.08).toFixed(2) + ')', 0, far - 3 - i * 4, TILE, 4);
                }
            }
            // Kerb stones along both edges and the wall facing us
            box(m.low, 0, near - 2, TILE, 3);
            box(m.top, 0, near - 2, TILE, 1);
            box(m.wall, 0, far, TILE, 7);
            box(m.top, 0, far, TILE, 1);
            box(m.deep, 0, far + 6, TILE, 1);
            for (let a = 7; a < TILE; a += 16) {
                box(m.low, a, far + 2, 2, 4);
            }
            // Vents with the tunnel light shining through
            for (const a of [22, 70]) {
                box('#14141f', a - 6, TILE / 2 - 5, 13, 10);
                box(m.mid, a - 6, TILE / 2 - 5, 13, 1);
                for (let k = 0; k < 3; k++) {
                    box('#f93', a - 4, TILE / 2 - 3 + k * 3, 9, 1);
                }
            }
            const flare = flareEnd(tile, c, r);
            eachFlareStep(flare, function (a, extra) {
                box('rgba(6,4,20,0.4)', a, far + extra + 6, 2, 8);
                box(m.mid, a, far, 2, extra);
                box(m.wall, a, far + extra, 2, 6);
                box(m.top, a, far + extra, 2, 1);
                box(m.mid, a, near - extra, 2, extra);
                box(m.low, a, near - extra - 2, 2, 3);
                box(m.top, a, near - extra - 2, 2, 1);
                if (a % 12 < 2) {
                    box(m.low, a, far, 2, extra);
                    box(m.low, a, near - extra + 1, 2, extra - 1);
                }
            });
            const portal = function (at, inward, near, far) {
                const wide = far - near;
                const x = function (d, long) {
                    return inward > 0 ? at + d : at - d - long;
                };
                box('#0a0a14', x(0, 11), near, 11, wide);
                box(m.mid, x(2, 8), near - 3, 8, wide + 10);
                box(m.top, x(2, 1), near - 3, 1, wide + 10);
                box(m.low, x(9, 1), near - 3, 1, wide + 10);
                for (let b = 0; b < wide; b += 8) {
                    box('#fc2', x(4, 4), near + b, 4, 4);
                    box('#151515', x(4, 4), near + b + 4, 4, 4);
                }
                for (const b of [near - 2, far - 1]) {
                    box('#fff0b0', x(3, 4), b, 4, 4);
                    box('#f93', x(4, 2), b + 1, 2, 2);
                }
                // Darkness spills out over the road in front
                box('rgba(6,4,20,0.4)', x(-6, 6), near + 6, 6, wide - 12);
                box('rgba(6,4,20,0.2)', x(-12, 6), near + 6, 6, wide - 12);
            };
            if (openLow) {
                portal(0, 1, near - (flare < 0 ? FLARE_WIDE : 0), far + (flare < 0 ? FLARE_WIDE : 0));
            }
            if (openHigh) {
                portal(TILE, -1, near - (flare > 0 ? FLARE_WIDE : 0), far + (flare > 0 ? FLARE_WIDE : 0));
            }
            return image;
        }

        // Inside walls with a lamp every half tile; they are part of the ground picture.
        function tunnelInside(tile, c, r) {
            const image = makeCanvas(TILE + EDGE * 2, TILE + EDGE * 2);
            const upright = !(tile.dirs & 2);
            const box = boxer(context(image), upright);
            const R = track.roadHalf;
            const flare = flareEnd(tile, c, r);
            for (const side of [0, 1]) {
                const b = side ? TILE / 2 + R : TILE / 2 - R - 6;
                const first = flare < 0 ? FLARE_LONG : 0;
                const long = flare ? TILE - FLARE_LONG : TILE;
                box('#2a2d3c', first, b, long, 6);
                box('#565c70', first, b, long, 1);
                for (let a = first; a < first + long; a += 8) {
                    box('#171924', a, b + 1, 1, 5);
                }
                eachFlareStep(flare, function (a, extra) {
                    box('rgba(12,10,28,0.6)', a, side ? TILE / 2 + R : TILE / 2 - R - extra, 2, extra);
                    box('#2a2d3c', a, side ? b + extra : b - extra, 2, 6);
                    box('#7c869a', a, side ? b + extra : b - extra, 2, 1);
                });
            }
            for (const a of [24, 72]) {
                if ((flare < 0 && a < FLARE_LONG) || (flare > 0 && a > TILE - FLARE_LONG)) {
                    continue; // the mouth has its own lamps
                }
                for (const b of [TILE / 2 - R - 3, TILE / 2 + R]) {
                    box('#fff0b0', a - 3, b, 6, 3);
                    box('#f93', a - 3, b + 2, 6, 1);
                    // Only every other lamp lights the road, on alternating sides: pools of light with darkness between.
                    if ((a > 48) !== (b > 48)) {
                        continue;
                    }
                    const across = b + 1;
                    tunnelLamps.push({ x: c * TILE + (upright ? across : a), y: r * TILE + (upright ? a : across) });
                }
            }
            return image;
        }

        function setupStructures() {
            decks = [];
            roofs = [];
            tunnelLamps = [];
            endWalls = ((race.layout && race.layout.railList) || []).filter(function (rail) {
                return rail.h0 === 0 && rail.h1 === 0 && !rail.toGround && Math.abs(rail.half - track.roadHalf - 2) < 3;
            }).filter(function (rail) {
                const tile = track.grid[Math.floor(rail.y / TILE) * track.w + Math.floor(rail.x / TILE)];
                return tile && tile.ramp;
            });
            deckAt = new Map();
            const grid = track.grid;
            coverAt = new Uint8Array(grid.some(function (t) { return t && (t.over || t.level || t.tunnel); }) ? grid.length : 0);
            const neighbours = [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]];
            const heightOf = function (tile) {
                return function (along) {
                    if (!tile.ramp) {
                        return tile.level;
                    }
                    return tile.rise === 2 || tile.rise === 4 ? along : 1 - along;
                };
            };
            const pieces = new Map();
            for (let i = 0; i < grid.length; i++) {
                const tile = grid[i];
                const c = i % track.w;
                const r = (i - c) / track.w;
                if (tile && tile.ramp) {
                    const piece = roadPiece(tile, c, r, heightOf(tile));
                    pieces.set(i, piece);
                    addDecal(piece, c * TILE - EDGE, r * TILE - EDGE);
                }
                if (tile && tile.tunnel) {
                    addDecal(tunnelInside(tile, c, r), c * TILE - EDGE, r * TILE - EDGE);
                }
            }
            for (let i = 0; i < grid.length; i++) {
                const ground = grid[i];
                if (!ground) {
                    continue;
                }
                const c = i % track.w;
                const r = (i - c) / track.w;
                const x = c * TILE - EDGE;
                const y = r * TILE - EDGE;
                const deck = ground.over && !ground.over.gap && ground.over || (ground.level && !ground.gap ? ground : null);
                const linked = function (dir) {
                    const n = neighbours[dir];
                    return grid[(r + n[1]) * track.w + c + n[0]];
                };
                if (deck) {
                    const image = roadPiece(deck, c, r, heightOf(deck));
                    const ctx = context(image);
                    // The tall end of a ramp hangs over the road below, so its last strip belongs to the bridge.
                    for (let dir = 0; dir < 4; dir++) {
                        const n = neighbours[dir];
                        const piece = deck.dirs & n[2] && pieces.get((r + n[1]) * track.w + c + n[0]);
                        if (piece) {
                            const size = piece.width;
                            const sx = n[0] ? (n[0] > 0 ? EDGE : EDGE + TILE - OVERHANG) : 0;
                            const sy = n[1] ? (n[1] > 0 ? EDGE : EDGE + TILE - OVERHANG) : 0;
                            const sw = n[0] ? OVERHANG : size;
                            const sh = n[1] ? OVERHANG : size;
                            ctx.drawImage(piece, sx, sy, sw, sh, n[0] > 0 ? EDGE + TILE : n[0] ? EDGE - OVERHANG : 0, n[1] > 0 ? EDGE + TILE : n[1] ? EDGE - OVERHANG : 0, sw, sh);
                        }
                    }
                    const entry = { image: image, ctx: ctx, shadow: deckShadow(deck), x: x, y: y, c: c, r: r, upright: !(deck.dirs & 2), marks: new Uint8Array(TILE * TILE / 4) };
                    decks.push(entry);
                    deckAt.set(i, entry);
                    coverAt[i] = DECK;
                } else if (ground.tunnel) {
                    const low = linked(ground.dirs & 2 ? 3 : 0);
                    const high = linked(ground.dirs & 2 ? 1 : 2);
                    roofs.push({ image: roofPiece(ground, c, r, !(low && low.tunnel), !(high && high.tunnel)), x: x, y: y, c: c, r: r });
                    coverAt[i] = TUNNEL;
                }
            }
            for (const list of [track.hazards || []]) {
                for (const h of list) {
                    const deck = h.level && deckAt.get(Math.floor(h.y / TILE) * track.w + Math.floor(h.x / TILE));
                    const art = deck && RTG.art.hazard(h.type, h.a || 0);
                    if (art) {
                        deck.ctx.drawImage(art.img, h.x - art.ox - deck.x, h.y - art.oy - deck.y);
                    }
                }
            }
        }

        function eachPiece(list, cam, w, h, draw) {
            const size = TILE + EDGE * 2;
            for (const p of list) {
                const x = p.x - cam.px;
                const y = p.y - cam.py;
                if (x < w && y < h && x + size > 0 && y + size > 0) {
                    draw(p, x, y);
                }
            }
        }

        // The roof opens like a cutaway while the view's own car is inside or about to enter.
        function updateRoof(cam, view, dt) {
            const car = race.cars[view.car];
            const inside = roofs.length > 0 && !isHigh(car) && (coverOver(car.x, car.y) === TUNNEL || coverOver(car.x + car.vx * 0.22, car.y + car.vy * 0.22) === TUNNEL);
            cam.roof = cam.roof === undefined ? (inside ? 1 : 0) : clamp(cam.roof + (inside ? dt : -dt) * 5, 0, 1);
        }

        function drawStructures(ctx, cam, w, h) {
            eachPiece(decks, cam, w, h, function (p, x, y) {
                ctx.drawImage(p.shadow, x, y);
            });
            ctx.globalAlpha = 1 - cam.roof * 0.92;
            eachPiece(roofs, cam, w, h, function (p, x, y) {
                ctx.drawImage(p.image, x, y);
            });
            ctx.globalAlpha = 1;
            eachPiece(decks, cam, w, h, function (p, x, y) {
                ctx.drawImage(p.image, x, y);
            });
        }

        // Is a point on the ground out of sight in this view?
        function hiddenAt(cam, x, y) {
            const cover = coverOver(x, y);
            return cover === DECK || (cover === TUNNEL && cam.roof < 0.5);
        }

        function carHidden(cam, car) {
            if (!coverAt.length || isHigh(car)) {
                return false;
            }
            return hiddenAt(cam, car.x, car.y);
        }

        // One bright pixel all around the car. Under a bridge a faint fill in its colour is added; in an open tunnel the car
        // itself is visible, so the line alone is enough.
        function outlineSprite(look, frame, color, own, filled) {
            const key = frame + (filled ? 100 : 0);
            let image = look.outlines[key];
            if (!image) {
                const source = look.frames[frame];
                const size = source.width;
                image = look.outlines[key] = makeCanvas(size, size);
                image.hd = source.hd;
                const line = source.hd || 1;
                const ctx = context(image);
                for (let k = 0; k < 9; k++) {
                    ctx.drawImage(source, (k % 3 - 1) * line, (Math.floor(k / 3) - 1) * line);
                }
                ctx.globalCompositeOperation = 'source-in';
                ctx.fillStyle = own ? '#ffffff' : color;
                ctx.fillRect(0, 0, size, size);
                ctx.globalCompositeOperation = 'destination-out';
                ctx.drawImage(source, 0, 0);
                if (!filled) {
                    return image;
                }
                ctx.globalCompositeOperation = 'destination-over';
                ctx.globalAlpha = 0.45;
                const fill = makeCanvas(size, size);
                const f = context(fill);
                f.drawImage(source, 0, 0);
                f.globalCompositeOperation = 'source-in';
                f.fillStyle = color;
                f.fillRect(0, 0, size, size);
                ctx.drawImage(fill, 0, 0);
            }
            return image;
        }

        // Cars, drops and shots below a bridge or in a tunnel, seen through whatever covers them.
        function drawHidden(ctx, cam, view) {
            if (!coverAt.length) {
                return;
            }
            const w = view.w;
            const h = view.h;
            // Most of the time nothing is hidden; then the clip region would be work for nothing.
            const covered = function (o) {
                return !isHigh(o) && Math.abs(o.x - cam.px - w / 2) < w / 2 + 24 && Math.abs(o.y - cam.py - h / 2) < h / 2 + 24 &&
                    (coverOver(o.x, o.y) || coverOver(o.x + 13, o.y) || coverOver(o.x - 13, o.y) || coverOver(o.x, o.y + 13) || coverOver(o.x, o.y - 13));
            };
            if (!race.cars.some(covered) && !(race.objects || []).some(covered)) {
                return;
            }
            let any = false;
            ctx.save();
            ctx.beginPath();
            const size = TILE;
            for (const list of [decks, roofs]) {
                if (list === roofs && cam.roof < 0.05) {
                    continue;
                }
                eachPiece(list, cam, w, h, function (p, x, y) {
                    any = true;
                    // The clip follows what is really covered: strip, rails, and the overhang of the ramps.
                    ctx.rect(x + EDGE - OVERHANG, y + EDGE - OVERHANG, size + OVERHANG * 2, size + OVERHANG * 2);
                });
            }
            if (!any) {
                ctx.restore();
                return;
            }
            ctx.clip();
            ctx.globalAlpha = 0.6;
            for (const o of race.objects || []) {
                if (!isHigh(o) && coverOver(o.x, o.y) === DECK) {
                    const art = RTG.art.weapon(o.type, o.a || 0, Math.floor(time * 6));
                    ctx.drawImage(art.img, Math.round(o.x) - cam.px - art.ox, Math.round(o.y) - cam.py - art.oy);
                }
            }
            // The stone wall under a ramp's tall end, dotted while this player drives beside it.
            const own = race.cars[view.car];
            if (!isHigh(own) && coverOver(own.x, own.y) === DECK) {
                ctx.fillStyle = '#ffffff';
                for (const wall of endWalls) {
                    if (Math.hypot(wall.x - own.x, wall.y - own.y) > TILE) {
                        continue;
                    }
                    const flat = Math.abs(Math.cos(wall.a)) > 0.5;
                    for (let d = -wall.half; d < wall.half; d += 8) {
                        ctx.fillRect(Math.round(wall.x) - cam.px + (flat ? d : -1), Math.round(wall.y) - cam.py + (flat ? -1 : d), flat ? 4 : 2, flat ? 2 : 4);
                    }
                }
            }
            ctx.globalAlpha = 1;
            for (const i of carOrder) {
                const car = race.cars[i];
                if (isHigh(car)) {
                    continue;
                }
                const reachX = Math.cos(car.a) * 13;
                const reachY = Math.sin(car.a) * 13;
                if (!coverOver(car.x, car.y) && !coverOver(car.x + reachX, car.y + reachY) && !coverOver(car.x - reachX, car.y - reachY)) {
                    continue;
                }
                const x = cars[i].ix - cam.px;
                const y = cars[i].iy - cam.py;
                if (x < -24 || y < -24 || x > w + 24 || y > h + 24) {
                    continue;
                }
                const color = RTG.COLORS && RTG.COLORS[car.entry.colorId];
                const image = outlineSprite(cars[i], carFrame(car.a), (color && color.light) || '#fff', isHuman(car), coverOver(car.x, car.y) !== TUNNEL);
                putCentred(ctx, image, x, y - snap((car.z || 0) * 0.5));
            }
            ctx.restore();
        }

        // For every route tile: where the road goes next, and how long the straight before it was.
        // The HUD uses this to announce a bend that lies beyond the edge of the picture.
        function setupBends() {
            bends = new Map();
            const add = function (list, i, prev, next) {
                const p = list[i];
                bends.set((p.r * track.w + p.c) * 2 + (p.level || 0), {
                    c: p.c, r: p.r, inX: p.c - prev.c, inY: p.r - prev.r, outX: next.c - p.c, outY: next.r - p.r, next: (next.r * track.w + next.c) * 2 + (next.level || 0), arc: p.arc
                });
            };
            const main = track.path;
            const n = main.length;
            for (let i = 0; i < n; i++) {
                add(main, i, main[(i + n - 1) % n], main[(i + 1) % n]);
            }
            if (track.joker) {
                const j = track.joker.path;
                for (let i = 0; i < j.length; i++) {
                    add(j, i, i ? j[i - 1] : main[track.joker.from], i < j.length - 1 ? j[i + 1] : main[track.joker.to]);
                }
            }
        }

        // The next bend if it ends a straight and the car reaches it within about 1.6 s, else null.
        function nextBend(car) {
            const speed = Math.hypot(car.vx, car.vy);
            if (speed < 110 || car.finished || car.wrongWay) {
                return null;
            }
            const cell = (Math.floor(car.y / TILE) * track.w + Math.floor(car.x / TILE)) * 2;
            let at = bends.get(cell + (isHigh(car) ? 1 : 0)) || bends.get(cell);
            // Only on a straight, and driving along it
            if (!at || at.inX !== at.outX || at.inY !== at.outY || (car.vx * at.outX + car.vy * at.outY) < speed * 0.8) {
                return null;
            }
            const circuit = track.theme === 'circuit'; // faster cars: the sign comes earlier, counted to where a long bend begins
            for (let steps = 0; steps < (circuit ? 14 : 8); steps++) {
                at = bends.get(at.next);
                if (!at) {
                    return null;
                }
                if (at.inX !== at.outX || at.inY !== at.outY) {
                    const distance = Math.abs((at.c + 0.5) * TILE - car.x) * Math.abs(at.inX) + Math.abs((at.r + 0.5) * TILE - car.y) * Math.abs(at.inY) - TILE * (at.arc ? at.arc.rad / TILE : 0.5);
                    const seconds = distance / speed;
                    return distance > 20 && seconds < (circuit ? 2.3 : 1.6) ? { bend: at, soon: seconds < (circuit ? 1 : 0.7) } : null;
                }
            }
            return null;
        }

        // A road sign that shows the bend as it lies on the screen: in from one side, out through another.
        function bendSign(bend, color) {
            const key = [bend.inX, bend.inY, bend.outX, bend.outY, color].join();
            let sign = sprites.signs.get(key);
            if (!sign) {
                sign = makeCanvas(26, 26);
                const ctx = context(sign);
                ctx.fillStyle = '#002';
                ctx.fillRect(0, 0, 26, 26);
                ctx.fillStyle = color;
                ctx.fillRect(1, 1, 24, 24);
                ctx.fillStyle = '#113';
                ctx.fillRect(2, 2, 22, 22);
                ctx.fillStyle = color;
                const bar = function (x0, y0, x1, y1) {
                    ctx.fillRect(Math.min(x0, x1) - 2, Math.min(y0, y1) - 2, Math.abs(x1 - x0) + 4, Math.abs(y1 - y0) + 4);
                };
                // The corner lies back towards the entry and away from the exit, so the arrow fills the sign.
                const cx = 13 + bend.inX * 4 - bend.outX * 4;
                const cy = 13 + bend.inY * 4 - bend.outY * 4;
                bar(cx - bend.inX * 11, cy - bend.inY * 11, cx, cy);
                bar(cx, cy, cx + bend.outX * 5, cy + bend.outY * 5);
                for (let i = 0; i < 6; i++) {
                    const along = 7 + i;
                    const half = 6 - i;
                    const x = cx + bend.outX * along;
                    const y = cy + bend.outY * along;
                    ctx.fillRect(bend.outX ? x - (bend.outX < 0 ? 1 : 0) : x - half, bend.outX ? y - half : y - (bend.outY < 0 ? 1 : 0), bend.outX ? 1 : half * 2, bend.outX ? half * 2 : 1);
                }
                sprites.signs.set(key, sign);
            }
            return sign;
        }

        // Lays one tyre's mark between two points as 2x2 blocks. Each block takes only so many layers, so the
        // racing line gets darker over the laps without ever turning into a black smear.
        function layMark(x0, y0, x1, y1, style, heavy, high) {
            const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / 2));
            const limit = heavy ? 3 : 1;
            for (let s = 1; s <= steps; s++) {
                const bx = (x0 + (x1 - x0) * s / steps) >> 1;
                const by = (y0 + (y1 - y0) * s / steps) >> 1;
                if (bx < 0 || by < 0 || bx >= markCols || by >= mapH >> 1 || (!heavy && (bx + by) & 1)) {
                    continue;
                }
                const px = bx * 2;
                const py = by * 2;
                const tile = Math.floor(py / TILE) * track.w + Math.floor(px / TILE);
                const deck = high && deckAt.get(tile);
                if (deck) {
                    const lx = px - deck.c * TILE;
                    const ly = py - deck.r * TILE;
                    const spot = (ly >> 1) * (TILE >> 1) + (lx >> 1);
                    if (deck.marks[spot] < limit) {
                        deck.marks[spot]++;
                        deck.ctx.fillStyle = style.color;
                        deck.ctx.globalAlpha = heavy ? 1 : 0.55;
                        deck.ctx.fillRect(lx + EDGE, ly + EDGE, 2, 2);
                        deck.ctx.globalAlpha = 1;
                    }
                    continue;
                }
                const cell = by * markCols + bx;
                if (markCount[cell] >= limit) {
                    continue;
                }
                markCount[cell]++;
                if (!tileDone[tile]) {
                    paintTile(tile);
                }
                const cx = Math.floor(px / CHUNK);
                const cy = Math.floor(py / CHUNK);
                const ctx = chunks[cy * chunkCols + cx].ctx;
                ctx.fillStyle = style.color;
                ctx.globalAlpha = heavy ? 1 : 0.55;
                ctx.fillRect(px - cx * CHUNK, py - cy * CHUNK, 2, 2);
                ctx.globalAlpha = 1;
            }
        }

        // ---------------------------------------------------------------- particles

        function spawn(kind, x, y, vx, vy, life, color, size, z, vz) {
            if (hudOnly) {
                return;
            }
            const i = pNext;
            pNext = (pNext + 1) % MAX_PARTICLES;
            pKind[i] = kind;
            pX[i] = x;
            pY[i] = y;
            pVX[i] = vx;
            pVY[i] = vy;
            pLife[i] = life;
            pMax[i] = life;
            pColor[i] = color;
            pSize[i] = size || 0;
            pHigh[i] = emitHigh;
            pZ[i] = z || 0;
            pVZ[i] = vz || 0;
            pSprite[i] = kind === PUFF ? puffStrip(color) : null;
        }

        function puff(x, y, vx, vy, life, color, size) {
            spawn(PUFF, x, y, vx, vy, life, color, size, 0, 0);
        }

        function burst(count, x, y, speed, kind, life, color, size, lift) {
            for (let i = 0; i < count; i++) {
                const a = rnd() * TAU;
                const v = speed * (0.35 + rnd() * 0.65);
                spawn(kind, x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + rnd() * 0.4), color, size, 1, lift * (0.5 + rnd() * 0.5));
            }
        }

        function dustColor(surface) {
            const info = surface !== 'grass' && RTG.SURFACES && RTG.SURFACES[surface];
            return (info && typeof info.dust === 'string' && info.dust[0] === '#' && info.dust) || DUST[surface] || '#aa9';
        }

        function moveParticles(dt) {
            for (let i = 0; i < MAX_PARTICLES; i++) {
                if (pLife[i] <= 0) {
                    continue;
                }
                pLife[i] -= dt;
                pX[i] += pVX[i] * dt;
                pY[i] += pVY[i] * dt;
                const kind = pKind[i];
                if (kind === PUFF || kind === FLAME) {
                    const drag = 1 - Math.min(1, dt * 3.5);
                    pVX[i] *= drag;
                    pVY[i] *= drag;
                } else if (kind !== RING) {
                    pVZ[i] -= 260 * dt;
                    pZ[i] += pVZ[i] * dt;
                    if (pZ[i] < 0) {
                        if (kind === DROP && pSize[i] === 0) {
                            pKind[i] = RING;
                            pLife[i] = pMax[i] = 0.2;
                            pVX[i] = pVY[i] = 0;
                        } else {
                            pZ[i] = 0;
                            pVZ[i] *= -0.4;
                            pVX[i] *= 0.6;
                            pVY[i] *= 0.6;
                        }
                    }
                }
            }
        }

        // Layers: most dust lies under the cars so they stay readable, a quarter drifts over them,
        // and fire and sparks come last because they glow through the night.
        const UNDER = 0;
        const OVER = 1;
        const GLOW = 2;

        function nearClearSpot(x, y) {
            for (let i = 0; i < clearSpots.length; i++) {
                if (Math.abs(clearSpots[i].x - x) < 24 && Math.abs(clearSpots[i].y - y) < 24) {
                    return true;
                }
            }
            return false;
        }

        // Drops and hazards that some player can see right now.
        function findClearSpots() {
            clearSpots.length = 0;
            for (const list of [race.objects || [], track.hazards || []]) {
                for (const o of list) {
                    if (!isRocket(o) && nearAnyView(o.x, o.y)) {
                        clearSpots.push(o);
                    }
                }
            }
        }

        function drawParticles(ctx, cam, w, h, layer, high) {
            const me = cars[cam.car];
            const meX = me.ix - cam.px;
            const meY = me.iy - cam.py;
            for (let i = 0; i < MAX_PARTICLES; i++) {
                if (pLife[i] <= 0) {
                    continue;
                }
                const kind = pKind[i];
                const own = kind === SPARK || kind === FLAME ? GLOW : kind === PUFF && (i & 3) ? UNDER : OVER;
                if (own !== layer || (coverAt.length && (layer === GLOW ? !pHigh[i] && hiddenAt(cam, pX[i], pY[i]) : pHigh[i] !== high))) {
                    continue;
                }
                const x = snap(pX[i]) - cam.px;
                const y = snap(pY[i] - pZ[i]) - cam.py;
                if (x < -PUFF_HALF || y < -PUFF_HALF || x > w + PUFF_HALF || y > h + PUFF_HALF) {
                    continue;
                }
                const age = 1 - pLife[i] / pMax[i];
                if (kind === PUFF) {
                    const f = Math.min(PUFF_FRAMES - 1, Math.floor(age * PUFF_FRAMES));
                    // Smoke never hides the player's own car, nor anything dangerous on the road.
                    const veil = (layer === OVER && Math.abs(x - meX) < 22 && Math.abs(y - meY) < 22) || nearClearSpot(pX[i], pY[i]);
                    if (veil) {
                        ctx.globalAlpha = 0.3;
                    }
                    ctx.drawImage(pSprite[i], f * PUFF_CELL * PUFF_FINE, pSize[i] * PUFF_CELL * PUFF_FINE, PUFF_CELL * PUFF_FINE, PUFF_CELL * PUFF_FINE, x - PUFF_HALF, y - PUFF_HALF, PUFF_CELL, PUFF_CELL);
                    if (veil) {
                        ctx.globalAlpha = 1;
                    }
                } else if (kind === FLAME) {
                    const s = age < 0.35 ? 4 : age < 0.7 ? 3 : 2;
                    // Nitro burns blue first, an exhaust flame is yellow from the start
                    ctx.fillStyle = age < 0.25 ? (pColor[i] === '#fff' ? '#dff' : '#ffc') : age < 0.5 ? (pColor[i] === '#fff' ? '#5cf' : '#fd4') : age < 0.75 ? '#fa2' : '#d30';
                    ctx.fillRect(x - (s >> 1), y - (s >> 1), s, s);
                } else if (kind === SPARK) {
                    ctx.fillStyle = age < 0.4 ? '#ffd' : age < 0.7 ? '#fc3' : '#e61';
                    ctx.fillRect(x, y, age < 0.5 ? 2 : 1, 1);
                } else if (kind === RING) {
                    const s = 1 + Math.floor(age * 3);
                    ctx.fillStyle = '#cef';
                    ctx.fillRect(x - s, y, 1, 1);
                    ctx.fillRect(x + s, y, 1, 1);
                    ctx.fillRect(x, y - (s >> 1), 1, 1);
                    ctx.fillRect(x, y + (s >> 1), 1, 1);
                } else {
                    ctx.fillStyle = pColor[i];
                    ctx.fillRect(x, y, 2, 2);
                }
            }
        }

        // ---------------------------------------------------------------- cars

        // The set of 32 pictures for a car with its visible upgrades. armed: with the launcher on.
        function carPictures(car, armed) {
            const up = car.entry.upgrades || {};
            return RTG.art.car(car.entry.classId, car.entry.colorId, { engine: up.engine, armor: up.armor, nitro: up.nitro, weapons: armed });
        }

        function hasShots(car) {
            for (const id in car.ammo) {
                if (car.ammo[id] > 0) {
                    return true;
                }
            }
            return false;
        }

        // Pictures are made when first looked at. This looks at them ahead of time, a few per frame: all headings during
        // the countdown, and later the version without launcher for a car that has fired its last shot.
        function warmCars(budget) {
            const from = performance.now();
            for (let i = 0; i < cars.length; i++) {
                const look = cars[i];
                if (look.launcher && look.warmed >= 32 && !hasShots(race.cars[i])) {
                    look.launcher = false;
                    look.next = look.bare || carPictures(race.cars[i], false);
                    look.warmed = 0;
                }
                while (look.warmed < 32) {
                    const picture = (look.next || look.frames)[look.warmed++];
                    if (look.warmed === 32 && look.next) {
                        look.frames = look.next;
                        look.next = null;
                        look.shadows = [];
                        look.outlines = [];
                    }
                    if (!picture || performance.now() - from > budget) {
                        return;
                    }
                }
            }
            // Building a model takes some 10 ms. While the cars stand still that goes unnoticed, so the versions
            // without launcher are started now, one per frame.
            if (race.phase === 'countdown') {
                for (let i = 0; i < cars.length; i++) {
                    const look = cars[i];
                    if (look.launcher && !look.bare) {
                        look.bare = carPictures(race.cars[i], false);
                        look.bare.at(0);
                        return;
                    }
                }
            }
        }

        function setupCars() {
            cars = race.cars.map(function (car, i) {
                const armed = !hudOnly && hasShots(car);
                return {
                    ix: Math.round(car.x), iy: Math.round(car.y),
                    frames: hudOnly ? null : carPictures(car, armed), shadows: [], outlines: [], launcher: armed, next: null, bare: null, warmed: 0,
                    wheelX: [0, 0], wheelY: [0, 0], wheelsDown: false,
                    emit: 0, smoke: 0, soot: 0, push: 0, pace: 0, rpm: 0, flash: 0, rim: 0, turning: 1, launch: 0, lastA: car.a, ammoFlash: 0, emptyFlash: 0, armed: !!(car.front || car.rear), lastSpeed: 0, braking: 0,
                    shake: 0,
                    shownPosition: i + 1, pendingPosition: i + 1, pendingFor: 0, change: 0, changeFor: 0,
                    messages: [], cut: null, jokerWarned: false
                };
            });
            carOrder = race.cars.map(function (car, i) {
                return i;
            });
            if (hudOnly) {
                return;
            }
            // The heading on the grid is needed at once; building the model is the slow part, so it happens here.
            cars.forEach(function (look, i) {
                shadowSprite(look, carFrame(race.cars[i].a));
            });
        }

        function nearAnyView(x, y) {
            for (const cam of cameras) {
                if (cam && x > cam.px - 40 && y > cam.py - 40 && x < cam.px + cam.w + 40 && y < cam.py + cam.h + 40) {
                    return true;
                }
            }
            return false;
        }

        function updateCar(i, dt) {
            const car = race.cars[i];
            const look = cars[i];
            // Hysteresis: a car hovering around a half pixel must not flicker between two pixels.
            if (Math.abs(car.x - look.ix) > 0.65 / zoom) {
                look.ix = snap(car.x);
            }
            if (Math.abs(car.y - look.iy) > 0.65 / zoom) {
                look.iy = snap(car.y);
            }
            look.shake = Math.max(0, look.shake - dt * 14);
            look.ammoFlash = Math.max(0, look.ammoFlash - dt);
            look.emptyFlash = Math.max(0, look.emptyFlash - dt);
            if (dt <= 0) {
                return;
            }

            if (car.launch > look.launch + 0.02 && isHuman(car)) {
                float(car.x, car.y - 8, 'NICE SLIDE!', '#7e6');
            }
            look.launch = car.launch || 0;
            const turned = Math.sin(car.a - look.lastA);
            look.lastA = car.a;
            emitHigh = isHigh(car) ? 1 : 0;
            if (Math.abs(turned) > 0.02) {
                look.turning = Math.sign(turned);
            }
            const v = Math.hypot(car.vx, car.vy);
            const slowing = (look.lastSpeed - v) / dt;
            look.lastSpeed = v;
            look.braking = slowing > 90 && v > 15 ? 0.15 : Math.max(0, look.braking - dt);

            const cos = Math.cos(car.a);
            const sin = Math.sin(car.a);
            const len = (car.stats && car.stats.len) || 24;
            const wid = (car.stats && car.stats.wid) || 13;
            const slip = Math.abs(car.slip || 0);
            const grounded = !(car.z > 1);
            const rearX = car.x - cos * len * 0.36;
            const rearY = car.y - sin * len * 0.36;
            const mark = MARKS[car.surface];
            const surfaceInfo = RTG.SURFACES && RTG.SURFACES[car.surface];
            const sliding = car.flat > 0 || car.handbrake || car.whirl > 0 || slip > (car.surface === 'asphalt' ? 45 : 30) || (look.braking > 0 && slowing > 260);
            const canMark = grounded && mark && !(surfaceInfo && surfaceInfo.skid === false && !mark.rut) && v > 12;
            for (let side = 0; side < 2; side++) {
                const s = (side ? 1 : -1) * wid * 0.36;
                const wx = rearX - sin * s;
                const wy = rearY + cos * s;
                const moved = Math.abs(wx - look.wheelX[side]) + Math.abs(wy - look.wheelY[side]);
                if (canMark && look.wheelsDown && moved < 40 && (sliding || mark.rut)) {
                    layMark(look.wheelX[side], look.wheelY[side], wx, wy, mark, sliding, emitHigh);
                }
                look.wheelX[side] = wx;
                look.wheelY[side] = wy;
            }
            look.wheelsDown = grounded;

            if (!nearAnyView(car.x, car.y)) {
                return;
            }
            const jitter = function (range) {
                return (rnd() - 0.5) * range;
            };
            if (grounded && v > 25) {
                const loose = LOOSE[car.surface] || 0;
                let rate = 0;
                if (loose) {
                    rate = loose * (v / 14 + slip / 5);
                } else if (car.surface === 'asphalt' && slip > 60) {
                    rate = slip / 6;
                } else if (car.surface === 'water') {
                    rate = v / 5;
                }
                if (car.handbrake || car.whirl > 0) {
                    // Locked rear wheels: tyre smoke on tarmac, a wall of dirt elsewhere
                    rate = (rate + 18 + v / 9) * (car.surface === 'ice' ? 0.6 : 1.3);
                }
                look.emit = Math.min(3, look.emit + rate * dt);
                while (look.emit >= 1) {
                    look.emit--;
                    const side = rnd() < 0.5 ? 0 : 1;
                    const x = look.wheelX[side] + jitter(4);
                    const y = look.wheelY[side] + jitter(4);
                    if (car.surface === 'water') {
                        spawn(DROP, x, y, car.vx * 0.3 + jitter(70), car.vy * 0.3 + jitter(70), 0.6, rnd() < 0.5 ? '#cef' : '#7bf', 0, 2, 50 + rnd() * 40);
                    } else {
                        const color = car.surface === 'asphalt' ? '#ccd' : dustColor(car.surface);
                        const size = v > 150 || slip > 60 ? (rnd() < 0.5 ? 2 : 1) : (rnd() < 0.5 ? 1 : 0);
                        puff(x, y, car.vx * 0.12 + jitter(22), car.vy * 0.12 + jitter(22) - 5, 0.45 + rnd() * 0.4, color, size);
                        if (loose && rnd() < 0.3) {
                            spawn(CLOD, x, y, -car.vx * 0.1 + jitter(60), -car.vy * 0.1 + jitter(60), 0.4, shade(color, -0.35), 0, 1, 40 + rnd() * 40);
                        }
                    }
                }
            }
            if (race.phase === 'countdown' && rnd() < dt * 5) {
                // Cold engines cough on the grid
                puff(car.x - cos * len * 0.55 + jitter(3), car.y - sin * len * 0.55 + jitter(3), -cos * 22, -sin * 22 - 4, 0.7, rnd() < 0.5 ? '#334' : '#556', rnd() < 0.3 ? 2 : 1);
            }
            if (v > 130) {
                shove(car.x, car.y, 46, v * 0.16);
            }
            // Diesel: every push on the pedal is a black cloud, every gear change a flame from the stack.
            const push = (v - look.pace) / Math.max(dt, 0.001);
            look.pace = v;
            look.push += (clamp(push, 0, 200) - look.push) * Math.min(1, dt * 8);
            if (race.phase === 'racing' && look.push > 24 && grounded) {
                look.soot += dt * Math.min(16, look.push * 0.13);
                while (look.soot >= 1) {
                    look.soot--;
                    const side = rnd() < 0.5 ? -1 : 1;
                    puff(car.x - cos * len * 0.35 - sin * side * 5, car.y - sin * len * 0.35 + cos * side * 5, -cos * 26 + car.vx * 0.15 + jitter(12),
                        -sin * 26 + car.vy * 0.15 + jitter(12) - 6, 0.55 + rnd() * 0.35, rnd() < 0.6 ? '#223' : '#334', rnd() < 0.3 ? 2 : 1);
                }
            }
            const rpm = car.rpm || 0;
            if (look.rpm - rpm > 0.16 && v > 40 && !(car.hitImmune > 2)) {
                look.flash = 0.13;
                for (let k = 0; k < 5; k++) {
                    const side = k & 1 ? -1 : 1;
                    spawn(FLAME, car.x - cos * len * 0.42 - sin * side * 5, car.y - sin * len * 0.42 + cos * side * 5, car.vx * 0.7 - cos * 50 + jitter(24),
                        car.vy * 0.7 - sin * 50 + jitter(24), 0.12 + rnd() * 0.08, '#fa2', 0, car.z || 0, 0);
                }
            }
            look.rpm = rpm;
            look.flash = Math.max(0, look.flash - dt);
            if (car.damage > 0.55 && grounded && rnd() < dt * 5) {
                // A wounded engine leaves a trail of oil drops for the rest of the race
                layMark(car.x + jitter(7), car.y + jitter(7), car.x + jitter(7), car.y + jitter(7), OIL_DROP, true, emitHigh);
            }
            if (car.damage > 0.3) {
                look.smoke += dt * (car.damage - 0.15) * 14;
                while (look.smoke >= 1) {
                    look.smoke--;
                    puff(car.x + cos * len * 0.3 + jitter(4), car.y + sin * len * 0.3 + jitter(4) - (car.z || 0),
                        car.vx * 0.35 + jitter(10), car.vy * 0.35 - 14, 0.7, car.damage > 0.75 ? '#334' : '#cde', car.damage > 0.6 ? 2 : 1); // steam first, then black smoke
                    if (car.damage > 0.88 && rnd() < 0.5) {
                        spawn(FLAME, car.x + cos * len * 0.3 + jitter(5), car.y + sin * len * 0.3 + jitter(5), car.vx * 0.8, car.vy * 0.8 - 12, 0.25, '#fa2', 0, 3, 0);
                    }
                }
            }
            if (car.flat > 0 && grounded && v > 25) {
                // Running on the rims: sparks and shreds of rubber
                look.rim += dt * (12 + v / 7);
                while (look.rim >= 1) {
                    look.rim--;
                    const side = rnd() < 0.5 ? 0 : 1;
                    const rubber = rnd() < 0.3;
                    spawn(rubber ? CLOD : SPARK, look.wheelX[side], look.wheelY[side], car.vx * 0.2 + jitter(60), car.vy * 0.2 + jitter(60),
                        0.3 + rnd() * 0.2, '#223', 0, 1, 30 + rnd() * 50);
                }
            }
            if (car.launch > 0) {
                // Backfire from the exhaust and spinning wheels: the handbrake turn was timed right
                const n = Math.max(1, Math.round(dt * 110));
                for (let k = 0; k < n; k++) {
                    const back = len * 0.5 + rnd() * 2;
                    spawn(FLAME, car.x - cos * back + jitter(5), car.y - sin * back + jitter(5), car.vx * 0.6 - cos * 60 + jitter(20),
                        car.vy * 0.6 - sin * 60 + jitter(20), 0.1 + rnd() * 0.12, '#fa2', 0, car.z || 0, 0);
                }
                if (grounded && rnd() < dt * 32) {
                    const side = rnd() < 0.5 ? 0 : 1;
                    puff(look.wheelX[side] + jitter(4), look.wheelY[side] + jitter(4), car.vx * 0.1 + jitter(24), car.vy * 0.1 + jitter(24) - 5,
                        0.5 + rnd() * 0.3, car.surface === 'asphalt' ? '#ccd' : dustColor(car.surface), 2);
                }
            }
            if (car.nitroTime > 0) {
                const n = Math.max(1, Math.round(dt * 150));
                for (let k = 0; k < n; k++) {
                    const back = len * 0.5 + rnd() * 3;
                    spawn(FLAME, car.x - cos * back + jitter(4), car.y - sin * back + jitter(4), car.vx * 0.45 - cos * 90 + jitter(24),
                        car.vy * 0.45 - sin * 90 + jitter(24), 0.12 + rnd() * 0.14, '#fff', 0, car.z || 0, 0);
                }
            }
        }

        function drawCarShadow(ctx, cam, i, w, h) {
            const car = race.cars[i];
            const look = cars[i];
            const z = Math.max(0, car.z || 0);
            const x = look.ix - cam.px + snap(z * sun.x);
            const y = look.iy - cam.py + snap(z * sun.y * 1.2);
            if (x < -30 || y < -30 || x > w + 30 || y > h + 30) {
                return;
            }
            const f = carFrame(car.a);
            const image = shadowSprite(look, f);
            putCentred(ctx, image, x, y);
        }

        // Dents, soot and bare metal, placed on the car itself so they turn with it: [along, across, length, width].
        const WOUNDS = [
            [9, -4, 4, 3, 0], [-7, 3, 5, 3, 0], [12, 3, 2, 3, 1], [-12, -3, 2, 4, 1],
            [2, 5, 6, 2, 0], [7, 1, 5, 4, 2], [-2, -5, 5, 2, 1], [12, -1, 3, 5, 2], [-9, -1, 4, 5, 0], [5, 4, 2, 2, 1]
        ];

        function batteredFrame(look, frame, level) {
            if (look.wornLevel !== level || look.wornFrom !== look.frames) {
                look.wornLevel = level;
                look.wornFrom = look.frames;
                look.worn = [];
            }
            let image = look.worn[frame];
            if (!image) {
                const source = look.frames[frame];
                const hd = source.hd || 1;
                image = look.worn[frame] = makeCanvas(source.width, source.height);
                image.hd = source.hd;
                const ctx = context(image);
                ctx.drawImage(source, 0, 0);
                ctx.globalCompositeOperation = 'source-atop';
                const cos = Math.cos(frame / 32 * TAU);
                const sin = Math.sin(frame / 32 * TAU);
                const colors = ['rgba(16,10,14,0.62)', 'rgba(205,200,190,0.75)', 'rgba(10,6,10,0.8)'];
                for (const wound of WOUNDS.slice(0, level === 1 ? 4 : 10)) {
                    ctx.fillStyle = colors[wound[4]];
                    for (let a = 0; a < wound[2]; a += 1 / hd) {
                        for (let b = 0; b < wound[3]; b += 1 / hd) {
                            // Ragged corners instead of neat boxes
                            if ((a < 1 || a >= wound[2] - 1) && (b < 1 || b >= wound[3] - 1)) {
                                continue;
                            }
                            const along = wound[0] + a - wound[2] / 2;
                            const across = wound[1] + b - wound[3] / 2;
                            const x = Math.floor(source.width / 2 + (along * cos - across * sin) * hd);
                            const y = Math.floor(source.height / 2 + (along * sin + across * cos) * hd);
                            image.stamped = image.stamped || new Set();
                            const key = y * source.width + x;
                            if (!image.stamped.has(key)) {
                                image.stamped.add(key);
                                ctx.fillRect(x, y, 1, 1);
                            }
                        }
                    }
                }
                image.stamped = null;
            }
            return image;
        }

        function drawCar(ctx, cam, i, w, h) {
            const car = race.cars[i];
            const look = cars[i];
            const z = Math.max(0, car.z || 0);
            // A big diesel shakes the whole body while it idles.
            const idle = !reducedMotion() && Math.abs(car.speed || 0) < 8 ? Math.sin(time * 74 + i * 2) * 0.55 : 0;
            const x = look.ix - cam.px + snap(idle * Math.abs(Math.sin(car.a)));
            const y = look.iy - cam.py - snap(z * 0.5) + snap(idle * Math.abs(Math.cos(car.a)));
            if (x < -40 || y < -40 || x > w + 40 || y > h + 40) {
                return;
            }
            const wear = car.damage > 0.6 ? 2 : car.damage > 0.3 ? 1 : 0;
            const image = wear ? batteredFrame(look, carFrame(car.a), wear) : look.frames[carFrame(car.a)];
            // Nothing can hurt this car right now: it blinks, or is simply see-through with reduced motion.
            const safe = (car.hitImmune > 0 || car.ghost > 0) && !(car.whirl > 0);
            const alpha = ctx.globalAlpha;
            if (safe && (reducedMotion() || Math.floor(time * 6) & 1)) {
                ctx.globalAlpha = reducedMotion() ? 0.7 : 0.45;
            }
            if (i === cam.car && !safe) {
                // A thin rim light lifts the player's own car out of dark ground, dust and traffic.
                const color = RTG.COLORS && RTG.COLORS[car.entry.colorId];
                ctx.globalAlpha = 0.5;
                putCentred(ctx, outlineSprite(look, carFrame(car.a), (color && color.light) || '#fff', true, false), x, y);
                ctx.globalAlpha = alpha;
            }
            if (z > 2) {
                const size = Math.round(image.width / (image.hd || 1) * (1 + Math.min(0.5, z / 90)) / 2) * 2;
                ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
            } else {
                putCentred(ctx, image, x, y);
            }
            ctx.globalAlpha = alpha;
            if (car.whirl > 0) {
                drawWhirl(ctx, x, y, i, car);
            }
        }

        // Two comic-strip arcs chase the nose and the tail of a spinning car, longest right behind them.
        function drawWhirl(ctx, x, y, i, car) {
            const look = cars[i];
            for (let end = 0; end < 2; end++) {
                for (let k = 0; k < 9; k++) {
                    const a = car.a + end * Math.PI - look.turning * (0.3 + k * 0.14);
                    const size = k < 3 ? 2 : 1;
                    ctx.fillStyle = k < 3 ? '#fff' : k < 6 ? '#ccd' : '#99b';
                    ctx.fillRect(Math.round(x + Math.cos(a) * 19), Math.round(y + Math.sin(a) * 19), size, size);
                }
            }
        }

        // ---------------------------------------------------------------- weapons

        function isRocket(o) {
            return o.type === 'rocket' || o.type === 'homing';
        }

        function moveObjects(dt) {
            for (let i = blasts.length - 1; i >= 0; i--) {
                blasts[i].age += dt;
                if (blasts[i].age >= BLAST_TIME) {
                    blasts.splice(i, 1);
                }
            }
            if (dt <= 0 || !race.objects) {
                return;
            }
            lastObjects.length = 0;
            for (const o of race.objects) {
                emitHigh = isHigh(o) ? 1 : 0;
                if (emitHigh) {
                    lastObjects.push(o);
                }
                if (!isRocket(o) || !nearAnyView(o.x, o.y)) {
                    continue;
                }
                shove(o.x, o.y, 44, 60);
                const back = 12 + rnd() * 5;
                const x = o.x - Math.cos(o.a) * back;
                const y = o.y - Math.sin(o.a) * back - (o.z || 0);
                puff(x, y, (rnd() - 0.5) * 16, (rnd() - 0.5) * 16 - 4, 0.5 + rnd() * 0.35, rnd() < 0.5 ? '#ccd' : '#99a', 1);
                spawn(FLAME, x, y, -Math.cos(o.a) * 40, -Math.sin(o.a) * 40, 0.12, '#fff', 0, 0, 0);
            }
        }

        // flying: false draws what lies on the road (under the cars), true draws rockets (over them).
        function drawObjects(ctx, cam, w, h, flying, high) {
            const objects = race.objects;
            if (!objects) {
                return;
            }
            const calm = reducedMotion();
            for (let i = 0; i < objects.length; i++) {
                const o = objects[i];
                if (isRocket(o) !== flying || (coverAt.length && isHigh(o) !== !!high)) {
                    continue;
                }
                const x = snap(o.x) - cam.px;
                const y = snap(o.y) - cam.py;
                if (x < -24 || y < -24 || x > w + 24 || y > h + 24) {
                    continue;
                }
                const z = Math.round(o.z || 0);
                const art = RTG.art.weapon(o.type, o.a || 0, Math.floor(time * (flying ? 20 : 6)) + i);
                if (flying) {
                    ctx.fillStyle = 'rgba(8,4,24,0.4)';
                    ctx.fillRect(x - 3, y + 5, 8, 4);
                    ctx.drawImage(art.img, x - art.ox, y - art.oy - z);
                    continue;
                }
                // A drop about to disappear fades in and out for its last two seconds.
                const rules = RTG.HANDLING && RTG.HANDLING.weapons && RTG.HANDLING.weapons[o.type];
                const ending = rules && rules.life - o.age < 2;
                ctx.globalAlpha = ending && (calm || Math.floor(time * 6) & 1) ? 0.45 : 1;
                // The first car through an oil slick carries half of it away
                const scale = o.type === 'oil' && rules && o.r < rules.r ? o.r / rules.r : 1;
                ctx.drawImage(art.img, x - Math.round(art.ox * scale), y - Math.round(art.oy * scale) - z,
                    Math.round(art.img.width * scale), Math.round(art.img.height * scale));
                ctx.globalAlpha = 1;
                // Four corner ticks breathe around a drop: a small, constant pattern that catches the eye at speed.
                const r = Math.round(15 * scale) + (calm ? 0 : Math.floor(time * 5 + i) % 2 * 2);
                for (let k = 0; k < 4; k++) {
                    const sx = k & 1 ? 1 : -1;
                    const sy = k & 2 ? 1 : -1;
                    ctx.fillStyle = '#002';
                    ctx.fillRect(x + sx * r - (sx > 0 ? 3 : 1), y + sy * r - 1, 4, 3);
                    ctx.fillRect(x + sx * r - 1, y + sy * r - (sy > 0 ? 3 : 1), 3, 4);
                    ctx.fillStyle = '#fd2';
                    ctx.fillRect(x + sx * r - (sx > 0 ? 2 : 0), y + sy * r, 3, 1);
                    ctx.fillRect(x + sx * r, y + sy * r - (sy > 0 ? 2 : 0), 1, 3);
                }
            }
        }

        function drawBlasts(ctx, cam) {
            for (const b of blasts) {
                if (!b.high && hiddenAt(cam, b.x, b.y)) {
                    continue;
                }
                const f = Math.min(BLAST_FRAMES - 1, Math.floor(b.age / BLAST_TIME * BLAST_FRAMES));
                ctx.drawImage(blastStrip(), f * BLAST_CELL, 0, BLAST_CELL, BLAST_CELL, b.x - cam.px - (BLAST_CELL >> 1), b.y - cam.py - (BLAST_CELL >> 1) - f, BLAST_CELL, BLAST_CELL);
            }
        }

        function explode(x, y) {
            if (hudOnly) {
                return;
            }
            x = Math.round(x);
            y = Math.round(y);
            // The event has no level, but the shot or mine was seen on its level a moment ago.
            const high = lastObjects.some(function (o) {
                return Math.hypot(o.x - x, o.y - y) < 24;
            });
            emitHigh = high ? 1 : 0;
            if (blasts.length < 12) {
                blasts.push({ x: x, y: y, age: 0, high: high });
            }
            stampScorch(x, y, high);
            shove(x, y, 130, 130);
            burst(14, x, y, 150, SPARK, 0.6, '#fff', 0, 120);
            burst(12, x, y, 110, CLOD, 0.9, '#433', 0, 140);
            burst(5, x, y, 80, CLOD, 0.9, '#99a', 0, 150);
            for (let i = 0; i < 9; i++) {
                const a = rnd() * TAU;
                puff(x + Math.cos(a) * 10, y + Math.sin(a) * 10, Math.cos(a) * 45, Math.sin(a) * 45 - 12, 0.8 + rnd() * 0.5, rnd() < 0.5 ? '#445' : '#667', 2 + (i & 1));
            }
            // Felt by the players who are close to it
            for (let i = 0; i < cars.length; i++) {
                const near = 1 - Math.hypot(race.cars[i].x - x, race.cars[i].y - y) / 110;
                if (near > 0 && isHuman(race.cars[i])) {
                    shakeCar(i, 1 + near * 3);
                }
            }
        }

        // Brackets close in on the player's car, and an arrow on a ring around it points at the missile.
        function drawLockWarning(ctx, cam, view) {
            const car = race.cars[view.car];
            if (!(car.lockedBy >= 0) || car.finished) {
                return;
            }
            let missile = null;
            let nearest = Infinity;
            for (const o of race.objects || []) {
                const d = Math.hypot(o.x - car.x, o.y - car.y);
                if (o.type === 'homing' && (o.target === undefined ? o.owner === car.lockedBy : o.target === view.car) && d < nearest) {
                    nearest = d;
                    missile = o;
                }
            }
            const from = missile || race.cars[car.lockedBy];
            const x = cars[view.car].ix - cam.px;
            const y = cars[view.car].iy - cam.py;
            const on = reducedMotion() || Math.floor(time * 4) % 2 === 0;
            const color = on ? '#f33' : '#fc3';
            const r = 19 + Math.round(clamp(nearest, 0, 240) / 40);
            for (let k = 0; k < 4; k++) {
                const sx = k & 1 ? 1 : -1;
                const sy = k & 2 ? 1 : -1;
                ctx.fillStyle = '#002';
                ctx.fillRect(x + sx * r - (sx > 0 ? 6 : 1), y + sy * r - 1, 8, 4);
                ctx.fillRect(x + sx * r - 1, y + sy * r - (sy > 0 ? 6 : 1), 4, 8);
                ctx.fillStyle = color;
                ctx.fillRect(x + sx * r - (sx > 0 ? 5 : 0), y + sy * r, 7, 2);
                ctx.fillRect(x + sx * r, y + sy * r - (sy > 0 ? 5 : 0), 2, 7);
            }
            if (from) {
                const a = Math.atan2(from.y - car.y, from.x - car.x);
                const cos = Math.cos(a);
                const sin = Math.sin(a);
                for (let pass = 0; pass < 2; pass++) {
                    ctx.fillStyle = pass ? color : '#002';
                    for (let i = 0; i <= 9; i++) {
                        const half = (9 - i) * 0.75;
                        for (let j = -half; j <= half; j++) {
                            const px = Math.round(x + cos * (r + 11 + i) - sin * j);
                            const py = Math.round(y + sin * (r + 11 + i) + cos * j);
                            ctx.fillRect(px - (pass ? 0 : 1), py - (pass ? 0 : 1), pass ? 2 : 4, pass ? 2 : 4);
                        }
                    }
                }
            }
            // The word goes to the side of the car that faces the middle of the view.
            label(ctx, 'MISSILE!', clamp(x, 26, view.w - 26), y > view.h / 2 ? y - r - 24 : y + r + 16, { color: on ? C.white : '#fe9', align: 'center', outline: true });
        }

        // Drawn after the night layer, so they really glow.
        function drawCarLights(ctx, cam, i, w, h) {
            const car = race.cars[i];
            const look = cars[i];
            if (carHidden(cam, car)) {
                return;
            }
            const x = look.ix - cam.px;
            const y = look.iy - cam.py - Math.round(Math.max(0, car.z || 0) * 0.5);
            if (x < -20 || y < -20 || x > w + 20 || y > h + 20) {
                return;
            }
            const cos = Math.cos(car.a);
            const sin = Math.sin(car.a);
            const len = ((car.stats && car.stats.len) || 24) / 2 - 1;
            const wid = ((car.stats && car.stats.wid) || 13) * 0.33;
            for (let side = -1; side <= 1; side += 2) {
                const big = look.braking > 0;
                ctx.fillStyle = big ? '#f42' : '#b11';
                ctx.fillRect(Math.round(x - cos * len - sin * wid * side) - 1, Math.round(y - sin * len + cos * wid * side) - 1, 2, 2);
                ctx.fillStyle = '#ffc';
                ctx.fillRect(Math.round(x + cos * len - sin * wid * side) - 1, Math.round(y + sin * len + cos * wid * side) - 1, 2, 2);
            }
        }

        // ---------------------------------------------------------------- camera

        function updateCamera(cam, view, dt) {
            const car = race.cars[view.car];
            const look = cars[view.car];
            const speed = Math.hypot(car.vx, car.vy);
            const top = (car.stats && car.stats.top) || 200;
            let dx = Math.cos(car.a);
            let dy = Math.sin(car.a);
            if (speed > 30) {
                // In a slide the car goes where the velocity points, not where the nose points.
                const k = Math.min(1, (speed - 30) / 90) * 0.7;
                dx += (car.vx / speed - dx) * k;
                dy += (car.vy / speed - dy) * k;
            }
            const reach = 0.4 + 0.6 * Math.min(1, speed / top);
            let tx = dx * reach * view.w * (view.w < 240 ? 0.32 : 0.25);
            let ty = dy * reach * view.h * 0.27;
            // While the car whirls around, the picture stands still instead of swinging with the nose.
            if (car.whirl > 0 && cam.car === view.car) {
                tx = cam.tx;
                ty = cam.ty;
            }
            cam.tx = tx;
            cam.ty = ty;

            const fresh = cam.car !== view.car || cam.w !== view.w || cam.h !== view.h;
            if (fresh) {
                cam.car = view.car;
                cam.w = view.w;
                cam.h = view.h;
                cam.ax = cam.bx = tx;
                cam.ay = cam.by = ty;
                cam.ox = Math.round(tx);
                cam.oy = Math.round(ty);
                cam.glideX = cam.glideY = 0;
                cam.carX = look.ix;
                cam.carY = look.iy;
                cam.panels = [0, 0, 0, 0, 0, 0];
                cam.low = false;
            }
            // When a stuck car is put back on the road the camera glides there instead of cutting.
            if (Math.abs(look.ix - cam.carX) + Math.abs(look.iy - cam.carY) > 36) {
                cam.glideX += cam.carX - look.ix;
                cam.glideY += cam.carY - look.iy;
            }
            cam.carX = look.ix;
            cam.carY = look.iy;
            const fade = Math.exp(-dt * 7);
            cam.glideX *= fade;
            cam.glideY *= fade;

            // Two low-pass filters in a row start and stop softly.
            const k = 1 - Math.exp(-dt * 5);
            cam.ax += (tx - cam.ax) * k;
            cam.ay += (ty - cam.ay) * k;
            cam.bx += (cam.ax - cam.bx) * k;
            cam.by += (cam.ay - cam.by) * k;
            // The camera sits a whole number of pixels from the car, so the two never jitter against each other.
            if (Math.abs(cam.bx - cam.ox) > 0.7 / zoom) {
                cam.ox = snap(cam.bx);
            }
            if (Math.abs(cam.by - cam.oy) > 0.7 / zoom) {
                cam.oy = snap(cam.by);
            }
            let px = look.ix + cam.ox + snap(cam.glideX) - (view.w >> 1);
            let py = look.iy + cam.oy + snap(cam.glideY) - (view.h >> 1);
            if (look.shake > 0 && !reducedMotion()) {
                px += snap((rnd() - 0.5) * 2 * look.shake);
                py += snap((rnd() - 0.5) * 2 * look.shake);
            }
            cam.px = mapW > view.w ? clamp(px, 0, mapW - view.w) : (mapW - view.w) >> 1;
            cam.py = mapH > view.h ? clamp(py, 0, mapH - view.h) : (mapH - view.h) >> 1;
        }

        // ---------------------------------------------------------------- world picture

        function drawGround(ctx, cam, w, h) {
            const c1 = Math.min(track.w - 1, Math.floor((cam.px + w - 1) / TILE));
            const r1 = Math.min(track.h - 1, Math.floor((cam.py + h - 1) / TILE));
            for (let r = Math.max(0, Math.floor(cam.py / TILE)); r <= r1; r++) {
                for (let c = Math.max(0, Math.floor(cam.px / TILE)); c <= c1; c++) {
                    if (!tileDone[r * track.w + c]) {
                        paintTile(r * track.w + c);
                    }
                }
            }
            const x1 = Math.min(mapW, cam.px + w);
            const y1 = Math.min(mapH, cam.py + h);
            for (let cy = Math.max(0, Math.floor(cam.py / CHUNK)); cy * CHUNK < y1; cy++) {
                for (let cx = Math.max(0, Math.floor(cam.px / CHUNK)); cx * CHUNK < x1; cx++) {
                    // Whole source pixels; the clip region cuts the fraction that sticks out.
                    const left = Math.max(Math.floor(cam.px), cx * CHUNK);
                    const topY = Math.max(Math.floor(cam.py), cy * CHUNK);
                    const sw = Math.min(Math.ceil(x1), (cx + 1) * CHUNK, mapW) - left;
                    const sh = Math.min(Math.ceil(y1), (cy + 1) * CHUNK, mapH) - topY;
                    if (sw > 0 && sh > 0) {
                        ctx.drawImage(chunks[cy * chunkCols + cx].canvas, left - cx * CHUNK, topY - cy * CHUNK, sw, sh, left - cam.px, topY - cam.py, sw, sh);
                    }
                }
            }
        }

        // Cash is drawn after the darkness, so it can be spotted from afar.
        function drawCash(ctx, cam, w, h, high) {
            for (let i = 0; i < race.cash.length; i++) {
                const cash = race.cash[i];
                if (cash.taken || (coverAt.length && !!cash.level !== !!high)) {
                    continue;
                }
                const image = RTG.art.cash(Math.floor(time * 8) + i);
                const x = Math.round(cash.x) - cam.px - (image.width >> 1);
                const y = Math.round(cash.y) - cam.py - (image.height >> 1);
                if (x > -40 && y > -40 && x < w && y < h) {
                    ctx.drawImage(image, x, y);
                }
            }
        }

        function sortCars() {
            for (let i = 1; i < carOrder.length; i++) {
                const id = carOrder[i];
                const key = depth(id);
                let j = i - 1;
                while (j >= 0 && depth(carOrder[j]) > key) {
                    carOrder[j + 1] = carOrder[j];
                    j--;
                }
                carOrder[j + 1] = id;
            }
        }

        // A flying car passes over things that stand in front of it.
        function depth(i) {
            const car = race.cars[i];
            return car.y + 5 + (car.z > 2 ? car.z * 2 : 0);
        }

        function drawStanding(ctx, cam, view) {
            const w = view.w;
            const h = view.h;
            const own = cars[view.car];
            const ownX = own.ix - cam.px;
            const ownY = own.iy - cam.py;
            let next = 0;
            const last = cam.py + h + propUp;
            for (let i = firstFrom(props, 'base', cam.py - propDown); i < props.length && props[i].base < last; i++) {
                const p = props[i];
                while (next < carOrder.length && depth(carOrder[next]) <= p.base) {
                    drawLowCar(ctx, cam, carOrder[next++], w, h);
                }
                const x = p.x - cam.px;
                const y = p.y - cam.py;
                if (x > w || y > h || x + p.img.width < 0 || y + p.img.height < 0) {
                    continue;
                }
                // The player's own car stays visible under a treetop.
                const covers = ownX > x + 2 && ownX < x + p.img.width - 2 && ownY > y - 2 && ownY < y + p.img.height - 6 && depth(view.car) <= p.base;
                if (covers) {
                    ctx.globalAlpha = 0.5;
                }
                if (Math.abs(p.bend) > 0.3) {
                    drawBent(ctx, p, x, y);
                } else {
                    ctx.drawImage(p.img, x, y);
                }
                ctx.globalAlpha = 1;
            }
            while (next < carOrder.length) {
                drawLowCar(ctx, cam, carOrder[next++], w, h);
            }
        }

        // The picture in slices, each one pushed further than the one below: the foot stays put, the top swings.
        function drawBent(ctx, p, x, y) {
            const slice = 4;
            for (let row = 0; row < p.img.height; row += slice) {
                const tall = Math.min(slice, p.img.height - row);
                const up = clamp((p.foot - row) / p.foot, 0, 1);
                ctx.drawImage(p.img, 0, row, p.img.width, tall, x + snap(p.bend * up * up), y + row, p.img.width, tall);
            }
        }

        // Wind of something fast, or the blast of an explosion, at x, y.
        function shove(x, y, reach, force) {
            if (reducedMotion()) {
                return;
            }
            const last = y + reach + 14;
            for (let i = firstFrom(props, 'base', y - reach + 6); i < props.length && props[i].base < last; i++) {
                const p = props[i];
                const near = 1 - Math.hypot(p.midX - x, p.base - 4 - y) / reach;
                if (!p.soft || near <= 0) {
                    continue;
                }
                const push = force * near * p.soft;
                if (Math.abs(p.bendSpeed) < push) {
                    p.bendSpeed = p.midX >= x ? push : -push;
                    if (swaying.indexOf(p) < 0) {
                        swaying.push(p);
                    }
                }
                const leaves = force > 90 && LEAVES[p.type];
                for (let k = 0; leaves && k < 7 * near; k++) {
                    spawn(CLOD, p.midX + (rnd() - 0.5) * 18, p.base, (rnd() - 0.5) * 60, (rnd() - 0.5) * 30, 0.8 + rnd() * 0.5, leaves[k % leaves.length], 0, p.foot * (0.4 + rnd() * 0.5), 30);
                }
            }
        }

        function moveProps(dt) {
            for (let i = swaying.length - 1; i >= 0; i--) {
                const p = swaying[i];
                p.bendSpeed += (-p.bend * 170 - p.bendSpeed * 3.4) * dt;
                p.bend = clamp(p.bend + p.bendSpeed * dt, -7, 7);
                if (Math.abs(p.bend) < 0.2 && Math.abs(p.bendSpeed) < 2) {
                    p.bend = p.bendSpeed = 0;
                    swaying.splice(i, 1);
                }
            }
        }

        // ---------------------------------------------------------------- wreck parts that stay on the track

        // Small pictures of torn metal, rubber and bolts; [length, width] in layout pixels, painted at double resolution.
        function junkSprite(kind, color) {
            const key = kind + color;
            let image = sprites.junk.get(key);
            if (!image) {
                image = makeCanvas(20, 20);
                image.hd = 2;
                const ctx = context(image);
                const box = function (tint, x, y, w, h) {
                    ctx.fillStyle = tint;
                    ctx.fillRect(x, y, w, h);
                };
                if (kind === 0) { // body panel, torn on one side
                    box('#112', 4, 5, 12, 9);
                    box(color, 5, 6, 10, 7);
                    box(shade(color, 0.4), 5, 6, 10, 1);
                    box(shade(color, -0.4), 5, 11, 10, 2);
                    box('#843', 12, 8, 3, 3);
                    box('#112', 14, 6, 2, 2);
                    box('#112', 13, 12, 2, 2);
                } else if (kind === 1) { // bent bumper
                    box('#112', 2, 8, 16, 4);
                    box('#112', 15, 6, 3, 4);
                    box('#99a', 3, 9, 13, 2);
                    box('#dde', 3, 9, 13, 1);
                    box('#99a', 16, 7, 1, 3);
                } else if (kind === 2) { // strip of tyre
                    box('#112', 4, 8, 12, 5);
                    box('#334', 5, 9, 10, 1);
                    box('#112', 3, 10, 3, 5);
                } else if (kind === 3) { // hub cap
                    box('#112', 6, 6, 8, 8);
                    box('#889', 7, 7, 6, 6);
                    box('#eef', 7, 7, 3, 2);
                    box('#223', 9, 9, 2, 2);
                } else { // bolts and glass
                    box('#ccd', 7, 6, 2, 1);
                    box('#8df', 12, 9, 2, 1);
                    box('#aab', 5, 11, 1, 2);
                    box('#def', 9, 13, 1, 1);
                    box('#8df', 13, 14, 1, 1);
                }
                sprites.junk.set(key, image);
            }
            return image;
        }

        function throwJunk(x, y, count, colorId, force) {
            if (hudOnly) {
                return;
            }
            const color = (RTG.COLORS && RTG.COLORS[colorId] && RTG.COLORS[colorId].main) || '#889';
            for (let i = 0; i < count && wreckage.length < 24 && wreckageCount < MAX_WRECKAGE; i++) {
                const a = rnd() * TAU;
                const v = force * (0.4 + rnd() * 0.8);
                const roll = rnd();
                wreckageCount++;
                wreckage.push({ image: junkSprite(roll < 0.22 ? 0 : roll < 0.36 ? 1 : roll < 0.5 ? 2 : roll < 0.6 ? 3 : 4, color), x: x, y: y, z: 4,
                    vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 60 + rnd() * 80, a: rnd() * TAU, spin: (rnd() - 0.5) * 22, high: emitHigh });
            }
        }

        function moveJunk(dt) {
            for (let i = wreckage.length - 1; i >= 0; i--) {
                const j = wreckage[i];
                j.x += j.vx * dt;
                j.y += j.vy * dt;
                j.vz -= 300 * dt;
                j.z += j.vz * dt;
                j.a += j.spin * dt;
                if (j.z > 0) {
                    continue;
                }
                j.z = 0;
                j.vz *= -0.35;
                j.vx *= 0.55;
                j.vy *= 0.55;
                j.spin *= 0.5;
                if (Math.abs(j.vz) < 22) {
                    settleJunk(j);
                    wreckage.splice(i, 1);
                }
            }
        }

        // Lying still it becomes part of the ground picture and costs nothing for the rest of the race.
        function settleJunk(j) {
            const x = Math.round(j.x);
            const y = Math.round(j.y);
            const c = Math.floor(x / TILE);
            const r = Math.floor(y / TILE);
            if (c < 0 || r < 0 || c >= track.w || r >= track.h) {
                return;
            }
            const deck = j.high && deckAt.get(r * track.w + c);
            const target = deck || chunks[Math.floor(r / CHUNK_TILES) * chunkCols + Math.floor(c / CHUNK_TILES)];
            if (!deck) {
                paintTile(r * track.w + c);
            }
            const ctx = target.ctx;
            ctx.save();
            ctx.translate(deck ? x - deck.x : mod(x, CHUNK), deck ? y - deck.y : mod(y, CHUNK));
            ctx.rotate(j.a);
            ctx.globalAlpha = 0.5;
            ctx.fillStyle = '#080412';
            ctx.fillRect(-3, -1, 7, 4);
            ctx.globalAlpha = 0.9;
            ctx.drawImage(j.image, -5, -5, 10, 10);
            ctx.restore();
        }

        function drawJunk(ctx, cam, w, h) {
            for (const j of wreckage) {
                const x = snap(j.x) - cam.px;
                const y = snap(j.y) - cam.py;
                if (x < -12 || y < -12 || x > w + 12 || y > h + 12 || (!j.high && hiddenAt(cam, j.x, j.y))) {
                    continue;
                }
                ctx.fillStyle = 'rgba(8,4,24,0.4)';
                ctx.fillRect(x - 2 + snap(j.z * sun.x * 0.5), y - 1 + snap(j.z * sun.y * 0.5), 5, 3);
                ctx.save();
                ctx.translate(x, y - snap(j.z));
                ctx.rotate(Math.round(j.a / TAU * 16) / 16 * TAU);
                ctx.drawImage(j.image, -5, -5, 10, 10);
                ctx.restore();
            }
        }

        // ---------------------------------------------------------------- coloured light

        function addLight(x, y, color, size, alpha, mirror) {
            lights.push({ x: x, y: y, color: color, size: size, alpha: alpha, mirror: !!mirror });
        }

        // Everything that shines in this frame, once for both views.
        function collectLights() {
            lights.length = 0;
            const wet = track.weather === 'rain';
            const dusk = track.darkNight ? 1 : DAY_MOODS[track.time] ? 0.5 : 0.85;
            if (trainArt && race.train) {
                const c = track.train.crossings[0];
                const lamp = trainLamp();
                if (lamp >= 0) {
                    for (const side of [-1, 1]) {
                        addLight(c.x - c.dx * 34 - 6 + lamp * 12, c.y + side * (track.roadHalf + 17) - 13, '#f32', 90, 0.8 * dusk, true);
                    }
                }
                if (race.train.y > -60 && race.train.y < mapH + 60) {
                    addLight(race.train.x, race.train.y + 45, '#ffd', 150, 0.8 * dusk, true);
                }
            }
            for (const b of blasts) {
                const left = 1 - b.age / BLAST_TIME;
                addLight(b.x, b.y, '#f83', 260, left * dusk, true);
                addLight(b.x, b.y, '#fd8', 120, left * left * dusk, false);
            }
            for (let i = 0; i < cars.length; i++) {
                const car = race.cars[i];
                if (coverAt.length && !isHigh(car) && coverOver(car.x, car.y) === DECK) {
                    continue;
                }
                const cos = Math.cos(car.a);
                const sin = Math.sin(car.a);
                const flutter = 0.8 + 0.2 * Math.sin(time * 23 + i * 5);
                if (car.nitroTime > 0) {
                    addLight(car.x - cos * 22, car.y - sin * 22, '#48f', 110, 0.8 * flutter * dusk, true);
                } else if (car.launch > 0) {
                    addLight(car.x - cos * 18, car.y - sin * 18, '#f93', 84, 0.8 * flutter * dusk, true);
                }
                if (cars[i].flash > 0) {
                    addLight(car.x - cos * 15, car.y - sin * 15, '#f93', 72, 0.7 * dusk, true);
                }
                if (car.damage > 0.88) {
                    addLight(car.x + cos * 6, car.y + sin * 6, '#f62', 72, 0.6 * flutter * dusk, true);
                }
                if (quality > 0) {
                    if (cars[i].braking > 0) {
                        addLight(car.x - cos * 15, car.y - sin * 15, '#f22', 60, 0.65, true);
                    } else {
                        addLight(car.x - cos * 14, car.y - sin * 14, '#b12', 40, 0.5, wet);
                    }
                    if (wet) {
                        addLight(car.x + cos * 15, car.y + sin * 15, '#ffc', 48, 0.3, true);
                    }
                }
            }
            for (const o of race.objects || []) {
                if (isRocket(o)) {
                    addLight(o.x - Math.cos(o.a) * 8, o.y - Math.sin(o.a) * 8, o.type === 'homing' ? '#6f6' : '#fa4', 88, 0.75 * dusk, true);
                }
            }
            for (const f of fires) {
                addLight(f.x, f.y, '#f72', 96, (0.6 + 0.12 * Math.sin(time * 7 + f.x)) * dusk, true);
            }
            for (const f of flares) {
                addLight(f.x, f.y + 6, f.color, 130, (0.62 + 0.1 * Math.sin(time * 9 + f.x)) * dusk, true);
            }
            if (quality > 0) {
                props.forEach(function (p, i) {
                    if (p.type === 'billboard' || p.type === 'tent') {
                        addLight(p.midX, p.base + 4, i & 1 ? '#f2a' : '#2cf', 150, 0.5 * dusk, true);
                    }
                });
            }
        }

        // Drawn over cars and people as well, so an explosion paints them orange. Never white: the road stays readable.
        function drawLights(ctx, cam, w, h) {
            // On snow and ice the same lamp seems twice as bright; without this it would burn out to white.
            const power = { winter: 0.34, alpine: 0.34, desert: 0.5 }[track.theme] || 0.62;
            ctx.globalCompositeOperation = 'lighter';
            ctx.imageSmoothingEnabled = zoom >= 2;
            for (const l of lights) {
                const x = snap(l.x) - cam.px - l.size / 2;
                const y = snap(l.y) - cam.py - l.size / 2;
                if (x < w && y < h && x + l.size > 0 && y + l.size > 0) {
                    ctx.globalAlpha = clamp(l.alpha * power, 0, 1);
                    ctx.drawImage(colorPool(l.color, l.size >> 1), x, y, l.size, l.size);
                }
            }
            ctx.imageSmoothingEnabled = false;
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }

        // Wet road, ice and puddles: every light and every car stands on its head below itself.
        function drawReflections(ctx, cam, w, h) {
            const wet = track.weather === 'rain';
            if (quality < 2) {
                return;
            }
            for (let i = 0; wet && i < cars.length; i++) {
                const car = race.cars[i];
                const x = cars[i].ix - cam.px;
                const y = cars[i].iy - cam.py;
                if (car.surface !== 'asphalt' || isHigh(car) || x < -30 || y < -50 || x > w + 30 || y > h + 30) {
                    continue;
                }
                ctx.save();
                ctx.globalAlpha = 0.26;
                ctx.translate(0, y + 11);
                ctx.scale(1, -1);
                putCentred(ctx, cars[i].frames[carFrame(car.a)], x, -8 + (car.z || 0) * -0.5);
                ctx.restore();
            }
            ctx.globalCompositeOperation = 'lighter';
            for (const l of lights) {
                const x = snap(l.x) - cam.px;
                const y = snap(l.y) - cam.py;
                if (!l.mirror || x < -10 || x > w + 10 || y < -60 || y > h) {
                    continue;
                }
                const surface = RTG.surfaceAt ? RTG.surfaceAt(track, l.x, l.y + 18) : 'asphalt';
                const shine = wet ? (surface === 'asphalt' ? 1 : surface === 'grass' ? 0 : 0.6) : surface === 'ice' ? 0.9 : surface === 'asphalt' ? 0.35 : 0;
                if (shine > 0) {
                    ctx.globalAlpha = clamp(l.alpha * shine, 0, 1);
                    const image = streak(l.color);
                    const wide = 6 + l.size / 14;
                    ctx.drawImage(image, x - wide / 2 + snap(Math.sin(time * 6 + l.x) * 0.7), y + 3, wide, 22 + l.size / 5);
                }
            }
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }

        // An explosion throws the shadows of nearby cars away from itself.
        function drawBlastShadows(ctx, cam, w, h) {
            if (quality < 2) {
                return;
            }
            for (const b of blasts) {
                if (b.age > BLAST_TIME * 0.6) {
                    continue;
                }
                for (let i = 0; i < cars.length; i++) {
                    const dx = race.cars[i].x - b.x;
                    const dy = race.cars[i].y - b.y;
                    const far = Math.hypot(dx, dy);
                    const x = cars[i].ix - cam.px;
                    const y = cars[i].iy - cam.py;
                    if (far < 14 || far > 130 || !!b.high !== isHigh(race.cars[i]) || x < -40 || y < -40 || x > w + 40 || y > h + 40) {
                        continue;
                    }
                    const image = silhouette(cars[i], carFrame(race.cars[i].a));
                    ctx.globalAlpha = 0.3 * (1 - far / 130);
                    for (let k = 1; k <= 5; k++) {
                        putCentred(ctx, image, x + dx / far * k * 5, y + dy / far * k * 5);
                    }
                }
            }
            ctx.globalAlpha = 1;
        }

        function silhouette(look, frame) {
            const key = 'dark' + frame;
            let image = look.outlines[key];
            if (!image) {
                const source = look.frames[frame];
                image = look.outlines[key] = makeCanvas(source.width, source.height);
                image.hd = source.hd;
                const ctx = context(image);
                ctx.drawImage(source, 0, 0);
                ctx.globalCompositeOperation = 'source-in';
                ctx.fillStyle = '#080412';
                ctx.fillRect(0, 0, image.width, image.height);
            }
            return image;
        }

        // Flares in the crowd: a hissing point of light and coloured smoke that drifts over the road.
        function burnFlares(dt) {
            for (const f of flares) {
                if (!nearAnyView(f.x, f.y)) {
                    continue;
                }
                f.emit += dt * (quality > 0 ? 7 : 3);
                while (f.emit >= 1) {
                    f.emit--;
                    emitHigh = 0;
                    puff(f.x + (rnd() - 0.5) * 3, f.y - 2, 10 + rnd() * 16, -16 - rnd() * 12, 1.5 + rnd() * 0.8, shade(f.color, rnd() < 0.5 ? -0.15 : -0.45), 2 + (rnd() < 0.4 ? 1 : 0));
                    if (rnd() < 0.6) {
                        spawn(SPARK, f.x, f.y, (rnd() - 0.5) * 40, (rnd() - 0.5) * 20, 0.35, '#fff', 0, 2, 50);
                    }
                }
            }
        }

        function drawFlares(ctx, cam, w, h) {
            for (const f of flares) {
                const x = Math.round(f.x) - cam.px;
                const y = Math.round(f.y) - cam.py;
                if (x < -8 || y < -8 || x > w + 8 || y > h + 20) {
                    continue;
                }
                ctx.fillStyle = '#112';
                ctx.fillRect(x - 1, y, 3, 9);
                ctx.fillStyle = f.color;
                ctx.fillRect(x - 2, y - 2, 5, 4);
                ctx.fillStyle = '#fff';
                ctx.fillRect(x - 1, y - 2, 3, 3);
            }
        }

        // ---------------------------------------------------------------- quality

        // Beauty goes before speed is lost: a second and a half below about 45 frames a second takes one step down.
        function watchSpeed() {
            const now = performance.now();
            const gap = now - lastFrameAt;
            lastFrameAt = now;
            if (qualityLocked || gap > 250 || race.phase === 'countdown') {
                slowFor = 0;
                return;
            }
            slowFor = clamp(slowFor + (gap > 22 ? gap : -gap * 0.7), 0, 1500);
            if (slowFor >= 1500 && quality > 0) {
                quality--;
                slowFor = 0;
            }
        }

        // Cars on a bridge wait until the bridge is drawn.
        function drawLowCar(ctx, cam, i, w, h) {
            if (!decks.length || !isHigh(race.cars[i])) {
                drawCar(ctx, cam, i, w, h);
            }
        }

        // A home-made banner in the team's colour with the car number, on two sticks. Two frames wave the cloth.
        function bannerSprite(team, wave) {
            const key = team.colorId + '|' + team.text + '|' + wave;
            let banner = sprites.banners.get(key);
            if (!banner) {
                const color = (RTG.COLORS && RTG.COLORS[team.colorId]) || { main: '#d22', dark: '#711', light: '#f87' };
                banner = makeCanvas(28, 20);
                const ctx = context(banner);
                ctx.fillStyle = '#112';
                ctx.fillRect(1, 3, 3, 17);
                ctx.fillRect(24, 3, 3, 17);
                ctx.fillStyle = '#ca7';
                ctx.fillRect(2, 4, 1, 15);
                ctx.fillRect(25, 4, 1, 15);
                for (let x = 0; x < 24; x++) {
                    const dip = Math.round(Math.sin(x / 24 * Math.PI * 2 + wave * Math.PI) * 0.9) + 1;
                    ctx.fillStyle = '#112';
                    ctx.fillRect(2 + x, dip, 1, 13);
                    if (x > 0 && x < 23) {
                        ctx.fillStyle = color.main;
                        ctx.fillRect(2 + x, dip + 1, 1, 11);
                        ctx.fillStyle = color.light;
                        ctx.fillRect(2 + x, dip + 1, 1, 1);
                        ctx.fillStyle = color.dark;
                        ctx.fillRect(2 + x, dip + 11, 1, 1);
                    }
                }
                RTG.art.text(ctx, team.text, 14, 4, { color: '#ffffff', align: 'center', shadow: true });
                sprites.banners.set(key, banner);
            }
            return banner;
        }

        // The better known the team, the more people jump and the more banners are up. Drawn over the painted crowd.
        function drawFans(ctx, cam, w, h) {
            if (!fanLevel || !crowd.length || !teams.length) {
                return;
            }
            const calm = reducedMotion();
            for (let i = firstFrom(crowd, 'y', cam.py - 8); i < crowd.length && crowd[i].y < cam.py + h + 34; i++) {
                const p = crowd[i];
                const x = Math.round(p.x) - cam.px;
                if (x < -20 || x > w + 20) {
                    continue;
                }
                const y = Math.round(p.y) - cam.py;
                const luck = i * 37 % 100;
                const beat = time * 5 + luck;
                if (!calm && luck < fanLevel * 11 && Math.floor(beat) & 1) {
                    ctx.drawImage(p.art.img, x - p.art.ox, y - p.art.oy - 2);
                }
                if (i * 61 % 100 < fanLevel * 5) {
                    const wave = calm ? 0 : Math.floor(time * 3 + luck) & 1;
                    ctx.drawImage(bannerSprite(teams[i % teams.length], wave), x - 14, y - 31);
                }
            }
        }

        // The crowd is part of the ground picture; camera flashes keep it alive.
        function drawCrowdFlashes(ctx, cam, w, h) {
            if (!crowd.length || reducedMotion()) {
                return;
            }
            const beat = Math.floor(time * 12);
            ctx.fillStyle = '#fff';
            for (let i = firstFrom(crowd, 'y', cam.py); i < crowd.length && crowd[i].y < cam.py + h; i++) {
                const x = Math.round(crowd[i].x) - cam.px;
                if (x > 2 && x < w - 2 && (beat * 7 + i * 13) % (211 - fanLevel * 26) === 0) {
                    const y = Math.round(crowd[i].y) - cam.py - 6;
                    ctx.fillRect(x - 2, y, 5, 1);
                    ctx.fillRect(x, y - 2, 1, 5);
                }
            }
        }

        function drawNight(ctx, cam, w, h) {
            const lw = (w >> 1) + 2;
            const lh = (h >> 1) + 2;
            if (!cam.night || cam.night.canvas.width !== lw || cam.night.canvas.height !== lh) {
                cam.night = { canvas: makeCanvas(lw, lh) };
                cam.night.ctx = context(cam.night.canvas);
            }
            const lx = Math.floor(cam.px / 2);
            const ly = Math.floor(cam.py / 2);
            const light = cam.night.ctx;
            light.globalCompositeOperation = 'source-over';
            light.fillStyle = moodOf(track).land;
            light.fillRect(0, 0, lw, lh);
            const cell = MOOD_CELL / 2;
            light.imageSmoothingEnabled = true;
            light.drawImage(ambient, -lx, -ly, ambient.width * cell, ambient.height * cell);
            light.imageSmoothingEnabled = false;
            if (cam.roof > 0) {
                const half = track.roadHalf + 6;
                light.save();
                light.beginPath();
                for (const p of roofs) {
                    const along = track.grid[p.r * track.w + p.c].dirs & 2;
                    const x = p.c * TILE + (along ? 0 : TILE / 2 - half);
                    const y = p.r * TILE + (along ? TILE / 2 - half : 0);
                    light.rect((x >> 1) - lx, (y >> 1) - ly, along ? TILE / 2 : half, along ? half : TILE / 2);
                }
                light.clip();
                light.globalAlpha = cam.roof;
                light.fillStyle = '#23264c';
                light.fillRect(0, 0, lw, lh);
                light.globalCompositeOperation = 'lighter';
                // The wall lamps light the tunnel only, never the land outside its walls.
                const pool = smallPool();
                for (const lamp of tunnelLamps) {
                    if (Math.abs(lamp.x - cam.px - w / 2) > w / 2 + 48 || Math.abs(lamp.y - cam.py - h / 2) > h / 2 + 48) {
                        continue;
                    }
                    light.drawImage(pool, (lamp.x >> 1) - lx - (pool.width >> 1), (lamp.y >> 1) - ly - (pool.height >> 1));
                }
                light.restore();
            }
            light.globalCompositeOperation = 'lighter';
            const stamp = function (image, x, y) {
                const half = image.width >> 1;
                x = Math.round(x / 2) - lx - half;
                y = Math.round(y / 2) - ly - half;
                if (x < lw && y < lh && x + image.width > 0 && y + image.height > 0) {
                    light.drawImage(image, x, y);
                }
            };
            for (const lamp of lamps) {
                stamp(lampPool(), lamp.x + (lamp.stand ? lamp.stand.bend * 3 : 0), lamp.y);
            }
            for (let i = 0; i < cars.length; i++) {
                if (carHidden(cam, race.cars[i])) {
                    continue;
                }
                if (!DAY_MOODS[track.time] || track.weather === 'rain') {
                    stamp(headlight(carFrame(race.cars[i].a)), cars[i].ix, cars[i].iy);
                }
            }
            for (const o of race.objects || []) {
                if (!isHigh(o) && hiddenAt(cam, o.x, o.y)) {
                    continue;
                }
                stamp(smallPool(), Math.round(o.x), Math.round(o.y));
            }
            // Corner boards throw the light back, like real ones.
            for (const board of boards) {
                stamp(smallPool(), board.midX, board.base - 12);
            }
            for (const hazard of track.hazards || []) {
                if (hazard.type === 'oil') {
                    stamp(smallPool(), hazard.x, hazard.y);
                }
            }
            for (const b of blasts) {
                if (b.age < BLAST_TIME * 0.7) {
                    stamp(b.age < BLAST_TIME * 0.4 ? lampPool() : smallPool(), b.x, b.y);
                }
            }
            ctx.globalCompositeOperation = 'multiply';
            // Light may be soft, only things have hard edges.
            ctx.imageSmoothingEnabled = zoom >= 2;
            ctx.drawImage(cam.night.canvas, lx * 2 - cam.px, ly * 2 - cam.py, lw * 2, lh * 2);
            ctx.imageSmoothingEnabled = false;
            ctx.globalCompositeOperation = 'source-over';
        }

        function drawWeather(ctx, cam, w, h) {
            const kind = track.weather;
            if (!kind) {
                return;
            }
            const count = Math.min(160, Math.round(w * h / (kind === 'rain' ? 900 : 1100)));
            if (kind === 'dust') {
                ctx.fillStyle = 'rgba(120,64,40,0.14)';
                ctx.fillRect(0, 0, w, h);
            }
            for (let i = 0; i < count; i++) {
                const near = i % 3 === 0;
                const s = i * 3;
                const depthScale = near ? 1.25 : 1;
                const phase = weatherSeeds[s + 2];
                if (kind === 'snow') {
                    const sway = Math.sin(time * 1.7 + phase * 40) * 6;
                    const x = mod(weatherSeeds[s] * w + time * (near ? -26 : -16) + sway - cam.px * depthScale, w);
                    const y = mod(weatherSeeds[s + 1] * h + time * (near ? 62 : 38) * (0.8 + phase * 0.4) - cam.py * depthScale, h);
                    ctx.fillStyle = near ? '#fff' : '#cde';
                    ctx.fillRect(snap(x), snap(y), near ? 2 : 1, near ? 2 : 1);
                } else if (kind === 'rain') {
                    if (i % 5 === 4) {
                        // Drops landing on the ground
                        const beat = time * 3 + phase * 7;
                        const spot = Math.floor(beat) * 37.7;
                        const gx = mod(weatherSeeds[s] * w + spot * 3 - cam.px, w) | 0;
                        const gy = mod(weatherSeeds[s + 1] * h + spot * 5 - cam.py, h) | 0;
                        const size = 1 + Math.floor((beat % 1) * 3);
                        ctx.fillStyle = '#9bd';
                        ctx.fillRect(gx - size, gy, 1, 1);
                        ctx.fillRect(gx + size, gy, 1, 1);
                        ctx.fillRect(gx, gy - 1, 1, 1);
                        continue;
                    }
                    const x = mod(weatherSeeds[s] * w - time * 120 - cam.px * depthScale, w);
                    const y = mod(weatherSeeds[s + 1] * h + time * (near ? 460 : 380) - cam.py * depthScale, h);
                    ctx.fillStyle = near ? '#bdf' : '#79b';
                    ctx.fillRect(x, y, 1, 4);
                    ctx.fillRect(x - 1, y + 4, 1, near ? 4 : 2);
                } else {
                    const x = mod(weatherSeeds[s] * w - time * (near ? 260 : 170) * (0.7 + phase * 0.6) - cam.px * depthScale, w);
                    const y = mod(weatherSeeds[s + 1] * h + Math.sin(time * 1.3 + phase * 30) * 8 - cam.py * depthScale, h);
                    if (i % 9 === 0) {
                        ctx.drawImage(puffStrip('#eb8'), 4 * PUFF_CELL * PUFF_FINE, 2 * PUFF_CELL * PUFF_FINE, PUFF_CELL * PUFF_FINE, PUFF_CELL * PUFF_FINE, x - PUFF_HALF, y - PUFF_HALF, PUFF_CELL, PUFF_CELL);
                    } else {
                        ctx.fillStyle = near ? '#fda' : '#da6';
                        ctx.fillRect(x, y, near ? 5 : 3, 1);
                    }
                }
            }
        }

        function seenX(cam, x) {
            return cam.place ? Math.round((x - cam.place.x) * cam.place.scale) : Math.round(x) - cam.px;
        }

        function seenY(cam, y) {
            return cam.place ? Math.round((y - cam.place.y) * cam.place.scale) : Math.round(y) - cam.py;
        }

        function drawLabels(ctx, cam, view) {
            const waiting = race.phase === 'countdown';
            const humans = race.cars.filter(isHuman).length;
            for (let i = 0; i < cars.length; i++) {
                const car = race.cars[i];
                if (!isHuman(car) || !(waiting || (humans > 1 && i !== view.car))) {
                    continue;
                }
                const x = seenX(cam, car.x);
                const bob = waiting && !reducedMotion() ? Math.floor(time * 4) % 2 : 0;
                let y = seenY(cam, car.y) - (cam.place ? 36 : 30) - bob - Math.round((car.z || 0) * 0.5);
                const cut = cars[view.car].cut;
                if (cut && y < 74 && x > view.w - cutWidth(cutWords(cut)) - 14) {
                    y += cam.place ? 62 : 52; // below the car while the plate for corner cuts covers its place
                }
                if (x < 0 || x > view.w || y < 0 || y > view.h) {
                    continue;
                }
                const color = (RTG.COLORS && RTG.COLORS[car.entry.colorId] && RTG.COLORS[car.entry.colorId].light) || C.white;
                label(ctx, 'P' + car.entry.human, x, y, { color: C.white, align: 'center' });
                ctx.fillStyle = '#113';
                ctx.fillRect(x - 4, y + 9, 9, 3);
                ctx.fillRect(x - 2, y + 12, 5, 2);
                ctx.fillStyle = color;
                ctx.fillRect(x - 3, y + 9, 7, 1);
                ctx.fillRect(x - 2, y + 10, 5, 1);
                ctx.fillRect(x - 1, y + 11, 3, 1);
                ctx.fillRect(x, y + 12, 1, 1);
            }
            for (const f of floaters) {
                const x = seenX(cam, f.x);
                const y = seenY(cam, f.y) - Math.round(f.age * 26) - 14;
                if (x > -10 && x < view.w + 10 && y > -20 && y < view.h) {
                    // Kept clear of the edges and of the panels along the top
                    label(ctx, f.text, clamp(x, 24, view.w - 24), Math.max(48, y), { color: f.color, align: 'center', outline: true });
                }
            }
        }

        function isHuman(car) {
            return !!car.entry.human;
        }

        // ---------------------------------------------------------------- HUD

        // Text that changes rarely is kept as an image. The cache is emptied when full, so it cannot grow.
        function label(ctx, str, x, y, options) {
            const o = options || {};
            const scale = o.scale || 1;
            const font = o.font || 'small';
            const key = str + '|' + (o.color || '') + '|' + scale + '|' + font + '|' + (o.gradient || '') + (o.outline ? '|o' : '');
            let entry = sprites.text.get(key);
            if (!entry) {
                if (sprites.text.size > 240) {
                    sprites.text.clear();
                }
                const width = Math.ceil(RTG.art.textWidth(str, { scale: scale, font: font }));
                const canvas = makeCanvas(width + 4 * scale, (font === 'big' ? 24 : 12) * scale);
                if (o.outline) {
                    // Ink on all sides, so the word reads on sand, snow and smoke alike
                    for (let k = 0; k < 9; k++) {
                        RTG.art.text(context(canvas), str, k % 3, Math.floor(k / 3), { color: '#000011', font: font, align: 'left' });
                    }
                }
                RTG.art.text(context(canvas), str, scale, scale, {
                    color: o.color || C.white, scale: scale, font: font, gradient: o.gradient, shadow: true, align: 'left'
                });
                entry = { canvas: canvas, width: width, pad: scale };
                sprites.text.set(key, entry);
            }
            const left = o.align === 'center' ? x - (entry.width >> 1) : o.align === 'right' ? x - entry.width : x;
            ctx.drawImage(entry.canvas, left - entry.pad, y - entry.pad);
            return entry.width;
        }

        // Dark well in a bevelled steel frame, bolted to the screen: it reads the same on snow and tarmac. On a fine screen
        // the frame gets brushed steel, scratches, rust and screws.
        function panel(ctx, x, y, w, h) {
            const fine = Math.max(1, Math.min(4, Math.round(zoom)));
            const key = w + 'x' + h + '@' + fine;
            let image = sprites.frames.get(key);
            if (!image) {
                if (sprites.frames.size > 40) {
                    sprites.frames.clear();
                }
                image = makeCanvas((w + 4) * fine, (h + 4) * fine);
                const p = context(image);
                const W = w * fine;
                const H = h * fine;
                const box = function (color, bx, by, bw, bh) {
                    p.fillStyle = color;
                    p.fillRect(bx, by, bw, bh);
                };
                box('rgba(4,2,16,0.4)', 2 * fine, 2 * fine, W, H);
                box('#001', 0, 0, W, H);
                if (fine === 1) {
                    box('#99b', 1, 1, w - 2, 1);
                    box('#99b', 1, 1, 1, h - 2);
                    box('#446', 1, h - 2, w - 2, 1);
                    box('#446', w - 2, 2, 1, h - 3);
                    box('#112', 2, 2, w - 4, h - 4);
                } else {
                    const rim = 2 * fine;
                    for (let row = 1; row < H - 1; row++) {
                        const k = row / H;
                        const v = Math.round(150 - k * 78 + (row * 7 % 5) * 4);
                        box('rgb(' + v + ',' + v + ',' + (v + 16) + ')', 1, row, W - 2, 1);
                    }
                    box('#dde', 1, 1, W - 2, 1);
                    box('#bbc', 1, 1, 1, H - 2);
                    box('#334', 1, H - 2, W - 2, 1);
                    box('#334', W - 2, 1, 1, H - 2);
                    // Rust creeps in from the lower corners
                    for (let i = 0; i < W / 5; i++) {
                        const rx = (i * 29 + w * 7) % W;
                        box(i & 1 ? 'rgba(150,70,30,0.55)' : 'rgba(90,40,20,0.5)', rx, H - 1 - rim + i % rim, 1 + i % 4, 1);
                    }
                    box('#001', rim, rim, W - rim * 2, H - rim * 2);
                    box('#0c0d1a', rim + 1, rim + 1, W - rim * 2 - 2, H - rim * 2 - 2);
                    box('#070812', rim + 1, rim + 1, W - rim * 2 - 2, fine);
                    for (let row = rim + fine; row < H - rim - 1; row += fine) {
                        box('rgba(120,140,220,0.05)', rim + 1, row, W - rim * 2 - 2, 1);
                    }
                    box('#445', rim + 1, H - rim - 1, W - rim * 2 - 1, 1);
                    // Screws in the corners
                    for (let k = 0; k < 4; k++) {
                        const sx = k & 1 ? W - rim - fine : fine;
                        const sy = k & 2 ? H - rim - fine : fine;
                        const size = fine + 1;
                        box('#112', sx - 1, sy - 1, size + 2, size + 2);
                        box('#99a', sx, sy, size, size);
                        box('#eef', sx, sy, size - 1, 1);
                        box('#334', sx, sy + (size >> 1), size, 1);
                    }
                }
                image.fine = fine;
                sprites.frames.set(key, image);
            }
            ctx.drawImage(image, x, y, image.width / fine, image.height / fine);
        }

        // Raised plate: cut corners, light from the top left, four bands of steel with a checkerboard row between them.
        function plate(ctx, x, y, w, h, alarm) {
            const key = w + 'x' + h + (alarm || '');
            let image = sprites.plates.get(key);
            if (!image) {
                if (sprites.plates.size > 40) {
                    sprites.plates.clear();
                }
                image = makeCanvas(w, h);
                const p = context(image);
                const face = alarm === 'warn' ? ['#b81', '#a71', '#851', '#740'] : alarm ? ['#d43', '#c32', '#a22', '#911'] : ['#668', '#557', '#446', '#445'];
                const box = function (color, bx, by, bw, bh) {
                    p.fillStyle = color;
                    p.fillRect(bx, by, bw, bh);
                };
                box('#001', 1, 0, w - 2, h);
                box('#001', 0, 1, w, h - 2);
                const inner = h - 4;
                for (let row = 0; row < inner; row++) {
                    const band = Math.min(3, Math.floor(row * 4 / inner));
                    box(face[band], 2, 2 + row, w - 4, 1);
                    if (band < 3 && Math.floor((row + 1) * 4 / inner) > band) {
                        for (let i = 2 + (row & 1); i < w - 2; i += 2) {
                            box(face[band + 1], i, 2 + row, 1, 1);
                        }
                    }
                }
                box(alarm ? '#600' : '#334', 2, h - 3, w - 4, 1);
                box(alarm ? '#400' : '#223', 1, h - 2, w - 2, 1);
                box(alarm ? '#400' : '#223', w - 2, 1, 1, h - 2);
                box(alarm ? '#f87' : '#aac', 1, 1, w - 2, 1);
                box(alarm ? '#f87' : '#aac', 1, 1, 1, h - 2);
                sprites.plates.set(key, image);
            }
            ctx.drawImage(image, x, y);
        }

        // Face of an old pressure gauge: brass rim with screws, scratched black dial, cream marks and a red zone.
        // The needle travels 270 degrees, from bottom left over the top to bottom right.
        function dial(radius, redFrom, marks) {
            const fine = Math.max(1, Math.min(4, Math.round(zoom)));
            const key = 'dial' + radius + '|' + redFrom + '@' + fine;
            let image = sprites.frames.get(key);
            if (!image) {
                const size = (radius * 2 + 2) * fine;
                image = makeCanvas(size, size);
                image.hd = fine;
                const ctx = context(image);
                const data = ctx.createImageData(size, size);
                const mid = size / 2;
                for (let y = 0; y < size; y++) {
                    for (let x = 0; x < size; x++) {
                        const dx = (x + 0.5 - mid) / fine;
                        const dy = (y + 0.5 - mid) / fine;
                        const d = Math.hypot(dx, dy);
                        if (d > radius + 0.6) {
                            continue;
                        }
                        const light = -(dx + dy) / (radius * 1.4);
                        const grain = ((x * 13 + y * 29) % 7 - 3) * 2;
                        let rgb;
                        if (d > radius - 0.4) {
                            rgb = [8, 6, 12];
                        } else if (d > radius - 2.2) {
                            const k = 118 + light * 84 + grain;
                            rgb = [k * 1.12, k * 0.8, k * 0.42];
                        } else if (d > radius - 2.9) {
                            rgb = [6, 5, 10];
                        } else {
                            const k = 17 + light * 6 + grain * 0.4 + (Math.abs(dx - dy * 0.6 + 3) < 0.3 ? 12 : 0);
                            rgb = [k * 1.1, k, k * 1.2];
                            const turn = mod(Math.atan2(dy, dx) - Math.PI * 0.75, TAU) / (Math.PI * 1.5);
                            const step = turn * marks;
                            const off = Math.abs(step - Math.round(step)) / marks * Math.PI * 1.5 * d;
                            if (turn <= 1.01 && d > radius - 5.4) {
                                if (redFrom < 1 && turn >= redFrom && d > radius - 4) {
                                    rgb = [190, 34, 24];
                                }
                                if (off < 0.45) {
                                    rgb = [226, 210, 172];
                                }
                            }
                        }
                        const i = (y * size + x) * 4;
                        data.data[i] = rgb[0];
                        data.data[i + 1] = rgb[1];
                        data.data[i + 2] = rgb[2];
                        data.data[i + 3] = 255;
                    }
                }
                ctx.putImageData(data, 0, 0);
                sprites.frames.set(key, image);
            }
            return image;
        }

        function gauge(ctx, x, y, radius, value, redFrom, marks) {
            putCentred(ctx, dial(radius, redFrom, marks), x, y);
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(Math.PI * (0.75 + 1.5 * clamp(value, 0, 1)));
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(-2, 0.4, radius - 1.5, 1.6);
            ctx.fillStyle = '#f53';
            ctx.fillRect(-3, -0.7, radius - 0.5, 1.4);
            ctx.fillStyle = '#fc9';
            ctx.fillRect(0, -0.7, radius - 4, 0.5);
            ctx.restore();
            ctx.fillStyle = '#112';
            ctx.fillRect(x - 2, y - 2, 4, 4);
            ctx.fillStyle = '#ca7';
            ctx.fillRect(x - 1.3, y - 1.3, 2.6, 2.6);
        }

        function segments(ctx, x, y, count, lit, colorAt) {
            for (let i = 0; i < count; i++) {
                ctx.fillStyle = i < lit ? colorAt(i) : '#223';
                ctx.fillRect(x + i * 4, y, 3, 4);
                if (zoom >= 2) {
                    // A lit segment has a hot top edge and a shaded foot, like a small lamp behind glass.
                    ctx.fillStyle = i < lit ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.07)';
                    ctx.fillRect(x + i * 4, y, 3, 1 / zoom);
                    ctx.fillStyle = 'rgba(0,0,20,0.35)';
                    ctx.fillRect(x + i * 4, y + 3, 3, 1);
                }
            }
        }

        function getMinimap(maxW, maxH, big) {
            const key = maxW + 'x' + maxH + (big ? 'big' : '');
            let map = minimaps.get(key);
            if (map) {
                return map;
            }
            // Fit the road itself, not the whole map with its empty borders.
            const all = track.path.concat(track.joker ? track.joker.path : []);
            let c0 = Infinity;
            let r0 = Infinity;
            let c1 = 0;
            let r1 = 0;
            for (const p of all) {
                c0 = Math.min(c0, p.c);
                c1 = Math.max(c1, p.c);
                r0 = Math.min(r0, p.r);
                r1 = Math.max(r1, p.r);
            }
            const step = Math.max(2, Math.floor(Math.min((maxW - 8) / (c1 - c0 + 1), (maxH - 8) / (r1 - r0 + 1))));
            // On the largest maps neighbouring roads would melt together, so the line gets thinner.
            const road = big ? Math.min(6, Math.max(3, step >> 1)) : step < 4 ? 1 : 2;
            const rim = road + (big ? 4 : 2);
            const w = (c1 - c0 + 1) * step + 8;
            const h = (r1 - r0 + 1) * step + 8;
            const canvas = makeCanvas(w, h);
            const ctx = context(canvas);
            const at = function (p) {
                return { x: 4 + Math.floor((p.c - c0 + 0.5) * step), y: 4 + Math.floor((p.r - r0 + 0.5) * step) };
            };
            const route = function (points, closed, color, width) {
                ctx.fillStyle = color;
                for (let i = closed ? 0 : 1; i < points.length; i++) {
                    const a = at(points[i]);
                    const b = at(points[(i + points.length - 1) % points.length]);
                    ctx.fillRect(Math.min(a.x, b.x) - (width >> 1), Math.min(a.y, b.y) - (width >> 1), Math.abs(a.x - b.x) + width, Math.abs(a.y - b.y) + width);
                }
            };
            route(track.path, true, '#114', rim);
            if (track.joker) {
                const detour = [track.path[track.joker.from]].concat(track.joker.path, [track.path[track.joker.to]]);
                route(detour, false, '#114', rim);
                route(detour, false, '#d80', road);
            }
            route(track.path, true, '#bbd', road);
            // Tunnels are dashed, and a bridge cuts through the road below it.
            const special = function (points, color) {
                for (let i = 0; i < points.length; i++) {
                    const p = points[i];
                    const tile = track.grid[p.r * track.w + p.c];
                    const over = p.level && tile.over;
                    if (!over && !(tile.tunnel && !p.level)) {
                        continue;
                    }
                    const dirs = (over || tile).dirs;
                    const q = at(p);
                    const half = step >> 1;
                    const flat = dirs & 2;
                    if (over) {
                        const gap = Math.max(1, road >> 1) + (big ? 3 : 1);
                        ctx.fillStyle = '#114';
                        ctx.fillRect(q.x - (flat ? half : gap), q.y - (flat ? gap : half), flat ? step : gap * 2, flat ? gap * 2 : step);
                        ctx.fillStyle = color;
                        ctx.fillRect(q.x - (flat ? half : road >> 1), q.y - (flat ? road >> 1 : half), flat ? step : road, flat ? road : step);
                    } else {
                        const cut = Math.max(1, step >> 2);
                        ctx.fillStyle = '#114';
                        ctx.fillRect(q.x - (flat ? cut : road >> 1), q.y - (flat ? road >> 1 : cut), flat ? cut * 2 : road, flat ? road : cut * 2);
                    }
                }
            };
            special(track.path, '#fff');
            if (track.joker) {
                special(track.joker.path, '#d80');
            }
            if (track.train) {
                const x = 4 + Math.floor((track.train.x / TILE - c0) * step);
                for (let y = 1; y < h - 1; y += 2) {
                    ctx.fillStyle = y % 4 === 1 ? '#c96' : '#643';
                    ctx.fillRect(x - 1, y, 2, 1);
                }
            }
            const line = at(track.path[track.start.index]);
            const across = Math.abs(Math.cos(track.start.angle)) > 0.5;
            ctx.fillStyle = '#fff';
            const reach = big ? 7 : 3;
            if (big) {
                ctx.fillStyle = '#f33';
            }
            ctx.fillRect(line.x - (across ? 1 : reach), line.y - (across ? reach : 1), across ? 2 : reach * 2, across ? reach * 2 : 2);
            map = { canvas: canvas, w: w, h: h, scale: step / TILE, left: c0 * TILE - 4 / step * TILE, top: r0 * TILE - 4 / step * TILE };
            minimaps.set(key, map);
            return map;
        }

        function drawMinimap(ctx, map, x, y, own, big) {
            if (!big) {
                panel(ctx, x, y, map.w, map.h);
            }
            ctx.globalAlpha = big ? 0.7 : 1;
            ctx.drawImage(map.canvas, x, y);
            ctx.globalAlpha = 1;
            const train = race.train;
            if (train && train.on) {
                const a = clamp(Math.round((train.y - train.length - map.top) * map.scale), 1, map.h - 1);
                const b = clamp(Math.round((train.y - map.top) * map.scale), 1, map.h - 1);
                ctx.fillStyle = '#f43';
                ctx.fillRect(x + Math.round((train.x - map.left) * map.scale) - 1, y + a, 3, b - a);
            }
            const dot = function (i, size) {
                const car = race.cars[i];
                const dx = x + clamp(Math.round((car.x - map.left) * map.scale), 2, map.w - 3);
                const dy = y + clamp(Math.round((car.y - map.top) * map.scale), 2, map.h - 3);
                const color = RTG.COLORS && RTG.COLORS[car.entry.colorId];
                const half = size >> 1;
                ctx.fillStyle = i === own ? '#fff' : '#002';
                ctx.fillRect(dx - half - 1, dy - half - 1, size + 2, size + 2);
                ctx.fillStyle = (color && color.main) || '#fff';
                ctx.fillRect(dx - half, dy - half, size, size);
            };
            for (let i = 0; i < race.cars.length; i++) {
                if (!isHuman(race.cars[i])) {
                    dot(i, big ? 4 : 2);
                }
            }
            for (let i = 0; i < race.cars.length; i++) {
                if (isHuman(race.cars[i]) && i !== own) {
                    dot(i, big ? 6 : 3);
                }
            }
            dot(own, big ? 6 : 3);
        }

        function arrow(ctx, x, y, up, color) {
            ctx.fillStyle = '#113';
            ctx.fillRect(x - 1, y - 1, 11, 9);
            ctx.fillStyle = color;
            for (let i = 0; i < 5; i++) {
                const row = up ? i : 4 - i;
                ctx.fillRect(x + 4 - i, y + row, 1 + i * 2, 1);
            }
            ctx.fillRect(x + 3, up ? y + 5 : y - 1, 3, 2);
        }

        // Panels sit in the corners. If the car itself drives into a corner, that panel slides out of the picture.
        function slide(cam, slot, x, y, w, h, carX, carY, dt) {
            const inside = carX > x - 14 && carX < x + w + 14 && carY > y - 13 && carY < y + h + 13;
            const step = dt * 6;
            cam.panels[slot] = clamp(cam.panels[slot] + (inside ? step : -step), 0, 1);
            return Math.round(cam.panels[slot] * (h + 8));
        }

        // Selected front and rear weapon with shots left. It fits the gap between dashboard and minimap even at 160 px.
        function drawAmmo(ctx, x, y, car, look) {
            const rows = [];
            for (const id of [car.front, car.rear]) {
                if (id) {
                    rows.push(id);
                }
            }
            const empty = look.emptyFlash > 0;
            if (!rows.length && !empty) {
                return;
            }
            const height = Math.max(1, rows.length) * 17 + 3;
            const top = y - height;
            panel(ctx, x, top, 25, height);
            if (empty || look.ammoFlash > 0) {
                ctx.fillStyle = empty ? C.red : C.yellow;
                ctx.fillRect(x, top, 25, 1);
                ctx.fillRect(x, y - 1, 25, 1);
                ctx.fillRect(x, top, 1, height);
                ctx.fillRect(x + 24, top, 1, height);
            }
            if (!rows.length) {
                label(ctx, '-0-', x + 4, top + 6, { color: C.red });
            }
            for (let i = 0; i < rows.length; i++) {
                const left = (car.ammo && car.ammo[rows[i]]) || 0;
                ctx.drawImage(RTG.art.icon(rows[i]), x + 1, top + 2 + i * 17, 16, 16);
                label(ctx, String(Math.min(9, left)), x + 18, top + 7 + i * 17, { color: left > 1 ? C.white : C.orange });
            }
        }

        function drawHud(ctx, cam, view, dt, viewIndex) {
            const w = view.w;
            const h = view.h;
            const car = race.cars[view.car];
            const look = cars[view.car];
            const carX = look.ix - cam.px;
            const carY = look.iy - cam.py;
            const blink = reducedMotion() || Math.floor(time * 4) % 2 === 0;
            const laps = race.laps || track.laps;
            const lapNumber = clamp((car.lap || 0) + 1, 1, laps);

            // Position, top left; beside the map and pause buttons of a touch screen
            const left = RTG.raceHud && RTG.raceHud.pads ? 80 : 0;
            const position = clamp(look.shownPosition, 1, 8);
            let y = 4 - slide(cam, 0, left, 0, 58, 40, carX, carY, dt);
            if (y > -40) {
                panel(ctx, left + 3, y - 1, 46, 35);
                const changed = look.changeFor > 0;
                const color = changed && blink ? (look.change > 0 ? C.green : C.red) : position === 1 ? C.yellow : C.white;
                const width = label(ctx, String(position), left + 7, y + 1, { font: 'big', scale: 2, color: color });
                label(ctx, ORDINALS[position], left + 9 + width, y + 2, { color: color });
                if (changed) {
                    arrow(ctx, left + 10 + width, y + 15, look.change > 0, look.change > 0 ? C.green : C.red);
                } else {
                    label(ctx, '/' + race.cars.length, left + 9 + width, y + 14, { color: C.grey });
                }
            }

            // Whose view this is, as a tag under the position
            if (y > -40 && car.entry.human && race.cars.filter(isHuman).length > 1) {
                const own = RTG.COLORS && RTG.COLORS[car.entry.colorId];
                panel(ctx, 3, y + 34, 21, 13);
                label(ctx, 'P' + car.entry.human, 14, y + 37, { color: own && own.light || C.white, align: 'center' });
            }

            // Lap and times, top right
            const hasJoker = !!track.joker;
            const boxW = 60;
            const boxH = hasJoker ? 41 : 31;
            y = 3 - slide(cam, 1, w - boxW - 3, 3, boxW, boxH, carX, carY, dt);
            if (y > -boxH) {
                const x = w - boxW - 3;
                panel(ctx, x, y, boxW, boxH);
                label(ctx, 'LAP', x + 4, y + 3, { color: C.grey });
                label(ctx, lapNumber + '/' + laps, x + boxW - 4, y + 3, { color: lapNumber === laps ? C.yellow : C.white, align: 'right' });
                const clock = car.finished ? car.finishTime : race.time;
                RTG.art.text(ctx, formatTime(clock || 0, car.finished ? 2 : 1), x + boxW - 4, y + 12, { color: C.white, align: 'right', shadow: true });
                label(ctx, 'B', x + 4, y + 21, { color: C.cyan });
                const added = penaltyText(car.cutPenalty);
                if (added) {
                    const wide = RTG.art.textWidth(added) + 6;
                    plate(ctx, x - wide + 1, y + 9, wide, 13, 'alarm');
                    label(ctx, added, x - wide + 4, y + 11, { color: C.white });
                }
                label(ctx, car.bestLap > 0 && isFinite(car.bestLap) ? formatTime(car.bestLap, 2) : '-:--.--', x + boxW - 4, y + 21, { color: C.cyan, align: 'right' });
                if (hasJoker) {
                    const late = !car.jokerDone && lapNumber === laps && !car.finished;
                    label(ctx, 'JOKER', x + 4, y + 31, { color: car.jokerDone ? C.green : late && !blink ? C.red : C.orange });
                    if (car.jokerDone) {
                        ctx.fillStyle = C.green;
                        for (let i = 0; i < 8; i++) {
                            ctx.fillRect(x + boxW - 13 + i, y + 34 + (i < 3 ? i : 4 - i), 1, 2);
                        }
                    } else {
                        ctx.fillStyle = late && !blink ? C.red : C.orange;
                        ctx.fillRect(x + boxW - 11, y + 32, 6, 6);
                        ctx.fillStyle = '#113';
                        ctx.fillRect(x + boxW - 10, y + 33, 4, 4);
                    }
                }
            }

            // The other player is home: this many seconds are left. Below the lap panel, where the eye looks for time.
            const chased = race.phase === 'racing' && race.timeLeft > 0 && !car.finished;
            if (chased) {
                const under = 3 + boxH + 2;
                y = under - slide(cam, 5, w - boxW - 3, under, boxW, 34, carX, carY, dt) * 2;
                const hurry = race.timeLeft <= 10;
                panel(ctx, w - boxW - 3, y, boxW, 34);
                label(ctx, 'TIME LEFT', w - 3 - (boxW >> 1), y + 5, { color: hurry && blink ? C.red : C.orange, align: 'center' });
                label(ctx, String(Math.ceil(race.timeLeft)), w - 3 - (boxW >> 1), y + 15, { font: 'big', color: hurry ? (blink ? C.red : C.white) : C.yellow, align: 'center' });
            }

            // Speed, revs, damage and nitro, bottom left
            const dashW = 66;
            const dashH = 34;
            const drop = slide(cam, 2, 3, h - dashH - 15, dashW, dashH + 12, carX, carY, dt);
            y = h - dashH - 3 + drop;
            if (y < h) {
                const kmh = Math.round(Math.abs(car.speed || 0) * 0.62);
                panel(ctx, 3, y, dashW, dashH);
                const revs = Math.round(clamp(car.rpm || 0, 0, 1) * 15);
                const damage = clamp(car.damage || 0, 0, 1);
                const topKmh = ((car.stats && car.stats.top) || 200) * 0.62 * 1.25;
                gauge(ctx, 21, y + 17, 14, kmh / topKmh, 0.85, 8);
                gauge(ctx, 51, y + 17, 14, damage, 0.7, 5);
                // Numbers sit in the open gap at the foot of each dial, on small stamped plates
                ctx.fillStyle = '#0a0a14';
                ctx.fillRect(11, y + 22, 21, 10);
                ctx.fillRect(41, y + 22, 21, 10);
                label(ctx, String(kmh), 21, y + 23, { color: C.white, align: 'center' });
                label(ctx, car.flat > 0 ? 'FLAT' : 'DMG', 51, y + 23, { color: car.flat > 0 ? (blink ? C.orange : C.yellow) : damage > 0.7 ? (blink ? C.red : C.white) : damage > 0.4 ? C.orange : C.grey, align: 'center' });
                // Revs: a row of small lamps along the top edge
                for (let i = 0; i < 15; i++) {
                    ctx.fillStyle = i < revs ? (i < 9 ? C.green : i < 12 ? C.yellow : C.red) : '#223';
                    ctx.fillRect(6 + i * 4, y - 1, 3, 2);
                }
                const bottles = Math.min(9, car.nitroLeft || 0);
                for (let i = 0; i < bottles + (car.nitroTime > 0 ? 1 : 0); i++) {
                    const x = 4 + i * 8;
                    const burning = i >= bottles;
                    ctx.fillStyle = '#113';
                    ctx.fillRect(x, y - 11, 7, 10);
                    ctx.fillRect(x + 2, y - 13, 3, 3);
                    ctx.fillStyle = burning ? (blink ? C.yellow : C.orange) : '#28e';
                    ctx.fillRect(x + 1, y - 10, 5, 8);
                    ctx.fillStyle = burning ? C.white : '#8df';
                    ctx.fillRect(x + 2, y - 9, 1, 6);
                    ctx.fillStyle = '#ccd';
                    ctx.fillRect(x + 3, y - 12, 1, 2);
                }
            }

            // Weapons, just right of the dashboard
            y = h - 3 + slide(cam, 4, 70, h - 40, 25, 37, carX, carY, dt);
            if (y < h + 37) {
                drawAmmo(ctx, 70, y, car, look);
            }

            // The next bend, top centre
            const coming = race.phase === 'racing' && nextBend(car);
            if (coming) {
                ctx.drawImage(bendSign(coming.bend, coming.soon ? C.orange : C.yellow), ((47 + w - 63) >> 1) - 13, 4);
            }

            if (look.cut) {
                drawCut(ctx, w, 3 + boxH + (chased ? 38 : 3), look.cut);
            }

            // Big map, or the minimap bottom right
            const big = bigMaps[viewIndex] && getMinimap(w - 12, h - 92, true);
            if (big) {
                drawMinimap(ctx, big, (w - big.w) >> 1, 44 + ((h - 88 - big.h) >> 1), view.car, true);
            }
            const map = w < 240 ? getMinimap(62, 54) : getMinimap(80, 64);
            y = h - map.h - 3 + slide(cam, 3, w - map.w - 3, h - map.h - 3, map.w, map.h, carX, carY, dt);
            if (y < h && !big) {
                drawMinimap(ctx, map, w - map.w - 3, y, view.car);
            }

            // Centre messages stay in the half of the view where the car is not.
            // The countdown above takes some of the upper half, so then they start further down.
            if (carY < h * (chased ? 0.56 : 0.44)) {
                cam.low = true;
            } else if (carY > h * (chased ? 0.62 : 0.5)) {
                cam.low = false;
            }
            const bandY = cam.low ? h - 92 : chased ? 42 + boxH : 45;
            if (race.phase === 'countdown' || race.time < 1) {
                drawStartLights(ctx, w, bandY);
            } else if (car.wrongWay && !car.finished) {
                newsPlate(ctx, w, bandY, 'WRONG WAY', 'TURN AROUND', blink ? C.white : C.yellow, 0, true);
            } else if (car.missed && !car.finished) {
                newsPlate(ctx, w, bandY, 'MISSED A CORNER', 'WE PUT YOU BACK ON THE ROAD', blink ? C.white : C.yellow, 0, true);
            } else if (look.messages.length) {
                const m = look.messages[0];
                newsPlate(ctx, w, bandY, m.text, m.sub, m.color, reducedMotion() ? 0 : Math.pow(Math.max(0, 1 - m.age * 4), 2));
            }
        }

        // Corner cuts on a small plate under the times, at the edge: the road ahead stays free.
        function cutWidth(words) {
            return Math.max(RTG.art.textWidth(words.text), RTG.art.textWidth(words.sub || '')) + 12;
        }

        function drawCut(ctx, w, y, cut) {
            const words = cutWords(cut);
            const width = cutWidth(words);
            const x = w - width - 3 + Math.round(reducedMotion() ? 0 : words.away * (width + 6));
            plate(ctx, x, y, width, words.sub ? 25 : 15, words.bad ? 'alarm' : 'warn');
            label(ctx, words.text, x + (width >> 1), y + 3, { color: C.white, align: 'center' });
            if (words.sub) {
                label(ctx, words.sub, x + (width >> 1), y + 14, { color: C.white, align: 'center' });
            }
        }

        // Race news on a compact steel plate. away 0..1 slides it in from the right.
        function newsPlate(ctx, w, y, text, sub, color, away, alarm) {
            const fits = RTG.art.textWidth(text, { font: 'big' }) <= w - 18;
            const wide = Math.ceil(Math.max(RTG.art.textWidth(text, { font: fits ? 'big' : 'small' }), sub ? RTG.art.textWidth(sub) : 0)) + 14;
            const width = Math.min(w - 4, Math.max(120, wide + (wide & 1)));
            const mid = (w >> 1) + Math.round((away || 0) * w);
            plate(ctx, mid - (width >> 1), y, width, sub ? 34 : 23, alarm);
            label(ctx, text, mid, y + (fits ? 4 : 8), { font: fits ? 'big' : 'small', color: color, align: 'center' });
            if (sub) {
                label(ctx, sub, mid, y + 22, { color: C.white, align: 'center' });
            }
        }

        function drawStartLights(ctx, w, y) {
            const go = race.phase !== 'countdown';
            const lit = go ? 3 : clamp(4 - Math.ceil(race.countdown), 0, 3);
            const x = (w >> 1) - 38;
            plate(ctx, x - 2, y - 2, 80, 43);
            ctx.fillStyle = '#001';
            ctx.fillRect(x + 1, y + 1, 74, 36);
            ctx.fillStyle = '#668';
            ctx.fillRect(x + 2, y + 36, 73, 1);
            ctx.fillRect(x + 74, y + 2, 1, 35);
            ctx.fillStyle = '#112';
            ctx.fillRect(x + 2, y + 2, 72, 34);
            for (let i = 0; i < 3; i++) {
                const on = i < lit;
                const cx = x + 14 + i * 24;
                const colors = !on ? ['#311', '#411', '#522'] : go ? ['#191', '#3e3', '#cfc'] : ['#a11', '#f32', '#fcb'];
                for (let r = 0; r < 3; r++) {
                    const radius = [9, 7, 2][r];
                    const shift = r === 2 ? -3 : 0;
                    ctx.fillStyle = colors[r];
                    for (let row = -radius; row <= radius; row++) {
                        const half = Math.round(Math.sqrt(radius * radius - row * row + radius * 0.6));
                        ctx.fillRect(cx + shift - half, y + 13 + shift + row, half * 2, 1);
                    }
                }
            }
            label(ctx, go ? 'GO!' : 'GET READY', w >> 1, y + (go ? 24 : 27), { color: go ? C.green : C.yellow, align: 'center', font: go ? 'big' : 'small' });
        }

        // ---------------------------------------------------------------- race news

        function say(i, text, sub, color, seconds) {
            const queue = cars[i].messages;
            if (queue.length > 2) {
                queue.splice(1, 1);
            }
            queue.push({ text: text, sub: sub || '', color: color, left: seconds || 1.8, age: 0 });
        }

        function updateNews(i, dt) {
            const car = race.cars[i];
            const look = cars[i];
            if (look.cut && (look.cut.age += dt) > CUT_TIME) {
                look.cut = null;
            }
            if (look.messages.length) {
                const m = look.messages[0];
                m.age += dt;
                m.left -= dt;
                if (m.left <= 0) {
                    look.messages.shift();
                }
            }
            // A new position must hold for a moment, so two cars side by side do not make the number flicker.
            look.changeFor = Math.max(0, look.changeFor - dt);
            if (car.position !== look.pendingPosition) {
                look.pendingPosition = car.position;
                look.pendingFor = 0;
            }
            look.pendingFor += dt;
            if (look.shownPosition !== car.position && (look.pendingFor > 0.25 || car.finished)) {
                look.change = look.shownPosition - car.position;
                look.changeFor = race.phase === 'countdown' ? 0 : 1.6;
                look.shownPosition = car.position;
            }
        }

        function float(x, y, text, color) {
            if (floaters.length < 12) {
                floaters.push({ x: x, y: y, age: 0, text: text, color: color });
            }
        }

        function shakeCar(i, amount) {
            if (cars[i]) {
                cars[i].shake = Math.max(cars[i].shake, amount);
            }
        }

        const handlers = {
            // Shown by drawCut, apart from the news: a warning must not wait in line
            cut: function (e) {
                if (cars[e.car] && isHuman(race.cars[e.car])) {
                    cars[e.car].cut = { penalty: e.penalty || 0, age: cars[e.car].cut ? 0.25 : 0 };
                }
            },
            bump: function (e) {
                const force = e.force || 0;
                const x = e.x === undefined ? race.cars[e.car].x : e.x;
                const y = e.y === undefined ? race.cars[e.car].y : e.y;
                if (force > 0.15) {
                    burst(Math.round(2 + force * 10), x, y, 60 + force * 90, SPARK, 0.4, '#fff', 0, 60);
                }
                if (force > 0.4) {
                    burst(3, x, y, 40, CLOD, 0.6, '#556', 1, 80);
                    puff(x, y, 0, -8, 0.5, '#bbc', 1);
                }
                if (force > 0.45) {
                    throwJunk(x, y, Math.round(force * 3), race.cars[e.car].entry.colorId, 60 + force * 60);
                }
                if (force > 0.5) {
                    shakeCar(e.car, 1 + force * 3);
                    if (e.other >= 0) {
                        shakeCar(e.other, 1 + force * 3);
                    }
                }
            },
            lap: function (e) {
                const car = race.cars[e.car];
                const laps = race.laps || track.laps;
                if (!isHuman(car) || car.finished) {
                    return;
                }
                const lapTime = e.time > 0 ? formatTime(e.time, 2) : '';
                const first = !car.laps || car.laps.length < 2;
                if (car.lap === laps - 1) {
                    say(e.car, 'FINAL LAP', track.joker && !car.jokerDone ? 'TAKE THE SIDE ROAD NOW!' : lapTime, C.yellow, 2.4);
                } else if (car.lap > 0) {
                    say(e.car, e.best && !first ? 'BEST LAP' : 'LAP ' + (car.lap + 1), lapTime, e.best && !first ? C.cyan : C.white, 1.6);
                }
            },
            dying: function (e) {
                if (isHuman(race.cars[e.car])) say(e.car, 'HEAVY DAMAGE', 'NO MORE BIG HITS', C.orange, 2.2);
            },
            out: function (e) {
                const car = race.cars[e.car];
                if (isHuman(car)) {
                    cars[e.car].messages.length = 0;
                    say(e.car, 'DNF', 'YOUR CAR IS BROKEN', C.red, 6);
                } else {
                    race.cars.forEach(function (other, i) {
                        if (isHuman(other) && !other.finished) say(i, String(car.entry.name).toUpperCase() + ' IS OUT', '', C.yellow, 1.6);
                    });
                }
            },
            finish: function (e) {
                const car = race.cars[e.car];
                if (isHuman(car)) {
                    race.cars.forEach(function (other, i) {
                        if (i !== e.car && isHuman(other) && !other.finished) {
                            say(i, 'HURRY UP!', 'P' + car.entry.human + ' HAS FINISHED', C.yellow, 2.2);
                        }
                    });
                    const place = e.position || car.position;
                    cars[e.car].messages.length = 0;
                    say(e.car, 'FINISHED ' + place + ORDINALS[place], car.penalty > 0 ? 'JOKER PENALTY +' + car.penalty + ' S' : formatTime(car.finishTime || race.time, 2),
                        place <= 3 ? C.yellow : C.white, 60);
                }
            },
            cash: function (e) {
                const amount = RTG.CASH_PICKUP ? RTG.CASH_PICKUP(track.classId) : 0;
                float(e.x, e.y, amount ? '+$' + amount : '$', C.yellow);
                burst(6, e.x, e.y, 60, SPARK, 0.4, '#fff', 0, 70);
            },
            jump: function (e) {
                const car = race.cars[e.car];
                for (let i = 0; i < 6; i++) {
                    puff(car.x + (rnd() - 0.5) * 14, car.y + (rnd() - 0.5) * 14, car.vx * 0.2, car.vy * 0.2, 0.5, dustColor(car.surface), 1);
                }
            },
            land: function (e) {
                const car = race.cars[e.car];
                const force = e.force || 0;
                const color = dustColor(car.surface);
                for (let i = 0; i < 6 + force * 8; i++) {
                    const a = rnd() * TAU;
                    puff(car.x + Math.cos(a) * 8, car.y + Math.sin(a) * 8, Math.cos(a) * 55, Math.sin(a) * 55, 0.55, color, 2);
                }
                if (force > 0.5) {
                    shakeCar(e.car, 1 + force * 2);
                }
            },
            go: function () {
                if (track.joker) race.cars.forEach(function (car, i) {
                    if (isHuman(car)) say(i, 'JOKER LAP', 'TAKE THE SIDE ROAD ONCE. MISS IT: +' + RTG.JOKER_PENALTY + ' SECONDS', C.orange, 4);
                });
            },
            jokermissed: function (e) {
                if (isHuman(race.cars[e.car])) say(e.car, 'JOKER ROAD MISSED', '+' + RTG.JOKER_PENALTY + ' SECONDS AT THE FINISH', C.red, 3);
            },
            joker: function (e) {
                if (isHuman(race.cars[e.car])) {
                    say(e.car, 'JOKER DONE', '', C.green, 1.5);
                }
            },
            splash: function (e) {
                const car = race.cars[e.car];
                const x = e.x === undefined ? car.x : e.x;
                const y = e.y === undefined ? car.y : e.y;
                burst(16, x, y, 90, DROP, 0.8, '#bef', 0, 110);
                burst(8, x, y, 60, DROP, 0.8, '#59d', 0, 90);
            },
            oil: function (e) {
                const car = race.cars[e.car];
                burst(8, car.x, car.y, 60, CLOD, 0.5, '#213', 0, 60);
            },
            fire: function (e) {
                const car = race.cars[e.car];
                const x = e.x === undefined ? car.x : e.x;
                const y = e.y === undefined ? car.y : e.y;
                cars[e.car].ammoFlash = 0.25;
                burst(5, x, y, 70, FLAME, 0.2, '#fff', 0, 0);
                for (let i = 0; i < 4; i++) {
                    puff(x, y, (rnd() - 0.5) * 50, (rnd() - 0.5) * 50, 0.5, '#ccd', 1);
                }
            },
            drop: function (e) {
                cars[e.car].ammoFlash = 0.25;
            },
            empty: function (e) {
                // Races without weapons say nothing about them
                if (cars[e.car].armed) {
                    cars[e.car].emptyFlash = 0.4;
                }
            },
            hit: function (e) {
                const car = race.cars[e.car];
                const words = { oil: 'OIL!', spikes: 'SPIKED!', mine: 'BOOM!', rocket: 'HIT!', homing: 'HIT!' };
                const byHuman = e.by >= 0 && e.by !== e.car && race.cars[e.by] && isHuman(race.cars[e.by]);
                if (isHuman(car) || byHuman) {
                    float(car.x, car.y - 6, words[e.weapon] || 'HIT!', isHuman(car) ? '#fe9' : C.white);
                }
                if (e.weapon === 'oil') {
                    burst(12, car.x, car.y, 80, CLOD, 0.6, '#214', 0, 80);
                } else {
                    burst(12, car.x, car.y, 110, SPARK, 0.5, '#fff', 0, 90);
                    if (e.weapon !== 'spikes') {
                        throwJunk(car.x, car.y, 5, car.entry.colorId, 110);
                        shakeCar(e.car, 4);
                    }
                }
            },
            flat: function (e) {
                const car = race.cars[e.car];
                burst(8, car.x, car.y, 80, CLOD, 0.7, '#223', 0, 90);
            },
            explode: function (e) {
                explode(e.x, e.y);
            },
            reset: function (e) {
                const car = race.cars[e.car];
                cars[e.car].wheelsDown = false;
                burst(8, car.x, car.y, 40, SPARK, 0.4, '#fff', 0, 60);
            }
        };

        // ---------------------------------------------------------------- public

        // Only instruments, names and messages. places[v] = { x, y, scale }: the world point in the top left corner of
        // view v and how many layout pixels one world pixel takes there. painter (RTG.raceHud) draws in full resolution
        // instead of the pixel art below: painter.view(ctx, view, facts) and painter.divider(ctx, views, W, H).
        function hud(ctx, currentRace, views, dt, W, H, places, painter) {
            if (currentRace !== race) {
                begin(currentRace, { hudOnly: true });
            }
            dt = clamp(dt || 0, 0, 0.1);
            zoom = clamp((ctx.getTransform && ctx.getTransform().a) || 1, 0.5, 8);
            time += dt;
            for (let i = 0; i < cars.length; i++) {
                const car = race.cars[i];
                const look = cars[i];
                look.ix = Math.round(car.x);
                look.iy = Math.round(car.y);
                look.ammoFlash = Math.max(0, look.ammoFlash - dt);
                look.emptyFlash = Math.max(0, look.emptyFlash - dt);
                if (car.launch > look.launch + 0.02 && isHuman(car)) {
                    float(car.x, car.y - 8, 'NICE SLIDE!', '#7e6');
                }
                look.launch = car.launch || 0;
                updateNews(i, dt);
            }
            for (let i = floaters.length - 1; i >= 0; i--) {
                floaters[i].age += dt;
                if (floaters[i].age > 1) {
                    floaters.splice(i, 1);
                }
            }
            cameras.length = views.length;
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            for (let v = 0; v < views.length; v++) {
                const view = views[v];
                const cam = cameras[v] || (cameras[v] = { panels: [0, 0, 0, 0, 0, 0], low: false });
                const look = cars[view.car];
                cam.place = places[v];
                // Chosen so that the view's own car lands on its place on the screen
                cam.px = look.ix - Math.round((race.cars[view.car].x - cam.place.x) * cam.place.scale);
                cam.py = look.iy - Math.round((race.cars[view.car].y - cam.place.y) * cam.place.scale);
                cam.w = view.w;
                cam.h = view.h;
                ctx.save();
                ctx.beginPath();
                ctx.rect(view.x, view.y, view.w, view.h);
                ctx.clip();
                ctx.translate(view.x, view.y);
                if (painter) {
                    const coming = race.phase === 'racing' && nextBend(race.cars[view.car]);
                    painter.view(ctx, view, {
                        race: race, track: track, car: race.cars[view.car], look: look, looks: cars, place: cam.place, slot: v, dt: dt, time: time,
                        cut: look.cut && cutWords(look.cut), penalty: penaltyText(race.cars[view.car].cutPenalty), calm: reducedMotion(), coming: coming || null, floaters: floaters, big: bigMaps[v]
                    });
                } else {
                    drawLabels(ctx, cam, view);
                    drawLockWarning(ctx, cam, view);
                    drawHud(ctx, cam, view, dt, v);
                }
                ctx.restore();
            }
            if (painter) {
                painter.divider(ctx, views, W, H);
            } else {
                drawDivider(ctx, views, W, H);
            }
            ctx.restore();
        }

        function begin(newRace, settings) {
            if (settings && settings.fanLevel !== undefined) {
                fanLevel = settings.fanLevel;
            }
            fanLevel = clamp(Math.round(fanLevel) || 0, 0, 5);
            race = newRace;
            teams = race.cars.filter(isHuman).map(function (car) {
                return { colorId: car.entry.colorId, text: car.entry.number ? String(car.entry.number) : 'GO!' };
            });
            sprites.banners.clear();
            track = race.track;
            time = 0;
            pLife.fill(0);
            pSprite.fill(null);
            floaters = [];
            blasts = [];
            bigMaps[0] = bigMaps[1] = false;
            minimaps = new Map();
            cameras = [];
            wreckage = [];
            wreckageCount = 0;
            lights = [];
            hudOnly = !!(settings && settings.hudOnly);
            if (hudOnly) {
                // The WebGL view paints the world; this renderer keeps the instruments and the messages.
                TILE = RTG.TILE || 96;
                setupBends();
                setupCars();
                return;
            }
            setupSun();
            setupTrack();
            setupAmbient();
            setupCars();
            // Made now, so the first explosion does not cost a hitch.
            if (race.cars.some(function (car) { return car.front || car.rear; })) {
                blastStrip();
                for (let i = 0; i < 3; i++) {
                    scorchSprite(i);
                }
            }
            for (let f = 0; f < 32; f++) {
                headlight(f);
            }
        }

        function consume(events, fromRace) {
            if (fromRace && fromRace !== race) {
                begin(fromRace);
            }
            if (!race || !events) {
                return;
            }
            for (const e of events) {
                if (handlers[e.type]) {
                    emitHigh = race.cars[e.car] && isHigh(race.cars[e.car]) ? 1 : 0;
                    handlers[e.type](e);
                }
            }
        }

        function frame(ctx, currentRace, views, dt, W, H) {
            if (currentRace !== race) {
                begin(currentRace);
            }
            dt = clamp(dt || 0, 0, 0.1);
            zoom = clamp((ctx.getTransform && ctx.getTransform().a) || 1, 0.5, 8);
            watchSpeed();
            time += dt;
            if (tileQueuePos < tileQueue.length) {
                paintQueuedTiles(TILE_BUDGET_MS);
            } else {
                warmCars(TILE_BUDGET_MS);
            }
            for (let i = 0; i < cars.length; i++) {
                updateCar(i, dt);
                updateNews(i, dt);
            }
            moveObjects(dt);
            moveParticles(dt);
            for (let i = floaters.length - 1; i >= 0; i--) {
                floaters[i].age += dt;
                if (floaters[i].age > 1) {
                    floaters.splice(i, 1);
                }
            }
            moveJunk(dt);
            moveProps(dt);
            burnFlares(dt);
            blowSteam(dt);
            findClearSpots();
            collectLights();
            sortCars();

            cameras.length = views.length;
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            for (let v = 0; v < views.length; v++) {
                const view = views[v];
                const cam = cameras[v] || (cameras[v] = { car: -1 });
                updateCamera(cam, view, dt);
                ctx.save();
                ctx.beginPath();
                ctx.rect(view.x, view.y, view.w, view.h);
                ctx.clip();
                ctx.translate(view.x, view.y);
                if (mapW < view.w || mapH < view.h) {
                    ctx.fillStyle = '#000';
                    ctx.fillRect(0, 0, view.w, view.h);
                }
                updateRoof(cam, view, dt);
                drawGround(ctx, cam, view.w, view.h);
                drawFans(ctx, cam, view.w, view.h);
                drawFlares(ctx, cam, view.w, view.h);
                drawReflections(ctx, cam, view.w, view.h);
                drawBlastShadows(ctx, cam, view.w, view.h);
                drawObjects(ctx, cam, view.w, view.h, false, false);
                for (let i = 0; i < cars.length; i++) {
                    if (!decks.length || !isHigh(race.cars[i])) {
                        drawCarShadow(ctx, cam, i, view.w, view.h);
                    }
                }
                drawParticles(ctx, cam, view.w, view.h, UNDER, 0);
                drawStanding(ctx, cam, view);
                drawTrain(ctx, cam, view.w, view.h);
                drawObjects(ctx, cam, view.w, view.h, true, false);
                drawJunk(ctx, cam, view.w, view.h);
                drawParticles(ctx, cam, view.w, view.h, OVER, 0);
                if (coverAt.length) {
                    drawStructures(ctx, cam, view.w, view.h);
                    if (decks.length) {
                        drawUpstairs(ctx, cam, view);
                    }
                }
                drawNight(ctx, cam, view.w, view.h);
                drawCash(ctx, cam, view.w, view.h, false);
                drawCash(ctx, cam, view.w, view.h, true);
                drawLights(ctx, cam, view.w, view.h);
                drawHidden(ctx, cam, view);
                for (let i = 0; i < cars.length; i++) {
                    drawCarLights(ctx, cam, i, view.w, view.h);
                }
                drawCrowdFlashes(ctx, cam, view.w, view.h);
                drawParticles(ctx, cam, view.w, view.h, GLOW);
                drawBlasts(ctx, cam);
                drawWeather(ctx, cam, view.w, view.h);
                drawLabels(ctx, cam, view);
                drawLockWarning(ctx, cam, view);
                drawHud(ctx, cam, view, dt, v);
                ctx.restore();
            }
            drawDivider(ctx, views, W, H);
            ctx.restore();
        }

        // Steel bar between the two halves of the screen
        function drawDivider(ctx, views, W, H) {
            if (views.length > 1) {
                const x = views[1].x;
                const y = views[1].y;
                const stacked = y > views[0].y;
                ctx.fillStyle = '#002';
                ctx.fillRect(stacked ? 0 : x - 2, stacked ? y - 2 : 0, stacked ? W : 4, stacked ? 4 : H);
                ctx.fillStyle = '#99b';
                ctx.fillRect(stacked ? 0 : x - 1, stacked ? y - 1 : 0, stacked ? W : 1, stacked ? 1 : H);
                ctx.fillStyle = '#558';
                ctx.fillRect(stacked ? 0 : x, stacked ? y : 0, stacked ? W : 1, stacked ? 1 : H);
            }
        }

        // Everything on a bridge or the upper half of a ramp.
        function drawUpstairs(ctx, cam, view) {
            const w = view.w;
            const h = view.h;
            drawObjects(ctx, cam, w, h, false, true);
            for (const i of carOrder) {
                if (isHigh(race.cars[i])) {
                    drawCarShadow(ctx, cam, i, w, h);
                }
            }
            drawParticles(ctx, cam, w, h, UNDER, 1);
            for (const i of carOrder) {
                if (isHigh(race.cars[i])) {
                    drawCar(ctx, cam, i, w, h);
                }
            }
            drawObjects(ctx, cam, w, h, true, true);
            drawParticles(ctx, cam, w, h, OVER, 1);
        }

        // Where view number v looks (top left world pixel and size), for example to pan sounds.
        function camera(v) {
            const cam = cameras[v];
            return cam ? { x: cam.px, y: cam.py, w: cam.w, h: cam.h } : null;
        }

        // Shows or hides the large see-through map in one view.
        function setBigMap(viewIndex, on) {
            bigMaps[viewIndex] = !!on;
        }

        // 0..2 fixes the level of detail; without a number it follows the speed of the machine again.
        function setQuality(level) {
            qualityLocked = level !== undefined;
            quality = qualityLocked ? clamp(Math.round(level), 0, 2) : 2;
        }

        // hd: frame() may be given a context that is already scaled; it reads the scale from there.
        return { hd: true, begin: begin, frame: frame, hud: hud, consume: consume, camera: camera, setBigMap: setBigMap, setQuality: setQuality,
            getQuality: function () { return quality; } };
    };
})(typeof window !== 'undefined' ? window : globalThis);
