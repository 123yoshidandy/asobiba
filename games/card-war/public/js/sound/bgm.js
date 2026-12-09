/**
 * 戦争の BGM：いざ、勝負（ハ長調の、勇ましく軽い行進曲）
 * 選んだわけ：2人が札をぶつけ合う勢いを、小太鼓とブラスの行進で出す。重くはせず、トランプ遊びらしい軽さを残す
 * A はブラスの主題、B は高く上がって戦争の緊張、休憩の C はビブラフォンがゆっくり歌う。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。ドミソで跳ねて、G で一息つき、C に着く
    const THEME = `C5:4 C5:2 E5:2 G5:4 E5:2 C5:2 | D5:4 D5:2 F5:2 A5:4 F5:2 D5:2 |
                   E5:4 E5:2 G5:2 C6:4 G5:2 E5:2 | D5:6 B4:2 G4:8 |
                   C5:4 C5:2 E5:2 G5:4 E5:2 C5:2 | F5:4 F5:2 A5:2 C6:4 A5:2 F5:2 |
                   E5:4 D5:4 D5:4 B4:2 D5:2 | C5:12 r:4`;
    const CHORDS_A = 'C | Dm | C | G | C | F | C G | C';

    // 行進の拍：1・3 拍にベース、2・4 拍に和音。小太鼓は 2・4 拍に、合間に細かい打ち
    const COMP = '....x-......x-..';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), snare: repeat('....o..o....o.o.', 8, '|') };

    const march = {
        title: 'いざ、勝負',
        tags: ['勇ましい', '軽快'],
        genre: 'マーチ',
        melody: ['lead'],
        bpm: 112,
        swing: 0,
        gain: 0.09,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'brass', volume: 0.62, pan: -0.05, reverb: 0.2, delay: 0.06 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'piano', mode: 'chords', center: 'E4', voices: 3, volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.55, hat: 0.35, snare: 0.5 } }
        },
        sections: {
            // イントロ：ベースと小太鼓だけ。G で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | C | F | G',
                keys: COMP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|'), snare: repeat('....o..o....o.o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：G から高く上がる。小太鼓を詰めて、戦争の緊張を出す
            B: {
                chords: 'G | Am | C | G | C | Dm | C G | C',
                lead: `G5:4 G5:2 A5:2 B5:4 A5:2 G5:2 | A5:4 A5:2 B5:2 C6:4 B5:2 A5:2 |
                       G5:4 E5:4 C5:4 E5:4 | D5:12 r:4 |
                       E5:4 E5:2 G5:2 C6:4 B5:2 A5:2 | A5:4 F5:4 D5:4 F5:4 |
                       E5:4 G5:4 B5:4 D6:4 | C6:8 G5:4 E5:4`,
                bell: 'r:16 | r:16 | r:16 | r:12 D6:2 G6:2 | r:16 | r:16 | r:16 | r:16',
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('..o.o..o..o.o.o.', 8, '|') }
            },
            // 休憩：ブラスを抜き、ビブラフォンがゆっくり歌う。G で頭の C へ戻る
            C: {
                chords: 'Am | F | C | G | Am | F | G | G',
                vibes: `A4:8 C5:8 | A4:8 F5:8 | G4:8 E5:8 | D5:8 B4:8 |
                        A4:8 C5:8 | C5:8 A5:8 | G5:8 B5:8 | D6:12 r:4`,
                keys: '....x-......x-..',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A2: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('card-war', { songs: { march } });
})();
