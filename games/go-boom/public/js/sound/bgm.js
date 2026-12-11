/**
 * ゴー・ブーム の BGM：ブームのポルカ（ト長調の、弾むポルカ）
 * 選んだわけ：「ブーム！」と威勢よく、手札を出し合う陽気さに、アコーディオンのウンパと、跳ねるマリンバ
 * A は主題、A' は終わりを変えて B の Em へ。B は Em から巡って D7 で戻る。休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A は、ベルが主題の合間に合いの手を入れる
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `B4:2 D5:2 G5:4 D5:2 B4:2 D5:4 | C5:2 E5:2 G5:4 E5:2 C5:2 E5:4 |
                   D5:2 B4:2 G4:2 B4:2 D5:4 G5:4 | F#5:4 D5:4 A4:2 C5:2 D5:4 |
                   B4:2 D5:2 G5:4 B5:4 A5:2 G5:2 | E5:2 G5:2 C6:4 B5:2 A5:2 G5:4 |
                   A5:2 F#5:2 D5:4 C5:2 D5:2 F#5:4`;
    const THEME_END = 'G5:8 D5:4 B4:2 D5:2';
    // A' の終わり：Em へ上がる
    const THEME_TURN = 'B5:4 G5:4 D5:4 E5:2 G5:2';
    const CHORDS_A = 'G | C | G | D7 | G | C | D7 | G';

    // 戻りのベル：主題が伸ばしているところに、短く答える
    const ANSWER = 'r:12 G5:2 B5:2 | r:12 E6:4 | r:12 D6:4 | r:12 A5:4 | r:12 D6:4 | r:12 E6:4 | r:12 F#6:4 | r:16';

    // アコーディオン：2拍目と4拍目に和音（ウンパのパ）。ベースは1拍目と3拍目（ウン）
    const COMP = '....x-......x-..';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };

    const boompolka = {
        title: 'ブームのポルカ',
        tags: ['明るい', '軽快'],
        genre: 'ポルカ',
        melody: ['lead'],
        bpm: 136,
        swing: 0,
        gain: 0.095,
        reverb: { seconds: 1.3, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.08, decay: 0.7, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            accordion: { instrument: 'accordion', mode: 'chords', center: 'D4', voices: 3, volume: 1.0, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 1.0, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D7',
                accordion: COMP,
                bass: BASS,
                drums: { hat: repeat('..x...x...x...x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: `${THEME} | ${THEME_END}`,
                accordion: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：終わりを変えて、B の Em へ
            A2: {
                label: "A'",
                chords: 'G | C | G | D7 | G | C | D7 | Em',
                lead: `${THEME} | ${THEME_TURN}`,
                accordion: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Em から巡り、D7 で休憩へ
            B: {
                chords: 'Em | Am | D7 | G | Em | Am | D7 | D7',
                lead: `B4:4 E5:4 G5:4 B5:4 | A5:4 E5:4 C5:4 E5:4 |
                       F#5:4 A5:4 D5:4 C5:4 | B5:8 G5:4 D5:4 |
                       G5:2 B5:2 E5:4 B4:2 E5:2 G5:4 | C5:2 E5:2 A5:4 G5:2 E5:2 C5:4 |
                       D5:2 F#5:2 A5:4 C6:2 A5:2 F#5:4 | A5:8 F#5:4 D5:4`,
                accordion: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。D7 で頭の G へ戻る
            C: {
                chords: 'Cmaj7 | Bm7 | Am7 | D7 | Cmaj7 | Bm7 | Am7 | D7',
                vibes: `E5:8 G5:8 | D5:8 F#5:8 | C5:8 E5:8 | A5:8 F#5:4 D5:4 |
                        G5:8 E5:8 | F#5:8 B5:8 | E5:8 C5:8 | D5:4 F#5:4 A5:8`,
                accordion: '....x-......x-..',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ベルが合いの手を入れる
            A3: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: `${THEME} | ${THEME_END}`,
                bell: ANSWER,
                accordion: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('go-boom', { songs: { boompolka } });
})();
