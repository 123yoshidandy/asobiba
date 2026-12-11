/**
 * サーティワン の BGM：カード部屋の夜（ヘ長調の、ゆったりしたスイング）
 * 選んだわけ：ライフを賭けて、静かに手札をにらむゲーム。夜更けのカード部屋のような、落ち着いて少し粋な雰囲気にした。
 * ピアノの主題に、エレピの裏打ちと、ほうきで掃くようなやわらかいスイングのブラシ。A' はベルが合いの手を入れて B へ。
 * B は変ロ長調から始めて巡り、休憩の C はビブラフォンがゆっくり歌う。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `C5:4 F5:4 A5:4 G5:2 F5:2 | F5:4 A5:4 D6:4 C6:2 A5:2 |
                   Bb5:4 G5:4 D5:4 G5:4 | E5:4 G5:4 Bb5:4 G5:2 E5:2 |
                   A5:4 C6:4 A5:4 F5:4 | C6:4 E5:4 A5:4 F#5:2 A5:2 |
                   Bb5:4 D6:4 C6:2 Bb5:2 G5:4 | G5:4 E5:4 Bb5:4 C6:4`;
    // A' の終わり：F で止まらず、B の Bb へ上がる
    const THEME_TURN = `${THEME.slice(0, THEME.lastIndexOf('|'))}| G5:4 E5:4 Bb5:4 D6:4`;
    const CHORDS_A = 'F | Dm7 | Gm7 | C7 | F | Am7 D7 | Gm7 | C7';

    // A' のベル：主題が伸ばしているところに、短く答える
    const ANSWER = 'r:12 C6:2 F6:2 | r:12 A5:4 | r:12 G5:4 | r:12 Bb5:4 | r:16 | r:16 | r:16 | r:16';

    // エレピ：裏拍を軽く刻む。ベースは根音から3度・5度へ歩く
    const COMP = 'x.....x-..x.....';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x..x.xx..x.xx.x.', 8, '|')
    };

    const table = {
        title: 'カード部屋の夜',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'スイング',
        melody: ['lead'],
        bpm: 104,
        swing: 0.18,
        swingUnit: 2,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.64, pan: -0.08, decay: 0.7, brightness: 0.8, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.55, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.4, snare: 0.35 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'F | Dm7 | Gm7 | C7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('x..x.xx..x.xx.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後で B の Bb へ上がる
            A2: {
                label: "A'",
                chords: 'F | Dm7 | Gm7 | C7 | F | Am7 D7 | Gm7 | C7',
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Bb から始めて巡り、C7 で休憩へ
            B: {
                chords: 'Bb | Bbm | F/A | D7 | Gm7 | C7 | F D7 | Gm7 C7',
                lead: `D6:4 Bb5:4 F5:4 Bb5:4 | Db6:4 Bb5:4 F5:4 Db5:4 |
                       C6:4 A5:4 F5:4 A5:4 | F#5:4 A5:4 C6:4 A5:4 |
                       G5:4 Bb5:4 D6:4 Bb5:4 | E5:4 G5:4 Bb5:4 G5:4 |
                       A5:4 C6:4 A5:4 F#5:4 | Bb5:4 G5:4 E5:4 G5:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。C7 で頭の F へ戻る
            C: {
                chords: 'Fmaj7 | Dm7 | Gm7 | C7 | Fmaj7 | Dm7 | Gm7 | C7',
                vibes: `A5:8 G5:4 F5:4 | F5:8 A5:4 D5:4 | G5:8 Bb5:4 D6:4 | C6:8 G5:4 E5:4 |
                        A5:8 C6:8 | D6:8 A5:4 F5:4 | D6:6 Bb5:2 G5:8 | G5:8 E5:4 Bb5:4`,
                keys: '....x-......x-..',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A3: {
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
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('thirty-one', { songs: { table } });
})();
