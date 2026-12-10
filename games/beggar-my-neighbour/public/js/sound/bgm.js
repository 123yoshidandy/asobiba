/**
 * ブタ（ベガー・マイ・ネイバー）の BGM：ひとつずつ、めくって（ト長調の、軽くはずむ小品）
 * 選んだわけ：札を順番に出していく、のんびりした運だけの勝負なので、急がせない軽い拍にした。マリンバがはずみ、絵札が出たときのような山を B で作る
 * A はマリンバの主題、B は高く上がって返し合いの緊張、休憩の C はビブラフォンがゆっくり歌う。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。ソシレで跳ねて、D で一息つき、G に着く
    const THEME = `G5:4 B5:2 D6:2 B5:4 G5:4 | A5:4 F#5:2 A5:2 G5:8 |
                   E5:4 G5:2 E5:2 C5:4 E5:4 | D5:4 F#5:4 A5:4 F#5:4 |
                   G5:4 B5:2 D6:2 B5:4 G5:4 | E5:4 G5:2 B5:2 G5:4 E5:4 |
                   C6:4 B5:4 A5:4 F#5:4 | G5:12 r:4`;
    const CHORDS_A = 'G | G | C | D | G | Em | C D | G';

    // 拍：1・3 拍にベース、2・4 拍に和音。小太鼓は軽く
    const COMP = '....x-......x-..';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const beggar = {
        title: 'ひとつずつ、めくって',
        tags: ['軽快', 'のんびり'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 108,
        swing: 0.1,
        gain: 0.09,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.05, reverb: 0.2, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.3, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと和音だけ。D で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | G | C | D',
                keys: COMP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Em から高く上がる。返し合いの山を作る
            B: {
                chords: 'Em | Am | D | G | Em | C | D | D',
                lead: `B5:4 B5:2 G5:2 E5:4 G5:4 | C6:4 C6:2 A5:2 E5:4 A5:4 |
                       A5:4 F#5:4 D5:4 F#5:4 | G5:8 B5:4 D6:4 |
                       B5:4 B5:2 G5:2 E5:4 G5:4 | E6:4 D6:4 C6:4 G5:4 |
                       A5:4 B5:4 A5:4 F#5:4 | D5:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o..o....o.o.', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。D で頭の G へ戻る
            C: {
                chords: 'C | G | Am | D | C | G | Am D | D',
                vibes: `E5:8 G5:8 | D5:8 B4:8 | C5:8 E5:8 | A4:8 F#5:8 |
                        E5:8 G5:8 | D5:8 G5:8 | C5:8 F#5:8 | A5:12 r:4`,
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

    Sound.register('beggar-my-neighbour', { songs: { beggar } });
})();
