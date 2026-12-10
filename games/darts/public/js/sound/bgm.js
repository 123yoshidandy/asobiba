/**
 * ダーツの BGM：パブのスウィング（ハ長調・ゆったりしたシャッフル）と、ダーツ専用の効果音
 * 選んだわけ：狙いを定めて息を整えるゲームなので、拍が前に出すぎない、ゆったりしたスウィングにした。
 * 主役はビブラフォンで音数を控えめにし、エレピのコードと、はじくベース、ブラシの太鼓が支える。
 * A は主題、A' はベルが合いの手を入れる。B は F から開けて、最後を G7 にして頭の C へ戻る
 * 効果音：刺さる（stick）・ブル（bull）・ダブル（double）・トリプル（triple）・バースト（bust）
 */
(function () {
    const { repeat } = Sound;
    const db = (value) => 10 ** (value / 20);

    const CHORDS_A = 'C | A7 | Dm7 | G7 | C | Am7 | Dm7 | G7';
    const THEME = `E5:4 G5:4 E5:2 D5:2 C5:4 | C#5:4 E5:4 A5:6 G5:2 | F5:4 A5:4 C6:4 A5:4 | B5:6 G5:2 F5:4 D5:4 |
                   E5:4 G5:4 C6:6 B5:2 | A5:4 G5:4 E5:4 C5:4 | D6:4 C6:4 A5:4 F5:4 | B5:4 D6:4 G5:4 r:4`;
    const ANSWER = `r:16 | r:12 E6:2 C#6:2 | r:16 | r:12 D6:2 B5:2 | r:16 | r:12 G6:2 E6:2 | r:16 | r:12 F6:2 D6:2`;
    const CHORDS_B = 'F | Fm | C | A7 | Dm7 | G7 | C | G7';
    const BRIDGE = `A5:4 C6:4 F6:4 C6:4 | Ab5:4 C6:4 F6:4 C6:4 | E6:4 C6:4 G5:4 E5:4 | E5:4 G5:4 C#6:4 A5:4 |
                    D6:4 C6:4 A5:4 F5:4 | G5:4 B5:4 D6:4 F6:4 | E6:8 C6:4 G5:4 | D6:4 B5:4 G5:4 r:4`;

    const KEYS = 'x-----x-x-----x-';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    const pub = {
        title: 'パブのスウィング',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'スウィング',
        melody: ['lead'],
        bpm: 104,
        gain: 0.113,
        swing: 0.1,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.1, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.34, pan: 0.25, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.4, pan: 0.2, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 0.8, levels: { hat: 0.4, kick: 0.4, snare: 0.35 } }
        },
        sections: {
            // イントロ：コードとベースだけ。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | A7 | Dm7 | G7',
                keys: KEYS,
                bass: BASS,
                drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: BEAT },
            // A'：ベルが合いの手を入れる
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, keys: KEYS, pad: 'hold', bass: BASS, drums: BEAT },
            // B：F から開けて、G7 で頭の C へ戻る
            B: { chords: CHORDS_B, lead: BRIDGE, keys: KEYS, pad: 'hold', bass: BASS, drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') } },
            // 休憩：リードを抜いて、ベルがゆっくり歌う
            C: {
                chords: CHORDS_A,
                bell: `E6:8 G6:8 | A6:12 E6:4 | F6:8 A6:8 | G6:12 D6:4 | E6:8 C6:8 | C6:12 A5:4 | D6:8 F6:8 | B5:8 D6:8`,
                keys: 'x---------------',
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'B']
    };

    // ダーツ専用の効果音：刺さる音は短く小さく、ブル・トリプル・ダブルは明るく、バーストは低く下がる
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        stick: [
            { instrument: soft, notes: 'tomLow:1@0.6 rim:1@0.5', unit: 0.02, volume: db(-12) },
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'D4:1', unit: 0.04, volume: db(-31) }
        ],
        double: [
            { instrument: soft, notes: 'tomLow:1@0.6', unit: 0.02, volume: db(-14) },
            { instrument: 'xylophone', notes: 'G5:1 D6:3', unit: 0.06, volume: db(-31) }
        ],
        triple: [
            { instrument: soft, notes: 'tomLow:1@0.6', unit: 0.02, volume: db(-14) },
            { instrument: 'xylophone', notes: 'G5:1 B5:1 D6:3', unit: 0.06, volume: db(-30) },
            { instrument: { instrument: 'bell', decay: 0.7 }, notes: 'G6:3', at: 0.14, volume: db(-40), reverb: 0.15 }
        ],
        bull: [
            { instrument: soft, notes: 'tomLow:1@0.7', unit: 0.02, volume: db(-13) },
            { instrument: { instrument: 'bell', decay: 0.9 }, notes: 'E6:2 B6:5', unit: 0.07, volume: db(-34), reverb: 0.2 },
            { instrument: 'marimba', notes: 'E5:2 B5:3', unit: 0.07, volume: db(-34) }
        ],
        bust: [
            { instrument: 'clarinet', notes: 'G3:3 Eb3:3 C3:6', unit: 0.06, volume: db(-22), gate: 0.85 }
        ]
    };

    Sound.register('darts', { songs: { pub }, effects });
})();
