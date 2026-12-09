/**
 * カップルの BGM：ふたりのひるさがり（ヘ長調・マリンバとビブラフォンが呼び交わす、のんびりしたボサノヴァ風）
 * 選んだわけ：同じ数字の2枚を取っていくゲームなので、2つの楽器が寄り添って答え合う旋律。考える邪魔にならない、ゆったりした拍
 * A は主題、A' は終わりを上へ開いて B へ。B は Bbmaj7 から巡り、休憩の C はマリンバを抜いてビブラフォンだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'F | Dm7 | Bb | C7 | F | Dm7 | Gm7 | C7';
    // 主題（8小節）。長い音は和音の音に置く
    const THEME_HEAD = `A4:4 C5:4 F5:8 | D5:4 F5:4 A5:4 F5:4 | Bb4:4 D5:4 F5:8 | E5:4 G5:4 Bb4:4 C5:4 |
                        A4:4 C5:4 F5:8 | F5:4 D5:4 A4:4 D5:4 | G4:4 Bb4:4 D5:4 F5:4`;
    const THEME = `${THEME_HEAD} | G5:6 E5:2 C5:8`;
    // A' の終わり：C7 から上へ開いて、B の Bbmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | C5:4 E5:4 G5:8`;
    // A' の合いの手：マリンバが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:16 | r:16 | r:8 C6:4 Bb5:4 | r:16 | r:16 | r:16 | r:8 G5:4 Bb5:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const pair = {
        title: 'ふたりのひるさがり',
        tags: ['軽やか', 'おしゃれ'],
        genre: 'ジャズ・ブルース',
        melody: ['lead'],
        bpm: 100,
        swing: 0.08,
        swingUnit: 2,
        gain: 0.108,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.62, pan: -0.08, reverb: 0.22, delay: 0.1 },
            vibes: { instrument: 'vibes', volume: 0.5, pan: 0.22, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.46, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.3, cutoff: 8000, levels: { hat: 0.5, kick: 0.45, snare: 0.35, swish: 0.6 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'F | Dm7 | Gm7 | C7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ビブラフォンが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Bbmaj7 から巡り、C7 で休憩へ
            B: {
                chords: 'Bbmaj7 | C7 | Am7 | Dm7 | Gm7 | C7 | Fmaj7 | C7',
                lead: `D5:6 F5:2 A5:8 | G5:4 E5:4 C5:8 | E5:4 G5:4 A5:8 | F5:6 D5:2 A4:8 |
                       D5:4 F5:4 Bb4:4 D5:4 | E5:4 G5:4 C5:8 | A4:6 C5:2 E5:8 | G4:4 Bb4:4 C5:8`,
                keys: 'x-----x-----x---',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：マリンバと太鼓を抜き、ビブラフォンがゆっくり歌う。C7 で頭の F へ戻る
            C: {
                chords: CHORDS_A,
                vibes: `A4:8 C5:8 | D5:12 F5:4 | D5:8 F5:8 | E5:12 G5:4 | A5:8 F5:8 | D5:12 A4:4 | Bb4:8 D5:8 | G4:8 Bb4:8`,
                keys: 'x---------------',
                bass: 'R:12 5:4',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('couple', { songs: { pair } });
})();
