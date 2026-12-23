// Dash Jam - cave simulation. No drawing or sound here, so it can also run in Node for testing.
// The cave is a grid that advances one "tick" at a time. One tick is one 16th note of the music.
(function (root) {
    'use strict';

    const T = {
        EMPTY: 0, DIRT: 1, WALL: 2, STEEL: 3, ROCK: 4, GEM: 5, BUZZ: 6,
        FLUTTER: 7, JAM: 8, MIXER: 9, EXIT: 10, PLAYER: 11, BOOM: 12,
        POWER: 13, RECORD: 14, COIN: 15
    };
    const POWERS = ['SHIELD', 'MAGNET', 'TURBO', 'FREEZE', 'BLAST'];
    const SHIELD = 0, MAGNET = 1, TURBO = 2, FREEZE = 3, BLAST = 4;
    const POWER_TICKS = 88;
    const FREEZE_BONUS = 120; // extra time that comes with a freeze

    const KEEP = new Set([T.STEEL, T.EXIT, T.GEM, T.POWER, T.RECORD]);
    const MAX_CHARGES = 3;
    const METER_FULL = 100;
    const METER_PER_GEM = 20;
    const DASH_LENGTH = 4;
    const BOOM_TICKS = 4;

    class World {
        constructor(map) {
            Object.assign(this, map); // w, h, t, d, time, enemyPeriod, jamRate, jamMax, mixerTime, seed
            const n = this.w * this.h;
            this.f = new Uint8Array(n);    // falling flag; countdown for explosions
            this.ox = new Int8Array(n);    // where the object came from this tick, for smooth drawing
            this.oy = new Int8Array(n);
            this.done = new Uint8Array(n); // already handled this tick
            this.p = this.t.indexOf(T.PLAYER);
            this.alive = this.p >= 0;
            this.won = false;
            this.open = false;
            this.got = 0;
            this.total = this.t.filter(tile => tile === T.GEM).length; // every one is needed to open the door
            this.record = false;
            this.shield = false;
            this.magnet = this.turbo = this.freeze = 0; // ticks left
            this.tick = 0;
            this.face = 1;
            this.charges = 2;
            this.meter = 0;
            this.push = 0;
            this.immune = -1;
            this.mixer = 0;                // 0 idle, 1 running, 2 used up
            this.events = [];
        }

        clone() {
            const c = Object.assign(Object.create(World.prototype), this);
            for (const k of ['t', 'd', 'f', 'ox', 'oy', 'done']) c[k] = this[k].slice();
            c.events = [];
            return c;
        }

        random() {
            this.seed = (this.seed + 0x6D2B79F5) | 0;
            let r = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
            r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        }

        emit(kind, i, extra) {
            this.events.push(Object.assign({ kind, x: i % this.w, y: (i / this.w) | 0 }, extra));
        }

        move(from, to) {
            this.t[to] = this.t[from];
            this.f[to] = this.f[from];
            this.d[to] = this.d[from];
            this.ox[to] = (from % this.w) - (to % this.w);
            this.oy[to] = ((from / this.w) | 0) - ((to / this.w) | 0);
            this.done[to] = 1;
            this.t[from] = T.EMPTY;
            this.f[from] = 0;
        }

        step(input) {
            const { t, w } = this;
            this.events = [];
            this.tick++;
            this.ox.fill(0);
            this.oy.fill(0);
            this.done.fill(0);

            if (this.alive && !this.won) {
                if (--this.time <= 0) {
                    this.emit('timeup', this.p);
                    this.kill();
                }
                this.charge(1);
                if (this.turbo) this.turbo--;
                if (this.magnet) { this.magnet--; this.attract(); }
            }
            this.jamFrozen = this.freeze > 0;
            if (this.freeze) this.freeze--;
            if (this.mixer === 1 && --this.mixerTime <= 0) this.mixer = 2;

            let jam = 0;
            this.jamCanGrow = false;
            for (let i = w; i < t.length - w; i++) {
                if (this.done[i]) {
                    if (t[i] === T.JAM) jam++;
                    continue;
                }
                switch (t[i]) {
                    case T.ROCK: case T.GEM: case T.COIN: this.fall(i); break;
                    case T.PLAYER: this.movePlayer(i, input); break;
                    case T.BUZZ: this.moveEnemy(i, 3); break;
                    case T.FLUTTER: this.moveEnemy(i, 1); break;
                    case T.JAM: jam++; this.grow(i); break;
                    case T.BOOM:
                        if (--this.f[i] === 0) t[i] = this.d[i] ? T.COIN : T.EMPTY;
                        break;
                }
            }

            if (jam && (!this.jamCanGrow || jam >= this.jamMax)) {
                const into = this.jamCanGrow ? T.ROCK : T.COIN;
                for (let i = 0; i < t.length; i++) if (t[i] === T.JAM) { t[i] = into; this.f[i] = 0; }
                this.emit('jamset', this.p < 0 ? 0 : this.p, { coins: into === T.COIN });
            }
            return this.events;
        }

        charge(amount) {
            if (this.charges >= MAX_CHARGES) { this.meter = 0; return; }
            this.meter += amount;
            if (this.meter >= METER_FULL) {
                this.meter -= METER_FULL;
                this.charges++;
                this.emit('charge', this.p);
            }
        }

        // Picks up whatever is at i and leaves the tile empty
        collect(i) {
            const tile = this.t[i], power = this.d[i];
            this.t[i] = T.EMPTY;
            this.f[i] = 0;
            if (tile === T.GEM) {
                this.got++;
                this.charge(METER_PER_GEM);
                this.emit('gem', i);
                if (this.got === this.total) {
                    this.open = true;
                    this.emit('open', this.t.indexOf(T.EXIT));
                }
            } else if (tile === T.COIN) {
                this.charge(METER_PER_GEM / 2);
                this.emit('coin', i);
            } else if (tile === T.RECORD) {
                this.record = true;
                this.emit('record', i);
            } else if (tile === T.POWER) {
                this.emit('power', i, { power });
                this.usePower(power, i);
            }
        }

        usePower(power, i) {
            if (power === SHIELD) this.shield = true;
            else if (power === MAGNET) this.magnet = POWER_TICKS;
            else if (power === TURBO) this.turbo = POWER_TICKS;
            else if (power === FREEZE) { this.freeze = POWER_TICKS; this.time += FREEZE_BONUS; }
            else if (power === BLAST) {
                // Rocks nearby turn to coins and enemies pop
                this.immune = this.tick + 3;
                const { t, w } = this, cx = i % w, cy = (i / w) | 0;
                const hit = [];
                for (let n = 0; n < t.length; n++) {
                    if (Math.hypot(n % w - cx, ((n / w) | 0) - cy) > 4.3) continue;
                    if (t[n] === T.ROCK) { t[n] = T.COIN; this.f[n] = 0; this.emit('mix', n); }
                    else if (t[n] === T.BUZZ || t[n] === T.FLUTTER) hit.push(n);
                }
                for (const n of hit) if (t[n] === T.BUZZ || t[n] === T.FLUTTER) this.hitEnemy(n);
            }
        }

        // The magnet pulls in one nearby gem or coin per tick, straight through the dirt
        attract() {
            const { t, w, p } = this;
            let best = -1, bestDist = 3.7;
            for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
                const dist = Math.hypot(x, y), cx = p % w + x, i = p + x + y * w;
                if (dist >= bestDist || cx < 0 || cx >= w || (t[i] !== T.GEM && t[i] !== T.COIN)) continue;
                best = i;
                bestDist = dist;
            }
            if (best >= 0) { this.emit('zap', best); this.collect(best); }
        }

        // Certain death: no shield or dash helps (time up, or restarting the level)
        kill() {
            this.shield = false;
            this.immune = -1;
            this.explode(this.p, 0);
        }

        movePlayer(i, { dx = 0, dy = 0, dash = false }) {
            const { t, w } = this;
            if (dx) dy = 0;
            if (dx) this.face = dx;
            if (!dx && !dy) { this.push = 0; return; }
            const step = dx + dy * w;
            if (dash && (this.charges > 0 || this.turbo)) { this.dash(i, step); return; }

            const n = i + step;
            const pushing = t[n] === T.ROCK && dx && !this.f[n] && t[n + dx] === T.EMPTY;
            if (!pushing) this.push = 0;
            const tile = t[n];

            switch (t[n]) {
                case T.GEM: case T.COIN: case T.RECORD: case T.POWER:
                    { const kind = this.d[n]; this.move(i, n); this.d[n] = kind; } // moving in wipes what kind of power it was
                    this.t[n] = tile;
                    this.collect(n);
                    this.t[n] = T.PLAYER;
                    this.p = n;
                    break;
                case T.DIRT: this.emit('dig', n); this.move(i, n); this.p = n; break;
                case T.EMPTY: this.move(i, n); this.p = n; break;
                case T.EXIT: if (this.open) this.win(i, n); break;
                case T.BUZZ: case T.FLUTTER:
                    if (this.freeze) { // frozen solid, so it shatters
                        this.emit('smash', n, { tile });
                        this.emit('squash', n, { flutter: tile === T.FLUTTER });
                        t[n] = T.COIN;
                    } else this.explode(i, 0);
                    break;
                case T.ROCK:
                    // Rocks are heavy: the first tick is just leaning on it
                    if (pushing && ++this.push >= 2) {
                        this.push = 1;
                        this.move(n, n + dx);
                        this.move(i, n);
                        this.p = n;
                        this.emit('push', n);
                    }
                    break;
            }
        }

        dash(i, step) {
            const { t } = this;
            let at = i, hit = false;
            this.push = 0;
            this.immune = this.tick + 1;
            for (let k = 0; k < DASH_LENGTH && !hit; k++) {
                const n = at + step;
                switch (t[n]) {
                    case T.GEM: case T.COIN: case T.RECORD: case T.POWER: this.collect(n); at = n; break;
                    case T.DIRT: this.emit('dig', n); at = n; break;
                    case T.JAM: this.emit('splat', n); at = n; break;
                    case T.EMPTY: at = n; break;
                    case T.ROCK: case T.WALL: case T.MIXER:
                        this.emit('smash', n, { tile: t[n] });
                        t[n] = T.EMPTY;
                        this.f[n] = 0;
                        hit = true;
                        break;
                    case T.BUZZ: case T.FLUTTER: this.hitEnemy(n); hit = true; break;
                    case T.EXIT:
                        if (this.open) { this.spend(); this.emit('dash', i, { to: n }); this.win(i, n); return; }
                        k = DASH_LENGTH;
                        break;
                    default: k = DASH_LENGTH;
                }
                if (at !== n) continue;
                t[n] = T.EMPTY;
            }
            if (at === i && !hit) { this.immune = -1; return; } // nothing happened, so it costs nothing
            this.spend();
            this.emit('dash', i, { to: at });
            if (at !== i && t[i] === T.PLAYER) { this.move(i, at); this.p = at; }
        }

        spend() { if (!this.turbo) this.charges--; }

        win(from, exit) {
            this.move(from, exit);
            this.p = exit;
            this.won = true;
            this.emit('win', exit);
        }

        fall(i) {
            const { t, f, w } = this;
            const b = i + w;
            if (t[b] === T.EMPTY) {
                f[i] = 1;
                this.move(i, b);
                return;
            }
            if (f[i]) {
                if (t[b] === T.PLAYER && this.immune < this.tick) { this.explode(b, 0); return; }
                if (t[b] === T.BUZZ || t[b] === T.FLUTTER) { this.hitEnemy(b); return; }
                if (t[b] === T.MIXER && this.mixer < 2) {
                    if (this.mixer === 0) { this.mixer = 1; this.emit('mixon', b); }
                    if (t[b + w] === T.EMPTY) {
                        t[b + w] = t[i] === T.ROCK ? T.COIN : t[i];
                        f[b + w] = 1;
                        this.done[b + w] = 1;
                        t[i] = T.EMPTY;
                        f[i] = 0;
                        this.emit('mix', b);
                        return;
                    }
                }
            }
            const round = (t[b] === T.ROCK || t[b] === T.GEM || t[b] === T.COIN || t[b] === T.WALL) && !f[b];
            if (round) {
                for (const side of [-1, 1]) {
                    if (t[i + side] === T.EMPTY && t[b + side] === T.EMPTY) {
                        f[i] = 1;
                        this.move(i, i + side);
                        return;
                    }
                }
            }
            if (f[i]) {
                f[i] = 0;
                this.emit('land', i, { gem: t[i] !== T.ROCK });
            }
        }

        hitEnemy(i) {
            const flutter = this.t[i] === T.FLUTTER;
            this.emit('squash', i, { flutter });
            this.explode(i, flutter ? 1 : 0);
        }

        // Enemies hug the wall: try their favourite turn, then straight on, otherwise turn on the spot
        moveEnemy(i, turn) {
            const { t, d, w } = this;
            const dirs = [-w, 1, w, -1];
            if (dirs.some(s => t[i + s] === T.JAM)) { this.hitEnemy(i); return; }
            if (this.freeze || this.tick % this.enemyPeriod) return;
            for (const dir of [(d[i] + turn) % 4, d[i]]) {
                const n = i + dirs[dir];
                if (t[n] === T.PLAYER && this.immune < this.tick) { this.explode(n, 0); return; }
                if (t[n] === T.EMPTY) {
                    d[i] = dir;
                    this.move(i, n);
                    return;
                }
            }
            d[i] = (d[i] + 4 - turn) % 4;
        }

        grow(i) {
            const { t, w } = this;
            const free = [-w, 1, w, -1].map(s => i + s).filter(n => t[n] === T.EMPTY || t[n] === T.DIRT);
            if (this.jamFrozen) this.jamCanGrow = true;
            if (!free.length || this.jamFrozen) return;
            this.jamCanGrow = true;
            if (this.random() < this.jamRate) {
                const n = free[(this.random() * free.length) | 0];
                t[n] = T.JAM;
                this.f[n] = 0;
                this.done[n] = 1;
                this.emit('ooze', n);
            }
        }

        // Gems, records and power-ups survive explosions, so a cave can always be finished
        explode(center, intoCoins) {
            const { t, w } = this;
            const queue = [[center, intoCoins]];
            while (queue.length) {
                const [c, coins] = queue.pop();
                this.emit('boom', c, { coins });
                for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
                    const i = c + x + y * w;
                    const tile = t[i];
                    if (KEEP.has(tile)) continue;
                    if (tile === T.PLAYER) {
                        if (this.immune >= this.tick) continue;
                        if (this.shield) {
                            this.shield = false;
                            this.immune = this.tick + 10;
                            this.emit('shielded', i);
                            continue;
                        }
                        this.alive = false;
                        this.emit('die', i);
                    }
                    if (i !== c && (tile === T.BUZZ || tile === T.FLUTTER)) queue.push([i, tile === T.FLUTTER ? 1 : 0]);
                    t[i] = T.BOOM;
                    this.d[i] = coins;
                    this.f[i] = BOOM_TICKS;
                    this.done[i] = 1;
                }
            }
        }
    }

    root.DashJam = Object.assign(root.DashJam || {}, { T, World, POWERS, POWER_TICKS, MAX_CHARGES, METER_FULL });
})(typeof window !== 'undefined' ? window : globalThis);
