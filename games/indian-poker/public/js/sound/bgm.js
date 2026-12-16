/**
 * インディアンポーカーの BGM：ポーカーフェイス（二短調の、ハバネラ風の4拍子）
 * 選んだわけ：額の札が自分には見えない、腹の探り合い。マリンバが澄まして歌い、ギターとベースがラテンの跳ねで、とぼけた緊張感を出す
 * A は主題、A' はベルが合いの手を入れる。B は平行調（ヘ長調）に明るくなり、休憩の C はマリンバがゆっくり歌う
 * 戻りの A はストリングスが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `A4:2 D5:2 F5:4 A5:4 G5:2 F5:2 | G5:4 Bb5:2 D6:2 C6:4 Bb5:2 G5:2 |
                   E6:4 C#6:2 A5:2 G5:4 E5:2 C#5:2 | D5:6 F5:2 A5:4 r:4 |
                   D5:2 F5:2 Bb5:4 D6:4 C6:2 Bb5:2 | Bb5:4 G5:2 D5:2 G5:4 Bb5:2 D6:2 |
                   C#6:4 E6:4 D6:1 C#6:1 B5:2 A5:4 | D6:6 A5:2 F5:4 D5:4`;
    const CHORDS_A = 'Dm | Gm | A7 | Dm | Bb | Gm | A7 | Dm';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 D6:2 A5:2 | r:12 Bb5:2 G5:2 | r:12 E6:2 C#6:2 | r:8 F5:2 A5:2 D6:4 |
                    r:12 F6:2 D6:2 | r:12 D6:2 Bb5:2 | r:12 A5:2 E5:2 | r:8 A5:2 D5:2 r:4`;

    // ギターの刻み（3＋3＋2＋3＋3＋2 のハバネラ風）。ベースは根音と5度で跳ねる
    const COMP = 'x..x..x.x..x..x.';
    const BASS = 'R:3 r:1 R:2 5:2 R:3 r:1 5:2 R:2';
    const BEAT = {
        kick: repeat('x..x..x.x..x..x.', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const indian = {
        title: 'ポーカーフェイス',
        tags: ['緊張感', 'おしゃれ'],
        genre: 'ハバネラ風（ラテン）',
        melody: ['lead'],
        bpm: 104,
        gain: 0.09,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.85, pan: -0.1, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, strum: 0.012, volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースとギターだけ。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | Gm | A7',
                guitar: COMP,
                bass: BASS,
                drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後にスネアで B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                bell: ANSWER,
                guitar: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：ヘ長調に明るくなり、A7 で休憩へ
            B: {
                chords: 'F | C | Dm | Bb | Gm | C7 | F | A7',
                lead: `C6:4 A5:2 F5:2 A5:4 C6:4 | E6:4 D6:2 C6:2 G5:4 E5:4 | F5:4 A5:4 D6:4 A5:2 F5:2 | D6:4 Bb5:4 F5:4 D5:4 |
                       G5:4 Bb5:4 D6:4 Bb5:4 | E6:4 C6:2 G5:2 Bb5:4 G5:4 | A5:4 C6:4 F5:4 A5:2 C6:2 | E6:4 C#6:4 A5:4 E5:4`,
                guitar: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：ベルを抜き、マリンバがゆっくり歌う。刻みは半分に
            C: {
                chords: 'Dm | Bb | Gm | A7',
                lead: 'A5:8 F5:8 | D5:8 F5:8 | G5:8 Bb5:8 | E5:12 r:4',
                guitar: 'x.....x...x.....',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 4, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A3: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                guitar: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('indian-poker', { songs: { indian } });
})();
