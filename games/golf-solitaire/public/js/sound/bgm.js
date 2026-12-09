/**
 * ゴルフの BGM（クロンダイク・トライピークスと同じ曲）：午後の談話室（ヘ長調・ゆったりしたラウンジ）
 * 選んだわけ：1人で考えながら札を並べるゲームなので、急がせない、落ち着いたピアノとエレピ
 * A は主題、A' はビブラフォンが合いの手を入れて B へ。B は Bbmaj7 から巡り、休憩の C はピアノを抜いてビブラフォンだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Fmaj7 | Dm7 | Gm7 | C7 | Am7 | Dm7 | Gm7 | C7';
    // 主題（8小節）。長い音は和音の音か 9th に置く（maj7 の上では根音を避ける）
    const THEME_HEAD = `A4:4 C5:4 E5:6 D5:2 | F5:6 E5:2 D5:4 A4:4 | Bb4:4 D5:4 F5:6 D5:2 | E5:8 G4:4 Bb4:4 |
                        C5:4 E5:4 G5:6 E5:2 | F5:6 D5:2 A4:8 | Bb4:4 A4:2 G4:2 D5:8`;
    const THEME = `${THEME_HEAD} | C5:6 D5:2 E5:4 G5:4`;
    // A' の終わり：E から C へ下りて、B の Bbmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | E5:8 C5:8`;
    // A' の合いの手：ピアノが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:16 | r:16 | r:8 C6:4 Bb5:4 | r:16 | r:8 F5:4 D5:4 | r:16 | r:8 G5:4 Bb5:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const parlor = {
        title: '午後の談話室',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ジャズ・ブルース',
        melody: ['lead'],
        bpm: 96,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.108,
        reverb: { seconds: 1.9, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.007, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.58, pan: -0.08, decay: 0.8, brightness: 0.8, reverb: 0.22, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.5, pan: 0.22, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.48, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.3, cutoff: 8000, levels: { hat: 0.5, kick: 0.45, snare: 0.35, swish: 0.6 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Fmaj7 | Dm7 | Gm7 | C7',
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
                chords: 'Bbmaj7 | C7 | Am7 | Dm7 | Bbmaj7 | C7 | Fmaj7 | C7',
                lead: `D5:6 F5:2 A5:8 | G5:6 E5:2 C5:8 | C5:4 E5:4 A5:8 | F5:6 E5:2 D5:8 |
                       D5:4 F5:4 A5:4 F5:4 | G5:8 E5:4 D5:4 | C5:6 A4:2 E5:8 | D5:4 E5:4 G5:8`,
                keys: 'x-----x-----x---',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：ピアノと太鼓を抜き、ビブラフォンがゆっくり歌う。C7 で頭の Fmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                vibes: `A5:8 E5:8 | F5:12 A5:4 | D5:8 F5:8 | E5:12 G5:4 | G5:8 E5:8 | F5:12 D5:4 | D5:8 Bb5:8 | G5:8 E5:8`,
                keys: 'x---------------',
                bass: 'R:12 5:4',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('golf-solitaire', { songs: { parlor } });
})();
