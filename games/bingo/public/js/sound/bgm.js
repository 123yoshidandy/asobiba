/**
 * ビンゴの BGM：ビンゴ大会（ト長調の弾むポルカ風。アコーディオンが歌い、ギターが裏拍を刻む）
 * 選んだわけ：町の集会所のビンゴ大会のような、にぎやかで明るい空気。ベースが1・3拍、ギターが2・4拍の「ずん・ちゃ」で、
 * 玉を待つあいだの、わくわくする足取りにする。
 * A はアコーディオンの主題、A' はシロフォンが合いの手で答える。B はハ長調に開いて、ストリングスで厚くする。
 * 休憩の C は、アコーディオンが長い音で歌い、ドラムはキックだけ。B' はブラスの伸ばしを足す。
 * 効果音：gara（ガラガラが回る）・pon（玉が出る）・bingo（ビンゴの宣言）を、このゲームだけの音として足す
 */
(function () {
    const { repeat } = Sound;
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };

    // A の主題（8小節）
    const THEME = `D5:2 G5:2 B5:4 A5:2 G5:2 B5:4 | G5:2 E5:2 B5:4 G5:2 E5:2 G5:4 | E5:2 G5:2 C6:4 B5:2 A5:2 G5:4 | F#5:2 A5:2 D6:4 C6:2 A5:2 F#5:4 |
                   D5:2 G5:2 B5:4 D6:2 B5:2 G5:4 | F#5:2 B5:2 D#6:4 B5:2 A5:2 F#5:4 | E5:2 A5:2 C6:4 B5:2 A5:2 E5:4 | F#5:2 A5:2 C6:4 A5:2 F#5:2 D5:2 A4:2`;
    const CHORDS_A = 'G | Em | C | D7 | G | B7 | Am | D7';

    // B：ハ長調に開く。最後の D7 で頭の A（ト長調）へ戻る
    const SONG_B = `G5:4 E6:4 D6:2 C6:2 E6:4 | D6:4 B5:4 G5:4 B5:2 D6:2 | C6:4 E6:4 A5:4 C6:4 | B5:4 G5:4 E5:4 G5:2 B5:2 |
                    C6:2 E6:2 G6:4 E6:2 D6:2 C6:4 | C#6:2 E6:2 A6:4 G6:2 E6:2 C#6:4 | D6:4 F#6:4 A5:4 D6:4 | C6:2 A5:2 F#5:4 A5:2 C6:2 D6:4`;
    const CHORDS_B = 'C | G | Am | Em | C | A7 | D | D7';

    // 休憩：長い音で歌う
    const SONG_C = `B5:8 D6:8 | E6:8 B5:8 | C6:8 E6:8 | D6:8 A5:8 | B5:8 G5:8 | E5:8 G5:8 | C6:8 G5:8 | A5:8 F#5:8`;
    const CHORDS_C = 'G | Em | C | D | G | Em | C | D7';

    // シロフォンの合いの手：2・4・6・8小節目の終わりで、短く答える
    const ECHO = `r:16 | r:12 G6:2 E6:2 | r:16 | r:12 A6:2 F#6:2 | r:16 | r:12 F#6:2 D#6:2 | r:16 | r:12 D6:2 A5:2`;
    const ECHO_B = `r:16 | r:12 D6:2 B5:2 | r:16 | r:12 G6:2 E6:2 | r:16 | r:12 E6:2 C#6:2 | r:16 | r:12 F#6:2 A6:2`;

    const COMP = '....x.......x...';           // ギター：2・4拍の裏
    const BASS = 'R:4 5:4 R:4 5:4';            // 根音と5度を、1・3拍で
    const DRUMS = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };
    const DRUMS_FILL = {
        kick: repeat('x...x...x...x...', 7, '|') + '|x...x...x.x.x.x.',
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'),
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.'
    };

    const hall = {
        title: 'ビンゴ大会',
        tags: ['明るい', '軽快'],
        genre: 'ポルカ・ポップ',
        melody: ['lead'],
        bpm: 126,
        gain: 0.175,
        swing: 0.05,
        swingUnit: 2,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'accordion', volume: 0.8, pan: -0.05, reverb: 0.25, delay: 0.08 },
            echo: { instrument: 'xylophone', volume: 0.22, pan: 0.3, reverb: 0.25, delay: 0.15 },
            comp: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.18 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: -0.1, reverb: 0.3 },
            horn: { instrument: 'brass', mode: 'chords', center: 'C4', voices: 3, volume: 0.2, pan: 0, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.65 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.7, hat: 0.3, rim: 0.42 } }
        },
        sections: {
            // イントロ：ギターとベースの「ずん・ちゃ」だけで、D7 から主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D7',
                comp: COMP,
                bass: BASS,
                drums: { kick: repeat('x...x...x...x...', 4, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, comp: COMP, bass: BASS, drums: DRUMS },
            // A'：シロフォンが答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, echo: ECHO, comp: COMP, bass: BASS, drums: DRUMS_FILL },
            // B：ストリングスの伸ばしで厚くする
            B: { chords: CHORDS_B, lead: SONG_B, comp: COMP, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：アコーディオンが長い音で歌う。ドラムはキックだけ
            C: { chords: CHORDS_C, lead: SONG_C, pad: 'hold', bass: 'R:8 5:8', drums: { kick: repeat('x.......x.......', 8, '|') } },
            // B'：シロフォンの合いの手と、ブラスの伸ばしを足す
            B2: { label: "B'", chords: CHORDS_B, lead: SONG_B, echo: ECHO_B, comp: COMP, pad: 'hold', horn: 'hold', bass: BASS, drums: DRUMS_FILL },
            // 最後の A：シロフォンを足して、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, echo: ECHO, comp: COMP, bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'B2', 'A3']
    };

    // このゲームだけの効果音
    const effects = {
        // ガラガラ：抽選機が回る。玉が出る少し前に鳴る（小さな木の音を、だんだん詰めて）
        gara: [
            { instrument: soft, notes: 'rim:1@0.4 r:2 rim:1@0.5 r:1 rim:1@0.6 rim:1@0.4 r:1 rim:1@0.7 rim:1@0.5 rim:1@0.8 rim:1@0.6 rim:1@0.5 rim:1@0.9 rim:1@0.6 rim:1@0.7', unit: 0.07, volume: db(-14) },
            { instrument: soft, notes: 'shaker:1@0.5 shaker:1@0.6 shaker:1@0.5 shaker:1@0.7 shaker:1@0.6 shaker:1@0.8', unit: 0.14, volume: db(-17), cutoff: 4000 }
        ],
        // 玉が出る：ころんと出口から出て、はずむ
        pon: [
            { instrument: { instrument: 'marimba', decay: 0.45 }, notes: 'E5:1 B5:2', unit: 0.05, volume: db(-27) },
            { instrument: soft, notes: 'rim:1@0.5', volume: db(-31) }
        ],
        // ビンゴの宣言：ベルが上がって、きらきらと開く
        bingo: [
            { instrument: { instrument: 'bell', decay: 1.2 }, notes: 'G5:1 B5:1 D6:1 G6:5', unit: 0.07, volume: db(-24), reverb: 0.2 },
            { instrument: 'marimba', notes: 'G4:1 B4:1 D5:1 [G4,B4,D5,G5]:5', unit: 0.07, volume: db(-24), reverb: 0.15 }
        ]
    };

    Sound.register('bingo', { songs: { hall }, effects });
})();
