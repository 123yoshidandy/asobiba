/**
 * ハイキュー!! バボカ!! BREAK の BGM：もう一本、高く（ニ長調の、足の速いロック）
 * 選んだわけ：ラリーを切らさずにつなぐゲームなので、八分の低音で走り続け、後半は音を上へ上へと伸ばす
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F#5:4 A5:6 F#5:2 | G5:4 F#5:4 E5:8 | F#5:4 A5:4 D6:6 A5:2 | B5:4 A5:4 E5:8 |
                   D5:4 F#5:4 B5:6 A5:2 | G5:4 B5:4 D6:8 | C#6:4 A5:4 E5:4 A5:4 | D6:12 r:4`;
    const CHORDS = 'D | A | D | A | Bm | G | A | D';
    const BASS = 'R:2 R:2 R:2 R:2 5:2 5:2 R:2 R:2';
    const COMP = 'x..x..x.x..x..x.';
    const BEAT = { kick: repeat('x.....x.x.......', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const main = {
        title: 'もう一本、高く',
        tags: ['熱い', 'さわやか'],
        genre: 'ロック',
        melody: ['lead', 'high'],
        bpm: 138,
        gain: 0.085,
        reverb: { seconds: 1.2, tone: 0.5 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'brass', volume: 0.45, pan: -0.1, reverb: 0.2 },
            high: { instrument: 'flute', volume: 0.5, pan: 0.15, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.25, pan: 0.25, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { kick: 0.5, snare: 0.4, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | A | Bm | A', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'G | A | F#m | Bm | G | A | A | A',
                high: `B5:8 D6:8 | C#6:8 E6:8 | A5:8 C#6:8 | D6:8 F#6:8 |
                       D6:8 B5:8 | C#6:8 E6:8 | A5:4 C#6:4 E6:8 | E6:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('vobaca-break', { songs: { main } });
})();
