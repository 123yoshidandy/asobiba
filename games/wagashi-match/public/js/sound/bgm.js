/**
 * 和菓子ならべの BGM：茶屋の午後（ニ長調・はじく弦の穏やかな曲）
 * 選んだわけ：同じ種類を見つけて並べていく、手ざわりのやさしいパズルなので、箏のような弦の音と、五音の旋律にした。連鎖で盛り上がっても邪魔をしないよう、拍はあまり主張しない
 * A は主題、A' はベルが合いの手を入れて B へ。B は Bm7 から巡ってストリングスが支え、休憩の C は弦を抜いてベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Dmaj7 | Bm7 | G | A7 | F#m7 | Bm7 | Em7 | A7';
    // 主題（8小節）。長い音は和音の音に置く
    const THEME_HEAD = `F#5:4 A5:4 D6:8 | B5:6 A5:2 F#5:8 | G5:4 B5:4 D6:8 | C#6:6 A5:2 E5:8 |
                        F#5:4 A5:4 C#6:4 A5:4 | B5:4 D6:4 B5:8 | G5:4 B5:4 E5:4 G5:4`;
    const THEME = `${THEME_HEAD} | A5:8 E5:4 C#5:4`;
    // A' の終わり：A から B・C# へ上がって、頭の D へ
    const THEME_TURN = `${THEME_HEAD} | A5:8 B5:4 C#6:4`;
    // A' の合いの手：弦が伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:8 D6:4 B5:4 | r:16 | r:8 E6:4 C#6:4 | r:16 | r:8 D6:4 F#5:4 | r:16 | r:16`;

    const COMP = 'x-------x---x---';
    const BASS = 'R:8 5:4 R:4';
    const BEAT = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('....o.......o...', 8, '|') };

    const tea = {
        title: '茶屋の午後',
        tags: ['落ち着いた', 'やさしい'],
        genre: '箏とベル',
        melody: ['lead'],
        bpm: 88,
        gain: 0.11,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.682, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', volume: 0.7, pan: -0.06, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.32, pan: 0.25, reverb: 0.35, delay: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.42, pan: 0.2, reverb: 0.22 },
            pad: { instrument: 'strings', mode: 'chords', center: 'B3', voices: 3, volume: 0.2, pan: -0.2, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.48, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, cutoff: 7000, levels: { hat: 0.4, kick: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dmaj7 | Bm7 | G | A7',
                keys: COMP,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Bm7 から巡り、ストリングスが薄く支える。A7 で休憩へ
            B: {
                chords: 'Bm7 | Em7 | A7 | Dmaj7 | G | Em7 | F#m7 | A7',
                lead: `D6:6 B5:2 F#5:8 | G5:4 B5:4 E6:8 | C#6:6 A5:2 E5:8 | F#5:4 A5:4 C#6:4 A5:4 |
                       B5:6 D6:2 B5:8 | G5:4 B5:4 D6:4 B5:4 | A5:6 C#6:2 F#5:8 | E5:4 G5:4 C#6:8`,
                keys: 'x-----x-----x---',
                pad: 'x---------------',
                bass: BASS,
                drums: { ...BEAT, hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：弦と太鼓を抜き、ベルがゆっくり歌う。A7 で頭の Dmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                bell: `A5:8 F#5:8 | B5:12 F#5:4 | G5:8 B5:8 | E5:12 A5:4 | C#6:8 A5:8 | B5:12 D6:4 | E5:8 B5:8 | C#6:12 E5:4`,
                keys: 'x---------------',
                pad: 'x---------------',
                bass: 'R:12 5:4'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('wagashi-match', { songs: { tea } });
})();
