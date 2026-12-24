/**
 * 家賃すごろくの BGM：朝の商店街（二長調の軽い行進）
 * 選んだわけ：町を歩き回る足取りに合うように。木琴が主題を歌う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `F#5:4 A5:4 D6:4 A5:4 | B5:6 A5:2 F#5:8 | G5:4 B5:4 D6:4 B5:4 | C#6:8 A5:4 r:4 |
                   D6:4 C#6:4 B5:4 A5:4 | B5:4 D6:4 F#5:8 | E5:4 G5:4 A5:4 C#6:4 | D6:12 r:4`;
    const CHORDS = 'D | Bm | G | A | D | Bm | A7 | D';
    const COMP = 'x-x-x-x-x-x-x-x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), snare: repeat('....x.......x...', 8, '|') };

    const main = {
        title: '朝の商店街',
        tags: ['明るい', 'のんびり'],
        genre: '行進曲',
        melody: ['lead'],
        bpm: 104,
        gain: 0.1,
        reverb: { seconds: 1.3, tone: 0.55 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.85, pan: -0.1, reverb: 0.2 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.35, snare: 0.2, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | Bm | G | A', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'G | A | F#m | Bm | G | Em | A7 | A7',
                lead: `B5:8 D6:8 | C#6:8 E6:8 | A5:4 C#6:4 F#6:8 | D6:12 r:4 |
                       G5:4 B5:4 D6:8 | E6:4 B5:4 G5:8 | A5:4 C#6:4 E6:4 G6:4 | E6:8 C#6:4 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('land-lords', { songs: { main } });
})();
