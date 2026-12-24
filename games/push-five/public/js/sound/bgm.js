/**
 * おしならべの BGM：石畳の路地を、駒を押しながら進むような、少し跳ねるト長調の曲
 * 撥弦がはずむ主題を歌い、ベースが裏を押す。B はホ短調の側へ寄り、D で頭へ戻る
 */
(function () {
    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D';
    const THEME = `D5:4 G5:2 B5:2 D6:4 B5:4 | G5:6 E5:2 B4:4 E5:4 | E5:4 G5:4 C6:6 G5:2 | F#5:4 A5:4 D6:4 A5:4 |
                   B5:4 D6:2 B5:2 G5:4 D5:4 | F#5:4 B5:4 D6:4 F#5:4 | G5:4 C6:4 E6:4 C6:4 | D6:4 A5:4 F#5:4 A5:4`;
    const CHORDS_B = 'Em | C | G | D | Em | C | Am | D';
    const SONG_B = `B5:8 G5:4 E5:4 | C6:8 G5:4 E5:4 | D6:4 B5:4 G5:6 B5:2 | A5:8 F#5:4 D5:4 |
                    E5:4 G5:4 B5:4 E6:4 | E6:6 C6:2 G5:4 C6:4 | C6:4 A5:4 E5:4 A5:4 | D5:4 F#5:4 A5:4 D6:4`;
    const KEYS = '..x...x...x...x.';
    const BASS = 'R:4 R:2 5:2 R:4 5:4';
    const DRUMS = { kick: 'x.......x..x....', hat: 'x.x.x.x.x.x.x.x.' };

    const alley = {
        title: '石畳の押しくら',
        tags: ['軽快', 'いたずら'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 120,
        gain: 0.11,
        swing: 0.1,
        swingUnit: 2,
        reverb: { seconds: 1.3, tone: 0.5 },
        delay: { time: 0.5, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', volume: 0.75, pan: 0.1, brightness: 0.7, sustain: 0.996, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.38, pan: -0.2, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.24, pan: 0.15, attack: 0.5, release: 0.8, brightness: 0.45, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.994, release: 0.08, volume: 0.85, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.6, hat: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | G | D', keys: KEYS, bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` } },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2']
    };

    Sound.register('push-five', { songs: { alley } });
})();
