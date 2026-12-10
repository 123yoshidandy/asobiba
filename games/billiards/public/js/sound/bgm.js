/**
 * ビリヤードの BGM：玉突きバーの夜（ハ長調のラウンジ・ジャズ調・おしゃれ）
 * 選んだわけ：長く考えて狙う遊びなので、落ち着いたスウィングと、エレピの柔らかい和音で、集中を邪魔しない
 * A は主題（Cmaj7 から II-V へ）、B は F・Em へ明るく踏み出し、C はドラムを抜いた凪、A' は終わりを変えて頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    // スウィングのドラム（キックは軽く、リムは2・4拍、ハットは8分で揺れる）
    const DRUMS = {
        kick: repeat('x.......o.......', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    // A の主題（Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7sus4 G7）
    const THEME = `E5:6 G5:2 E5:4 D5:4 | C5:4 E5:4 A5:6 G5:2 | F5:6 A5:2 F5:4 E5:4 | D5:4 F5:4 B4:4 D5:4 |
                   G5:6 B5:2 G5:4 E5:4 | C#5:4 E5:4 G5:8 | F5:4 A5:4 D6:8 | C5:8 B4:8`;
    // A' の主題：終わりを B へ向けて上げる
    const THEME_END = `E5:6 G5:2 E5:4 D5:4 | C5:4 E5:4 A5:6 G5:2 | F5:6 A5:2 F5:4 E5:4 | D5:4 F5:4 B4:4 D5:4 |
                       G5:6 B5:2 G5:4 E5:4 | C#5:4 E5:4 A5:4 G5:4 | F5:4 A5:4 D6:4 C6:4 | B5:8 D6:8`;

    const bar = {
        title: '玉突きバーの夜',
        tags: ['おしゃれ'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 96,
        gain: 0.07,
        swing: 0.1,
        swingUnit: 2,
        reverb: { seconds: 2.4, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.25, tone: 2000, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.95, pan: -0.1, decay: 1, brightness: 0.7, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.42, pan: 0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.32, cutoff: 900, attack: 1, reverb: 0.5 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.85, cutoff: 320, decay: 0.8, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.65, cutoff: 6000, levels: { kick: 0.8, rim: 0.4, hat: 0.35 } }
        },
        sections: {
            // イントロ：和音とベースだけ。G7 で A へつなぐ
            intro: {
                label: 'イントロ',
                chords: 'Cmaj7 | Am7 | Dm7 | G7sus4:8 G7:8',
                keys: 'x-----x---x-----',
                pad: 'hold',
                bass: 'R:6 5:2 R:6 5:2'
            },
            A: {
                chords: 'Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7sus4:8 G7:8',
                lead: THEME,
                keys: 'x-----x---x-----',
                bass: 'R:6 5:2 R:6 5:2',
                drums: DRUMS
            },
            // B：F・Em の明るい方へ。パッドを足す
            B: {
                chords: 'Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | A7 | Dm7 | G7',
                lead: `A5:6 C6:2 A5:4 G5:4 | G5:4 B5:4 G5:8 | F5:6 A5:2 D6:8 | B5:4 D6:4 B5:4 G5:4 |
                       C6:6 B5:2 G5:8 | C#6:4 A5:4 E5:8 | D5:4 F5:4 A5:8 | B4:4 D5:4 G5:8`,
                keys: 'x-----x---x-----',
                pad: 'hold',
                bass: 'R:6 5:2 R:6 5:2',
                drums: {
                    kick: repeat('x.......o.......', 8, '|'),
                    rim: repeat('....x.......x...', 8, '|'),
                    hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
                }
            },
            // 休憩（凪）：ドラムを抜き、和音をゆっくり、メロディはまばらに
            C: {
                chords: 'Am7 | Dm7 | Em7 | A7 | Dm7 | G7 | Cmaj7 | Cmaj7',
                lead: 'E5:8 C5:8 | D5:8 F5:8 | G5:8 E5:8 | C#5:8 E5:8 | F5:8 D5:8 | B4:8 D5:8 | E5:16 | r:16',
                keys: 'x-------x-------',
                pad: 'hold',
                bass: 'R:16',
                drums: { kick: repeat('x...............', 8, '|') }
            },
            // A に、パッドを足す。終わりを上げて頭へ戻る
            A2: {
                label: "A'",
                chords: 'Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7',
                lead: THEME_END,
                keys: 'x-----x---x-----',
                pad: 'hold',
                bass: 'R:6 5:2 R:6 5:2',
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('billiards', { songs: { breakshot: bar } });
})();
