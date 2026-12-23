// Dash Jam - a tiny chiptune synth and sequencer. Every sound is made live with Web Audio.
(function (root) {
    'use strict';

    const SCALES = { minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], major: [0, 2, 4, 5, 7, 9, 11] };
    const CHORDS = {
        minor: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6]],
        dorian: [[0, 3, 0, 6], [0, 2, 3, 6], [0, 6, 3, 3]],
        major: [[0, 4, 5, 3], [0, 5, 3, 4], [3, 4, 0, 5]]
    };
    const BASS = ['x..x..x.x..x..o.', 'x.o.x.o.x.o.x.oo', 'x...x.x...x.x.o.', 'x.xo..x.x.xo..o.'];
    const KICK = ['x...x...x...x...', 'x..x..x...x.....', 'x.....x.x.....x.'];
    const ARPS = [[0, 2, 4, 7], [7, 4, 2, 4], [0, 4, 7, 4, 2, 4], [0, 7, 2, 7, 4, 7]];
    const RHYTHMS = ['x..x..x...x.x...', 'x.x...x.x...x...', 'x...x..x..x.....', 'x..x....x..x.x..'];

    class Sound {
        constructor() {
            this.ctx = null;
            this.muted = false;
            this.setSong({ seed: 1, bpm: 112, root: 45, mode: 'minor' });
        }

        // Browsers only allow sound after a key press or tap, so this is called from one
        start() {
            if (this.ctx) {
                if (this.ctx.state === 'suspended') this.ctx.resume();
                return;
            }
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = this.ctx = new Ctx();
            this.out = ctx.createGain();
            this.out.gain.value = this.muted ? 0 : .55;
            this.mix = ctx.createDynamicsCompressor();
            this.analyser = ctx.createAnalyser();
            this.analyser.fftSize = 128;
            this.spectrum = new Uint8Array(64);
            this.mix.connect(this.analyser);
            this.mix.connect(this.out).connect(ctx.destination);

            this.filter = ctx.createBiquadFilter();
            this.filter.type = 'lowpass';
            this.filter.frequency.value = 18000;
            this.music = ctx.createGain();
            this.music.gain.value = .7;
            this.music.connect(this.filter).connect(this.mix);
            this.sfx = ctx.createGain();
            this.sfx.connect(this.mix);

            this.echo = ctx.createDelay(1);
            const feedback = ctx.createGain();
            feedback.gain.value = .32;
            this.echo.connect(feedback).connect(this.echo);
            this.echo.connect(this.filter);
            this.echo.delayTime.value = this.stepTime * 3;

            const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
            const data = noise.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
            this.noiseBuffer = noise;

            // Pulse waves with a narrow duty cycle give the classic 8-bit tone
            this.waves = {};
            for (const [name, duty] of [['pulse12', .125], ['pulse25', .25]]) {
                const real = new Float32Array(32), imag = new Float32Array(32);
                for (let n = 1; n < 32; n++) real[n] = 2 / (n * Math.PI) * Math.sin(n * Math.PI * duty);
                this.waves[name] = ctx.createPeriodicWave(real, imag);
            }
        }

        setMuted(muted) {
            this.muted = muted;
            if (this.ctx) this.out.gain.setTargetAtTime(muted ? 0 : .55, this.ctx.currentTime, .02);
        }

        // Muffles the music, for pausing and dying
        setMuffled(muffled) {
            if (this.ctx) this.filter.frequency.setTargetAtTime(muffled ? 420 : 18000, this.ctx.currentTime, muffled ? .08 : .2);
        }

        setSong({ seed, bpm, root, mode }) {
            let s = seed * 7919 + 13;
            const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
            const pick = list => list[(r() * list.length) | 0];
            this.scale = SCALES[mode];
            this.root = root;
            this.stepTime = 15 / bpm;
            this.chords = pick(CHORDS[mode]);
            this.bass = pick(BASS);
            this.kick = pick(KICK);
            this.arp = pick(ARPS);
            const rhythm = pick(RHYTHMS);
            let note = 4;
            this.lead = [...rhythm + rhythm].map((c, i) => {
                if (c !== 'x') return null;
                note = Math.max(0, Math.min(9, note + pick([-2, -1, -1, 1, 1, 2])));
                return i % 8 === 0 ? note - note % 2 : note; // chord notes on the strong beats
            });
            if (this.ctx) this.echo.delayTime.setTargetAtTime(this.stepTime * 3, this.ctx.currentTime, .05);
        }

        freq(degree, octave = 0) {
            const len = this.scale.length;
            const semis = this.scale[((degree % len) + len) % len] + 12 * (Math.floor(degree / len) + octave);
            return 440 * 2 ** ((this.root + semis - 69) / 12);
        }

        tone(freq, at, dur, vol, { type = 'square', slide = 0, bus = this.sfx, echo = false } = {}) {
            const { ctx } = this;
            const osc = ctx.createOscillator(), gain = ctx.createGain();
            if (this.waves[type]) osc.setPeriodicWave(this.waves[type]); else osc.type = type;
            osc.frequency.setValueAtTime(freq, at);
            if (slide) osc.frequency.exponentialRampToValueAtTime(slide, at + dur);
            gain.gain.setValueAtTime(vol, at);
            gain.gain.exponentialRampToValueAtTime(.0008, at + dur);
            osc.connect(gain).connect(bus);
            if (echo) gain.connect(this.echo);
            osc.start(at);
            osc.stop(at + dur + .02);
        }

        noise(at, dur, vol, freq, type = 'highpass', bus = this.sfx) {
            const { ctx } = this;
            const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
            src.buffer = this.noiseBuffer;
            filter.type = type;
            filter.frequency.value = freq;
            gain.gain.setValueAtTime(vol, at);
            gain.gain.exponentialRampToValueAtTime(.0008, at + dur);
            src.connect(filter).connect(gain).connect(bus);
            src.start(at, Math.random() * .5, dur + .02);
        }

        // Plays one 16th note. layers: 1 bass, 2 +drums, 3 +arp, 4 +lead, 5 +harmony
        step(n, layers, at) {
            if (!this.ctx || this.muted) return;
            const s = n % 16, bus = this.music, st = this.stepTime;
            const chord = this.chords[((n / 16) | 0) % 4];

            const b = this.bass[s];
            if (b !== '.') this.tone(this.freq(chord, b === 'o' ? 0 : -1), at, st * 1.8, .3, { type: 'triangle', bus });
            if (b === 'x') this.tone(this.freq(chord, -1), at, st * 1.2, .07, { bus });
            if (layers < 2 && s % 4 === 2) this.noise(at, .03, .05, 8000, 'highpass', bus);

            if (layers >= 2) {
                if (this.kick[s] === 'x') this.tone(150, at, .16, .5, { type: 'sine', slide: 38, bus });
                if (s % 8 === 4) {
                    this.noise(at, .13, .2, 1800, 'highpass', bus);
                    this.tone(210, at, .08, .14, { type: 'triangle', slide: 120, bus });
                }
                this.noise(at, s % 4 === 2 ? .07 : .025, s % 2 ? .03 : .06, 8000, 'highpass', bus);
            }
            if (layers >= 3) {
                this.tone(this.freq(chord + this.arp[n % this.arp.length], 1), at, st * .9, .055, { type: 'pulse25', bus });
            }
            const lead = this.lead[n % 32];
            if (layers >= 4 && lead !== null) {
                this.tone(this.freq(chord + lead, 2), at, st * 2.4, .075, { type: 'pulse12', bus, echo: true });
                if (layers >= 5) this.tone(this.freq(chord + lead + 2, 2), at, st * 2, .045, { type: 'pulse25', bus });
            }
        }

        play(name, at, a = 0) {
            if (!this.ctx || this.muted) return;
            const st = this.stepTime;
            const run = (notes, gap, dur, vol, type = 'pulse25') =>
                notes.forEach((n, i) => this.tone(this.freq(n, 2), at + i * gap, dur, vol, { type, echo: true }));
            switch (name) {
                // Gems climb a five-note scale as the combo grows, so a streak plays a tune
                case 'gem': {
                    const degree = [0, 1, 2, 4, 5][a % 5] + 7 * Math.min(2, (a / 5) | 0);
                    this.tone(this.freq(degree, 2), at, .22, .17, { type: 'pulse25', echo: true });
                    this.tone(this.freq(degree + 4, 2), at + st / 2, .2, .09, { type: 'pulse12', echo: true });
                    break;
                }
                case 'dig': this.noise(at, .04, .07, 1400, 'bandpass'); break;
                case 'land': this.tone(110, at, .12, .26 * a, { type: 'triangle', slide: 45 }); this.noise(at, .06, .1 * a, 500, 'lowpass'); break;
                case 'clink': this.tone(this.freq(7, 2), at, .06, .04 * a, { type: 'triangle' }); break;
                case 'push': this.noise(at, .12, .12, 350, 'lowpass'); break;
                case 'dash': this.noise(at, .2, .16, 2400, 'bandpass'); this.tone(220, at, .18, .12, { type: 'pulse25', slide: 1200 }); break;
                case 'smash': this.noise(at, .28, .28, 900, 'lowpass'); this.tone(180, at, .2, .2, { slide: 40 }); break;
                case 'boom': this.noise(at, .55, .4, 700, 'lowpass'); this.tone(120, at, .45, .3, { type: 'triangle', slide: 28 }); break;
                case 'splat': this.tone(420, at, .1, .12, { type: 'triangle', slide: 130 }); break;
                case 'mix': run([0, 4], st / 2, .1, .08); break;
                case 'charge': run([4, 7], st / 2, .12, .07, 'pulse12'); break;
                case 'open': run([0, 2, 4, 7, 9, 11, 14], st, .35, .13); break;
                case 'win': run([0, 4, 7, 4, 7, 11, 14, 14], st, .4, .15); break;
                case 'die': run([4, 3, 2, 1, 0, -3, -7], st, .25, .13, 'square'); break;
                case 'tick': this.tone(this.freq(4, 3), at, .05, .08); break;
                case 'menu': this.tone(this.freq(a % 7, 2), at, .1, .1, { type: 'pulse25' }); break;
            }
        }

        levels() {
            if (this.ctx && !this.muted) this.analyser.getByteFrequencyData(this.spectrum);
            return this.ctx && !this.muted ? this.spectrum : null;
        }
    }

    root.DashJam.Sound = Sound;
})(window);
