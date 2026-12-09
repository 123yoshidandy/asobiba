/**
 * カルキュレーションの BGM：そろばんの午後（ト長調・軽やかなマリンバのボサノヴァ風）
 * 選んだわけ：数を数えて札を積むゲームなので、珠をはじくようなマリンバの粒立ちで、考える邪魔にならない軽い拍
 * A は主題、A' は終わりを上へ開いて B へ。B は Cmaj7 から巡り、休憩の C はマリンバを抜いてビブラフォンだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em7 | Cmaj7 | D7 | G | Em7 | Am7 | D7';
    // 主題（8小節）。長い音は和音の音に置く
    const THEME_HEAD = `B4:2 D5:2 G5:4 D5:4 B4:4 | E5:4 G5:4 B4:4 D5:4 | G5:6 E5:2 E5:8 | A4:4 D5:4 F#5:4 A5:4 |
                        B4:4 D5:4 G5:8 | G5:4 E5:4 D5:4 B4:4 | C5:4 E5:4 A5:4 G5:4`;
    const THEME = `${THEME_HEAD} | F#5:6 D5:2 A4:8`;
    // A' の終わり：D から上へ開いて、B の Cmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | D5:4 F#5:4 A5:8`;
    // A' の合いの手：マリンバが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:16 | r:16 | r:8 D6:4 C6:4 | r:16 | r:16 | r:16 | r:8 A5:4 C6:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const abacus = {
        title: 'そろばんの午後',
        tags: ['軽やか', 'おしゃれ'],
        genre: 'ジャズ・ブルース',
        melody: ['lead'],
        bpm: 108,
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
            // イントロ：エレピとベースだけ。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em7 | Am7 | D7',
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
            // B：Cmaj7 から巡り、D7 で休憩へ
            B: {
                chords: 'Cmaj7 | D7 | Bm7 | Em7 | Am7 | D7 | Gmaj7 | D7',
                lead: `E5:6 G5:2 B5:8 | A5:4 F#5:4 D5:8 | D5:4 F#5:4 A5:8 | G5:6 E5:2 B4:8 |
                       C5:4 E5:4 A4:4 C5:4 | A4:4 D5:4 F#5:8 | B4:6 D5:2 D5:8 | A4:4 C5:4 D5:8`,
                keys: 'x-----x-----x---',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：マリンバと太鼓を抜き、ビブラフォンがゆっくり歌う。D7 で頭の G へ戻る
            C: {
                chords: CHORDS_A,
                vibes: `D5:8 B4:8 | E5:12 G5:4 | E5:8 G5:8 | F#5:12 A5:4 | D5:8 B4:8 | G5:12 E5:4 | A5:8 E5:8 | F#5:8 D5:8`,
                keys: 'x---------------',
                bass: 'R:12 5:4',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('calculation', { songs: { abacus } });
})();
