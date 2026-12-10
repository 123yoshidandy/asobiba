/**
 * ゴーフィッシュの BGM：ゆらゆらフィッシュ（ハ長調の、ゆれるスイング）
 * 選んだわけ：池で魚を釣るように、のんびり上がっては下がる短いフレーズと、水面のような柔らかいマリンバ
 * A は主題、A' は後半を変えてベルが合いの手を入れ、B へ。B は F から始めて巡り、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME_HEAD = `E5:2 G5:2 C6:2 G5:2 E5:4 r:4 | E5:2 A5:2 C6:2 A5:2 G5:4 r:4 |
                        D5:2 F5:2 A5:2 F5:2 D5:4 r:4 | D5:2 G5:2 B5:2 G5:2 F5:4 r:2 G5:2`;
    const THEME = `${THEME_HEAD} |
                   E5:2 G5:2 C6:2 D6:2 C6:4 G5:4 | A5:2 C6:2 B5:2 A5:2 G5:4 E5:4 |
                   F5:2 A5:2 C6:2 A5:2 F5:4 r:4 | D5:2 F5:2 G5:2 B5:2 G5:4 D5:4`;
    // A' の後半：同じ形を少し変え、G7 で C へ戻る
    const THEME_TURN = `${THEME_HEAD} |
                        G5:2 E5:2 G5:2 C6:2 E5:4 G5:4 | A5:2 G5:2 E5:2 G5:2 A5:4 r:4 |
                        F5:2 A5:2 C6:2 A5:2 G5:2 F5:2 A5:2 C6:2 | D6:2 B5:2 G5:2 B5:2 D6:4 G5:4`;
    const CHORDS_A = 'C | Am7 | Dm7 | G7 | C | Am7 | F | G7';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 G5:2 C6:2 | r:12 E6:2 C6:2 | r:12 F6:2 D6:2 | r:14 B5:2 |
                    r:16 | r:14 C6:2 | r:16 | r:8 B5:2 G5:2 r:4`;

    // ギター：裏拍を軽く刻む。ベースは表で根音と5度
    const COMP = '..x-..x-..x-..x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const pond = {
        title: 'ゆらゆらフィッシュ',
        tags: ['明るい', '軽快'],
        genre: 'スイング',
        melody: ['lead'],
        bpm: 104,
        swing: 0.14,
        swingUnit: 1,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.22 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.08, reverb: 0.22, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.55, hat: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am7 | F | G7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..x...x...x...x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後にスネアで B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：F から始めて巡り、Dm7 から G7 で休憩へ
            B: {
                chords: 'F | F | C | C | Dm7 | G7 | Em7 A7 | Dm7 G7',
                lead: `A5:4 C6:4 A5:2 F5:2 A5:4 | C6:6 A5:2 F5:4 r:4 | G5:4 E5:4 G5:2 C6:2 G5:4 | E5:6 G5:2 E5:4 r:4 |
                       F5:4 A5:4 D6:4 A5:4 | B5:4 G5:4 D5:4 G5:4 | B5:2 G5:2 E5:2 G5:2 A5:2 E5:2 G5:2 E5:2 | F5:2 A5:2 D6:2 A5:2 B5:2 D6:2 G5:2 F5:2`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。G7 で頭の C へ戻る
            C: {
                chords: 'Dm7 | G7 | C | Am7 | Dm7 | G7 | C | G7',
                vibes: `F5:8 A5:8 | B5:8 D6:8 | C6:8 G5:8 | E5:8 A5:8 |
                        F5:8 D5:8 | G5:8 B5:8 | C6:12 r:4 | D6:8 B5:4 G5:4`,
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
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('go-fish', { songs: { pond } });
})();
