/**
 * しまじま合戦の BGM：帆を上げて（ニ短調の船出の行進）
 * 選んだわけ：島から島へ攻め渡る気分に、勇ましすぎない笛の主題と小太鼓を合わせる
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F5:4 A5:8 | D6:6 C6:2 A5:8 | A#5:4 D6:4 F5:8 | E5:4 G5:4 C6:8 |
                   F5:4 A5:4 C6:4 A5:4 | G5:4 A#5:4 D6:8 | C#6:4 A5:4 E5:4 G5:4 | D5:12 r:4`;
    const CHORDS = 'Dm | Dm | Bb | C | F | Gm | A7 | Dm';
    const COMP = 'x..xx...x..xx...';
    const BASS = 'R:4 R:4 5:4 R:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x..x....x.xx', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const main = {
        title: '帆を上げて',
        tags: ['勇ましい', '冒険'],
        genre: '行進曲',
        melody: ['lead'],
        bpm: 100,
        gain: 0.1,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.75, pan: -0.1, reverb: 0.25 },
            keys: { instrument: 'pluck', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.65, levels: { kick: 0.35, snare: 0.2, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Dm | Bb | A7', keys: COMP, bass: BASS, drums: { snare: repeat('....x..x....x.xx', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | C | Dm | Dm | Bb | Gm | A7 | A7',
                lead: `A5:8 C6:8 | G5:8 E5:8 | F5:4 A5:4 D6:8 | A5:12 r:4 |
                       D6:4 A#5:4 F5:8 | G5:4 A#5:4 D6:4 A#5:4 | A5:8 E5:8 | C#6:8 A5:4 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('island-war', { songs: { main } });
})();
