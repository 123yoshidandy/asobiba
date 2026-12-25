/**
 * ファイブハンドレッド の BGM：午後の競り（ト長調の、ビブラフォンが語る中くらいの速さの曲）
 * 選んだわけ：宣言を積み上げて競り合う、じっくり考えるトランプ。急がせない跳ねたリズムに、弾くベースで歩くような間合いを出した
 * A は主旋律、B は短調へ寄って競り合う感じ、C はマリンバが軽く返し、戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:3 G5:1 B5:4 A5:2 G5:2 D5:4 | E5:3 G5:1 C6:4 B5:2 A5:2 G5:4 |
                   F#5:3 A5:1 D6:4 C6:2 A5:2 F#5:4 | G5:6 A5:2 B5:4 r:4 |
                   D5:3 G5:1 B5:4 D6:2 B5:2 G5:4 | E5:3 A5:1 C6:4 E6:2 C6:2 A5:4 |
                   D6:4 C6:2 A5:2 F#5:4 A5:4 | G5:12 r:4`;
    const CHORDS_A = 'G | C | D7 | G | G | Am | D7 | G';

    const COMP = '....x.......x.x.';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const auction = {
        title: '午後の競り',
        tags: ['ゆったり', '思考'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 104,
        swing: 0.22,
        gain: 0.1,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.05, reverb: 0.3, delay: 0.1 },
            mallet: { instrument: 'marimba', volume: 0.5, pan: 0.3, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.4 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.4, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { kick: 0.35, hat: 0.24, rim: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | Am | D7', keys: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Em | Bm | C | G | Am | Em | A7 | D7',
                lead: `B5:4 G5:2 E5:2 G5:8 | F#5:4 D5:2 F#5:2 B5:8 |
                       E5:4 G5:2 C6:2 E6:8 | D6:4 B5:2 G5:2 D5:8 |
                       C6:4 A5:2 E5:2 A5:8 | B5:4 G5:2 E5:2 B4:8 |
                       C#5:4 E5:4 A5:4 C#6:4 | D6:8 A5:4 F#5:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: {
                chords: 'C | D7 | Bm | Em | C | Am | D7 | D7',
                mallet: `E5:2 G5:2 C6:4 r:8 | F#5:2 A5:2 D6:4 r:8 |
                         D5:2 F#5:2 B5:4 r:8 | E5:2 G5:2 B5:4 r:8 |
                         G5:2 C6:2 E6:4 r:8 | A5:2 C6:2 E6:4 r:8 |
                         D6:2 C6:2 A5:2 F#5:2 D5:8 | r:8 D5:2 F#5:2 A5:2 C6:2`,
                keys: COMP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') }
            },
            A2: { label: '戻り', chords: CHORDS_A, lead: THEME, strings: 'hold', keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('five-hundred', { songs: { main: auction } });
})();
