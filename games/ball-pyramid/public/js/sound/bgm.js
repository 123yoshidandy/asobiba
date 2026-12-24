/**
 * BGM：玉が1つずつ積みあがるような、軽いニ長調の曲。マリンバが跳ねながら上り、B はロ短調に寄る
 */
(function () {
    const CHORDS_A = 'D | A | Bm | F#m | G | D | Em | A';
    const THEME = `D5:4 F#5:4 A5:4 D6:4 | C#6:8 A5:4 E5:4 | B5:4 D6:4 F#5:8 | A5:4 C#6:4 F#5:8 |
                   G5:4 B5:4 D6:4 B5:4 | A5:8 F#5:4 D5:4 | E5:4 G5:4 B5:8 | A5:8 E5:4 C#5:4`;
    const CHORDS_B = 'Bm | G | D | A | Bm | Em | G | A';
    const SONG_B = `F#5:8 D5:4 B4:4 | G5:8 B5:8 | A5:4 F#5:4 D6:8 | C#6:4 A5:4 E5:8 |
                    D6:8 B5:4 F#5:4 | G5:4 E5:4 B5:8 | B5:4 D6:4 G5:8 | A5:4 C#6:4 E6:8`;
    const KEYS = 'x---x---x---x---';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: 'x.......x.......', hat: '....x.......x...' };

    const cairn = {
        title: '積みあがる玉',
        tags: ['明るい','軽快'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 100,
        gain: 0.11,
        reverb: { seconds: 1.8, tone: 0.5 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.5, pan: 0.1, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: -0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.24, pan: 0.15, attack: 0.8, release: 1.1, brightness: 0.4, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.996, release: 0.2, volume: 0.72, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.35, levels: { hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: CHORDS_A.split(' | ').slice(0, 4).join(' | '), keys: KEYS, strings: 'hold' },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2']
    };

    Sound.register('ball-pyramid', { songs: { cairn } });
})();
