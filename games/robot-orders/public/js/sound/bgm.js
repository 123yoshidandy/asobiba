/**
 * 指令ロボレース の BGM：歯車の行進（ニ短調の、機械が足並みをそろえるような行進曲）
 * 選んだわけ：命令を考える時間が長いので、急かさない速さにして、刻みのベースと小太鼓で工場の動きを出した
 * A は主題、B は明るい和音で広がり、C は鈴だけの静かな間。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F5:4 A5:4 F5:4 | E5:4 G5:4 C6:6 r:2 | D5:4 F5:4 A5:4 D6:4 | C6:4 G5:4 E5:6 r:2 |
                   D5:4 F5:4 A#5:4 F5:4 | E5:4 G5:4 C6:4 G5:4 | F5:4 A5:4 D6:4 A5:4 | C#6:4 A5:4 E5:6 r:2`;
    const CHORDS_A = 'Dm | C | Dm | C | Bb | C | Dm | A';

    const COMP = '....x.......x...';
    const BASS = 'R:2 r:2 R:2 r:2 5:2 r:2 5:2 r:2';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), snare: repeat('....x.......x.xx', 8, '|') };

    const march = {
        title: '歯車の行進',
        tags: ['行進', '軽快'],
        genre: 'マーチ',
        melody: ['lead'],
        bpm: 104,
        swing: 0,
        gain: 0.09,
        reverb: { seconds: 1.1, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.002, velocity: 0.05 },
        parts: {
            lead: { instrument: 'chip', wave: 'pulse', duty: 0.5, volume: 0.38, pan: -0.05, reverb: 0.2, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.35, delay: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.4 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.45, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.6, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.45, hat: 0.24, snare: 0.3 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'Dm | Dm | Bb | A',
                keys: COMP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|'), snare: repeat('....x.......x.xx', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | C | Gm | Dm | Bb | F | Gm | A',
                lead: `A5:6 C6:2 F6:8 | G5:6 C6:2 E6:8 | A#5:6 D6:2 G5:8 | A5:6 F5:2 D5:8 |
                       F5:6 A#5:2 D6:8 | C6:6 A5:2 F5:8 | G5:6 A#5:2 D6:8 | C#6:6 E6:2 A5:8`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: {
                chords: 'Dm | Gm | C | F | Bb | Gm | A | A',
                bell: `A5:8 D6:8 | A#5:8 D6:8 | G5:8 E6:8 | A5:8 F6:8 |
                       F5:8 D6:8 | G5:8 A#5:8 | E5:8 C#6:8 | A5:12 r:4`,
                strings: 'hold',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            A2: { label: 'A（戻り）', chords: CHORDS_A, lead: THEME, strings: 'hold', keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('robot-orders', { songs: { main: march } });
})();
