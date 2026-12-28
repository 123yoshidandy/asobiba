/**
 * YINSHの BGM：水面に輪が広がるような、ゆったりしたヘ長調の曲
 * ベルが長い音を置き、エレピが小節ごとに和音を沈める。B はニ短調の側へ寄り、C で頭へ戻る
 */
(function () {
    const CHORDS_A = 'F | Dm | Bb | C | F | Am | Bb | C';
    const THEME = `A5:8 C6:8 | F6:8 D6:4 A5:4 | D6:8 Bb5:4 F5:4 | E5:4 G5:4 C6:8 |
                   C6:4 A5:4 F5:8 | E6:8 C6:4 A5:4 | F5:4 Bb5:4 D6:8 | C6:8 G5:4 E5:4`;
    const CHORDS_B = 'Dm | Bb | F | C | Dm | Gm | Bb | C';
    const SONG_B = `F5:4 A5:4 D6:8 | D6:4 F6:4 Bb5:8 | C6:4 A5:4 F5:4 A5:4 | G5:8 E6:8 |
                    A5:4 D6:4 F6:8 | D6:4 Bb5:4 G5:8 | Bb5:4 D6:4 F5:4 Bb5:4 | E5:4 G5:4 C6:4 G5:4`;
    const KEYS = 'x-------x-------';
    const BASS = 'R:8 5:8';
    const DRUMS = { hat: '....x.......x...' };

    const ripple = {
        title: '水面にひろがる輪',
        tags: ['おだやか', '透明'],
        genre: 'アンビエント',
        melody: ['bell'],
        bpm: 84,
        gain: 0.11,
        reverb: { seconds: 2.4, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.28, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            bell: { instrument: 'bell', volume: 0.5, pan: 0.1, reverb: 0.4, delay: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.36, pan: -0.2, reverb: 0.35 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: 0.15, attack: 0.9, release: 1.2, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.996, release: 0.2, volume: 0.75, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.35, levels: { hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Bb | F | C', keys: KEYS, strings: 'hold' },
            A: { chords: CHORDS_A, bell: THEME, keys: KEYS, bass: BASS },
            B: { chords: CHORDS_B, bell: SONG_B, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, bell: THEME, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2']
    };

    Sound.register('ring-five', { songs: { ripple } });
})();
