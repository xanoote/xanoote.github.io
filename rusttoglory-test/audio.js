// RUST TO GLORY - music, sound effects and engines (Web Audio, everything generated in code).
//
// Layout: 1 notation helpers, 2 pattern libraries, 3 songs, 4 song compiler, 5 baked samples,
//         6 music player, 7 engines, 8 public API.
//
// Tracker notation used by the songs
//   Melody: tokens per bar, bars split by '|'. 'a5' = eighth note, 'a5.3' = 3 sixteenths, '-' = rest,
//           a trailing '~' adds vibrato, '/' slides in from the previous note. Every bar must add up to 16.
//   Chords: 'Am|F|C G|E7'   one bar each, several chords in a bar share it equally.
//   Rhythm: 16 characters per bar, '-' holds, '.' rests. Several bars are separated by spaces and cycle.
(function (root) {
    'use strict';
    const RTG = root.RTG = root.RTG || {};

    // ------------------------------------------------------------------ 1 notation
    const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    const CHORDS = {
        '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
        sus2: [0, 2, 7], sus4: [0, 5, 7], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], dim: [0, 3, 6], 5: [0, 7]
    };

    function pitchClass(letter, accidental) {
        return SEMI[letter.toLowerCase()] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
    }

    function parseChord(text) {
        const m = /^([A-G])([#b]?)(.*)$/.exec(text);
        if (!m || !CHORDS[m[3]]) throw new Error('bad chord ' + text);
        return { root: (pitchClass(m[1], m[2]) + 12) % 12, tones: CHORDS[m[3]], name: text };
    }

    // Returns [{ step, len, midi, vib, slide }] with step counted from the start of the section.
    function parseMelody(text) {
        const notes = [];
        text.split('|').forEach((bar, b) => {
            let at = 0;
            bar.trim().split(/\s+/).forEach((token) => {
                const m = /^(?:([a-g])([#b]?)(\d)|-)(?:\.(\d+))?([~/]*)$/.exec(token);
                if (!m) throw new Error('bad note ' + token);
                const len = m[4] ? +m[4] : 2;
                if (m[1]) {
                    notes.push({
                        step: b * 16 + at, len,
                        midi: 12 * (+m[3] + 1) + pitchClass(m[1], m[2]),
                        vib: m[5].includes('~'), slide: m[5].includes('/')
                    });
                }
                at += len;
            });
            if (at !== 16) throw new Error('bar ' + (b + 1) + ' has ' + at + ' steps: ' + bar);
        });
        return notes;
    }

    // ------------------------------------------------------------------ 2 patterns
    // Bass: 0 root, o octave, 3/5 = chord third and fifth; fixed steps: 1 semitone, 2 tone, m minor third, 4 fourth, b tritone,
    // 6 sixth, 7 minor seventh, l a tone below. Patterns starting with 'r' are guitar riffs, 'neon' ones are analogue arpeggios.
    const BASS = {
        rTitle: '0-000-0-m-4-0-00', rPunk: '0-0-0-0-0-0-m-4-', rAlley: '0--00.m.4.0-m-0-', rRave: '0.00.00.0.00m.4.',
        rHornet: '000000m-0000004-', rTorch: '0-..0-m-..4-m-0-', rIce: '0.0.00.0.0.00.2-', rDune: '0-000-001-000-00',
        rGar1: '0--0..m-4-..b-4-', rGar2: 'm--0..l-0---....', neon: '00o000o000o00o5o', neon2: '0-o-0-o-0-o-0-5-',
        gallop: '0-000-000-000-00', gallopO: '0-000-0o0-000-oo', oct: '0-o-0-o-0-o-0-o-', eight: '0-0-0-0-0-0-0-0-',
        drive: '0.000.000.000.oo', offO: '..0-..0-..0-..o-',
        punk: '0-0-0-0-0-0-5-o-', boogie: '0-0-5-5-6-6-5-5-', boogie7: '0-0-5-5-7-7-6-5-',
        slap: '0..0..o.0.o..0.o', slap2: '0..0..o.0.5.7.o.', long: '0---------------', half: '0-------0-------',
        push: '0--0--0-0--0--o-',
        trance: '.000.000.000.00o', stomp: '0-0-....0-0-..0-', drone: '0-----00----0-5-'
    };

    // Drums: k kick, s snare, p clap, h hat, o open hat, r ride, c crash, T/M/L toms, b block, d/e hand drum low/high.
    // Digits are velocities 1-9, x = 9.
    const DRUMS = {
        none: '',
        four: 'k x...x...x...x... s ....x.......x... o ..5...5...5...5. h 4.2.4.2.4.2.4.2.',
        fourP: 'k x...x...x...x... p ....x.......x... s ....6.......6... o ..6...6...6...6. h 3.2.3.2.3.2.3.2.',
        kick: 'k x...x...x...x... h ..4...4...4...4.',
        punk: 'k x...x...x...x... s ..x...x...x...x. h 6...6...6...6...',
        punk2: 'k x...x...x...x.6. s ..x...x...x...x. o 5...5...5...5...',
        rock: 'k x.....x.x.x..... s ....x.......x... h 7.5.7.5.7.5.7.5.',
        rockO: 'k x.....x.x.x...x. s ....x.......x... o 6...6...6...6... h ..4...4...4...4.',
        twist: 'k x...x...x...x... s ....x.5.....x... h 7.4.7.4.7.4.7.4. b ....4..4....4..4',
        funk: 'k x..x..x...x..... p ....x.......x... s .......3.2.....3 h 6354635463546354',
        funk2: 'k x..x..x...x...x. p ....x.......x... s ....7..3.3..7..3 o ..5...5...5...5. h 5.3.5.3.5.3.5.3.',
        brk: 'k x.x.......xx.... s ....x..4.4..x..4 h 7.5.7.5.7.5.7.5.',
        brk2: 'k x.x...x...xx..x. s ....x..4.4..x..4 r 6.6.6.6.6.6.6.6.',
        gal: 'k x..xx...x..xx... s ....x.......x... h 7.547.547.547.54',
        galO: 'k x..xx..xx..xx... s ....x.......x... o 6...6...6...6... h ..54..54..54..54',
        halft: 'k x.....x......... s ........x....... h 5...5...5...5...',
        stomp: 'k x.x.....x.x..... p ....x.......x... L 5.5.....5.5.....',
        stompS: 'k x.x.....x.x...6. p ....x.......x... s ....8.......8... o 5...5...5...5...',
        dar: 'k x.......x....... d x..x....x..x.... e ..5...x.5.5.x.55 h ..3...3...3...3.',
        dar4: 'k x..xx..xx..xx... s ....x.......x... d x..x....x..x.... e ..4...7.4.4.7.44 o 5...5...5...5...',
        win: 'k x.x.x...x...x.xx s ....x.......x.77 T ..........x..... L ...........x....', winEnd: 'k x..x............ s x..x............ c x...............',
        softDry: 'k 7.......5....... p ....3.......3... h ..2...2...2.....',
        march: 'k x...x...x...x... s 7.337.337.337777 c x...............',
        b1: 'k x...x...x...x... s 5...5...5...5...', b2: 'k x...x...x...x... s 5.4.6.4.6.5.7.5.', b3: 'k x...x...x...x... s 5455656567677878',
        swag: 'k x.....x..x...... s ........x....... h 5.3.5.3.5.3.5.33',
        wave: 'k x...x...x...x... gs ....x.......x... h 5.4.5.4.5.4.5.4. o ..4...4...4...4.', waveH: 'k x.......x.x..... gs ........x....... h 4.3.4.3.4.3.4.3.',
        // fills
        f1: 'k x...x...x....... s ....x...67677899 T ................', f2: 'k x.......x....... s x.77............ T ....887......... M .......887...... L ..........889988',
        f3: 'k x.....x.....x... s x.....x.....x.77 c x...............', f4: 'k x...x...x...x... s ....x...x..x..xx h 7.5.7.5.........',
        f5: 'k x.x.x.x......... p ........x.x.x.xx', f6: 'k x..x..x......... d x..x..x......... e ........5677899x s ............7.9.'
    };

    // Workshop percussion on top of the kit: anv anvil, clk hammer on pipe, stm steam valve, hey the gang.
    const METAL = {
        none: '', anvil: 'anv ....7.......7...', anvil2: 'anv ..5..4......5..4', clank: 'clk x.....5...6.....', hey: 'hey ........x.......', hey4: 'hey ....x.......x...',
        work: 'clk 8.........6..... anv ......5......3.4 stm ............6...', work2: 'anv ....6..3....6... clk 8.........5.5...', stamp: 'k x............... clk x...............', heyx: 'hey x...............'
    };
    const GTR = { chug: 'x-mmx-mmx-mmx-mm', hold: 'x---------------', hits: 'x-----x---------', two: 'x-------x-------', eight: 'm.m.m.m.m.m.m.m.', up: '..x-..x-..x-..x-' };
    const CHIP = { up: '..x-..x-..x-..x-', long: 'x---------------', sync: 'x--x--x---x--x--', stab: 'x.....x...x.....', two: 'x-------x-------', one: 'x---............', none: '................' };
    // Digits count chord tones upwards, passing into the next octave.
    const ARP = {
        up: '0123012301230123', wave: '0123432101234321', oct: '0303131324241313',
        high: '3543354335433545', ice: '0241352402413524', roll: '0214021402140214', slow: '0-1-2-3-4-3-2-1-', skip: '0.23.12.0.23.124'
    };

    // ------------------------------------------------------------------ 3 songs
    // order: 'section' or ['section', { overrides }]. The last two entries are the big finish: setIntensity(1) jumps there.
    // Song fields:    key = semitones for the whole song, gain and mix = level trims taken from measured renders.
    // Section fields: tr = key change, harm = chord-tone second voice, oct = lead doubled an octave down, metal = workshop percussion,
    //                 hit = orchestra stabs, gtr '=' = guitar follows the bass riff, open = filter opens during the section, rise = noise sweep.
    //
    // Three colours run through the soundtrack: punk (fast power chords, shouted hooks), neon (analogue bass arpeggios, gated snare,
    // wide pads, gliding 'soar' lead) and steampunk (hammer, anvil, steam, pipe organ, brass).
    // Every hook is one or two bars long and comes back at least three times. The title hook (3+3+2: a leap up a fifth, a wobble, then home)
    // is the family tune: 'finale', 'win' and the 'promoted' sting turn it into a major key.
    const HOOK = 'e5.3 b5.3 a5 b5.6 g5|g5.6 a5 e5.8~|d5.3 a5.3 g5 a5.6 f#5|g5.6 a5 b5.8~';
    const HOOK_MAJOR = 'g5.3 d6.3 c6 d6.6 b5|b5.6 c6 g5.8~|f#5.3 c6.3 b5 c6.6 a5|b5.6 c6 d6.8~';

    const SONGS = {
        // Punk anthem with a neon middle. The whole band slams into the hook on the very first beat.
        title: {
            title: 'Rust to Glory', bpm: 152, gain: 1, pump: 0.5, inst: 'grind',
            sections: {
                intro: { ch: 'Em|C|D|G', lead: HOOK, bass: 'eight', dr: 'punk2', gtr: 'hold', hit: 'one', metal: 'anvil', oct: 1, fill: 'f3' },
                verse: { ch: 'Em|Em|G|A|Em|Em|C|B7', lead: 'e5 - e5.1 g5.1 e5 b4 d5 e5.4|-.8 g5.1 a5.1 g5 e5.4|d5 - d5.1 g5.1 d5 b4 d5 g5.4|-.8 a5.1 b5.1 a5 e5.4|e5 - e5.1 g5.1 e5 b4 d5 e5.4|-.8 g5.1 a5.1 b5 g5.4|c6.3 b5.3 g5 e5.4 g5.4|b5.3 a5.3 f#5 d#5.4 f#5.4', inst: 'square', bass: 'rTitle', gtr: '=', dr: 'rock', metal: 'clank anvil', fill: 'f1' },
                build: { ch: 'C|D|B|B7', lead: 'e5 - e5 - g5.4 e5.4|f#5 - f#5 - a5.4 f#5.4|f#5 - b5 - d#6.4 b5.4|b5 b5 b5 b5 a5.4 f#5.4', bass: 'eight', dr: 'b1 b1 b2 b3', gtr: 'eight', rise: 1, open: 1 },
                chorus: { ch: 'Em|C|D|G|Em|C|D|Em', lead: HOOK + '|e5.3 b5.3 a5 b5.6 g5|g5.6 a5 e5.8~|d5.3 a5.3 g5 a5.4 f#5.4|e5.12~ -.4', bass: 'oct', dr: 'four', gtr: 'hold', arp: 'up', pad: 'long', harm: 1, metal: 'none hey', fill: 'f1' },
                chorus2: { ch: 'Em|C|D|G|C|D|Em|Em', lead: HOOK + '|g5.3 c6.3 b5 c6.6 b5|f#5.3 d6.3 c6 d6.8~|b5.3 a5.3 b5 g5.4 e5.4|e5.12~ -.4', bass: 'gallopO', dr: 'galO', gtr: 'chug', arp: 'high', pad: 'long', harm: 1, oct: 1, metal: 'hey4', hit: 'one', fill: 'f2' },
                brk: { ch: 'G|D|Am|C|G|D|C|B7', lead: 'b5.4 d6.6~ c6 b5.4|a5.12~ f#5.4|c6.4 e6.6~ d6 c6.4|g5.12~ e5.4|b5.4 d6.6~ c6 b5.4|a5.4 d6.4 f#6.8~|e6.6 d6 c6.4 g5.4|b5.4 d#6.4 f#6.8~', inst: 'soar', bass: 'neon', dr: 'waveH waveH waveH waveH wave wave wave wave', pad: 'long', arp: 'roll', fill: 'f1' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { inst: 'grind', dr: 'rockO', harm: 1 }], 'chorus', 'brk', 'build', ['chorus', { tr: 2, dr: 'fourP', oct: 1 }], ['chorus2', { tr: 2 }]]
        },

        // Half-time swagger with a dirty bass riff. The percussion is somebody working on a car; the bridge is the neon sign outside.
        garage: {
            title: 'Grease, Steam and Swagger', bpm: 104, gain: 1, mix: { lead: 1.15 }, pump: 0.3, swing: 0.2, inst: 'grind', key: -2,
            sections: {
                intro: { ch: 'Em|Em|Em|Em', bass: 'rGar1 rGar2', gtr: 'none none = =', dr: 'none none swag swag', metal: 'work', open: 1 },
                a: { ch: 'Em|Em|Em|Em|Am|Am|Em|Em', lead: '-.8 b5.3 a5.1 g5 e5|d5.1 e5.7~/ -.8|-.8 b5.3 a5.1 b5 d6|b5.6~ g5 e5.6~ -|-.8 e5 a5.1 c6.1 a5.4|e5.6~ c5 a4.6~ -|-.8 b5.3 a5.1 g5 e5|d5.1 e5.7~/ -.8', bass: 'rGar1 rGar2', gtr: '=', dr: 'swag', metal: 'work work2' },
                b: { ch: 'C|D|Em|Em|C|D|B7|B7', lead: 'e5.4 g5.4 c6.6~ -|d6.4 a5.4 f#5.6~ -|g5.4 b5.4 e6.6~ -|d6.3 b5.3 g5 e5.6~ -|e5.4 g5.4 c6.4 e6.4|d6.4 a5.4 f#5.6~ -|d#5.3 f#5.3 a5 b5.6~ -|d#6.4 b5.4 f#5.6~ -', inst: 'soar', bass: 'neon2', dr: 'waveH', arp: 'roll', pad: 'long', fill: 'f5' },
                solo: { ch: 'Em|Em|Am|Em', bass: 'rGar1 rGar2', gtr: '=', dr: 'stomp', metal: 'work2 work', chip: 'stab' }
            },
            order: ['intro', 'a', 'b', ['a', { inst: 'organ', harm: 1, chip: 'stab' }], 'solo', 'b', ['a', { arp: 'slow' }], 'solo']
        },

        // 0 Folkrace: three chords, one snarl and a gang shouting back.
        race0: {
            title: 'Last Rites', bpm: 172, gain: 1, pump: 0.35, inst: 'grind', echo: 0.7,
            sections: {
                intro: { ch: 'Am|Am|F|G', lead: '-.16|-.8 e5 g5 a5 -|-.16|-.8 b5 a5 g5 -', bass: 'rPunk', gtr: '=', dr: 'rock rock punk2 punk2', metal: 'none hey', hit: 'one', fill: 'f1' },
                verse: { ch: 'Am|Am|G|G|F|F|E|E7', lead: 'a4.1 a4.1 c5 a4 - c5 d5 e5.4|-.8 e5.1 d5.1 c5 a4.4|g4.1 g4.1 b4 g4 - b4 d5 g5.4|-.8 g5.1 d5.1 b4 d5.4|a4.1 a4.1 c5 a4 - c5 d5 f5.4|-.8 c6.1 a5.1 f5 c5.4|b4.1 b4.1 e5 b4 - e5 g#5 b5.4|e5 g#5 b5 d6 e6.8~', inst: 'square', bass: 'rPunk', gtr: '=', dr: 'punk', metal: 'clank none', fill: 'f1' },
                chorus: { ch: 'F|G|Am|Am|F|G|E|E7', lead: 'a5 a5 a5 g5 a5.4 c6.4|b5 b5 b5 a5 b5.4 g5.4|a5.3 c6.3 b5 a5.8~|-.8 e5 g5 a5 -|a5 a5 a5 g5 a5.4 c6.4|b5 b5 b5 a5 b5.4 d6.4|b5.3 g#5.3 b5 e6.8~|d6.4 b5.4 g#5.4 e5.4', bass: 'punk', gtr: 'chug', dr: 'punk2', harm: 1, arp: 'up', metal: 'none none none hey4', fill: 'f1' },
                chorus2: { ch: 'F|G|Am|C|F|G|Am|Am', lead: 'a5 a5 a5 g5 a5.4 c6.4|b5 b5 b5 a5 b5.4 g5.4|a5.3 c6.3 b5 a5.8~|g5.3 e5.3 g5 c6.8~|a5 a5 a5 g5 a5.4 c6.4|b5 b5 b5 a5 b5.4 d6.4|a5.3 c6.3 b5 a5.4 e5.4|a5.12~ -.4', bass: 'eight', gtr: 'hold', dr: 'fourP', harm: 1, oct: 1, arp: 'high', metal: 'hey4', fill: 'f3' },
                brk: { ch: 'Am|Am|Dm|Dm|F|F|E|E', lead: 'a4.4 c5.4 e5.8~|e5.6 d5 c5.8~|d5.4 f5.4 a5.8~|a5.6 g5 f5.8~|c6.6 a5 f5.8~|a5.6 g5 f5.8~|e5.4 g#5.4 b5.8~|b5.4 g#5.4 e5.8~', inst: 'organ', bass: 'rTorch', gtr: 'none none none none = = = =', dr: 'stomp', metal: 'anvil hey' },
                build: { ch: 'F|G|E|E7', lead: 'a5 - a5 - c6.4 a5.4|b5 - b5 - d6.4 b5.4|b5 - b5 - e6.4 b5.4|e6 e6 d6 d6 b5 b5 g#5 g#5', bass: 'eight', dr: 'b1 b1 b2 b3', gtr: 'eight', rise: 1, open: 1 }
            },
            order: ['intro', 'verse', 'chorus', ['verse', { inst: 'grind', dr: 'punk2' }], 'chorus', 'chorus2', 'brk', 'build', ['chorus', { tr: 2 }], ['chorus2', { tr: 2 }]]
        },

        // 1 Rokkiralli: psychobilly. A twelve-bar brawl on eight angry cylinders.
        race1: {
            title: 'Bare Knuckle', bpm: 170, gain: 1, pump: 0.3, inst: 'grind', echo: 0.8,
            sections: {
                intro: { ch: 'A7|A7|D7|E7', lead: 'a5 - a5 g5 e5.4 c#5.4|-.4 e5 g5 a5.8~|d6 - d6 c6 a5.4 f#5.4|e6 e6 - e6 - b5 g#5 e5', bass: 'boogie', dr: 'twist', gtr: '=', metal: 'clank', hit: 'one', fill: 'f1' },
                verse: { ch: 'A7|A7|A7|A7|D7|D7|A7|A7|E7|D7|A7|E7', lead: 'a4 c5.1 c#5.3/ e5 g5.4 e5 c#5|a5.4 g5 e5 -.4 e5 g5|a5 a5 g5 e5 c#5.4 a4.4|c5.1 c#5.3/ a4.4 -.8|d5 f5.1 f#5.3/ a5 c6.4 a5 f#5|d6.4 c6 a5 -.4 a5 c6|e5 g5 a5 g5 e5.4 c#5.4|a4.4 c#5 e5 a5.8~|b5.4 g#5 b5 d6.4 b5.4|a5.4 f#5 a5 c6.4 a5.4|a5 g5 e5 d5 c#5 a4 c#5 e5|e5 e5 g#5 g#5 b5.4 e5.4', inst: 'pulse', bass: 'boogie boogie7', dr: 'twist', gtr: 'up', metal: 'none none none hey4', fill: 'f4' },
                chorus: { ch: 'A7|A7|D7|D7|E7|D7|A7|E7', lead: 'a5 - a5 g5 e5.4 c#5.4|-.4 e5 g5 a5.8~|d6 - d6 c6 a5.4 f#5.4|-.4 a5 c6 d6.8~|e6 - e6 d6 b5.4 g#5.4|d6 - d6 c6 a5.4 f#5.4|a5 g5 e5 g5 a5.4 c#6.4|b5 g#5 e5 g#5 b5.8~', bass: 'boogie', dr: 'punk2', gtr: 'chug', harm: 1, metal: 'none hey', fill: 'f1' },
                chorus2: { ch: 'F#m|D|A|E|F#m|D|E|A', lead: 'c#6.6 a5 f#5.8~|d6.6 a5 f#5.8~|e6.6 c#6 a5.8~|b5.4 e6.4 g#5.8~|c#6.6 a5 f#5.8~|d6.6 a5 f#5.8~|g#5 b5 e6 g#6 e6.4 b5.4|a5.4 a5 a5 a5.6~ -', bass: 'eight', dr: 'fourP', gtr: 'hold', arp: 'up', harm: 1, oct: 1, metal: 'anvil hey4', fill: 'f2' },
                brk: { ch: 'A7|A7|G|G|D|D|E7|E7', lead: 'a5 - - - e5 g5 a5 -|- a5 c6 a5 g5 e5 c#5.4|b5 - - - d5 g5 b5 -|- b5 d6 b5 g5 d5 b4.4|a5 - - - a5 d6 f#6 -|- f#6 e6 d6 a5 f#5 d5.4|e5.4 g#5.4 b5.4 d6.4|e6.16~', inst: 'organ', bass: 'rTorch', gtr: '=', dr: 'stomp stomp stomp stomp stomp stomp b2 b3', metal: 'anvil', rise: 1 }
            },
            order: ['intro', 'verse', 'chorus', ['verse', { inst: 'grind', dr: 'rock' }], 'chorus', 'chorus2', 'brk', ['chorus', { tr: 3, arp: 'up' }], ['chorus2', { tr: 3 }]]
        },

        // 2 Dirt Autocross: neon street funk-punk. The hook always waits one beat, then jumps you.
        race2: {
            title: 'Alley Rat', bpm: 146, gain: 1, pump: 0.5, inst: 'grind', key: -2,
            sections: {
                intro: { ch: 'Em|Em|Em|D', lead: '-.16|-.16|- e5.1 e5.1 g5 e5 b5.4 a5 g5|- f#5.1 f#5.1 a5 f#5 d5.6~ -', bass: 'neon', dr: 'wave', pad: 'long', metal: 'clank anvil2', hit: 'one', fill: 'f5' },
                verse: { ch: 'Em|A|Em|A|Em|A|C|B7', lead: 'e5 - g5.1 a5.1 - b5.3 a5.1 g5 e5|c#6.3 a5.3 - e5 a5.4 -|e5 - g5.1 a5.1 - b5.3 a5.1 g5 e5|c#6.3 e6.3 - c#6 a5.4 -|b5.3 g5.3 e5 g5 - b5 d6|c#6.3 a5.3 e5 a5 - c#6 e6|e6.3 c6.3 g5 c6 - e6 g6|f#6.3 d#6.3 b5 a5.4 f#5.4', inst: 'thin', bass: 'slap slap2', dr: 'funk', chip: 'stab', metal: 'anvil2 none', fill: 'f5' },
                chorus: { ch: 'Em|D|C|B7|Em|D|C|B7', lead: '- e5.1 e5.1 g5 e5 b5.4 a5 g5|- f#5.1 f#5.1 d5 f#5 a5.6~ -|- g5.1 g5.1 c6 g5 e6.4 d6 c6|- f#5.1 f#5.1 a5 f#5 d#5.6~ -|- e5.1 e5.1 g5 e5 b5.4 a5 g5|- a5.1 a5.1 d6 a5 f#6.6~ -|- g5.1 g5.1 c6 g5 e6.4 c6.4|d#6.3 b5.3 a5 f#5.6~ -', bass: 'rAlley', gtr: '=', dr: 'funk2', arp: 'up', harm: 1, metal: 'none hey', hit: 'one', fill: 'f1' },
                chorus2: { ch: 'C|D|Em|Em|C|D|E|E', lead: 'e6 e6.4 d6 c6.4 g5.4|f#6 f#6.4 e6 d6.4 a5.4|g6.6 f#6 e6.8~|- e5.1 e5.1 g5 e5 b5.4 a5 g5|e6 e6.4 d6 c6.4 g5.4|f#6 f#6.4 e6 d6.4 a5.4|g#6.16~|- e6.1 e6.1 g#6 e6 b5.6~ -', inst: 'soar', bass: 'neon', dr: 'wave', arp: 'high', gtr: 'hold', harm: 1, oct: 1, pad: 'long', metal: 'hey4', fill: 'f5' },
                brk: { ch: 'Am|Bm|C|D|Am|Bm|C|B7', lead: 'c5.8 e5.8~|d5.8 f#5.8~|e5.6 g5 c6.8~|a5.12~ f#5.4|c6.8 a5.8~|b5.8 d6.8~|c6.6 b5 g5.8~|f#5.4 a5.4 b5.4 d#6.4', inst: 'soar', bass: 'half half half half neon neon neon neon', dr: 'none none none none waveH waveH b2 b3', arp: 'roll', pad: 'long', metal: 'work2', rise: 1, open: 1 }
            },
            order: ['intro', 'verse', 'chorus', ['verse', { inst: 'square', harm: 1, dr: 'funk2', arp: 'skip' }], 'chorus', 'chorus2', 'brk', ['chorus', { tr: 3, dr: 'fourP' }], ['chorus2', { tr: 3 }]]
        },

        // 3 Club Rallycross: warehouse rave with a crowbar. One hammering rhythm, again and again.
        race3: {
            title: 'Joker 16V', bpm: 154, gain: 1, pump: 0.65, inst: 'saw',
            sections: {
                intro: { ch: 'Fm|Db|Ab|Eb', lead: 'c6 c6.1 c6.1 ab5 bb5 c6.4 f5.4|db6 db6.1 db6.1 c6 bb5 ab5.8~|-.16|-.16', inst: 'thin', bass: 'neon neon rRave rRave', dr: 'kick kick fourP fourP', gtr: 'none none = =', chip: 'sync', metal: 'clank', hit: 'one', fill: 'f1' },
                verse: { ch: 'Fm|Fm|Db|Db|Bbm|Bbm|C|C7', lead: 'f5.1 -.1 f5.1 -.1 ab5 f5 c5.4 f5.4|-.8 ab5 bb5 c6.4|f5.1 -.1 f5.1 -.1 ab5 f5 db5.4 f5.4|-.8 ab5 bb5 db6.4|bb5.1 -.1 bb5.1 -.1 db6 bb5 f5.4 bb5.4|-.8 db6 eb6 f6.4|e5.1 -.1 e5.1 -.1 g5 e5 c5.4 e5.4|g5.1 -.1 g5.1 -.1 bb5 g5 c6.8~', inst: 'square', bass: 'rRave', gtr: '=', dr: 'four', metal: 'anvil2', fill: 'f4' },
                build: { ch: 'Db|Eb|C|C', lead: 'ab5 - ab5 - db6 - db6 -|bb5 - bb5 - eb6 - eb6 -|e6 e6 c6 c6 g5 g5 e5 e5|c6 c6 c6 c6 c6.4 -.4', bass: 'neon', dr: 'b1 b1 b2 b3', pad: 'two', rise: 1, open: 1 },
                chorus: { ch: 'Fm|Db|Ab|Eb|Fm|Db|Ab|Eb', lead: 'c6 c6.1 c6.1 ab5 bb5 c6.4 f5.4|db6 db6.1 db6.1 c6 bb5 ab5.8~|c6 c6.1 c6.1 ab5 bb5 c6.4 eb6.4|bb5.4 g5 ab5 bb5.8~|c6 c6.1 c6.1 ab5 bb5 c6.4 f5.4|db6 db6.1 db6.1 c6 db6 f6.8~|eb6 eb6.1 eb6.1 c6 db6 eb6.4 c6.4|bb5.4 ab5 bb5 g5.8~', bass: 'offO', dr: 'fourP', gtr: 'up', pad: 'long', arp: 'oct', harm: 1, hit: 'one', fill: 'f1' },
                chorus2: { ch: 'Db|Eb|Fm|Cm|Db|Eb|Fm|Fm', lead: 'f6.6 eb6 db6.4 ab5.4|eb6.6 db6 bb5.4 g5.4|ab5.6 bb5 c6.8~|g5.6 ab5 g5.4 eb5.4|f6.6 eb6 db6.4 ab5.4|g6.6 f6 eb6.4 bb5.4|c6 c6.1 c6.1 ab5 bb5 c6.4 ab5.4|f5.8~ -.8', inst: 'soar', bass: 'neon', dr: 'wave', pad: 'long', arp: 'high', gtr: 'hold', harm: 1, oct: 1, metal: 'anvil hey4', fill: 'f2' },
                brk: { ch: 'Db|Ab|Bbm|Fm|Db|Ab|Gb|C', lead: 'f5.8 ab5.8~|eb5.12~ c5.4|db5.6 eb5 f5.8~|c5.16~|f5.8 db6.8~|c6.12~ ab5.4|bb5.6 ab5 gb5.8~|g5.8 e5.4 g5.4', inst: 'organ', bass: 'long', dr: 'none none waveH waveH waveH waveH waveH waveH', pad: 'long', arp: 'slow', metal: 'work' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { harm: 1, arp: 'oct' }], ['chorus', { inst: 'grind' }], 'chorus2', 'brk', 'build', ['chorus', { tr: 2, bass: 'trance', oct: 1 }], ['chorus2', { tr: 2 }]]
        },

        // 4 Crosscar: skate punk with tremolo picking, because the engine never stops buzzing either.
        race4: {
            title: 'Hornet Cage', bpm: 174, gain: 1, pump: 0.45, inst: 'grind',
            sections: {
                intro: { ch: 'Dm|Dm|Bb|C', lead: 'd6.1 d6.1 d6.1 d6.1 c6 a5 d6.4 f6.4|-.16|d6.1 d6.1 d6.1 d6.1 c6 bb5 f5.8~|e6.4 d6 c6 g5.8~', bass: 'rHornet', gtr: '=', dr: 'punk2', metal: 'none hey4 none none', hit: 'one', fill: 'f1' },
                verse: { ch: 'Dm|Dm|C|C|Bb|Bb|A7|A7', lead: 'd5.1 d5.1 a5 - d5.1 d5.1 a5 g5 f5.4|d5.1 d5.1 a5 - d5.1 d5.1 d6 a5 f5.4|c5.1 c5.1 g5 - c5.1 c5.1 g5 f5 e5.4|c5.1 c5.1 g5 - c5.1 c5.1 c6 g5 e5.4|d5.1 d5.1 f5 - d5.1 d5.1 f5 g5 bb5.4|d5.1 d5.1 f5 - d5.1 d5.1 d6 bb5 f5.4|c#5.1 c#5.1 e5 - c#5.1 c#5.1 e5 g5 a5.4|c#5.1 c#5.1 e5 - e5.1 g5.1 a5.1 c#6.1 e6 -.4', inst: 'thin', bass: 'rHornet', gtr: '=', dr: 'punk', metal: 'none anvil', fill: 'f1' },
                build: { ch: 'Gm|Bb|A|A7', lead: 'g5 - g5 - bb5.4 g5.4|bb5 - bb5 - d6.4 bb5.4|c#6 - c#6 - e6.4 c#6.4|e6 e6 e6 e6 c#6.4 a5.4', bass: 'eight', dr: 'b1 b1 b2 b3', gtr: 'eight', rise: 1, open: 1 },
                chorus: { ch: 'Dm|Bb|F|C|Dm|Bb|F|C', lead: 'd6.1 d6.1 d6.1 d6.1 c6 a5 d6.4 f6.4|d6.1 d6.1 d6.1 d6.1 c6 bb5 f5.8~|c6.1 c6.1 c6.1 c6.1 bb5 a5 c6.4 f6.4|e6.4 d6 c6 g5.8~|d6.1 d6.1 d6.1 d6.1 c6 a5 d6.4 f6.4|d6.1 d6.1 d6.1 d6.1 f6 d6 bb5.8~|c6.1 c6.1 c6.1 c6.1 bb5 a5 f6.4 a6.4|g6.4 e6 c6 g5.8~', bass: 'oct', dr: 'punk2', gtr: 'hold', arp: 'up', harm: 1, metal: 'none none none hey4', fill: 'f1' },
                chorus2: { ch: 'Gm|Bb|Dm|C|Gm|Bb|C|Dm', lead: 'bb5.6 a5 g5.4 d6.4|d6.6 c6 bb5.4 f5.4|a5.6 bb5 a5.4 f5.4|g5.4 c6.4 e6.8~|bb5.6 a5 g5.4 d6.4|d6.6 c6 bb5.4 d6.4|e6.4 d6 c6 e6.4 g6.4|d6.12~ -.4', inst: 'soar', bass: 'gallop', dr: 'fourP', arp: 'high', gtr: 'chug', pad: 'long', harm: 1, oct: 1, metal: 'hey4', fill: 'f3' },
                brk: { ch: 'Bb|F|Gm|Dm|Bb|F|A|A', lead: 'd5.8 f5.8~|c5.12~ a4.4|bb4.6 c5 d5.8~|f5.12~ -.4|d5.8 bb5.8~|a5.12~ f5.4|e5.6 d5 c#5.8~|e5.4 a5.4 c#6.8~', inst: 'organ', bass: 'half', dr: 'halft', arp: 'roll', pad: 'long', metal: 'anvil', gtr: 'none none none none hold hold hold hold' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { inst: 'square', dr: 'punk2', harm: 1 }], 'chorus', 'chorus2', 'brk', 'build', ['chorus', { tr: 2, bass: 'gallopO' }], ['chorus2', { tr: 2 }]]
        },

        // 5 Mega Rallycross: arena metal. Stomp, stomp, clang, and a terrace chant anybody can shout.
        race5: {
            title: 'Blowtorch', bpm: 156, gain: 1, mix: { drums: 0.92 }, pump: 0.4, inst: 'grind', key: 2,
            sections: {
                intro: { ch: 'Em|Em|Em|D', lead: '-.16|-.16|e5 e5 - g5 - e5 a5 g5|d5 d5 - f#5.4 e5 d5.4', bass: 'rTorch', gtr: '=', dr: 'stomp stomp stompS stompS', metal: 'anvil', hit: 'one', fill: 'f3' },
                verse: { ch: 'Em|Em|G|A|Em|Em|C|D', lead: 'e5 e5 - g5 - e5 a5 g5|-.8 b5 a5 g5 e5|g5 g5 - b5 - g5 d6 b5|-.8 c#6 a5 g5 a5|e5 e5 - g5 - e5 a5 g5|-.8 e6 d6 b5 g5|c6 c6 - e6 - c6 g5 e5|d6 d6 - f#6.4 e6 d6 a5', inst: 'brass', bass: 'rTorch', gtr: '=', dr: 'rock', metal: 'clank', fill: 'f2' },
                build: { ch: 'Am|Am|B|B7', lead: 'c6 c6 - c6 e6.4 c6.4|e6 e6 - e6 a6.4 e6.4|d#6 d#6 - d#6 f#6.4 d#6.4|b5 b5 b5 b5 d#6.4 f#6.4', bass: 'eight', dr: 'b1 b1 b2 b3', gtr: 'eight', rise: 1, open: 1 },
                chorus: { ch: 'Em|C|G|D|Em|C|G|B', lead: 'b5.4 a5 g5 b5.4 e5.4|g5.4 a5 g5 e5.8~|b5.4 a5 g5 b5.4 d6.4|a5.12~ -.4|b5.4 a5 g5 b5.4 e5.4|c6.4 b5 a5 g5.8~|b5.4 c6 b5 d6.4 g6.4|f#6.4 d#6.4 b5.8~', bass: 'drive', dr: 'stompS', gtr: 'hold', pad: 'long', arp: 'up', harm: 1, oct: 1, metal: 'none none none hey4', fill: 'f1' },
                chorus2: { ch: 'C|D|Em|G|C|D|Em|Em', lead: 'e6.4 e6 e6 g6.4 e6.4|d6.4 d6 d6 f#6.4 d6.4|e6.6 d6 b5.8~|d6.6 b5 g5.4 b5.4|e6.4 e6 e6 g6.4 e6.4|d6.4 d6 d6 f#6.4 a6.4|b5.4 a5 g5 b5.4 e5.4|e5.12~ -.4', inst: 'saw', bass: 'gallop', dr: 'galO', gtr: 'chug', arp: 'high', pad: 'long', harm: 1, oct: 1, metal: 'hey4', hit: 'one', fill: 'f2' },
                brk: { ch: 'Em|D|C|B|Em|D|C|B7', lead: 'e5.4 g5.4 b5.8~|a5.4 f#5.4 d5.8~|g5.4 e5.4 c5.8~|b4.4 d#5.4 f#5.8~|b5.4 e6.4 g6.8~|f#6.4 d6.4 a5.8~|e6.4 c6.4 g5.8~|f#5.4 a5.4 b5.4 d#6.4', inst: 'organ', bass: 'stomp', dr: 'stomp stomp stomp stomp stompS stompS stompS stompS', metal: 'anvil hey', pad: 'long' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { harm: 1, dr: 'rockO' }], 'chorus', 'chorus2', 'brk', 'build', ['chorus', { tr: 2 }], ['chorus2', { tr: 2 }]]
        },

        // 6 Hillclimb: steampunk baroque. A pipe organ, a circle of fifths and one gear (semitone) up per chorus.
        race6: {
            title: 'Wing And Prayer', bpm: 166, gain: 1, pump: 0.45, inst: 'organ',
            sections: {
                intro: { ch: 'Am|Dm|E7|Am', lead: 'e6.6 d6 c6.4 a5.4|f6.6 e6 d6.4 a5.4|b5.4 e6.4 g#6.4 e6.4|a5.1 b5.1 c6.1 b5.1 a5.1 g#5.1 a5.1 b5.1 a5.8~', bass: 'half half eight eight', dr: 'march march kick kick', gtr: 'hold', hit: 'one', metal: 'clank', fill: 'f1' },
                verse: { ch: 'Am|Am|E7|E7|Am|Am|Dm|E7', lead: 'a5.1 b5.1 c6.1 a5.1 e5 a5 c6.1 b5.1 a5.1 b5.1 c6.4|e6.1 d6.1 c6.1 b5.1 a5 c6 e6.4 a5.4|b5.1 c6.1 d6.1 b5.1 g#5 b5 d6.1 c6.1 b5.1 c6.1 d6.4|e6.1 d6.1 c6.1 b5.1 g#5 b5 e6.4 e5.4|a5.1 b5.1 c6.1 a5.1 e5 a5 c6.1 b5.1 a5.1 b5.1 c6.4|e6.1 f6.1 g6.1 e6.1 c6 e6 a6.4 e6.4|f6.1 e6.1 d6.1 e6.1 f6 d6 a5 d6 f6.4|e6.1 d6.1 c6.1 b5.1 g#5 b5 e5 g#5 b5.4', inst: 'thin', bass: 'oct', dr: 'gal', chip: 'up', gtr: 'eight', metal: 'anvil', fill: 'f4' },
                chorus: { ch: 'Am|Dm|G|C|F|Bdim|E7|Am', lead: 'e6.6 d6 c6.4 a5.4|f6.6 e6 d6.4 a5.4|d6.6 c6 b5.4 g5.4|e6.6 d6 c6.4 g5.4|c6.6 b5 a5.4 f5.4|d6.6 c6 b5.4 f5.4|b5.4 e6.4 g#6.4 e6.4|a6.8~ e6.4 c6.4', inst: 'grind', bass: 'gallop', dr: 'four', arp: 'wave', pad: 'long', gtr: 'chug', harm: 1, hit: 'one', fill: 'f1' },
                build: { ch: 'F|G|E|E7', lead: 'a5.4 c6.4 f6.8~|b5.4 d6.4 g6.8~|g#5 b5 e6 b5 g#5 b5 e6 g#6|e6.1 d6.1 c6.1 b5.1 e6.1 d6.1 c6.1 b5.1 e6.4 g#6.4', bass: 'eight', dr: 'b1 b1 b2 b3', chip: 'sync', gtr: 'eight', rise: 1, open: 1 },
                brk: { ch: 'F|C|Dm|Am|F|C|E|E7', lead: 'c6.8 a5.8~|g5.12~ e5.4|f5.6 g5 a5.8~|e5.16~|a5.8 c6.8~|e6.12~ c6.4|b5.6 a5 g#5.8~|b5.8 e6.8~', bass: 'long', dr: 'none none halft halft halft halft halft halft', arp: 'roll', pad: 'long', metal: 'work' }
            },
            order: ['intro', 'verse', 'chorus', ['verse', { tr: 1, harm: 1, dr: 'galO' }], ['chorus', { tr: 1, dr: 'fourP' }], ['brk', { tr: 1 }], ['build', { tr: 2 }], ['chorus', { tr: 2, dr: 'fourP', arp: 'up', oct: 1 }], ['chorus', { tr: 3, dr: 'galO', bass: 'gallopO', oct: 1, metal: 'hey4', fill: 'f2' }]]
        },

        // 7 National Rally: industrial ice. Frozen bells above, a machine shop below.
        race7: {
            title: 'Black Ice', bpm: 160, gain: 1, pump: 0.45, inst: 'grind', arpInst: 'ice',
            sections: {
                intro: { ch: 'Bm|Bm|G|A', lead: '-.16|-.16|d6.4 b5 d6 g5.8~|e6.4 c#6 e6 a5.8~', inst: 'bell', bass: 'rIce', gtr: '=', dr: 'stomp stomp brk brk', arp: 'ice', metal: 'clank anvil2', hit: 'one', fill: 'f4' },
                verse: { ch: 'Bm|Bm|G|G|Em|Em|F#|F#', lead: 'f#5.6 e5 d5.4 b4.4|-.8 d5 e5 f#5.4|g5.6 f#5 d5.4 b4.4|-.8 b5 a5 g5.4|g5.6 f#5 e5.4 b4.4|-.8 g5 a5 b5.4|a#5.6 b5 c#6.4 a#5.4|f#5.4 a#5.4 c#6.8~', inst: 'square', bass: 'rIce', gtr: '=', dr: 'brk', arp: 'ice', metal: 'none anvil', fill: 'f4' },
                build: { ch: 'Em|G|F#|F#7', lead: 'e5 - g5 - b5.4 g5.4|g5 - b5 - d6.4 b5.4|a#5 - c#6 - f#6.4 c#6.4|f#6 f#6 e6 e6 c#6 c#6 a#5 a#5', bass: 'eight', dr: 'b1 b1 b2 b3', arp: 'up', gtr: 'eight', rise: 1, open: 1 },
                chorus: { ch: 'G|A|Bm|F#m|G|A|Bm|F#', lead: 'd6.4 b5 d6 g5.8~|e6.4 c#6 e6 a5.8~|f#6.4 e6 d6 f#6.4 b5.4|c#6.12~ -.4|d6.4 b5 d6 g5.8~|e6.4 c#6 e6 a5.8~|f#6.4 e6 d6 b5.4 d6.4|c#6.4 a#5.4 f#5.8~', bass: 'oct', dr: 'brk2', gtr: 'hold', arp: 'ice', pad: 'long', harm: 1, metal: 'none none none hey4', fill: 'f1' },
                chorus2: { ch: 'Em|A|D|G|Em|F#7|Bm|Bm', lead: 'g6.6 f#6 e6.4 b5.4|e6.6 d6 c#6.4 a5.4|f#6.6 e6 d6.4 a5.4|d6.6 c#6 b5.4 g5.4|e6.6 f#6 g6.4 b5.4|a#5.4 c#6.4 e6.4 c#6.4|f#6.4 e6 d6 f#6.4 b5.4|b5.12~ -.4', inst: 'saw', bass: 'gallop', dr: 'fourP', arp: 'ice', gtr: 'chug', pad: 'long', harm: 1, oct: 1, metal: 'anvil', fill: 'f2' },
                brk: { ch: 'Gadd9|D|Em|Bm|Gadd9|D|A|A', lead: 'd6.8~ b5.8~|a5.16~|g5.6 a5 b5.8~|f#5.16~|d6.8 g6.8~|f#6.12~ d6.4|e6.6 d6 c#6.8~|a5.4 c#6.4 e6.8~', inst: 'soar', bass: 'long long long long neon neon neon neon', dr: 'none none none none waveH waveH waveH waveH', arp: 'ice', pad: 'long', metal: 'none none none none anvil anvil anvil anvil' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { inst: 'bell', harm: 1, dr: 'brk2' }], 'chorus', 'chorus2', 'brk', 'build', ['chorus', { tr: 2, dr: 'fourP' }], ['chorus2', { tr: 2, dr: 'brk2' }]]
        },

        // 8 Alpine Rally Tour: pure neon synthwave for the night shift. Headlights, engine pulse, one stubborn hook.
        race8: {
            title: 'Night Shift', bpm: 150, gain: 1, mix: { lead: 1.18 }, pump: 0.7, inst: 'soar',
            sections: {
                intro: { ch: 'C#m|C#m|A|B', lead: '-.16|-.16|c#6.3 c#6.3 b5 e6.8~|f#5.3 g#5.3 b5 d#6.8~', bass: 'neon', dr: 'wave', arp: 'roll', pad: 'long', metal: 'clank anvil2', hit: 'one', fill: 'f1' },
                verse: { ch: 'C#m|A|E|B|C#m|A|F#m|G#', lead: 'g#5.3 e5.3 c#5 g#5.4 f#5 e5|-.8 a4 c#5 e5.4|b5.3 g#5.3 e5 b5.4 a5 g#5|-.8 b4 d#5 f#5.4|c#6.3 g#5.3 e5 c#6.4 b5 g#5|-.8 c#5 e5 a5.4|a5.3 c#6.3 f#5 a5.4 c#6.4|c6.3 g#5.3 d#5 g#5.8~', inst: 'pulse', bass: 'neon', dr: 'wave', arp: 'roll', pad: 'long', fill: 'f4' },
                build: { ch: 'F#m|A|B|B', lead: 'a5 - a5 - c#6.4 a5.4|c#6 - c#6 - e6.4 c#6.4|d#6 - d#6 - f#6.4 d#6.4|b5 b5 d#6 d#6 f#6.6~ -', bass: 'neon', dr: 'b1 b1 b2 b3', pad: 'two', rise: 1, open: 1 },
                chorus: { ch: 'F#m|A|E|B|F#m|A|E|B', lead: 'c#6.3 c#6.3 b5 a5.4 f#5.4|c#6.3 c#6.3 b5 e6.8~|b5.3 b5.3 a5 g#5.4 e5.4|f#5.3 g#5.3 b5 d#6.8~|c#6.3 c#6.3 b5 a5.4 f#5.4|c#6.3 c#6.3 b5 e6.8~|g#6.3 g#6.3 f#6 e6.4 b5.4|d#6.3 e6.3 d#6 b5.8~', bass: 'neon', dr: 'wave', arp: 'roll', gtr: 'hold', pad: 'long', harm: 1, oct: 1, fill: 'f1' },
                chorus2: { ch: 'C#m|A|E|B|C#m|A|G#|G#', lead: 'g#5 c#6 e6 c#6 g#6.4 e6.4|a5 c#6 e6 c#6 a6.4 e6.4|g#5 b5 e6 b5 g#6.4 e6.4|f#5 b5 d#6 b5 f#6.4 d#6.4|g#5 c#6 e6 c#6 g#6.4 e6.4|a5 c#6 e6 c#6 c#6 e6 a6.4|g#5 c6 d#6 c6 g#6.4 d#6.4|g#6.16~', inst: 'saw', bass: 'gallop', dr: 'galO', gtr: 'chug', pad: 'long', arp: 'high', harm: 1, metal: 'hey4 anvil', fill: 'f2' },
                brk: { ch: 'A|E|F#m|C#m|A|E|B|B', lead: 'e6.12~ c#6.4|b5.12~ g#5.4|a5.6 b5 c#6.8~|g#5.16~|c#6.8 e6.8~|g#6.12~ e6.4|f#6.6 e6 d#6.8~|b5.4 d#6.4 f#6.8~', bass: 'long long long long neon neon neon neon', dr: 'none none none none waveH waveH waveH waveH', arp: 'slow', pad: 'long' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { inst: 'saw', gtr: 'up', harm: 1 }], 'chorus', 'chorus2', 'brk', 'build', ['chorus', { tr: 3 }], ['chorus2', { tr: 3, lv: 0.9 }]]
        },

        // 9 Desert Raid: war-camp metal. Phrygian gallop, hand drums and hammers, down the Andalusian stairs.
        race9: {
            title: 'Dune Tyrant', bpm: 168, gain: 0.97, mix: { lead: 1.2, drums: 0.8 }, pump: 0.4, inst: 'reed',
            sections: {
                intro: { ch: 'E|F|E|F', lead: '-.16|-.16|b5 c6 b5 a5 g#5.4 e5.4|a5.3 f5.3 c6 a5.8~', bass: 'rDune', gtr: '=', dr: 'dar', metal: 'clank anvil', hit: 'one', fill: 'f6' },
                verse: { ch: 'E|F|E|F|E|F|Dm|E', lead: 'e5 f5 g#5 b5 g#5.4 f5 e5|-.8 a5 c6 a5.4|b5 c6 b5 a5 g#5.4 e5.4|-.8 f5 a5 c6.4|e5 f5 g#5 b5 e6.4 d6 b5|c6.4 b5 c6 f6.4 c6.4|d6 f6 e6 d6 a5.4 f5.4|g#5.1 a5.1 b5.1 a5.1 g#5 f5 e5.8~', bass: 'rDune', dr: 'dar', gtr: '=', metal: 'anvil none', fill: 'f6' },
                build: { ch: 'F|G|E|E7', lead: 'a5 - a5 - c6.4 a5.4|b5 - b5 - d6.4 b5.4|g#5 - b5 - e6.4 b5.4|e6.1 f6.1 e6.1 d6.1 e6.1 f6.1 e6.1 d6.1 e6.4 g#6.4', bass: 'eight', dr: 'b1 b1 b2 b3', gtr: 'eight', rise: 1, open: 1 },
                chorus: { ch: 'Am|G|F|E|Am|G|F|E', lead: 'e6.4 e6 d6.1 e6.1 c6.4 a5.4|d6.4 d6 c6.1 d6.1 b5.4 g5.4|c6.4 c6 b5.1 c6.1 a5.4 f5.4|b5.4 g#5 b5 e6.8~|e6.4 e6 d6.1 e6.1 c6.4 a5.4|d6.4 d6 c6.1 d6.1 b5.4 g5.4|f6.4 e6 c6 a5.4 c6.4|e6.1 f6.1 e6 b5.4 g#5.8~', inst: 'grind', bass: 'gallop', dr: 'dar4', gtr: 'hold', arp: 'up', pad: 'long', harm: 1, metal: 'none none none hey4', fill: 'f6' },
                chorus2: { ch: 'Dm|Am|E|Am|Dm|Am|F|E', lead: 'f6.6 e6 d6.4 a5.4|e6.6 d6 c6.4 a5.4|g#5 b5 e6 b5 g#6.4 e6.4|a6.8~ e6.4 c6.4|f6.6 e6 d6.4 a5.4|e6.6 d6 c6.4 a5.4|c6.4 f6.4 a6.4 f6.4|e6.1 f6.1 e6.1 d6.1 b5.4 g#5.4 e5.4', inst: 'saw', bass: 'gallopO', dr: 'galO', gtr: 'chug', arp: 'high', pad: 'long', harm: 1, oct: 1, metal: 'hey4', fill: 'f2' },
                brk: { ch: 'E|E|F|F|Dm|Dm|E7|E7', lead: 'e5.10~ f5 g#5.4/|b5.12~ a5.1 g#5.1 f5|a5.10~ g#5 a5.4|c6.12~ b5 a5|d6.10~ c6 d6.4|f6.12~/ e6 d6|e6.8~ d6.4 b5.4|g#5.4 b5.4 e6.8~/', bass: 'drone', dr: 'none none dar dar dar dar dar dar', pad: 'long', metal: 'work' }
            },
            order: ['intro', 'verse', 'build', 'chorus', ['verse', { inst: 'grind', dr: 'dar4', harm: 1 }], 'chorus', 'chorus2', 'brk', 'build', ['chorus', { tr: 2, dr: 'galO', oct: 1 }], ['chorus2', { tr: 2, dr: 'dar4' }]]
        },

        // Finale: the title hook, at last in a major key.
        finale: {
            title: 'Glory', bpm: 164, gain: 1, pump: 0.45, inst: 'grind',
            sections: {
                intro: { ch: 'G|Em|D7|G', lead: HOOK_MAJOR, inst: 'brass', bass: 'eight', dr: 'march', gtr: 'hold', pad: 'long', hit: 'one', fill: 'f1' },
                verse: { ch: 'G|D|Em|C|G|D|C|D', lead: 'b5.3 b5.3 a5 b5.4 d6.4|a5.3 a5.3 g5 f#5.4 d5.4|g5.3 g5.3 f#5 g5.4 b5.4|e5.3 g5.3 a5 g5.8~|b5.3 b5.3 a5 b5.4 d6.4|a5.3 a5.3 b5 d6.4 a5.4|e6.3 c6.3 g5 c6.4 e6.4|d6.4 a5.4 f#5.8~', inst: 'square', bass: 'gallop', dr: 'gal', arp: 'up', gtr: '=', metal: 'anvil', fill: 'f1' },
                chorus: { ch: 'G|Em|D7|G|G|C|D7|G', lead: HOOK_MAJOR + '|g5.3 d6.3 c6 d6.6 e6|e6.6 d6 c6.8~|f#5.3 c6.3 b5 c6.4 a5.4|g5.12~ -.4', bass: 'oct', dr: 'fourP', gtr: 'hold', arp: 'up', pad: 'long', harm: 1, oct: 1, metal: 'none hey4', hit: 'one', fill: 'f2' },
                brk: { ch: 'C|G|Am|Em|C|G|D|D', lead: 'e5.8 g5.8~|d5.12~ b4.4|c5.6 d5 e5.8~|b4.16~|e5.8 c6.8~|b5.12~ g5.4|a5.6 g5 f#5.8~|a5.4 d6.4 f#6.8~', inst: 'soar', bass: 'long long neon neon neon neon neon neon', dr: 'none none waveH waveH waveH waveH b2 b3', arp: 'slow', pad: 'long', rise: 1, open: 1 }
            },
            order: ['intro', 'verse', 'chorus', ['verse', { inst: 'saw', dr: 'galO', harm: 1 }], 'chorus', 'brk', ['chorus', { tr: 2, bass: 'gallopO' }], ['chorus', { tr: 4, arp: 'high', dr: 'galO' }]]
        },

        // Jingles: a statement, then a groove that loops while the player reads.
        win: {
            title: 'First Blood', bpm: 152, gain: 1, pump: 0.35, inst: 'grind', loopFrom: 1,
            sections: {
                fan: { ch: 'G|Em|D7|G', lead: 'g5.3 d6.3 c6 d6.6 b5|b5.6 c6 g5.8~|f#5.3 c6.3 b5 c6.4 a5.4|g5.4 g5 g5 g5.4 -.4', bass: 'eight', dr: 'punk2 punk2 four f3', gtr: 'hold', arp: 'up', harm: 1, oct: 1, hit: 'one', metal: 'none hey4' },
                vamp: { ch: 'G|D|Em|C|G|D|C|D', lead: 'b5.3 b5.3 a5 b5.6~ -|a5.3 a5.3 g5 f#5.6~ -|g5.3 g5.3 f#5 g5.6~ -|e5.3 g5.3 a5 g5.6~ -|b5.3 b5.3 a5 b5.6~ -|a5.3 a5.3 b5 d6.6~ -|e6.3 c6.3 g5 c6.6~ -|d6.4 a5.4 f#5.6~ -', inst: 'pulse', bass: 'neon', dr: 'waveH', pad: 'long', arp: 'roll' }
            },
            order: ['fan', 'vamp']
        },
        lose: {
            title: 'Back to the Yard', bpm: 100, gain: 1, pump: 0.25, swing: 0.2, inst: 'grind', key: -2, loopFrom: 1,
            sections: {
                fan: { ch: 'Em|C|Am|B7', lead: 'g5.4 f#5 e5 b4.8~|e5.4 d5 c5 g4.8~|c5.4 b4 a4 e5.8~|d#5.4 f#5.4 b4.8~', bass: 'half', gtr: 'hold', dr: 'halft', metal: 'clank', hit: 'one' },
                vamp: { ch: 'Em|G|A|C|Em|G|Am|B7', lead: 'e5.3 g5.3 e5 b4.6~ -|d5.3 g5.3 b5 g5.6~ -|e5.3 a5.3 c#6 a5.6~ -|g5.4 e5 d5 c5.6~ -|e5.3 g5.3 b5 g5.6~ -|d5.3 b4.3 d5 g4.6~ -|c5.3 e5.3 a5 e5.6~ -|d#5.4 f#5.4 b4.6~ -', inst: 'organ', bass: 'rGar1', dr: 'swag', chip: 'stab', metal: 'work work2' }
            },
            order: ['fan', 'vamp']
        },
        podium: {
            title: 'Champagne and Gasoline', bpm: 142, gain: 1, pump: 0.45, inst: 'soar', loopFrom: 1,
            sections: {
                fan: { ch: 'Bb|F|Eb|F', lead: 'bb4.3 bb4.1 d5.4 f5.4 bb5.4|a5.3 a5.1 c6.4 a5.4 f5.4|g5.3 g5.1 bb5.4 eb6.8~|c6.4 a5.4 c6.4 f6.4', inst: 'brass', bass: 'half', dr: 'march', gtr: 'hold', pad: 'long', harm: 1, hit: 'one', fill: 'f1' },
                a: { ch: 'Bb|F|Gm|Eb|Bb|F|Eb|F', lead: 'd6.6 c6 bb5.4 f5.4|c6.6 bb5 a5.4 f5.4|bb5.6 a5 g5.4 d5.4|g5.6 a5 bb5.8~|d6.6 c6 bb5.4 f6.4|c6.6 d6 c6.4 a5.4|bb5.4 g5.4 eb5.4 g5.4|a5.4 c6.4 f6.8~', bass: 'neon', dr: 'wave', gtr: 'hold', arp: 'up', pad: 'long', harm: 1, metal: 'none hey4', fill: 'f1' },
                b: { ch: 'Gm|Dm|Eb|Bb|Gm|Dm|Eb|F', lead: 'g5.3 bb5.3 d6 bb5.8~|a5.3 f5.3 a5 d5.8~|g5.3 bb5.3 g5 eb5.8~|f5.3 bb5.3 d6 bb5.8~|d6.3 bb5.3 g5 d6.8~|f6.3 d6.3 a5 f5.8~|eb6.4 bb5.4 g5.4 bb5.4|c6.4 a5.4 f5.8~', inst: 'grind', bass: 'push', dr: 'rock', chip: 'sync', gtr: 'eight', metal: 'anvil', fill: 'f2' }
            },
            order: ['fan', 'a', 'b', ['a', { oct: 1 }]]
        },

        // Stings: played once over the music, which steps back meanwhile.
        promoted: {
            title: 'Promoted', bpm: 160, gain: 1, pump: 0.3, inst: 'grind', once: 1,
            sections: { x: { ch: 'G|G|G', lead: 'g5.3 d6.3 c6 d6.6 b5|g5.3 d6.3 c6 g6.8~|g6.4~ -.12', bass: 'eight eight long', dr: 'punk2 f1 none', gtr: 'chug hold hold', arp: 'up up none', harm: 1, oct: 1, hit: 'one', metal: 'none hey4 none' } },
            order: ['x']
        },
        demoted: {
            title: 'Demoted', bpm: 112, gain: 1, pump: 0.2, inst: 'grind', once: 1,
            sections: { x: { ch: 'Em|Em', lead: 'b5.4 a5.4 g5.4 f#5.4|e5.12~ -.4', bass: 'half long', dr: 'halft none', gtr: 'hold', metal: 'clank', hit: 'one', oct: 1 } },
            order: ['x']
        },
        fanlevel: {
            title: 'New Fan Level', bpm: 168, gain: 1, pump: 0.2, inst: 'saw', once: 1,
            sections: { x: { ch: 'G|G', lead: 'd5.1 g5.1 b5 d6.4 b5 d6 g6.4~|g6.6~ -.10', bass: 'eight long', dr: 'stompS none', gtr: 'hits hold', harm: 1, metal: 'hey4 heyx', arp: 'up none' } },
            order: ['x']
        },
        signed: {
            title: 'Signed', bpm: 150, gain: 1, pump: 0.2, inst: 'brass', once: 1,
            sections: { x: { ch: 'C', lead: 'e5.1 g5.1 c6 e6.4 g6.8~', bass: 'long', hit: 'one', harm: 1, metal: 'stamp', arp: 'up' } },
            order: ['x']
        },
        // Results at the finish line. 'with' lists effects that belong to the sting: [name, seconds, volume, rate].
        win1: {
            title: 'First Over The Line', bpm: 184, gain: 0.88, pump: 0.2, inst: 'brass', once: 1, mix: { gtr: 1.5, lead: 1.1 },
            with: [['roar', 0, 0.8], ['cheer', 0.15, 0.9]],
            sections: { x: { ch: 'Bb C|D', lead: 'f5.1 -.1 f5.1 -.1 bb5.4 c6.3 g5.1 e6.4|f#6.12~ -.4', bass: 'eight long', dr: 'win winEnd', gtr: 'two hold', harm: 1, oct: 1, hit: 'two one', metal: 'none heyx' } },
            order: ['x']
        },
        win2: {
            title: 'Second Place', bpm: 232, gain: 0.9, pump: 0.2, inst: 'brass', once: 1, mix: { gtr: 1.2 },
            with: [['cheer', 0.1, 0.6, 1.1]],
            sections: { x: { ch: 'C D|G', lead: 'e5.2 g5.2 c6.4 a5.2 f#5.2 a5.4|b5.10~ -.6', bass: 'half long', dr: 'win winEnd', gtr: 'two hold', harm: 1, hit: 'none one' } },
            order: ['x']
        },
        win3: {
            title: 'Third Place', bpm: 150, gain: 0.85, pump: 0.2, inst: 'brass', once: 1,
            with: [['cheer', 0.1, 0.4, 1.2]],
            sections: { x: { ch: 'F C', lead: 'a5.2 c6.2 -.4 g5.7~ -.1', bass: 'half', dr: 'winEnd', gtr: 'two', harm: 1 } },
            order: ['x']
        },
        // A bad day: an old squeezebox, a bass and somebody putting the spanner down. Dry, never mocking.
        badday: {
            title: 'Tomorrow Then', bpm: 92, gain: 1.1, pump: 0, inst: 'reed', once: 1, echo: 0.4,
            with: [['clang', 2.15, 0.3, 0.6]],
            sections: { x: { ch: 'F C', lead: 'a4.3 c5.3 d5.2 e5.6~ -.2', bass: 'half', dr: 'softDry', pad: 'two' } },
            order: ['x']
        }
    };

    // ------------------------------------------------------------------ 4 compiler
    // Turns a song into one flat, time-sorted event list. Runs in plain Node too, which is how the harmony is tested.
    const compiled = {};

    function foldInto(pitch, low) {
        return low + ((pitch - low) % 12 + 12) % 12;
    }

    // Closest chord tone at least a minor third below the melody: always consonant, never crosses the lead.
    function harmonyBelow(midi, chord) {
        for (let m = midi - 3; m > midi - 12; m--) {
            if (chord.tones.some((t) => (chord.root + t - m) % 12 === 0)) return m;
        }
        return midi - 12;
    }

    function chordsOf(text) {
        const list = [];
        text.split('|').forEach((bar, b) => {
            const names = bar.trim().split(/\s+/);
            names.forEach((n, i) => list.push(Object.assign(parseChord(n), { step: b * 16 + i * 16 / names.length, len: 16 / names.length })));
        });
        return list;
    }

    function bassStep(ch, chord) {
        const third = chord.tones[1] === 7 ? 0 : chord.tones[1];
        return { 0: 0, o: 12, 1: 1, 2: 2, m: 3, 3: third, 4: 5, b: 6, 5: chord.tones.includes(6) ? 6 : 7, 6: 9, 7: 10, l: -2 }[ch];
    }

    function compile(name) {
        if (compiled[name]) return compiled[name];
        const song = SONGS[name];
        const events = [];
        const marks = [];
        const stepDur = 60 / song.bpm / 4;
        const swing = song.swing || 0;
        const timeOf = (step) => (step + (step % 2 === 1 ? swing : 0)) * stepDur;
        let base = 0;
        let loopStep = 0;
        let lastLead = 0;

        song.order.forEach((entry, orderIndex) => {
            const id = Array.isArray(entry) ? entry[0] : entry;
            const sec = Object.assign({ inst: song.inst }, song.sections[id], Array.isArray(entry) ? entry[1] : null);
            const tr = (sec.tr || 0) + (song.key || 0);
            const chords = chordsOf(sec.ch);
            const bars = sec.ch.split('|').length;
            const start = base;
            if (orderIndex === (song.loopFrom || 0)) loopStep = start;
            marks.push({ id, step: start, bars, tr, time: timeOf(start) });
            const chordAt = (step) => {
                let found = chords[0];
                for (const c of chords) if (c.step <= step) found = c;
                return found;
            };
            const add = (step, len, group, kind, data) => {
                events.push(Object.assign({ t: timeOf(start + step), d: len * stepDur, step: start + step, group, kind }, data));
            };
            const barsOf = (lib, text) => {
                const names = text.split(' ');
                return Array.from({ length: bars }, (_, b) => {
                    const p = names[b % names.length];
                    return p === 'none' ? '.'.repeat(16) : p === '=' ? barsOf(BASS, sec.bass)[b] : lib[p] || p;
                });
            };
            // Walks a rhythm pattern over the whole section; a hit lasts through its '-' characters.
            const walk = (lib, text, fn) => {
                const pats = barsOf(lib, text);
                for (let b = 0; b < bars; b++) {
                    const pat = pats[b];
                    if (pat.length !== 16) throw new Error(name + '/' + id + ' pattern length ' + pat);
                    for (let i = 0; i < 16; i++) {
                        if (pat[i] === '.' || pat[i] === '-') continue;
                        let len = 1;
                        while (i + len < 16 && pat[i + len] === '-') len++;
                        fn(b * 16 + i, len, pat[i]);
                    }
                }
            };

            if (sec.lead) {
                const notes = parseMelody(sec.lead);
                const total = sec.lead.split('|').length;
                if (total !== bars) throw new Error(name + '/' + id + ': ' + total + ' melody bars, ' + bars + ' chord bars');
                for (const n of notes) {
                    const midi = n.midi + tr;
                    const chord = chordAt(n.step);
                    add(n.step, n.len, 'lead', 'lead', { midi, inst: sec.inst, vol: sec.lv || 1, vib: n.vib || n.len >= 6, from: n.slide ? lastLead : 0, chord, tr });
                    if (sec.harm && n.len >= 2) add(n.step, n.len, 'lead', 'harm', { midi: harmonyBelow(n.midi, chord) + tr });
                    if (sec.oct) add(n.step, n.len, 'lead', 'harm', { midi: midi - 12 });
                    lastLead = midi;
                }
            }
            if (sec.bass) {
                walk(BASS, sec.bass, (step, len, ch) => {
                    const chord = chordAt(step);
                    const neon = sec.bass.split(' ')[Math.floor(step / 16) % sec.bass.split(' ').length].startsWith('neon');
                    add(step, len, 'bass', 'bass', { midi: foldInto(chord.root + tr, 31) + bassStep(ch, chord), neon });
                });
            }
            if (sec.arp) {
                walk(ARP, sec.arp, (step, len, ch) => {
                    const chord = chordAt(step);
                    const n = chord.tones.length;
                    const k = +ch;
                    const midi = foldInto(chord.root + tr, 62) + chord.tones[k % n] + 12 * Math.floor(k / n);
                    add(step, len, 'arp', 'arp', { midi, ice: song.arpInst === 'ice', side: step % 2 });
                });
            }
            if (sec.chip) {
                walk(CHIP, sec.chip, (step, len) => {
                    const chord = chordAt(step);
                    add(step, len, 'arp', 'chip', { notes: chord.tones.map((t) => foldInto(chord.root + tr + t, 60)).sort((a, b) => a - b) });
                });
            }
            if (sec.pad) {
                walk(CHIP, sec.pad, (step, len) => {
                    const chord = chordAt(step);
                    add(step, len, 'pad', 'pad', { notes: chord.tones.map((t) => foldInto(chord.root + tr + t, 55)) });
                });
            }
            if (sec.gtr) {
                walk(GTR, sec.gtr, (step, len, ch) => {
                    const chord = chordAt(step);
                    const riff = sec.gtr.includes('=') && ch !== 'x';
                    add(step, len, 'gtr', 'gtr', { midi: foldInto(chord.root + tr, 40) + (riff ? bassStep(ch, chord) : 0), mute: riff ? len === 1 : ch === 'm', loose: chord.tones.includes(6) });
                });
            }
            if (sec.hit) walk(CHIP, sec.hit, (step, len) => {
                const chord = chordAt(step);
                add(step, len, 'gtr', 'hit', { notes: chord.tones.map((t) => foldInto(chord.root + tr + t, 52)) });
            });
            const drums = (lib, text, fill, group) => {
                const pats = text.split(' ');
                for (let b = 0; b < bars; b++) {
                    const line = lib[fill && b === bars - 1 ? fill : pats[b % pats.length]];
                    const parts = line ? line.split(' ') : [];
                    for (let p = 0; p < parts.length; p += 2) {
                        if (parts[p + 1].length !== 16) throw new Error(name + '/' + id + ' drum length ' + parts[p + 1]);
                        for (let i = 0; i < 16; i++) {
                            const c = parts[p + 1][i];
                            if (c !== '.') add(b * 16 + i, 1, group, 'drum', { drum: parts[p], vol: (c === 'x' ? 9 : +c) / 9 });
                        }
                    }
                }
            };
            if (sec.dr) {
                drums(DRUMS, sec.dr, sec.fill, 'drums');
                if (!/^(none|soft)/.test(sec.dr)) add(0, 1, 'drums', 'drum', { drum: 'c', vol: 0.8 });
                // Heard only at high intensity: a running tambourine and an anvil on the backbeat.
                if (orderIndex >= song.order.length - 2) drums({ hot: 'h 6464646464646464 anv ....8.......8...' }, 'hot', '', 'hot');
            }
            if (sec.metal) drums(METAL, sec.metal, '', 'drums');
            add(0, bars * 16, 'fx', 'tone', { open: !!sec.open });
            if (sec.rise) add((bars - 2) * 16, 32, 'drums', 'rise', {});
            base += bars * 16;
        });

        events.sort((a, b) => a.t - b.t);
        const loopAt = timeOf(loopStep);
        let loopIndex = 0;
        while (events[loopIndex].step < loopStep) loopIndex++;
        // The big finish: where setIntensity(1) jumps to and then loops.
        const hotStep = marks[Math.max(0, marks.length - 2)].step;
        const hotIndex = events.findIndex((e) => e.step >= hotStep);
        return (compiled[name] = { name, song, events, marks, stepDur, length: base * stepDur, loopAt, loopIndex, hotStep, hotIndex, hotAt: timeOf(hotStep) });
    }

    // ------------------------------------------------------------------ 5 baked samples
    // Drums and effects are computed once as short low-rate samples, like the ones a tracker would have used.
    const SFX_RATE = 22050;
    const DRUM_RATE = 32000;
    const TAU = Math.PI * 2;

    function makeNoise(seed) {
        let s = seed >>> 0 || 1;
        return () => {
            s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
            return s / 2147483648 - 1;
        };
    }

    // fn(t, tools) returns one sample. Peak is normalised, the tail is faded and the result is 8-bit like Paula's.
    // The work can be cut in slices: call the returned function with a time limit in ms until it hands over the samples.
    function baker(rate, dur, peak, fn) {
        const n = Math.floor(rate * dur);
        const out = new Float32Array(n);
        const phases = {};
        const lows = {};
        const speeds = {};
        const tools = {
            noise: makeNoise(n * 7 + 13),
            // Oscillators keep their own phase, so any frequency curve stays click free.
            osc: (id, f, shape, duty) => {
                const p = phases[id] = ((phases[id] || 0) + f / rate) % 1;
                if (shape === 'sq') return p < (duty || 0.5) ? 1 : -1;
                if (shape === 'saw') return 2 * p - 1;
                if (shape === 'tri') return 1 - 4 * Math.abs(p - 0.5);
                return Math.sin(TAU * p);
            },
            lp: (id, x, f) => {
                // Most filters stand still, and Math.exp is the slow part.
                const speed = speeds[id] || (speeds[id] = { f: -1, k: 0 });
                if (speed.f !== f) {
                    speed.f = f;
                    speed.k = 1 - Math.exp(-TAU * f / rate);
                }
                const y = lows[id] || 0;
                return (lows[id] = y + (x - y) * speed.k);
            },
            hp: (id, x, f) => x - tools.lp(id, x, f),
            bp: (id, x, lo, hi) => tools.hp(id + 'h', tools.lp(id + 'l', x, hi), lo)
        };
        let max = 1e-6;
        let at = 0;
        return (ms) => {
            const stopAt = seconds() + ms / 1000;
            while (at < n) {
                const end = Math.min(n, at + 256);
                for (; at < end; at++) {
                    out[at] = fn(at / rate, tools);
                    max = Math.max(max, Math.abs(out[at]));
                }
                if (at < n && seconds() > stopAt) return null;
            }
            const fade = Math.floor(rate * 0.012);
            for (let i = 0; i < n; i++) {
                const edge = Math.min(1, i / (rate * 0.0008), (n - 1 - i) / fade);
                out[i] = Math.round(out[i] / max * edge * 127) / 127 * peak;
            }
            return out;
        };
    }

    const bake = (rate, dur, peak, fn) => baker(rate, dur, peak, fn)(Infinity);

    const decay = (t, tau) => Math.exp(-t / tau);
    const NOTE = (m) => 440 * Math.pow(2, (m - 69) / 12);
    // Plays a quick list of notes [midi, start, length] with a chip envelope.
    function chipRun(notes, duty, tail) {
        return (t, k) => {
            let y = 0;
            notes.forEach((n, i) => {
                const u = t - n[1];
                if (u < 0 || u > n[2] + 0.25) return;
                const env = Math.min(1, u / 0.003) * decay(u, tail) * (u > n[2] ? decay(u - n[2], 0.03) : 1);
                y += k.osc('a' + i, NOTE(n[0]), 'sq', duty) * env + 0.5 * k.osc('b' + i, NOTE(n[0]) * 1.004, 'tri') * env;
            });
            return k.lp('out', y, 6000);
        };
    }

    const partials = (k, list) => list.reduce((y, f, i) => y + k.osc('p' + i, f, i % 2 ? 'sin' : 'tri') / (1 + 0.35 * i), 0);

    const DRUM_BAKES = {
        // Gated snare: a big room that is cut off with a knife.
        gs: [0.3, 0.85, (t, k) => (0.7 * k.osc('a', 170 + 90 * decay(t, 0.02), 'tri') * decay(t, 0.08) + 0.8 * k.bp('n', k.noise(), 500, 7000) * (0.55 + 0.6 * decay(t, 0.03))) * (t < 0.19 ? 1 : decay(t - 0.19, 0.012))],
        anv: [0.45, 0.5, (t, k) => partials(k, [1130, 1790, 2570, 3410, 4630]) * (0.6 * decay(t, 0.03) + 0.4 * decay(t, 0.13)) + 0.6 * k.bp('n', k.noise(), 2000, 8000) * decay(t, 0.004)],
        clk: [0.3, 0.7, (t, k) => partials(k, [287, 463, 741, 1190]) * (0.7 * decay(t, 0.025) + 0.3 * decay(t, 0.08)) + 0.7 * k.bp('n', k.noise(), 400, 4000) * decay(t, 0.007)],
        stm: [0.5, 0.4, (t, k) => k.bp('n', k.noise(), 2500, 8500) * Math.min(1, t / 0.02) * decay(t, 0.13)],
        // Five rough voices through two vowel resonances.
        hey: [0.34, 0.7, (t, k) => {
            const bend = 1 + 0.25 * decay(t, 0.03) - 0.25 * t;
            const v = [147, 156, 196, 208, 233].reduce((y, f, i) => y + k.osc('v' + i, f * bend * (1 + 0.01 * Math.sin(t * (31 + 7 * i)))  , 'saw'), 0) / 5 + 0.25 * k.noise();
            return (k.bp('f', v, 420, 800) + 0.6 * k.bp('g', v, 1500, 2400)) * Math.min(1, t / 0.012) * (t < 0.13 ? 1 : decay(t - 0.13, 0.045));
        }],
        k: [0.3, 1, (t, k) => k.osc('a', 46 + 150 * decay(t, 0.022) + 40 * decay(t, 0.09)) * decay(t, 0.13) + 0.35 * k.lp('n', k.noise(), 5000) * decay(t, 0.004)],
        s: [0.24, 0.8, (t, k) => 0.6 * k.osc('a', 185 + 90 * decay(t, 0.015), 'tri') * decay(t, 0.055) + 0.9 * k.bp('n', k.noise(), 900, 8000) * decay(t, 0.075)],
        p: [0.26, 0.7, (t, k) => k.bp('n', k.noise(), 900, 4200) * (t < 0.03 ? 0.8 * decay(t % 0.011, 0.005) : decay(t - 0.03, 0.06))],
        h: [0.07, 0.42, (t, k) => k.hp('n', k.hp('m', k.noise(), 5000), 6000) * decay(t, 0.017)],
        o: [0.26, 0.4, (t, k) => k.hp('n', k.hp('m', k.noise(), 4500), 5500) * decay(t, 0.085)],
        r: [0.4, 0.26, (t, k) => (k.hp('n', k.noise(), 6000) * 0.6 + 0.25 * k.osc('a', 3150, 'sq') + 0.25 * k.osc('b', 4270, 'sq')) * decay(t, 0.1)],
        c: [1.5, 0.5, (t, k) => k.hp('n', k.noise(), 2600) * (0.55 * decay(t, 0.09) + 0.45 * decay(t, 0.42))],
        T: [0.3, 0.85, (t, k) => (k.osc('a', 165 + 110 * decay(t, 0.05)) + 0.15 * k.lp('n', k.noise(), 3000) * decay(t, 0.01)) * decay(t, 0.1)],
        M: [0.32, 0.85, (t, k) => (k.osc('a', 122 + 90 * decay(t, 0.05)) + 0.15 * k.lp('n', k.noise(), 3000) * decay(t, 0.01)) * decay(t, 0.11)],
        L: [0.36, 0.9, (t, k) => (k.osc('a', 84 + 70 * decay(t, 0.05)) + 0.15 * k.lp('n', k.noise(), 3000) * decay(t, 0.01)) * decay(t, 0.13)],
        b: [0.1, 0.4, (t, k) => (k.osc('a', 830, 'tri') + 0.5 * k.osc('b', 1245, 'tri')) * decay(t, 0.022)],
        d: [0.3, 0.85, (t, k) => (k.osc('a', 98 + 60 * decay(t, 0.02)) + 0.2 * k.osc('b', 205) * decay(t, 0.05)) * decay(t, 0.12)],
        e: [0.12, 0.55, (t, k) => (0.6 * k.osc('a', 520 + 120 * decay(t, 0.01)) + 0.7 * k.bp('n', k.noise(), 1800, 7000)) * decay(t, 0.025)]
    };

    // One horn voice: stacked reeds or trumpets through a soft lowpass, with a little breath in front.
    function honk(k, freqs, cut, air) {
        let y = 0;
        freqs.forEach((f, i) => { y += k.osc('h' + i, f, 'saw') + 0.5 * k.osc('g' + i, f * 1.006, 'sq', 0.3); });
        return k.lp('hl', k.lp('hk', y / freqs.length, cut), cut * 1.6) + air * k.bp('ha', k.noise(), 600, 3000);
    }
    const gate = (t, from, to) => (t < from || t > to + 0.08 ? 0 : Math.min(1, (t - from) / 0.012) * (t > to ? decay(t - to, 0.018) : 1));

    // A hammer on iron: a few uneven partials, a dull thump and a very short scrape. steam is a valve that opens and closes.
    const hammer = (k, id, u, f, ring) => (u < 0 ? 0 : (k.osc(id + 'a', f, 'tri') * decay(u, ring) + 0.6 * k.osc(id + 'b', f * 1.593) * decay(u, ring * 0.7) + 0.35 * k.osc(id + 'c', f * 2.71) * decay(u, ring * 0.45)
        + 0.8 * k.osc(id + 'd', 95 + 90 * decay(u, 0.012)) * decay(u, 0.035) + 0.5 * k.bp(id + 'n', k.noise(), 700, 4200) * decay(u, 0.005)));
    const steam = (k, id, u, open, tail) => (u < 0 ? 0 : k.bp(id, k.noise(), 700, 5200) * Math.min(1, u / 0.025) * (u < open ? 1 : decay(u - open, tail)));

    // An engine that has to be talked into it: starter whine, some coughs, then it catches, roars and settles.
    // [idle Hz, starter pitch, moments of the coughs, moment it catches, roughness]
    const STARTS = [
        [28, 50, [0.35, 0.72, 0.95, 1.3], 1.62, 1], [26, 56, [0.4, 0.7], 0.95, 0.8], [36, 74, [0.35], 0.6, 0.6], [38, 80, [0.3], 0.52, 0.6],
        [66, 126, [0.2, 0.33], 0.46, 0.35], [32, 68, [0.35], 0.55, 0.7], [46, 96, [0.3], 0.45, 0.3], [29, 60, [0.45, 0.85], 1.1, 0.95],
        [36, 76, [0.4], 0.6, 0.6], [18, 38, [0.5, 0.95, 1.2], 1.5, 0.8]
    ];
    function startUp([idle, starter, coughs, at, rough]) {
        return [at + 1.75, 0.7, (t, k) => {
            const bang = (u) => (u > 0 ? (k.osc('c', 58 + 60 * decay(u, 0.03)) + 0.9 * k.bp('cn', k.noise(), 200, 1800)) * decay(u, 0.05) : 0);
            let y = 0;
            if (t < at) y += 0.3 * k.lp('st', k.osc('s', starter * (1 + 0.12 * Math.sin(TAU * 6.5 * t)), 'saw') * (0.6 + 0.4 * Math.sin(TAU * 6.5 * t)), 1500) * Math.min(1, t / 0.03);
            const last = coughs.filter((c) => c <= t).pop();
            if (last !== undefined && t < at) y += bang(t - last);
            if (t >= at) {
                const u = t - at;
                const f = idle * (1 + 1.9 * Math.min(1, u / 0.12) * decay(Math.max(0, u - 0.25), 0.22));
                const lump = 1 - rough * 0.45 * (0.5 + 0.5 * k.osc('l', f / 4));
                y += (k.lp('e', k.osc('a', f, 'saw') + 0.7 * k.osc('b', f / 2, 'sq'), 500 + 1500 * decay(u, 0.35)) + 0.5 * k.bp('en', k.noise(), 150, 1200) * decay(u, 0.3)) * lump * Math.min(1, u / 0.02) * (u < 1.05 ? 1 : decay(u - 1.05, 0.12));
                // Diesel clatter, and the air valve that sneezes once the pressure is up.
                y += 0.5 * k.bp('kn', k.noise(), 1000, 3000) * Math.max(0, k.osc('kt', f / 2)) ** 8 * (u < 1.05 ? 1 : 0);
                if (u > 1.05) y += 0.35 * k.bp('air', k.noise(), 1500, 6000) * Math.min(1, (u - 1.05) / 0.01) * decay(u - 1.05, 0.12);
            }
            return y;
        }];
    }

    // Sheet metal that gives way: a slow groan that sticks and slips, squeezed through a car body.
    const bend = (k, id, u, f, tail) => (u < 0 ? 0 : k.bp(id, k.osc(id + 'o', f * (1 - 0.35 * Math.min(1, u * 2)) * (1 + 0.16 * Math.sin(u * 53) + 2 * k.lp(id + 'j', k.noise(), 35)), 'saw'), 280, 1900)
        * Math.min(1, u / 0.03) * decay(u, tail) * (0.6 + 0.4 * Math.sign(Math.sin(u * (120 - 60 * u)))));
    // The low push in the chest. Two sines, since small speakers only carry the upper one.
    const thud = (k, id, u, tail) => (u < 0 ? 0 : (k.osc(id + 'a', 33 + 80 * decay(u, 0.035)) + 0.45 * k.osc(id + 'b', 84 + 110 * decay(u, 0.025), 'tri')) * decay(u, tail));
    // An engine at full voice for one-shot effects: f in Hz, open 0..1 = throttle.
    const bellow = (k, f, open) => Math.tanh(2.6 * (k.lp('e', k.osc('a', f, 'saw') + 0.7 * k.osc('b', f / 2, 'sq'), 350 + 1700 * open) + 0.45 * k.bp('en', k.noise(), 150, 1500) * open)
        * (0.72 + 0.28 * k.osc('l', f / 4, 'tri')));
    // Uneven bangs in the exhaust: [moment, strength].
    const BANGS = [[0, 1], [0.045, 0.5], [0.13, 0.9], [0.165, 0.45], [0.27, 0.75], [0.36, 0.3], [0.395, 0.6], [0.55, 0.4], [0.66, 0.22]];
    // A wheel cover hops away, faster and lower each time, with a few bolts after it.
    const HOPS = [0, 0.23, 0.41, 0.55, 0.66, 0.745, 0.81, 0.86, 0.9, 0.935, 0.965, 0.99];
    const BOLTS = [0.08, 0.31, 0.37, 0.62, 0.97];

    const SFX_BAKES = {
        // The freight train: five sour chimes blown by an old compressor, a cracked bell, and wheels over a rail joint.
        trainhorn: [1.9, 0.6, (t, k) => {
            const open = Math.min(1, t / 0.09) * (t < 1.35 ? 1 : decay(t - 1.35, 0.13)), sag = 1 - 0.05 * decay(t, 0.05) - (t > 1.3 ? 0.06 * Math.min(1, (t - 1.3) * 3) : 0);
            return Math.tanh(1.9 * honk(k, [155.6, 185, 233.1, 277.2, 311].map((f, i) => f * sag * (1 + 0.004 * Math.sin(t * (17 + 3 * i) + i))), 1500, 0.22)) * open;
        }],
        trainbell: [0.62, 0.4, (t, k) => partials(k, [1046, 1571, 2489, 3300]) * (0.35 * decay(t, 0.03) + 0.65 * decay(t, 0.2)) + 0.5 * k.bp('n', k.noise(), 1800, 7000) * decay(t, 0.004)],
        trainclack: [0.62, 0.6, (t, k) => hammer(k, 'x', t, 172, 0.05) + 0.85 * hammer(k, 'y', t - 0.085, 158, 0.06) + 0.9 * thud(k, 'z', t, 0.12) + 0.7 * thud(k, 'w', t - 0.085, 0.14)
            + 0.55 * k.lp('r', k.noise(), 190) * Math.sin(Math.PI * Math.min(1, t / 0.62)) + 0.05 * k.bp('q', k.noise(), 2200, 5200) * Math.sin(Math.PI * Math.min(1, t / 0.62)) ** 2],
        crackle: [0.85, 0.62, (t, k) => BANGS.reduce((y, [at, v], i) => {
            const u = t - at;
            return u > 0 && u < 0.15 ? y + v * (k.osc('a' + i, 62 + 120 * decay(u, 0.008)) + 1.2 * k.bp('n' + i, k.noise(), 250, 3400)) * decay(u, 0.014) : y;
        }, 0)],
        // Pressure leaves through the side of the engine: a hard sneeze, then the valve chatters shut.
        wastegate: [0.7, 0.45, (t, k) => k.bp('n', k.noise(), 900 - 500 * Math.min(1, t * 2), 6500 - 6000 * Math.min(1, t * 1.6)) * Math.min(1, t / 0.008) * decay(t, 0.14) * (t < 0.12 ? 1 : 0.55 + 0.45 * k.osc('m', 34 - 24 * t, 'sq'))
            + 0.14 * k.osc('w', 2300 - 3400 * Math.min(0.5, t)) * decay(t, 0.09)],
        // Going past a rival: one angry gulp of throttle and the air between two cars.
        pass: [0.62, 0.52, (t, k) => {
            const push = Math.sin(Math.PI * Math.min(1, t / 0.56)) ** 0.8;
            return bellow(k, 40 + 62 * push, push) * push + 0.55 * k.bp('w', k.noise(), 250, 700 + 1500 * push) * Math.sin(Math.PI * Math.min(1, t / 0.6)) ** 3;
        }],
        // The winner's foot: two blips, then flat out until it bangs.
        roar: [2.5, 0.72, (t, k) => {
            const blip = (at, up, down) => (t < at ? 0 : Math.min(1, (t - at) / up) * (t < at + up ? 1 : decay(t - at - up, down)));
            const rev = Math.max(0.75 * blip(0, 0.09, 0.12), 0.85 * blip(0.34, 0.09, 0.12), t < 0.7 ? 0 : Math.min(1, (t - 0.7) / 0.3) * (t < 1.75 ? 1 : decay(t - 1.75, 0.2)));
            const cut = t > 1.05 && t < 1.75 && (t * 13) % 1 > 0.7 ? 0.35 : 1;
            const bangs = [1.8, 1.87, 2.0, 2.08].reduce((y, at, i) => (t > at ? y + (1.1 - 0.2 * i) * k.bp('g' + i, k.noise(), 200, 2800) * decay(t - at, 0.016) : y), 0);
            return bellow(k, 34 + 92 * rev, rev) * (0.35 + 0.65 * rev) * cut * Math.min(1, t / 0.02) * (t < 2.1 ? 1 : decay(t - 2.1, 0.12)) + bangs;
        }],
        // A crowd that jumps up at once, and two people who can whistle.
        cheer: [2.7, 0.5, (t, k) => {
            const swell = Math.min(1, t / 0.12) * (t < 1.1 ? 1 : decay(t - 1.1, 0.55));
            const throats = k.bp('v', [173, 208, 247, 294, 349].reduce((y, f, i) => y + k.osc('v' + i, f * (1 + 0.05 * Math.sin(t * (5 + i) + i)) * (1 + 0.25 * Math.min(1, t * 5)), 'saw'), 0) / 5, 600, 1500);
            const whistle = (id, at, f) => (t > at && t < at + 0.42 ? k.osc(id, f + 500 * Math.sin((t - at) * 7)) * Math.sin(Math.PI * (t - at) / 0.42) : 0);
            return (k.bp('n', k.noise(), 480, 1900) * (1 + 6 * k.lp('m', k.noise(), 8)) + 0.45 * throats) * swell + 0.07 * whistle('w', 0.35, 1900) + 0.05 * whistle('x', 0.95, 2300);
        }],
        parts: [1.25, 0.42, (t, k) => {
            let y = 0;
            HOPS.forEach((at, i) => {
                const u = t - at;
                if (u > 0 && u < 0.24) y += 0.86 ** i * ((k.osc('a' + i, 612 + 9 * i, 'tri') + 0.6 * k.osc('b' + i, 987) + 0.35 * k.osc('c' + i, 1610)) * decay(u, 0.045) + (u < 0.05 ? 0.7 * k.bp('n' + i, k.noise(), 400, 3000) * decay(u, 0.006) : 0));
            });
            BOLTS.forEach((at, i) => { const u = t - at; if (u > 0 && u < 0.2) y += 0.3 * k.osc('z' + i, 2150 + 370 * (i % 3), 'tri') * decay(u, 0.02); });
            return y;
        }],
        // Small voices of cars: exhaust pops, turbo flutter and an old engine clearing its throat.
        pop: [0.34, 0.6, (t, k) => {
            let y = 0;
            [0, 0.07, 0.115, 0.2].forEach((at, i) => { const u = t - at; if (u > 0) y += (1 - i * 0.2) * (k.osc('a' + i, 75 + 90 * decay(u, 0.01)) + k.bp('n' + i, k.noise(), 300, 2600)) * decay(u, 0.018); });
            return y;
        }],
        flutter: [0.46, 0.4, (t, k) => k.bp('n', k.noise(), 700, 3800 - 4500 * t) * (0.5 + 0.5 * k.osc('m', 27 - 16 * t, 'sq')) * Math.min(1, t / 0.01) * decay(t, 0.15) + 0.12 * k.osc('w', 1900 - 2300 * t) * decay(t, 0.12)],
        cough: [0.4, 0.6, (t, k) => {
            let y = 0;
            [0, 0.13, 0.21].forEach((at, i) => { const u = t - at; if (u > 0) y += [1, 0.6, 0.8][i] * (k.osc('a' + i, 52 + 50 * decay(u, 0.02)) + 0.9 * k.bp('n' + i, k.noise(), 180, 1100)) * decay(u, 0.04); });
            return y;
        }],
        // Small voices of rooms
        drip: [0.5, 0.4, (t, k) => [0, 0.13, 0.26].reduce((y, at, i) => { const u = t - at; return u > 0 ? y + [1, 0.35, 0.14][i] * k.osc('a' + i, 900 + 1500 * Math.min(u, 0.05) * 14) * Math.min(1, u / 0.002) * decay(u, 0.018) : y; }, 0)],
        spark: [0.4, 0.4, (t, k) => (k.bp('n', k.noise(), 1800, 7000) + 0.4 * k.osc('a', 100, 'saw')) * (k.lp('g', k.noise(), 45) > 0.04 ? 1 : 0.05) * decay(t, 0.12)],
        clang: [0.9, 0.4, (t, k) => [0, 0.17, 0.34, 0.51].reduce((y, at, i) => { const u = t - at; return u > 0 ? y + 0.4 ** i * (k.osc('a' + i, 540, 'tri') + 0.6 * k.osc('b' + i, 871) + 0.4 * k.osc('c' + i, 1393)) * decay(u, 0.07) : y; }, 0)],
        hiss: [1.1, 0.35, (t, k) => k.bp('n', k.noise(), 1500, 6500) * Math.min(1, t / 0.06) * (t < 0.5 ? 1 : decay(t - 0.5, 0.14))],
        whoosh: [0.9, 0.45, (t, k) => k.bp('n', k.noise(), 90, 350 + 1300 * Math.sin(Math.PI * Math.min(1, t / 0.8))) * Math.sin(Math.PI * Math.min(1, t / 0.9)) ** 1.5],
        ...Object.fromEntries(STARTS.map((v, i) => ['start' + i, startUp(v)])),
        // Weapons
        fire: [0.8, 0.8, (t, k) => 0.9 * k.osc('a', 55 + 120 * decay(t, 0.03)) * decay(t, 0.07)
            + k.bp('n', k.noise(), 300, 4200 * decay(t, 0.5) + 500) * Math.min(1, t / 0.008) * decay(t, 0.2)
            + 0.16 * k.osc('w', 500 + 900 * Math.min(1, t * 3), 'tri') * Math.min(1, t / 0.03) * decay(t, 0.16)],
        dropOil: [0.5, 0.65, (t, k) => {
            // Three gulps, each one a rising bubble, then a wet slap.
            let y = 0;
            [0, 0.1, 0.19].forEach((at, i) => {
                const u = t - at;
                if (u > 0) y += k.osc('b' + i, 130 + 40 * i + 1700 * Math.min(u, 0.09)) * Math.min(1, u / 0.008) * decay(u, 0.035);
            });
            return y + (t > 0.28 ? 0.7 * k.bp('n', k.noise(), 250, 1600) * decay(t - 0.28, 0.05) : 0);
        }],
        dropMetal: [0.6, 0.55, (t, k) => {
            let y = 0;
            [[0, 1], [0.07, 0.7], [0.13, 0.8], [0.2, 0.45], [0.25, 0.3]].forEach(([at, v], i) => {
                const u = t - at;
                if (u > 0) y += v * ((k.osc('a' + i, 940 + 210 * i, 'tri') + 0.6 * k.osc('b' + i, 1490 + 170 * i, 'tri')) * decay(u, 0.035) + 0.8 * k.bp('n' + i, k.noise(), 900, 4500) * decay(u, 0.01));
            });
            return y;
        }],
        explode: [1.3, 0.95, (t, k) => 1.1 * k.osc('a', 36 + 100 * decay(t, 0.06)) * decay(t, 0.22)
            + 1.3 * k.lp('n', k.lp('m', k.noise(), 350 + 4500 * decay(t, 0.1)), 5000) * Math.min(1, t / 0.003) * decay(t, 0.24)
            + (t > 0.2 ? 0.5 * k.bp('g', k.noise(), 500, 2500) * decay(t - 0.2, 0.25) * (Math.sin(t * 97) + Math.sin(t * 61) > 0.7 ? 1 : 0.15) : 0)],
        spikes: [0.95, 0.65, (t, k) => 1.2 * k.osc('a', 90 + 260 * decay(t, 0.012)) * decay(t, 0.035) + 1.1 * k.bp('p', k.noise(), 400, 4000) * decay(t, 0.014)
            + (t > 0.05 ? 0.4 * k.bp('h', k.noise(), 1800, 4800) * decay(t - 0.05, 0.26) * (0.75 + 0.25 * Math.sin(TAU * t * (24 - 12 * t))) : 0)],
        lock: [0.3, 0.42, (t, k) => k.lp('o', k.osc('a', t < 0.13 ? 988 : 1319, 'sq', 0.25) + 0.5 * k.osc('b', t < 0.13 ? 988 : 1319, 'tri'), 4000) * (gate(t, 0, 0.08) + gate(t, 0.13, 0.22))],
        empty: [0.1, 0.45, (t, k) => k.bp('n', k.noise(), 900, 4500) * (decay(t, 0.004) + (t > 0.045 ? 0.6 * decay(t - 0.045, 0.004) : 0)) + 0.3 * k.osc('a', 310, 'tri') * decay(t, 0.01)],
        // Half-overlapping bell-shaped grains whose tones repeat every 1/6 s, so a call per frame becomes one steady hiss and whine.
        homing: [1 / 3, 0.42, (t, k) => (0.5 * k.osc('a', 660, 'tri') + 0.25 * k.osc('b', 996 + 48 * Math.sin(TAU * 12 * t), 'tri') + 0.8 * k.bp('n', k.noise(), 500, 2400)) * Math.sin(Math.PI * Math.min(1, t * 3)) ** 2],
        // Horns, one per class
        horn0: [1.05, 0.5, (t, k) => honk(k, [(305 - 95 * t * t) * (1 + 0.012 * Math.sin(t * 70))], 1300, 0.5 + 0.5 * t) * gate(t, 0, 0.93) * (1 - 0.6 * t) * (t > 0.4 && Math.sin(t * 75) < -0.3 ? 0.25 : 1)],   // sad wheeze, dying
        horn1: [0.95, 0.6, (t, k) => honk(k, [t < 0.55 ? 190 + 330 * Math.sin(Math.PI * Math.min(1, t / 0.5)) ** 1.5 : 205], 1900, 0.1) * (gate(t, 0, 0.46) + gate(t, 0.56, 0.82)) * (0.75 + 0.25 * Math.sin(t * 240))],   // ah-oo-gah
        horn2: [0.42, 0.5, (t, k) => honk(k, [466, 470], 2200, 0.05) * (gate(t, 0, 0.09) + gate(t, 0.16, 0.32))],   // tinny beep-beep
        horn3: [0.6, 0.58, (t, k) => honk(k, [370, 466], 2300, 0.05) * gate(t, 0, 0.48)],   // honest road-car horn
        horn4: [0.36, 0.48, (t, k) => honk(k, [700 + 90 * Math.min(1, t * 9)], 2600, 0.03) * (gate(t, 0, 0.07) + gate(t, 0.12, 0.25))],   // cheeky meep-meep
        horn5: [1.0, 0.62, (t, k) => honk(k, t < 0.13 ? [330] : t < 0.26 ? [415] : [330, 415, 494], 2800, 0.05) * (gate(t, 0, 0.09) + gate(t, 0.13, 0.22) + gate(t, 0.26, 0.86))],   // stadium trumpets
        horn6: [0.95, 0.55, (t, k) => honk(k, [t < 0.4 ? 440 : 330], 1700, 0.05) * (gate(t, 0, 0.32) + gate(t, 0.4, 0.82))],   // mountain post horn, falling fourth
        horn7: [0.8, 0.62, (t, k) => honk(k, [208 - 30 * t, 247 - 36 * t], 1500, 0.12) * gate(t, 0, 0.68) * (0.7 + 0.3 * Math.sin(t * 170))],   // growling elk
        horn8: [1.05, 0.62, (t, k) => honk(k, [277, 349, 415, 554].slice(0, 1 + Math.floor(t / 0.07)), 2900, 0.06) * gate(t, 0, 0.92)],   // chord stacked trumpet by trumpet
        horn9: [1.7, 0.72, (t, k) => honk(k, [117, 147, 175, 233].map((f) => f * (1 - 0.06 * decay(t, 0.05))), 1900, 0.16) * gate(t, 0, 1.5) * (0.8 + 0.2 * Math.min(1, t * 3))],   // mighty air horn
        count: [0.24, 0.5, (t, k) => (k.osc('a', 440, 'sq', 0.25) + 0.6 * k.osc('b', 880, 'tri')) * (t < 0.12 ? 1 : decay(t - 0.12, 0.03))],
        go: [0.75, 0.6, (t, k) => k.lp('o', k.osc('a', 880, 'sq', 0.25) + 0.6 * k.osc('b', 1108.7, 'sq', 0.25) + 0.6 * k.osc('c', 1318.5, 'sq', 0.25), 6000) * (t < 0.3 ? 1 : decay(t - 0.3, 0.12))],
        bump: [0.3, 0.8, (t, k) => thud(k, 'd', t, 0.07) + 0.6 * k.bp('n', k.noise(), 220, 2000) * decay(t, 0.03) + 0.25 * bend(k, 'b', t - 0.02, 240, 0.05)],
        // Two crashes, so that a pile-up is not one sound repeated. sfx('crash') picks one and lets loose parts roll away after a hard one.
        crash: [1, 0.92, (t, k) => Math.tanh(0.7 * (1.25 * thud(k, 'd', t, 0.17) + 0.9 * k.bp('n', k.noise(), 170, 2700) * decay(t, 0.06) + 0.85 * bend(k, 'b', t - 0.06, 215, 0.2)
            + 0.16 * (k.osc('m', 311, 'tri') + k.osc('o', 523, 'tri') + k.osc('p', 811, 'tri')) * decay(t, 0.13)
            + (t > 0.12 ? 0.3 * k.bp('g', k.noise(), 2500, 7000) * decay(t - 0.12, 0.12) * (k.lp('gg', k.noise(), 60) > 0.03 ? 1 : 0.1) : 0)))],
        crash1: [1.05, 0.92, (t, k) => Math.tanh(0.7 * (1.1 * thud(k, 'd', t, 0.12) + thud(k, 'e', t - 0.13, 0.17) + 0.8 * k.bp('n', k.noise(), 170, 2300) * (decay(t, 0.05) + (t > 0.13 ? 0.8 * decay(t - 0.13, 0.06) : 0))
            + 0.95 * bend(k, 'b', t - 0.16, 158, 0.26) + 0.16 * (k.osc('m', 262, 'tri') + k.osc('o', 437, 'tri') + k.osc('p', 702, 'tri')) * (t < 0.13 ? decay(t, 0.06) : decay(t - 0.13, 0.13))))],
        lap: [0.6, 0.5, chipRun([[76, 0, 0.09], [83, 0.1, 0.25]], 0.25, 0.2)],
        bestlap: [0.95, 0.55, chipRun([[76, 0, 0.07], [80, 0.08, 0.07], [83, 0.16, 0.07], [88, 0.24, 0.12], [83, 0.38, 0.06], [88, 0.46, 0.25]], 0.25, 0.22)],
        finish: [1.6, 0.6, chipRun([[65, 0, 0.12], [69, 0, 0.12], [72, 0.14, 0.1], [72, 0.26, 0.1], [77, 0.4, 0.7], [72, 0.4, 0.7], [69, 0.4, 0.7], [81, 0.4, 0.7]], 0.5, 0.45)],
        cash: [0.45, 0.5, chipRun([[83, 0, 0.06], [88, 0.065, 0.22]], 0.5, 0.13)],
        // Two blows with the big hammer, a coin on the bench, and the boiler approves.
        buy: [1, 0.6, (t, k) => hammer(k, 'x', t, 330, 0.07) + 0.8 * hammer(k, 'y', t - 0.13, 392, 0.09) + 0.4 * steam(k, 's', t - 0.2, 0.18, 0.13)
            + (t > 0.16 ? 0.28 * (k.osc('p', 2093, 'tri') + 0.6 * k.osc('q', 2794, 'tri')) * decay(t - 0.16, 0.1) : 0)],
        // A bolt that will not move.
        denied: [0.36, 0.5, (t, k) => hammer(k, 'x', t, 131, 0.045) + hammer(k, 'y', t - 0.14, 98, 0.06) + 0.35 * k.lp('l', k.osc('z', t < 0.14 ? 131 : 98, 'sq'), 900) * decay(t % 0.14, 0.05)],
        move: [0.09, 0.3, (t, k) => 0.7 * k.osc('a', 523, 'tri') * decay(t, 0.014) + 0.4 * k.osc('b', 834) * decay(t, 0.009) + 0.5 * k.osc('c', 150) * decay(t, 0.012) + 0.2 * k.bp('n', k.noise(), 800, 3500) * decay(t, 0.003)],
        select: [0.5, 0.48, (t, k) => hammer(k, 'x', t, 440, 0.06) + 0.32 * steam(k, 's', t - 0.05, 0.06, 0.08)],
        back: [0.45, 0.44, (t, k) => 0.35 * steam(k, 's', t, 0.05, 0.035) + hammer(k, 'x', t - 0.07, 262, 0.05)],
        // For screen changes: a long soft blast.
        steam: [1.1, 0.34, (t, k) => steam(k, 's', t, 0.3, 0.2) + 0.12 * k.osc('w', 740 + 60 * Math.min(1, t * 8), 'tri') * Math.min(1, t / 0.08) * (t < 0.25 ? 1 : decay(t - 0.25, 0.07))],
        jump: [0.4, 0.45, (t, k) => (k.osc('a', 180 + 900 * t * (1.6 - t), 'sq', 0.25) * 0.6 + 0.5 * k.bp('n', k.noise(), 500, 2500)) * Math.min(1, t / 0.02) * decay(t, 0.14)],
        land: [0.36, 0.8, (t, k) => k.osc('a', 45 + 80 * decay(t, 0.03)) * decay(t, 0.08) + 0.5 * k.bp('n', k.noise(), 200, 1500) * decay(t, 0.05) + (t > 0.07 ? 0.12 * k.osc('s', 700 - 900 * (t - 0.07), 'tri') * decay(t - 0.07, 0.06) : 0)],
        nitro: [1.3, 0.75, (t, k) => {
            const env = Math.min(1, t / 0.03) * (t < 0.6 ? 1 : decay(t - 0.6, 0.18));
            return (0.9 * k.bp('n', k.noise(), 350 + 900 * t, 1500 + 3200 * Math.min(1, t * 2)) + 0.25 * k.osc('a', 90 + 210 * Math.min(1, t * 1.6), 'saw') + 0.12 * k.osc('w', 700 + 1100 * Math.min(1, t * 1.4))) * env + 0.8 * k.osc('b', 50 + 70 * decay(t, 0.04)) * decay(t, 0.09);
        }],
        splash: [0.5, 0.55, (t, k) => k.bp('n', k.noise(), 500, 3800 - 5500 * Math.min(0.5, t)) * Math.min(1, t / 0.012) * decay(t, 0.11) + 0.18 * k.osc('a', 380 + 260 * Math.sin(t * 60)) * decay(t, 0.12)],
        skid: [0.34, 0.4, (t, k) => {
            // A window that is raised in the middle lets repeated skids blend into one long squeal.
            const w = Math.sin(Math.PI * Math.min(1, t / 0.34));
            const f = 780 + 60 * Math.sin(t * 95) + 40 * k.lp('j', k.noise(), 60) * 10;
            return (0.55 * k.osc('a', f, 'tri') + 0.3 * k.osc('b', f * 1.51, 'tri') + 0.7 * k.bp('n', k.noise(), 700, 2600)) * w;
        }],
        joker: [0.75, 0.55, chipRun([[72, 0, 0.05], [79, 0.06, 0.05], [75, 0.12, 0.05], [82, 0.18, 0.05], [78, 0.24, 0.05], [84, 0.3, 0.28]], 0.125, 0.18)],
        crowd: [2.2, 0.5, (t, k) => {
            const swell = Math.sin(Math.PI * Math.min(1, t / 2.2)) ** 0.7;
            const voices = k.bp('n', k.noise(), 450, 1500) * (1 + 0.5 * k.lp('m', k.noise(), 9) * 12);
            return (voices + 0.03 * k.osc('w', 1500 + 500 * Math.sin(t * 7)) * (t > 0.6 && t < 1.3 ? 1 : 0)) * swell;
        }],
        // Ratchet, one last blow, pressure off.
        wrench: [1.25, 0.55, (t, k) => {
            const u = t % 0.07;
            const ratchet = t < 0.42 ? (0.6 * k.bp('n', k.noise(), 1200, 4800) + 0.45 * k.osc('a', 1240, 'tri')) * decay(u, 0.007) * (0.5 + t) : 0;
            return ratchet + hammer(k, 'x', t - 0.47, 294, 0.1) + 0.5 * steam(k, 's', t - 0.56, 0.2, 0.15);
        }]
    };
    // Shortest time between two plays of the same effect, and how many may overlap.
    const SFX_LIMIT = { bump: [0.05, 4], skid: [0.15, 3], crash: [0.09, 3], splash: [0.08, 3], land: [0.05, 3], crowd: [0.5, 2], move: [0.02, 3], lock: [0.25, 1], empty: [0.1, 2], homing: [0.16, 3], drop: [0.05, 3], horn: [0.12, 3], start: [0.2, 2], steam: [0.25, 2],
        trainhorn: [1, 2], trainbell: [0.2, 3], trainclack: [0.2, 3], pass: [0.8, 1], roar: [1, 1], cheer: [0.5, 2], parts: [0.4, 2], crackle: [0.1, 3], wastegate: [0.1, 3] };
    const IRON = ['move', 'select', 'back', 'buy', 'denied', 'wrench', 'steam'];
    // Big sounds share one small pool. When it is full, a louder (closer) one replaces the quietest.
    const HEAVY = ['explode', 'fire', 'spikes', 'crash'];
    const HEAVY_MAX = 4;

    // Only the cars have recordings of their own; the go-karts borrow the smallest one.
    const recorded = (classId) => { const id = clamp(classId, 0, ENGINES.length - 1, state.engineType[0]) | 0; return id > 9 ? 2 : id; };

    // Some effects have several recordings; the options pick one.
    function sampleFor(name, o) {
        if (name === 'drop') return o.weapon === 'spikes' || o.weapon === 'mine' ? 'dropMetal' : 'dropOil';
        if (name === 'crash') return Math.random() < 0.5 ? 'crash' : 'crash1';
        if (name === 'start') return 'start' + recorded(o.classId);
        if (name === 'horn') return 'horn' + recorded(o.classId);
        return name;
    }

    // Big engines growl lower than small ones.
    const sizeOf = (classId) => Math.sqrt(ENGINES[clamp(classId, 0, ENGINES.length - 1, state.engineType[0]) | 0].lo / 32);

    // ------------------------------------------------------------------ 6 player
    const LOOKAHEAD = 0.2;
    const TICK_MS = 30;
    const HOT_TEMPO = 1.04;

    // The audio graph. Null until unlock(); every public call checks it.
    let rig = null;

    function periodic(ctx, coefficient, count) {
        const real = new Float32Array(count + 1);
        const imag = new Float32Array(count + 1);
        for (let n = 1; n <= count; n++) imag[n] = coefficient(n);
        return ctx.createPeriodicWave(real, imag);
    }

    function pulseWave(ctx, duty) {
        const count = 40;
        const real = new Float32Array(count + 1);
        const imag = new Float32Array(count + 1);
        for (let n = 1; n <= count; n++) {
            // Pulse series shifted to start on its edge; the gentle taper keeps the top end sweet.
            const soften = 1 / (1 + Math.pow(n / 26, 2));
            real[n] = Math.sin(TAU * n * duty) / (n * Math.PI) * 2 * soften;
            imag[n] = (1 - Math.cos(TAU * n * duty)) / (n * Math.PI) * 2 * soften;
        }
        return ctx.createPeriodicWave(real, imag);
    }

    function curve(fn) {
        const c = new Float32Array(2049);
        for (let i = 0; i < c.length; i++) c[i] = fn(i / 1024 - 1);
        return c;
    }

    function setBuffer(ctx, data, rate) {
        const b = ctx.createBuffer(1, data.length, rate);
        b.getChannelData(0).set(data);
        return b;
    }

    function gainNode(ctx, value, to) {
        const g = ctx.createGain();
        g.gain.value = value;
        if (to) g.connect(to);
        return g;
    }

    function panner(ctx, pan, to) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        p.connect(to);
        return p;
    }

    function lowpassFor(ctx, freq) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = freq;
        f.Q.value = 0.5;
        return f;
    }

    function createRig(ctx) {
        const r = { ctx, live: 0, made: 0, players: [], sfxLive: {}, sfxLast: {}, heavy: [], drums: {}, sfx: {}, engines: [null, null], rivals: [null, null, null], room: null, beds: {}, files: [], fileDuck: 1, filePause: 1, bangUntil: 0, stingUntil: 0 };
        r.waves = {
            p12: pulseWave(ctx, 0.125), p25: pulseWave(ctx, 0.25), p50: pulseWave(ctx, 0.5),
            // Uneven harmonics read as cylinders firing rather than as a synth note.
            eng: periodic(ctx, (n) => [0, 1, 0.75, 0.3, 0.55, 0.2, 0.32, 0.12, 0.2, 0.08, 0.1, 0.05, 0.06][n], 12),
            tick: ctx.createPeriodicWave(new Float32Array([0, ...Array(14).fill(1 / 14)]), new Float32Array(15), { disableNormalization: true }),
            reed: periodic(ctx, (n) => [0, 0.5, 0.8, 1, 0.55, 0.6, 0.3, 0.35, 0.15, 0.15, 0.08, 0.06][n] * 0.7, 11)
        };
        // Soft limiter: transparent below 0.7, never above 0.94.
        const limiter = ctx.createWaveShaper();
        limiter.curve = curve((x) => {
            const v = Math.abs(x * 3);
            return Math.sign(x) * (v < 0.7 ? v : 0.7 + 0.24 * Math.tanh((v - 0.7) / 0.24));
        });
        limiter.connect(ctx.destination);
        r.gate = gainNode(ctx, 1, gainNode(ctx, 1 / 3, limiter));
        r.master = gainNode(ctx, state.muted ? 0 : 1, r.gate);
        r.ear = ctx.createAnalyser();       // only listens, see guard()
        r.ear.fftSize = 32;
        r.heard = new Float32Array(32);
        r.master.connect(r.ear);
        r.sfxBus = gainNode(ctx, loudness(state.sfxVol), r.master);
        r.engineBus = gainNode(ctx, 1, r.sfxBus);
        // Tunnel echo: three short delays feeding each other like bare concrete walls. Dry until setSpace() opens it.
        r.space = gainNode(ctx, 0);
        r.sfxBus.connect(r.space);
        const walls = [0.031, 0.053, 0.089].map((time, i) => {
            const d = ctx.createDelay(0.2);
            d.delayTime.value = time;
            const damp = lowpassFor(ctx, 2600);
            d.connect(damp);
            damp.connect(panner(ctx, [-0.7, 0.7, 0][i], r.master));
            r.space.connect(d);
            return { d, damp };
        });
        walls.forEach((w, i) => w.damp.connect(gainNode(ctx, 0.62, walls[(i + 1) % 3].d)));
        r.pauseGain = gainNode(ctx, state.paused ? 0.45 : 1, r.master);
        r.pauseFilter = ctx.createBiquadFilter();
        r.pauseFilter.type = 'lowpass';
        r.pauseFilter.Q.value = 0.3;
        r.pauseFilter.frequency.value = state.paused ? 700 : 20000;
        r.pauseFilter.connect(r.pauseGain);
        r.musicVol = gainNode(ctx, loudness(state.musicVol), r.pauseFilter);
        r.comp = ctx.createDynamicsCompressor();
        r.comp.threshold.value = -13;
        r.comp.knee.value = 10;
        r.comp.ratio.value = 2.5;
        r.comp.attack.value = 0.006;
        r.comp.release.value = 0.14;
        r.comp.connect(r.musicVol);
        r.songBus = gainNode(ctx, 1, r.comp);
        const rnd = makeNoise(99);
        const noise = new Float32Array(SFX_RATE * 2);
        for (let i = 0; i < noise.length; i++) noise[i] = rnd() * 0.8;
        r.noise = setBuffer(ctx, noise, SFX_RATE);
        return r;
    }

    function bakeDrum(id) {
        rig.drums[id] = setBuffer(rig.ctx, bake(DRUM_RATE, ...DRUM_BAKES[id]), DRUM_RATE);
    }

    function loudness(v) {
        return v * v;
    }

    function sfxBuffer(name) {
        if (!rig.sfx[name]) rig.sfx[name] = setBuffer(rig.ctx, bake(SFX_RATE, ...SFX_BAKES[name]), SFX_RATE);
        return rig.sfx[name];
    }

    // Lead instruments: layers of [wave, semitone offset, detune cents, level] plus an envelope.
    const INST = {
        pulse: { layers: [['p25', 0, -6, 0.5], ['p25', 0, 6, 0.5]], a: 0.004, s: 0.62, d: 0.12, r: 0.06, gain: 1 },
        square: { layers: [['p50', 0, 0, 0.62], ['p25', 0, 8, 0.3]], a: 0.004, s: 0.6, d: 0.12, r: 0.05, gain: 0.95 },
        thin: { layers: [['p12', 0, -5, 0.75], ['p25', 0, 7, 0.45]], a: 0.003, s: 0.55, d: 0.1, r: 0.05, gain: 1.05 },
        saw: { layers: [['sawtooth', 0, -9, 0.4], ['sawtooth', 0, 9, 0.4], ['p25', 0, 0, 0.35]], a: 0.005, s: 0.7, d: 0.15, r: 0.07, gain: 0.95, cut: 6500 },
        brass: { layers: [['sawtooth', 0, -7, 0.5], ['sawtooth', 0, 7, 0.5], ['p50', -12, 0, 0.25]], a: 0.012, s: 0.75, d: 0.15, r: 0.07, gain: 1.1, cut: 3800, sweep: 1 },
        bell: { layers: [['triangle', 0, 0, 0.9], ['p25', 12, 4, 0.22], ['sine', 19, 0, 0.2]], a: 0.002, s: 0.25, d: 0.3, r: 0.2, gain: 1.3 },
        // Distorted square guitar: the layers meet in a shared overdrive.
        grind: { layers: [['p50', 0, -4, 0.55], ['sawtooth', 0, 5, 0.45]], a: 0.003, s: 0.7, d: 0.2, r: 0.05, gain: 0.95, drive: 1 },
        // Gliding analogue lead with a wide detune and a longer echo.
        soar: { layers: [['sawtooth', 0, -12, 0.42], ['sawtooth', 0, 12, 0.42], ['p50', -12, 0, 0.22]], a: 0.01, s: 0.8, d: 0.2, r: 0.12, gain: 0.9, cut: 5200, glide: 1 },
        // Pipe organ and steam whistle.
        organ: { layers: [['sine', 0, 0, 0.6], ['triangle', 12, 3, 0.3], ['sine', 19, 0, 0.16], ['p50', -12, -3, 0.2]], a: 0.012, s: 0.9, d: 0.2, r: 0.07, gain: 1 },
        reed: { layers: [['reed', 0, -5, 0.5], ['reed', 0, 5, 0.5], ['p12', 0, 0, 0.3]], a: 0.015, s: 0.8, d: 0.12, r: 0.06, gain: 0.95 }
    };
    const LEVEL = { lead: 0.34, harm: 0.12, bass: 0.21, arp: 0.27, chip: 0.19, pad: 0.09, gtr: 0.15, hit: 0.09, drums: 0.6 };
    const MIX_LEVEL = 0.54;

    // One playing song with its own buses, so songs can cross-fade and be thrown away as a whole.
    function createPlayer(name, startAt, solo) {
        const ctx = rig.ctx;
        const data = compile(name);
        const song = data.song;
        const p = { name, data, index: 0, base: startAt, rate: 1, hot: false, wantHot: false, done: false, live: new Set(), stopping: false, deadAt: Infinity, solo };
        p.out = gainNode(ctx, 1, song.once ? rig.comp : rig.songBus);
        const mix = gainNode(ctx, song.gain * MIX_LEVEL, p.out);
        p.tone = lowpass(20000, 0.5, mix);
        p.duck = gainNode(ctx, 1, p.tone);
        // Dirty bass: the clean low end stays, an overdriven copy adds the growl.
        const growl = ctx.createWaveShaper();
        growl.curve = curve((x) => Math.tanh(x * 6) * 0.085);
        growl.connect(lowpass(2200, 0.6, p.duck));
        p.bus = { lead: gainNode(ctx, 1, mix), bass: gainNode(ctx, 1, p.duck), pad: gainNode(ctx, 1, p.duck), drums: gainNode(ctx, 1, mix), arp: gainNode(ctx, 1, p.duck), gtr: gainNode(ctx, 1, p.duck) };
        p.arpSide = [panner(ctx, -0.45, p.bus.arp), panner(ctx, 0.45, p.bus.arp)];
        p.chipPan = panner(ctx, 0.2, p.bus.arp);
        p.padSide = [panner(ctx, -0.8, p.bus.pad), panner(ctx, 0.8, p.bus.pad)];
        p.bus.bass.connect(growl);
        for (const id in song.mix) p.bus[id].gain.value = song.mix[id];
        // Double-tracked rhythm guitar: two overdrives, one per side. The lead guitar has its own.
        const drive = (amount, level, low, high, to) => {
            const shaper = ctx.createWaveShaper();
            shaper.curve = curve((x) => Math.tanh(x * amount) * level);
            const cut = ctx.createBiquadFilter();
            cut.type = 'highpass';
            cut.frequency.value = low;
            cut.connect(to);
            shaper.connect(lowpass(high, 0.7, cut));
            return shaper;
        };
        p.gtr = [-0.75, 0.75].map((side) => drive(6, 0.27, 120, 3400, panner(ctx, side, p.bus.gtr)));
        p.leadDrive = drive(4.5, 0.26, 200, 4600, p.bus.lead);
        // Ping-pong echo in dotted eighths, the classic lead trick.
        const left = ctx.createDelay(1.5);
        const right = ctx.createDelay(1.5);
        left.delayTime.value = right.delayTime.value = data.stepDur * 3;
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.value = 2800;
        p.send = gainNode(ctx, 0.3 * (song.echo || 1), tone);
        p.feedback = gainNode(ctx, 0.36, left);
        tone.connect(left);
        left.connect(right);
        right.connect(p.feedback);
        left.connect(panner(ctx, -0.6, mix));
        right.connect(panner(ctx, 0.6, mix));
        p.bus.lead.connect(p.send);
        // One vibrato oscillator serves every long note.
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.6;
        lfo.start(startAt);
        track(p, [lfo], null);
        p.vibrato = gainNode(ctx, 1);
        lfo.connect(p.vibrato);
        return p;
    }

    // Keeps count of running sources and unhooks their envelope once the last one has ended.
    function track(player, sources, tailNode) {
        let left = sources.length;
        rig.live += left;
        rig.made += left;
        for (const src of sources) {
            if (player) player.live.add(src);
            src.onended = () => {
                rig.live--;
                if (player) player.live.delete(src);
                src.disconnect();
                if (--left === 0 && tailNode) tailNode.disconnect();
            };
        }
    }

    function envelope(g, t, dur, peak, a, d, s, r) {
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + a);
        g.gain.setTargetAtTime(peak * s, t + a, d);
        g.gain.setTargetAtTime(0, Math.max(t + a + 0.001, t + dur), r / 5);
    }

    function oscillator(wave, freq, detune, t, end) {
        const o = rig.ctx.createOscillator();
        if (rig.waves[wave]) o.setPeriodicWave(rig.waves[wave]);
        else o.type = wave;
        o.frequency.setValueAtTime(freq, t);
        if (detune) o.detune.value = detune;
        o.start(t);
        o.stop(end);
        return o;
    }

    function lowpass(freq, q, to) {
        const f = rig.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = freq;
        f.Q.value = q;
        f.connect(to);
        return f;
    }

    const PLAY = {
        lead(p, e, t) {
            const ins = INST[e.inst];
            const dur = e.d * 0.94;
            const end = t + dur + ins.r * 1.6;
            const g = gainNode(rig.ctx, 0, ins.drive ? p.leadDrive : p.bus.lead);
            const from = e.from || (ins.glide && p.lastLead && Math.abs(p.lastLead - e.midi) < 10 ? p.lastLead : 0);
            p.lastLead = e.midi;
            envelope(g, t, dur, LEVEL.lead * ins.gain * e.vol, ins.a, ins.d, ins.s, ins.r);
            let to = g;
            if (ins.cut) {
                to = lowpass(ins.cut, 0.8, g);
                if (ins.sweep) {
                    to.frequency.setValueAtTime(ins.cut * 0.3, t);
                    to.frequency.linearRampToValueAtTime(ins.cut, t + 0.05);
                }
            }
            const f = NOTE(e.midi);
            const list = ins.layers.map(([wave, semi, cents, level]) => {
                const k = Math.pow(2, semi / 12);
                const o = oscillator(wave, (from ? NOTE(from) : f) * k, cents, t, end);
                if (from) o.frequency.exponentialRampToValueAtTime(f * k, t + Math.min(e.from ? 0.09 : 0.05, e.d * 0.5));
                o.connect(gainNode(rig.ctx, level, to));
                return o;
            });
            if (e.vib && e.d > 0.3) {
                const depth = gainNode(rig.ctx, 0);
                depth.gain.setValueAtTime(0, t + 0.16);
                depth.gain.linearRampToValueAtTime(22, t + 0.4);
                p.vibrato.connect(depth);
                list.forEach((o) => depth.connect(o.detune));
                // The shared LFO outlives the note, so its branch has to be cut by hand.
                const done = { disconnect: () => { g.disconnect(); p.vibrato.disconnect(depth); depth.disconnect(); } };
                track(p, list, done);
            } else {
                track(p, list, g);
            }
        },
        harm(p, e, t) {
            const g = gainNode(rig.ctx, 0, p.bus.lead);
            envelope(g, t, e.d * 0.9, LEVEL.harm, 0.006, 0.12, 0.65, 0.05);
            const o = oscillator('p25', NOTE(e.midi), 4, t, t + e.d * 0.9 + 0.08);
            o.connect(g);
            track(p, [o], g);
        },
        bass(p, e, t) {
            const dur = Math.max(0.05, e.d * 0.86);
            const end = t + dur + 0.06;
            const f = NOTE(e.midi);
            const g = gainNode(rig.ctx, 0, p.bus.bass);
            envelope(g, t, dur, LEVEL.bass, 0.004, 0.09, 0.7, 0.03);
            // Neon bass: more resonance and a snappier sweep, like an old analogue sequencer.
            const filter = lowpass(500, e.neon ? 9 : 3, g);
            filter.frequency.setValueAtTime(e.neon ? 2600 : 1900, t);
            filter.frequency.setTargetAtTime(e.neon ? 300 : 520, t + 0.004, e.neon ? 0.05 : 0.07);
            const a = oscillator('p25', f, 0, t, end);
            const b = oscillator('sawtooth', f, 7, t, end);
            const c = oscillator('triangle', f, 0, t, end);
            a.connect(gainNode(rig.ctx, 0.5, filter));
            b.connect(gainNode(rig.ctx, 0.35, filter));
            c.connect(gainNode(rig.ctx, 0.7, g));
            track(p, [a, b, c], g);
        },
        arp(p, e, t) {
            const g = gainNode(rig.ctx, 0, p.arpSide[e.side]);
            g.connect(p.send);
            const r = e.ice ? 0.22 : 0.05;
            envelope(g, t, e.d * 0.8, LEVEL.arp * (e.ice ? 1.05 : 1), 0.002, 0.05, 0.4, r);
            const o = oscillator(e.ice ? 'triangle' : 'p12', NOTE(e.midi), 0, t, t + e.d * 0.8 + r * 1.6);
            o.connect(g);
            const list = [o];
            if (e.ice) {
                const top = oscillator('sine', NOTE(e.midi) * 3, 0, t, t + e.d * 0.8 + r * 1.6);
                top.connect(gainNode(rig.ctx, 0.25, g));
                list.push(top);
            }
            track(p, list, g);
        },
        // One oscillator racing through the chord 50 times a second: the chip-tune chord.
        chip(p, e, t) {
            const dur = e.d * 0.85;
            const g = gainNode(rig.ctx, 0, p.chipPan);
            envelope(g, t, dur, LEVEL.chip, 0.003, 0.15, 0.55, 0.04);
            const o = oscillator('p25', NOTE(e.notes[0]), 0, t, t + dur + 0.07);
            for (let i = 1; i * 0.02 < dur + 0.04; i++) o.frequency.setValueAtTime(NOTE(e.notes[i % e.notes.length]), t + i * 0.02);
            o.connect(g);
            track(p, [o], g);
        },
        pad(p, e, t) {
            // One detuned half on each side makes the pad as wide as it gets.
            [-11, 11].forEach((cents, side) => {
                const g = gainNode(rig.ctx, 0, p.padSide[side]);
                envelope(g, t, e.d * 0.97, LEVEL.pad, 0.03, 0.4, 0.85, 0.12);
                const f = lowpass(2600, 0.5, g);
                const list = e.notes.map((n) => {
                    const o = oscillator('sawtooth', NOTE(n), cents, t, t + e.d + 0.18);
                    o.connect(f);
                    return o;
                });
                track(p, list, g);
            });
        },
        // Orchestra stab, the Amiga classic: the whole chord in octaves, falling a little.
        hit(p, e, t) {
            const g = gainNode(rig.ctx, 0, p.bus.gtr);
            envelope(g, t, 0.22, LEVEL.hit, 0.003, 0.12, 0.45, 0.12);
            const f = lowpass(4200, 0.7, g);
            const list = e.notes.concat(e.notes[0] - 12, e.notes[0] + 12).map((n, i) => {
                const o = oscillator('sawtooth', NOTE(n) * 1.02, i % 2 ? 7 : -7, t, t + 0.42);
                o.frequency.exponentialRampToValueAtTime(NOTE(n), t + 0.03);
                o.connect(f);
                return o;
            });
            track(p, list, g);
        },
        gtr(p, e, t) {
            const dur = e.mute ? 0.06 : e.d * 0.92;
            const fifth = e.loose ? 6 : 7;
            [[[0, -7], [fifth, 3]], [[0, 6], [fifth, -4], [12, 5]]].forEach((strings, side) => {
                const g = gainNode(rig.ctx, 0, p.gtr[side]);
                // The second take is a few milliseconds late, like a second guitarist.
                const at = t + side * 0.008;
                envelope(g, at, dur, LEVEL.gtr * (e.mute ? 0.7 : 1), 0.003, 0.3, 0.75, 0.04);
                const f = lowpass(e.mute ? 800 : 4000, 0.7, g);
                const list = strings.map(([semi, cents]) => {
                    const o = oscillator(side ? 'sawtooth' : 'p50', NOTE(e.midi + semi), cents, at, at + dur + 0.07);
                    o.connect(f);
                    return o;
                });
                track(p, list, g);
            });
        },
        // Section start: filter wide open, or closed and opening over the whole section.
        tone(p, e, t) {
            const f = p.tone.frequency;
            f.cancelScheduledValues(t);
            if (e.open) {
                f.setTargetAtTime(350, t, 0.012);
                f.setValueAtTime(350, t + 0.1);
                f.exponentialRampToValueAtTime(15000, t + e.d);
            } else {
                f.setTargetAtTime(20000, t, 0.01);
            }
        },
        drum(p, e, t) {
            const src = rig.ctx.createBufferSource();
            src.buffer = rig.drums[e.drum];
            const g = gainNode(rig.ctx, LEVEL.drums * e.vol * e.vol, p.bus.drums);
            src.connect(g);
            src.start(t);
            track(p, [src], g);
        },
        rise(p, e, t) {
            const src = rig.ctx.createBufferSource();
            src.buffer = rig.noise;
            src.loop = true;
            const g = gainNode(rig.ctx, 0, p.bus.drums);
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(0.09, t + e.d * 0.98);
            g.gain.linearRampToValueAtTime(0, t + e.d);
            const f = rig.ctx.createBiquadFilter();
            f.type = 'bandpass';
            f.Q.value = 1.6;
            f.frequency.setValueAtTime(400, t);
            f.frequency.exponentialRampToValueAtTime(6000, t + e.d);
            src.connect(f);
            f.connect(g);
            src.start(t);
            src.stop(t + e.d + 0.02);
            track(p, [src], g);
        }
    };

    function playEvent(p, e, t) {
        // The kick ducks bass and chords even when only those are being soloed in tests.
        if (e.drum === 'k') {
            const depth = 1 - p.data.song.pump * e.vol;
            p.duck.gain.setTargetAtTime(depth, t, 0.004);
            p.duck.gain.setTargetAtTime(1, t + 0.035, 0.06);
        }
        if (e.group === 'hot' && !p.hot) return;
        if (!p.solo || e.group === 'fx' || p.solo.includes(e.group)) PLAY[e.kind](p, e, t);
    }

    // Changes to or from the big finish, exactly on a bar line at time t.
    function switchHeat(p, t) {
        const { events, hotStep, hotIndex } = p.data;
        p.hot = p.wantHot;
        if (p.hot && events[p.index].step < hotStep) p.index = hotIndex;
        p.rate = p.hot ? HOT_TEMPO : 1;
        p.base = t - events[p.index].t / p.rate;
    }

    function advance(p, now) {
        const { events, loopIndex, loopAt, hotIndex, hotAt, length, song } = p.data;
        const at = () => p.base + events[p.index].t / p.rate;
        if (p.done) return;
        // After a stall, move the whole song instead of machine-gunning the missed notes.
        const late = now - at();
        if (late > 0.03) p.base += late + 0.02;
        while (at() < now + LOOKAHEAD) {
            if (p.hot !== p.wantHot && events[p.index].step % 16 === 0) switchHeat(p, at());
            playEvent(p, events[p.index], at());
            if (++p.index >= events.length) {
                if (song.once) {
                    p.done = true;
                    p.deadAt = p.base + length + 1.5;
                    return;
                }
                p.index = p.hot ? hotIndex : loopIndex;
                p.base += (length - (p.hot ? hotAt : loopAt)) / p.rate;
            }
        }
    }

    function stopPlayer(p, fade) {
        if (p.stopping) return;
        const now = rig.ctx.currentTime;
        p.stopping = true;
        p.out.gain.setTargetAtTime(0, now, fade / 5);
        p.deadAt = now + fade * 1.6;
        for (const src of p.live) src.stop(p.deadAt);
    }

    function disposePlayer(p) {
        // A finished sting still has its vibrato oscillator running.
        for (const src of p.live) src.stop();
        p.feedback.disconnect();
        p.send.disconnect();
        p.out.disconnect();
    }

    function tick() {
        if (!rig) return;
        const now = rig.ctx.currentTime;
        tickFiles();
        tickRoom(now);
        for (const p of rig.players) {
            if (p.stopping) continue;
            // One bad note must never silence the rest of the evening: the song starts again instead.
            try { advance(p, now); } catch (err) {
                stopPlayer(p, 0.1);
                if (!p.data.song.once && state.wanted) { startMusic(state.wanted); break; }
            }
        }
        if (rig.players.some((p) => p.deadAt < now)) {
            rig.players = rig.players.filter((p) => {
                if (p.deadAt >= now) return true;
                disposePlayer(p);
                return false;
            });
        }
        // Safety net: an engine nobody updates any more fades out by itself.
        for (const v of [...rig.engines, ...rig.rivals]) {
            if (v && v.on && now - v.touched > 0.5) hushEngine(v);
        }
        // Idle voices are released completely.
        for (const list of [rig.engines, rig.rivals]) list.forEach((v, i) => { list[i] = releaseIdle(v, now); });
    }

    // ------------------------------------------------------------------ 6b recorded songs
    // Real recordings that replace a generated tune, by music name ('title', 'garage', 'race0'..'race9', 'win', ...):
    //     race8: { src: 'music/night-drive.mp3', title: 'Night Drive', artist: 'Somebody', gain: 0.6, start: 0 }
    // src may be a list of formats, best first. start = seconds to begin and to come back to after the end.
    // Only the song that is needed gets loaded. If it is missing or broken, the generated tune plays instead.
    // They play through a plain audio element, not through Web Audio, because browsers silence the latter on file:// pages.
    const TRACKS = {
    };
    const FILE_GAIN = 0.6;
    const FILE_PATIENCE = 6;
    const badFiles = {};
    const seconds = () => Date.now() / 1000;

    function startFile(name) {
        const info = TRACKS[name];
        const el = new root.Audio();
        const sources = [].concat(info.src);
        const f = { name, info, el, level: 0, fade: 0.25, stopping: false, playing: false, blocked: false, born: seconds() };
        const fail = () => {
            if (f.stopping) return;
            if (sources.length) {
                el.src = sources.shift();
                playFile(f);
                return;
            }
            badFiles[name] = true;
            giveUpFile(f);
        };
        el.preload = 'auto';
        el.loop = !info.start;
        el.volume = 0;
        el.muted = state.muted;
        el.addEventListener('error', fail);
        el.addEventListener('playing', () => { f.playing = true; });
        el.addEventListener('ended', () => {
            if (f.stopping) return;
            el.currentTime = info.start || 0;
            playFile(f);
        });
        if (info.start) el.addEventListener('loadedmetadata', () => { el.currentTime = info.start; }, { once: true });
        rig.files.push(f);
        el.src = sources.shift();
        playFile(f);
    }

    function playFile(f) {
        const p = f.el.play();
        // Load errors arrive through the 'error' event; here only a missing user gesture matters.
        if (p && p.catch) p.catch((err) => { if (err && err.name === 'NotAllowedError') f.blocked = true; });
    }

    // The generated tune takes over from a file that failed or takes too long.
    function giveUpFile(f) {
        const wanted = !f.stopping && state.wanted === f.name;
        dropFile(f);
        if (wanted) startMusic(f.name);
    }

    function dropFile(f) {
        f.stopping = true;
        rig.files = rig.files.filter((x) => x !== f);
        f.el.pause();
        // Letting go of the source stops the download and frees the memory.
        f.el.removeAttribute('src');
        f.el.load();
    }

    function stopFiles(fade) {
        for (const f of rig.files) {
            f.stopping = true;
            f.fade = fade;
        }
    }

    function tickFiles() {
        if (!rig.files.length) return;
        const now = seconds();
        const dt = Math.min(0.1, now - (rig.fileTick || now));
        rig.fileTick = now;
        const back = now < rig.stingUntil ? 0.25 : now < rig.bangUntil ? 0.6 : 1;
        rig.fileDuck += (back - rig.fileDuck) * Math.min(1, dt / (back < rig.fileDuck ? 0.03 : 0.25));
        rig.filePause += ((state.paused ? 0.35 : 1) - rig.filePause) * Math.min(1, dt / 0.08);
        for (const f of rig.files.slice()) {
            if (!f.stopping && !f.playing && !f.blocked && now - f.born > FILE_PATIENCE) {
                giveUpFile(f);
                continue;
            }
            if (f.stopping) f.level -= dt / f.fade;
            else if (f.playing) f.level += dt / f.fade;
            f.level = Math.min(1, Math.max(0, f.level));
            if (f.stopping && f.level === 0) {
                dropFile(f);
                continue;
            }
            f.el.muted = state.muted;
            f.el.volume = Math.min(1, f.level * loudness(state.musicVol) * (f.info.gain || FILE_GAIN) * rig.fileDuck * rig.filePause);
        }
    }

    // ------------------------------------------------------------------ 6c rooms
    // A room is one or two endless beds plus small things that happen now and then: [effect, average seconds between, volume, rate].
    const BEDS = {
        neon: [2, (t, k) => (0.6 * k.osc('a', 100, 'saw') + 0.4 * k.osc('b', 200, 'sq', 0.2) + 0.25 * k.bp('n', k.noise(), 2500, 6000)) * (k.lp('f', k.noise(), 7) > -0.045 ? 1 : 0.25)],
        fire: [4, (t, k) => {
            // Low breath of the flames plus sharp random cracks.
            if (k.noise() > 0.9994) k.crack = 1;
            k.crack = (k.crack || 0) * 0.994;
            return 1.4 * k.lp('r', k.noise(), 260) * (1 + 2 * k.lp('m', k.noise(), 5)) + 0.9 * k.crack * k.bp('c', k.noise(), 900, 5000);
        }],
        rain: [3, (t, k) => {
            if (k.noise() > 0.996) k.drop = 1;
            k.drop = (k.drop || 0) * 0.985;
            return 0.5 * k.bp('n', k.noise(), 900, 6500) + 0.8 * k.drop * k.bp('d', k.noise(), 1500, 5000);
        }],
        wind: [6, (t, k) => k.bp('n', k.noise(), 200 + 120 * Math.sin(TAU * t / 3), 520 + 300 * Math.sin(TAU * t / 6)) * (0.6 + 0.4 * Math.sin(TAU * t / 6 + 1))],
        engineRoom: [4, (t, k) => (0.5 * k.osc('a', 55, 'tri') + 0.3 * k.osc('b', 110.25) + 0.5 * k.lp('n', k.noise(), 300)) * (0.75 + 0.25 * Math.sin(TAU * t * 1.5)) + 0.12 * k.bp('s', k.noise(), 2000, 5000) * Math.max(0, Math.sin(TAU * t * 1.5)) ** 6],
        people: [5, (t, k) => k.bp('n', k.noise(), 280, 1100) * (1 + 5 * k.lp('m', k.noise(), 5)) + 0.35 * k.bp('h', k.noise(), 1200, 2400) * (0.5 + 0.5 * Math.sin(TAU * t / 2.5))]
    };
    const ROOMS = {
        garage0: { beds: { fire: 0.8 }, now: [['drip', 4, 0.5], ['clang', 11, 0.3, 0.7], ['spark', 13, 0.3]] },
        garage1: { beds: { neon: 0.3, fire: 0.4 }, now: [['clang', 6, 0.4], ['cough', 17, 0.3]] },
        garage2: { beds: { rain: 0.55, neon: 0.5 }, now: [['drip', 3, 0.5], ['spark', 9, 0.4]] },
        garage3: { beds: { neon: 0.5, engineRoom: 0.4 }, now: [['clang', 8, 0.3, 1.2], ['hiss', 12, 0.25]] },
        garage4: { beds: { wind: 0.6 }, now: [['clang', 5, 0.4, 0.6], ['spark', 7, 0.4]] },
        garage5: { beds: { people: 0.7, neon: 0.2 }, now: [['whoosh', 7, 0.7], ['hiss', 11, 0.3]] },
        garage6: { beds: { engineRoom: 0.9 }, now: [['hiss', 5, 0.45], ['clang', 7, 0.35, 0.8]] },
        garage7: { beds: { wind: 0.7, fire: 0.5 }, now: [['drip', 6, 0.35, 1.3], ['clang', 13, 0.25]] },
        garage8: { beds: { neon: 0.45, wind: 0.5 }, now: [['spark', 10, 0.3], ['hiss', 9, 0.3]] },
        garage9: { beds: { fire: 0.6, wind: 0.6 }, now: [['clang', 6, 0.4, 0.5], ['whoosh', 10, 0.5, 0.8]] },
        kartbay: { beds: { people: 0.45 }, now: [['clang', 12, 0.2, 1.3]] },
        title: { beds: { neon: 0.35, rain: 0.35 }, now: [['spark', 8, 0.35], ['whoosh', 12, 0.4]] },
        lobby: { beds: { people: 0.6, neon: 0.35 }, now: [['clang', 12, 0.2], ['hiss', 14, 0.25]] },
        podium: { beds: { people: 0.9 }, now: [['whoosh', 6, 0.6]] },
        rain: { beds: { rain: 0.8 }, now: [] },
        wind: { beds: { wind: 0.8 }, now: [] },
        stadium: { beds: { people: 0.8 }, now: [['whoosh', 9, 0.4]] }
    };
    const ROOM_LEVEL = 0.26;

    // A bed is baked a little too long; folding the end over the beginning leaves a loop without a seam.
    const bedBake = (name) => [BEDS[name][0] + 0.4, 0.8, BEDS[name][1]];
    function foldBed(raw, name) {
        const n = BEDS[name][0] * SFX_RATE;
        const skip = Math.floor(0.05 * SFX_RATE);
        const fold = Math.floor(0.3 * SFX_RATE);
        const out = raw.slice(skip, skip + n);
        for (let i = 0; i < fold; i++) out[i] = out[i] * Math.sqrt(i / fold) + raw[skip + n + i] * Math.sqrt(1 - i / fold);
        return out;
    }

    function bedBuffer(name) {
        if (!rig.beds[name]) rig.beds[name] = setBuffer(rig.ctx, foldBed(bake(SFX_RATE, ...bedBake(name)), name), SFX_RATE);
        return rig.beds[name];
    }

    function leaveRoom() {
        const room = rig.room;
        if (!room) return;
        const now = rig.ctx.currentTime;
        room.gain.gain.setTargetAtTime(0, now, 0.12);
        room.sources.forEach((src) => src.stop(now + 0.9));
        rig.room = null;
    }

    function enterRoom(name) {
        const spec = ROOMS[name];
        const now = rig.ctx.currentTime;
        const gain = gainNode(rig.ctx, 0, rig.sfxBus);
        gain.gain.setTargetAtTime(ROOM_LEVEL, now + 0.1, 0.4);
        const sources = Object.keys(spec.beds).map((bed, i) => {
            const src = rig.ctx.createBufferSource();
            src.buffer = bedBuffer(bed);
            src.loop = true;
            src.connect(gainNode(rig.ctx, spec.beds[bed], panner(rig.ctx, i ? 0.4 : -0.2, gain)));
            src.start(now);
            return src;
        });
        track(null, sources, gain);
        rig.room = { name, gain, sources, now: spec.now.map((n) => ({ n, at: now + 1 + Math.random() * n[1] })) };
    }

    function tickRoom(now) {
        if (state.room !== (rig.room ? rig.room.name : null) && rig.ready) {
            leaveRoom();
            // Right after the start the beds may still be in the oven; the room opens when they are done.
            if (state.room && (!rig.booting || Object.keys(ROOMS[state.room].beds).every((bed) => rig.beds[bed]))) enterRoom(state.room);
        }
        if (!rig.room || state.paused) return;
        for (const thing of rig.room.now) {
            if (now < thing.at) continue;
            const [effect, every, vol, rate] = thing.n;
            thing.at = now + every * (0.5 + Math.random());
            RTG.audio.sfx(effect, { vol: vol * 0.45, rate: (rate || 1) * (0.9 + 0.2 * Math.random()), pan: Math.random() * 1.4 - 0.7 });
        }
    }

    // ------------------------------------------------------------------ 7 engines
    // All of them are heavy diesels, told apart by pitch range, stack (resonance of the exhaust pipes in Hz), beat and clatter.
    // lo/hi: firing frequency at idle and at the limiter. beat: strength of each cylinder in turn; rough: how much of it is heard.
    // hunt: how far the idle wanders. ring: how boxy the resonance is. knock: diesel clatter. noise: breath of the exhaust.
    // whistle: turbo. wobble: fast shiver in cents. vol evens out how loud they feel (measured).
    const V8 = [1, 0.45, 0.85, 0.15, 0.95, 0.35, 0.2, 0.75];
    const ENGINES = [
        { lo: 28, hi: 98, rough: 1, beat: [1, 0.3, 0.8, 0], hunt: 0.13, stack: 350, ring: 3.2, cut: 560, noise: 0.5, knock: 0.75, wobble: 30, whistle: 0, vol: 1.1 },           // folkrace: a tin box with three dead cars in it
        { lo: 26, hi: 86, rough: 0.95, beat: V8, hunt: 0.05, stack: 135, ring: 1.4, cut: 850, noise: 0.35, knock: 0.3, wobble: 8, whistle: 0, vol: 1.15 },                       // rokkiralli: lazy V8
        { lo: 36, hi: 128, rough: 0.55, beat: [1, 0.6, 0.9, 0.4], hunt: 0.08, stack: 300, ring: 1.8, cut: 1150, noise: 0.25, knock: 0.5, wobble: 7, whistle: 0.014, vol: 0.8 }, // autocross: nervous four
        { lo: 38, hi: 142, rough: 0.6, beat: [1, 0.5, 0.75, 0.3], hunt: 0.05, stack: 255, ring: 1.6, cut: 1300, noise: 0.35, knock: 0.4, wobble: 5, whistle: 0.028, vol: 0.9 }, // club rallycross
        { lo: 44, hi: 196, rough: 0.7, beat: [1, 0.55, 0.85, 0.4], hunt: 0.05, stack: 480, ring: 1.7, cut: 2100, noise: 0.3, knock: 0.2, wobble: 4, whistle: 0, vol: 0.68 },               // touring car: a raw four that lives near the limiter
        { lo: 32, hi: 134, rough: 0.7, beat: [1, 0.55, 0.9, 0.2], hunt: 0.04, stack: 225, ring: 1.5, cut: 1500, noise: 0.55, knock: 0.35, wobble: 5, whistle: 0.06, vol: 0.95 }, // mega rallycross: big turbo
        { lo: 46, hi: 186, rough: 0.35, beat: V8, hunt: 0.03, stack: 430, ring: 1.4, cut: 1900, noise: 0.25, knock: 0.2, wobble: 3, whistle: 0.035, vol: 0.66 },                // hillclimb: high-strung V8 with a blower
        { lo: 29, hi: 118, rough: 1, beat: [1, 0.95, 0.15, 0.3], hunt: 0.04, stack: 180, ring: 1.8, cut: 1050, noise: 0.35, knock: 0.35, wobble: 5, whistle: 0.034, vol: 1.1 },  // national rally: galloping burble
        { lo: 36, hi: 156, rough: 0.55, beat: [1, 0.7, 0.85, 0.35], hunt: 0.03, stack: 370, ring: 1.6, cut: 1700, noise: 0.5, knock: 0.25, wobble: 4, whistle: 0.065, vol: 0.74 }, // alpine tour: twin turbo, more air than iron
        { lo: 18, hi: 68, rough: 0.9, beat: V8, hunt: 0.05, stack: 108, ring: 1.6, cut: 700, noise: 0.6, knock: 0.8, wobble: 4, whistle: 0.03, vol: 1.35 },                     // desert truck: a ship on wheels
        { lo: 62, hi: 262, rough: 0.5, beat: [1, 0.82], hunt: 0.045, stack: 640, ring: 2.3, cut: 2900, noise: 0.26, knock: 0.12, wobble: 5, whistle: 0, vol: 0.5 },                 // junior kart: a small two-stroke that buzzes like an angry wasp
        { lo: 48, hi: 214, rough: 0.68, beat: [1, 0.78], hunt: 0.035, stack: 470, ring: 2.2, cut: 2500, noise: 0.32, knock: 0.18, wobble: 4, whistle: 0, vol: 0.68 }                 // senior kart: the same, deeper and with more bite
    ];
    const ENGINE_LEVEL = 0.27;
    const PACK_LEVEL = 0.13;
    // Rivals leave the bass to the player's own car and each gets a pitch of its own; that keeps eight cars from turning into mush.
    const RIVAL_VOICES = 3;
    const RIVAL_FLOOR = 170;
    const RIVAL_TUNE = [0.89, 1.13, 0.8, 1.24, 0.95, 1.06, 0.84, 1.18];

    // One turn of the crankshaft as a control wave: a step per cylinder with rounded corners.
    function beatWave(ctx, hits) {
        const count = hits.length * 3;
        const real = new Float32Array(count + 1);
        const imag = new Float32Array(count + 1);
        for (let n = 1; n <= count; n++) {
            hits.forEach((hit, i) => {
                const at = TAU * n * (i + 0.5) / hits.length;
                const soften = Math.sin(Math.PI * n / hits.length) / n / (1 + (n / count) ** 2);
                real[n] += hit * Math.cos(at) * soften;
                imag[n] += hit * Math.sin(at) * soften;
            });
        }
        return ctx.createPeriodicWave(real, imag);
    }

    function createEngine(type, detune, rival) {
        const ctx = rig.ctx;
        const v = { type, on: false, touched: ctx.currentTime, quietAt: Infinity, detune, rival, talks: !rival, pulled: -9, spoke: -9 };
        const spec = v.spec = ENGINES[type] || ENGINES[0];
        v.pan = panner(ctx, 0, rig.engineBus);
        let exit = v.pan;
        if (rival) {
            exit = ctx.createBiquadFilter();
            exit.type = 'highpass';
            exit.frequency.value = RIVAL_FLOOR;
            exit.connect(v.pan);
        }
        v.out = gainNode(ctx, 0, exit);
        v.filter = lowpass(400, 0.9, v.out);
        // The stack: a pipe that barks at its own pitch, whatever the engine is doing.
        const stack = ctx.createBiquadFilter();
        stack.type = 'peaking';
        stack.frequency.value = spec.stack;
        stack.Q.value = spec.ring;
        stack.gain.value = 7 + 1.6 * spec.ring;
        stack.connect(v.filter);
        // Overdrive adds the harmonics that let small speakers carry a 30 Hz engine.
        const iron = ctx.createWaveShaper();
        iron.curve = curve((x) => Math.tanh(x * 2.2 + 0.25) * 0.6 - 0.147);
        iron.connect(stack);
        v.push = gainNode(ctx, 0.8, iron);
        v.beat = gainNode(ctx, 1 - spec.rough * 0.4, v.push);
        const now = ctx.currentTime;
        const source = (wave, f) => {
            const o = ctx.createOscillator();
            if (rig.waves[wave]) o.setPeriodicWave(rig.waves[wave]);
            else o.type = wave;
            o.frequency.value = f;
            o.start(now);
            return o;
        };
        v.main = source('eng', spec.lo);
        v.main.connect(gainNode(ctx, 0.6, v.beat));
        v.sub = source('triangle', spec.lo * 1.5);
        v.sub.connect(gainNode(ctx, 0.3, v.beat));
        // Slow amplitude beat = cylinders that are not equal.
        v.lump = source('sine', spec.lo / spec.beat.length);
        v.lump.setPeriodicWave(beatWave(ctx, spec.beat));
        v.lumpDepth = gainNode(ctx, spec.rough * 0.4, v.beat.gain);
        v.lump.connect(v.lumpDepth);
        v.wobble = source('sine', 6.3);
        v.wobble.connect(gainNode(ctx, spec.wobble, v.main.detune));
        v.noise = ctx.createBufferSource();
        v.noise.buffer = rig.noise;
        v.noise.loop = true;
        v.noise.start(now);
        v.band = ctx.createBiquadFilter();
        v.band.type = 'bandpass';
        v.band.Q.value = 0.8;
        v.band.frequency.value = 300;
        v.breath = gainNode(ctx, 0, v.beat);
        v.noise.connect(v.band);
        v.band.connect(v.breath);
        // Diesel knock: metallic noise opened by a narrow pulse on every second firing.
        v.tick = source('tick', spec.lo / 2);
        v.knock = gainNode(ctx, 0, v.out);
        const gateKnock = gainNode(ctx, 0, v.knock);
        v.tick.connect(gateKnock.gain);
        const metal = ctx.createBiquadFilter();
        metal.type = 'bandpass';
        metal.frequency.value = 900 + spec.stack * 2.2;
        metal.Q.value = 1.4;
        v.noise.connect(metal);
        metal.connect(gateKnock);
        v.sources = [v.main, v.sub, v.lump, v.wobble, v.noise, v.tick];
        if (spec.whistle) {
            v.turbo = source('sine', 1500);
            v.turboGain = gainNode(ctx, 0, v.out);
            v.turbo.connect(v.turboGain);
            v.sources.push(v.turbo);
        }
        track(null, v.sources, v.pan);
        return v;
    }

    function hushEngine(v) {
        const now = rig.ctx.currentTime;
        v.on = false;
        v.quietAt = now + 1.5;
        v.out.gain.setTargetAtTime(0, now, 0.05);
    }

    function killEngine(v) {
        const now = rig.ctx.currentTime;
        v.out.gain.setTargetAtTime(0, now, 0.02);
        v.sources.forEach((s) => s.stop(now + 0.16));
    }

    function releaseIdle(v, now) {
        if (!v || v.on || now < v.quietAt) return v;
        killEngine(v);
        return null;
    }

    // What each class says when the driver lifts off at high revs: [effect, rate, volume, delay].
    const LIFT_OFF = [
        [['cough', 1, 1, 0], ['crackle', 0.7, 0.6, 0.28]], [['crackle', 0.72, 1.1, 0]], [['crackle', 1.1, 0.9, 0.05], ['wastegate', 1.35, 0.4, 0]], [['wastegate', 1.15, 0.7, 0], ['crackle', 1, 0.9, 0.12]],
        [['crackle', 1.6, 0.9, 0]], [['wastegate', 0.88, 1.1, 0], ['crackle', 0.88, 1.1, 0.16]], [['crackle', 1.25, 0.9, 0], ['wastegate', 1.4, 0.4, 0.05]], [['crackle', 0.85, 1, 0.08], ['wastegate', 1.05, 0.7, 0]],
        [['flutter', 1.1, 1.1, 0], ['crackle', 1.15, 0.8, 0.2]], [['wastegate', 0.6, 1.1, 0], ['crackle', 0.58, 1, 0.3]],
        [['crackle', 1.7, 0.4, 0]], [['crackle', 1.4, 0.5, 0]]
    ];

    // power 0..3 is the engine upgrade: a bigger lump of iron, so deeper, rougher and with more turbo.
    function driveEngine(v, rpm, load, vol, pan, level, power) {
        const now = rig.ctx.currentTime;
        if (v.on && v.talks) {
            if (load > 0.6 && rpm > 0.55) v.pulled = now;
            else if (load < 0.15 && now - v.pulled < 0.12 && now - v.spoke > 1.6) {
                v.spoke = now;
const mood = 0.95 + 0.1 * Math.random();
                for (const [say, rate, loud, delay] of LIFT_OFF[v.type]) RTG.audio.sfx(say, { vol: 0.42 * vol * loud, pan, rate: rate * mood, delay });
            }
        }
        // About 40 parameter updates a second are plenty and keep the automation lists short.
        if (v.on && now - v.touched < 0.024) return;
        v.touched = now;
        v.on = true;
        v.quietAt = Infinity;
        const s = v.spec;
        // At idle the engine hunts: it sags, catches itself and sags again.
        const hunt = 1 + s.hunt * Math.pow(Math.max(0, 1 - rpm), 3) * (0.6 * Math.sin(now * 5.3 + v.detune * 9) + 0.4 * Math.sin(now * 8.9));
        const f = (s.lo + (s.hi - s.lo) * rpm) * v.detune * (1 - 0.055 * power) * hunt;
        const set = (param, value, tau) => param.setTargetAtTime(value, now, tau);
        set(v.main.frequency, f, 0.035);
        set(v.sub.frequency, f * 1.5, 0.035);
        set(v.tick.frequency, f / 2, 0.035);
        set(v.lump.frequency, f / s.beat.length, 0.035);
        set(v.filter.frequency, 260 + s.cut * (0.25 + 0.5 * rpm + 0.55 * load), 0.05);
        set(v.band.frequency, 250 + 900 * rpm, 0.05);
        set(v.breath.gain, s.noise * (0.15 + 0.5 * load) * (1 + 0.12 * power), 0.05);
        // The wreck simply misses a beat now and then.
        const miss = v.type === 0 && Math.random() < 0.025 ? 0.2 : 1;
        set(v.push.gain, (0.8 + 0.35 * load) * (1 + 0.22 * power) * miss, miss < 1 ? 0.008 : 0.03);
        set(v.lumpDepth.gain, Math.min(0.48, s.rough * 0.4 * (1 + 0.15 * power)), 0.1);
        // The clatter is loudest at idle and drowns in the roar further up.
        set(v.knock.gain, s.knock * (1.7 - 1.1 * rpm) * (0.7 + 0.3 * load) * (1 + 0.1 * power), 0.05);
        // High revs carry further, so they are turned down a little; coasting is quieter than pulling. Idle gets a push, it should shake the floor.
        set(v.out.gain, level * s.vol * vol * (0.62 + 0.38 * load) * (1.05 - 0.15 * rpm + 0.5 * Math.pow(Math.max(0, 1 - rpm), 4)) * (1 - 0.06 * power), 0.05);
        set(v.pan.pan, pan, 0.05);
        if (v.turbo) {
            // The turbo needs a moment to spool up, and a moment to forget.
            set(v.turbo.frequency, 900 + 1300 * rpm * (0.6 + 0.4 * load), 0.3);
            set(v.turboGain.gain, s.whistle * rpm * load * (1 + 0.3 * power), load > 0.5 ? 0.35 : 0.12);
        }
    }

    // ------------------------------------------------------------------ 8 public API
    const state = { muted: false, musicVol: 1, sfxVol: 1, paused: false, room: null, space: ['open', 'open'], wanted: null, engineType: [0, 0], failed: false, timer: null };
    const clamp = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
    const glide = (param, value, tau) => param.setTargetAtTime(value, rig.ctx.currentTime, tau);

    // Splitting this from unlock() lets the tests run the complete rig on an OfflineAudioContext.
    function boot(ctx) {
        rig = createRig(ctx);
        for (const id in DRUM_BAKES) bakeDrum(id);
        rig.ready = true;
    }

    // In the game the samples are baked a few milliseconds at a time, so neither the first key press nor the first race stutters:
    // first the drums, then the music starts, then the menu sounds, then rooms and the rest.
    const MENU = ['move', 'select', 'back', 'denied', 'buy', 'steam', 'count', 'go'];
    function bootSlowly(ctx) {
        rig = createRig(ctx);
        rig.booting = true;
        const job = (store, bakes, rate, ms) => (id) => ({ store, id, rate, ms, work: () => baker(rate, ...bakes[id]) });
        const drums = Object.keys(DRUM_BAKES).map(job(rig.drums, DRUM_BAKES, DRUM_RATE, 12));
        const effects = [...new Set([...MENU, ...Object.keys(SFX_BAKES)])].map(job(rig.sfx, SFX_BAKES, SFX_RATE, 5));
        const beds = Object.keys(BEDS).map((id) => ({ store: rig.beds, id, rate: SFX_RATE, ms: 5, work: () => baker(SFX_RATE, ...bedBake(id)), finish: foldBed }));
        effects.splice(MENU.length, 0, ...beds);
        let run = null;
        const next = () => {
            const todo = drums.length ? drums : effects;
            if (!drums.length && !rig.ready) {
                rig.ready = true;
                if (state.wanted) beginMusic(state.wanted);
            }
            if (!todo.length) {
                rig.booting = false;
                return;
            }
            const { store, id, rate, ms, work, finish } = todo[0];
            // An effect that was needed early has been baked on the spot.
            const samples = store[id] ? null : (run = run || work())(ms);
            if (samples) store[id] = setBuffer(ctx, finish ? finish(samples, id) : samples, rate);
            if (store[id]) {
                todo.shift();
                run = null;
            }
            setTimeout(next, 0);
        };
        setTimeout(next, 0);
    }

    function beginMusic(name) {
        if (TRACKS[name] && !badFiles[name] && root.Audio) {
            stopTunes(0.25);
            stopFiles(0.4);
            startFile(name);
        } else {
            startMusic(name);
        }
    }

    function stopTunes(fade) {
        for (const p of rig.players) if (!p.data.song.once) stopPlayer(p, fade);
    }

    function startMusic(name, solo) {
        stopTunes(0.12);
        stopFiles(0.4);
        rig.players.push(createPlayer(name, rig.ctx.currentTime + 0.08, solo));
        tick();
    }

    // What is playing now: a generated tune or a file, but never a sting.
    function current() {
        return rig ? rig.players.find((p) => !p.stopping && !p.data.song.once) || rig.files.find((f) => !f.stopping) : null;
    }

    function onVisibility() {
        const hidden = document.hidden;
        glide(rig.gate.gain, hidden ? 0 : 1, 0.02);
        for (const f of rig.files) {
            if (hidden) f.el.pause();
            else playFile(f);
        }
        if (hidden) {
            setTimeout(() => { if (document.hidden) rig.ctx.suspend().catch(() => {}); }, 150);
        } else {
            rig.ctx.resume().catch(() => {});
        }
    }

    // Phones and browsers may take the sound away at any time: a call, a notification, the lock screen, other headphones.
    // Looks after it once a second and brings it back. A new start is only the last way out.
    const watch = { next: 0, time: -1, still: 0, tries: 0 };
    function guard() {
        const now = seconds();
        if (now < watch.next || rig.offline) return;
        watch.next = now + 1;
        if (root.document && document.hidden) { watch.still = 0; watch.time = -1; return; }
        const ctx = rig.ctx;
        if (ctx.state === 'closed') { rebuild(); return; }
        if (ctx.state !== 'running') {
            watch.time = -1;
            const p = ctx.resume();
            if (p && p.catch) p.catch(() => {});
            return;
        }
        // Coming back can be missed, and then the gate would stay shut for good.
        glide(rig.gate.gain, 1, 0.02);
        // It says that it runs, but its clock stands still.
        watch.still = ctx.currentTime === watch.time ? watch.still + 1 : 0;
        watch.time = ctx.currentTime;
        if (watch.still === 2) ctx.suspend().then(() => ctx.resume()).catch(() => {});
        if (watch.still >= 5) { rebuild(); return; }
        // A broken number inside the echoes goes round for ever and makes everything silent.
        rig.ear.getFloatTimeDomainData(rig.heard);
        if (rig.heard[0] !== rig.heard[0]) rebuild();
    }

    function rebuild() {
        if (watch.tries >= 5) return;
        watch.tries++;
        watch.still = 0;
        watch.time = -1;
        const old = rig;
        for (const f of old.files.slice()) dropFile(f);
        try {
            bootSlowly(new (root.AudioContext || root.webkitAudioContext)({ latencyHint: 'interactive' }));
        } catch (err) { rig = old; return; }
        if (old.ctx.state !== 'closed') old.ctx.close().catch(() => {});
    }

    RTG.audio = {
        // May the page make sound already? Browsers keep it silent until the first key or click. Asked with a throwaway context.
        allowed() {
            const Ctx = root.AudioContext || root.webkitAudioContext;
            if (!Ctx || rig || state.muted) return Promise.resolve(true);
            try {
                const probe = new Ctx();
                return new Promise(done => setTimeout(() => {
                    done(probe.state === 'running');
                    probe.close().catch(() => {});
                }, 250));
            } catch (err) { return Promise.resolve(true); }
        },
        // Call from any key, click or touch handler, as often as you like.
        unlock() {
            if (state.failed) return;
            if (!rig) {
                const Ctx = root.AudioContext || root.webkitAudioContext;
                if (!Ctx) { state.failed = true; return; }
                try {
                    bootSlowly(new Ctx({ latencyHint: 'interactive' }));
                } catch (err) {
                    state.failed = true;
                    rig = null;
                    return;
                }
                state.timer = setInterval(() => { tick(); guard(); }, TICK_MS);
                if (root.document) document.addEventListener('visibilitychange', onVisibility);
            }
            for (const f of rig.files) {
                if (f.blocked) {
                    f.blocked = false;
                    f.born = seconds();
                    playFile(f);
                }
            }
            if (rig.ctx.state !== 'running' && !(root.document && document.hidden)) {
                const p = rig.ctx.resume();
                if (p && p.catch) p.catch(() => {});
            }
        },
        setMuted(b) {
            state.muted = !!b;
            if (!rig) return;
            glide(rig.master.gain, state.muted ? 0 : 1, 0.015);
            for (const f of rig.files) f.el.muted = state.muted;
        },
        setMusicVolume(v) {
            state.musicVol = clamp(v, 0, 1, state.musicVol);
            if (rig) glide(rig.musicVol.gain, loudness(state.musicVol), 0.03);
        },
        setSfxVolume(v) {
            state.sfxVol = clamp(v, 0, 1, state.sfxVol);
            if (rig) glide(rig.sfxBus.gain, loudness(state.sfxVol), 0.03);
        },
        // Asking for the song that is already playing changes nothing, so screens can call this freely.
        playMusic(name) {
            if (!Object.prototype.hasOwnProperty.call(SONGS, name)) return;
            const m = /^race(\d)$/.exec(name);
            if (m) state.engineType = [+m[1], +m[1]];
            this.setSpace(0, 'open');
            this.setSpace(1, 'open');
            if (m && state.wanted !== name) state.room = null;
            if (SONGS[name].once) { this.sting(name); return; }
            if (state.wanted === name && (!rig || !rig.ready || current())) return;
            state.wanted = name;
            if (rig && rig.ready) beginMusic(name);
        },
        // Race drama. 1 = last lap: at the next bar line the tune jumps to its lifted final chorus, 4 percent faster, with extra
        // percussion, and stays there. 0 = normal. Call with 0 at every race start, since the same tune may still be playing.
        setIntensity(level) {
            const p = current();
            if (p && p.data) p.wantHot = level >= 1;
        },
        // 'promoted', 'demoted', 'fanlevel', 'signed', and at the finish line 'win1', 'win2', 'win3' or 'badday': once, while the music steps back. sfx() accepts these names too.
        sting(name) {
            if (!rig || !rig.ready || state.muted || !Object.prototype.hasOwnProperty.call(SONGS, name) || !SONGS[name].once) return;
            if (rig.ctx.state === 'suspended' && !rig.offline) return;
            for (const p of rig.players) if (p.data.song.once) stopPlayer(p, 0.06);
            const now = rig.ctx.currentTime;
            for (const [effect, delay, vol, rate] of SONGS[name].with || []) this.sfx(effect, { delay: delay + 0.06, vol, rate });
            const p = createPlayer(name, now + 0.06);
            rig.players.push(p);
            const g = rig.songBus.gain;
            g.cancelScheduledValues(now);
            g.setTargetAtTime(0.22, now, 0.03);
            g.setTargetAtTime(1, now + p.data.length, 0.3);
            rig.stingUntil = seconds() + p.data.length;
            tick();
        },
        // { title, artist, file } of the current music, for credits; null in silence.
        nowPlaying() {
            const p = current();
            if (!p) return null;
            return p.data ? { title: p.data.song.title, artist: '', file: false } : { title: p.info.title || '', artist: p.info.artist || '', file: true };
        },
        tracks: TRACKS,
        stopMusic(fade) {
            state.wanted = null;
            if (!rig) return;
            const time = clamp(fade, 0.05, 8, 0.4);
            stopTunes(time);
            stopFiles(time);
        },
        // Extra options: weapon for 'drop' and 'fire', classId for 'horn', 'start', 'pass' and 'roar', delay in seconds. 'skid' and 'homing' may be called every frame.
        sfx(name, opts) {
            if (Object.prototype.hasOwnProperty.call(SONGS, name)) { this.sting(name); return; }
            const o = opts || {};
            const sample = sampleFor(name, o);
            if (!rig || state.muted || !Object.prototype.hasOwnProperty.call(SFX_BAKES, sample)) return;
            if (rig.ctx.state === 'suspended' && !rig.offline) return;
            const vol = clamp(o.vol, 0, 1.5, 1);
            if (vol < 0.01) return;
            const now = rig.ctx.currentTime;
            const heavy = HEAVY.includes(name);
            const limit = SFX_LIMIT[name] || [0.03, 4];
            const last = rig.sfxLast[name] || { t: -9, vol: 0 };
            // A distant bang must not swallow a much closer one in the same moment.
            if (now - last.t < limit[0] && !(heavy && vol > last.vol * 1.5)) return;
            let level = vol * 0.75;
            if (heavy) {
                if (vol > 0.4) rig.bangUntil = seconds() + 0.25;
                if (rig.heavy.length >= HEAVY_MAX) {
                    const weakest = rig.heavy.reduce((a, b) => (b.vol < a.vol ? b : a));
                    if (weakest.vol >= vol) return;
                    weakest.gain.gain.setTargetAtTime(0, now, 0.012);
                    weakest.src.stop(now + 0.09);
                    rig.heavy.splice(rig.heavy.indexOf(weakest), 1);
                }
                // Each extra bang is a little softer, so a pile-up stays clear of the limiter.
                level /= Math.sqrt(1 + 0.6 * rig.heavy.length);
            } else if ((rig.sfxLive[name] || 0) >= limit[1]) {
                return;
            }
            rig.sfxLast[name] = { t: now, vol };
            rig.sfxLive[name] = (rig.sfxLive[name] || 0) + 1;
            const src = rig.ctx.createBufferSource();
            src.buffer = sfxBuffer(sample);
            // The guided missile leaves with a lighter, higher whoosh than the plain rocket.
            src.playbackRate.value = clamp(o.rate, 0.25, 4, 1) * (name === 'fire' && o.weapon === 'homing' ? 1.2 : name === 'start' ? 1 - 0.055 * clamp(o.power, 0, 3, 0) : name === 'pass' || name === 'roar' ? sizeOf(o.classId) : name === 'crash' || name === 'bump' ? 0.92 + 0.16 * Math.random() : 1)
                // Nobody hits iron twice in exactly the same way, and it keeps menus from getting on your nerves.
                * (IRON.includes(name) ? 0.95 + 0.1 * Math.random() : 1);
            const pan = panner(rig.ctx, clamp(o.pan, -1, 1, 0), rig.sfxBus);
            const gain = gainNode(rig.ctx, level, pan);
            src.connect(gain);
            src.start(now + clamp(o.delay, 0, 4, 0));
            const voice = { src, gain, vol };
            if (heavy) rig.heavy.push(voice);
            if (name === 'crash' && vol > 0.45) this.sfx('parts', { vol: vol * 0.55, delay: 0.28, rate: 0.85 + 0.3 * Math.random(), pan: clamp(o.pan, -1, 1, 0) + 0.5 * Math.random() - 0.25 });
            track(null, [src], {
                disconnect: () => {
                    rig.sfxLive[name]--;
                    const at = rig.heavy.indexOf(voice);
                    if (at >= 0) rig.heavy.splice(at, 1);
                    pan.disconnect();
                }
            });
        },
        // Sound of a place: 'garage0'..'garage9', 'title', 'lobby', 'podium', 'rain', 'wind', 'stadium', or null for silence.
        // Race music ends the garage by itself; call this after playMusic if a race should have wind or rain.
        ambience(name) {
            state.room = Object.prototype.hasOwnProperty.call(ROOMS, String(name)) ? name : null;
        },
        // Where a player's car is: 'open', 'bridge' (under one) or 'tunnel'. Engines and effects echo accordingly.
        setSpace(slot, kind) {
            if ((slot !== 0 && slot !== 1) || state.space[slot] === kind) return;
            state.space[slot] = kind;
            const wet = state.space.includes('tunnel') ? 0.5 : state.space.includes('bridge') ? 0.24 : 0;
            if (rig) glide(rig.space.gain, wet, wet ? 0.05 : 0.12);
        },
        // Optional: engine character per slot. playMusic('race4') already selects class 4 for both slots.
        setEngineType(slot, classId) {
            if (slot === 0 || slot === 1) state.engineType[slot] = clamp(classId, 0, ENGINES.length - 1, 0) | 0;
        },
        // opts: rpm 0..1, load 0..1, vol, pan, and power 0..3 (level of the engine upgrade).
        engine(slot, opts) {
            if (!rig || state.paused || (slot !== 0 && slot !== 1)) return;
            const o = opts || {};
            let v = rig.engines[slot];
            if (v && v.type !== state.engineType[slot]) {
                killEngine(v);
                v = null;
            }
            // Player two runs slightly higher so two equal cars do not phase into one.
            if (!v) v = rig.engines[slot] = createEngine(state.engineType[slot], slot ? 1.07 : 1);
            driveEngine(v, clamp(o.rpm, 0, 1.15, 0), clamp(o.load, 0, 1, 0), clamp(o.vol, 0, 1.5, 1), clamp(o.pan, -1, 1, 0), ENGINE_LEVEL, clamp(o.power, 0, 3, 0));
        },
        // The rivals. Best: { cars: [{ id, rpm, load, vol, pan }] } with every rival in earshot; the three loudest are heard, each from its
        // own side. The older { vol, rpm } still works and gives one voice for all of them.
        pack(opts) {
            if (!rig || state.paused) return;
            const o = opts || {};
            const cars = (Array.isArray(o.cars) ? o.cars.map((c, i) => ({ ...c, id: Number.isInteger(c.id) ? c.id : i })) : [{ id: 0, rpm: o.rpm, vol: o.vol }])
                .filter((c) => c.vol > 0.01).sort((a, b) => b.vol - a.vol).slice(0, RIVAL_VOICES);
            const voices = rig.rivals;
            voices.forEach((v, i) => {
                if (v && v.type !== state.engineType[0]) {
                    killEngine(v);
                    voices[i] = null;
                }
            });
            // A car keeps its voice for as long as it is heard.
            voices.forEach((v) => { if (v && v.on && !cars.some((c) => c.id === v.car)) hushEngine(v); });
            for (const c of cars) {
                let at = voices.findIndex((v) => v && v.car === c.id);
                if (at < 0) at = voices.findIndex((v) => !v || !v.on);
                const tune = RIVAL_TUNE[Math.abs(c.id) % RIVAL_TUNE.length];
                const v = voices[at] = voices[at] || createEngine(state.engineType[0], tune, true);
                v.car = c.id;
                v.detune = tune;
                driveEngine(v, clamp(c.rpm, 0, 1.15, 0.5), clamp(c.load, 0, 1, 0.4), clamp(c.vol, 0, 1.5, 0), clamp(c.pan, -1, 1, 0), PACK_LEVEL, 1);
            }
        },
        silenceEngines() {
            if (rig) [...rig.engines, ...rig.rivals].forEach((v) => { if (v && v.on) hushEngine(v); });
        },
        // Paused: engines stop and the music sinks behind a wall, while menu sounds stay crisp.
        setPaused(b) {
            state.paused = !!b;
            if (!rig) return;
            if (state.paused) this.silenceEngines();
            glide(rig.pauseFilter.frequency, state.paused ? 700 : 20000, 0.05);
            glide(rig.pauseGain.gain, state.paused ? 0.45 : 1, 0.05);
        },
        // For tests and a possible sound-test screen.
        debug: {
            SONGS, SFX: Object.keys(SFX_BAKES), compile, tick, bake: (name) => bake(SFX_RATE, ...SFX_BAKES[name]),
            boot(ctx, name, solo) { state.wanted = null; boot(ctx); rig.offline = true; if (solo) rig.comp.ratio.value = 1; if (name) startMusic(name, solo); },
            stats: () => (rig ? { live: rig.live, made: rig.made, players: rig.players.length, files: rig.files.length, song: (current() || {}).name, hot: !!(current() || {}).hot, ctx: rig.ctx.state, time: rig.ctx.currentTime } : null)
        }
    };
})(typeof window !== 'undefined' ? window : globalThis);
