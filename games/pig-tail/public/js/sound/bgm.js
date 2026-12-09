/**
 * ブタのしっぽの BGM：くるくるしっぽ（ヘ長調の、はずむスイング）
 * 選んだわけ：輪をぐるぐるめくっていく手触りに、くるりと巻く短いフレーズと、跳ねるマリンバ
 * A は主題、A' はベルが合いの手を入れて B へ。B は B♭ から始めて巡り、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（7小節）。伸ばす音は和音の音に置く
    const THEME_HEAD = `A5:2 C6:2 A5:2 F5:2 A5:4 r:4 | D6:2 C6:2 A5:2 F5:2 D5:4 r:4 |
                        G5:2 A#5:2 D6:2 A#5:2 G5:4 r:4 | E5:2 G5:2 C6:2 G5:2 E5:4 r:2 G5:2 |
                        A5:2 C6:2 F6:2 C6:2 A5:4 F5:4 | D6:4 C6:2 A5:2 F5:4 A5:2 C6:2 |
                        D6:2 A#5:2 G5:2 A#5:2 E5:2 G5:2 A#5:2 C6:2`;
    const THEME = `${THEME_HEAD} | F5:6 r:2 C5:2 F5:2 A5:4`;
    // A' の終わり：C で止まり、B の B♭ へ上がる
    const THEME_TURN = `${THEME_HEAD} | F5:8 r:4 C5:2 D5:2`;
    const CHORDS_A = 'F | Dm7 | Gm7 | C7 | F | Dm7 | Gm7 C7 | F';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 C6:2 E6:2 | r:12 A5:2 C6:2 | r:12 D6:2 F6:2 | r:14 G6:2 |
                    r:16 | r:14 A5:2 | r:16 | r:8 A5:2 F5:2 r:4`;

    // ギター：裏拍を軽く刻む。ベースは表で根音と5度
    const COMP = '..x-..x-..x-..x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const curl = {
        title: 'くるくるしっぽ',
        tags: ['明るい', '軽快'],
        genre: 'スイング',
        melody: ['lead'],
        bpm: 108,
        swing: 0.12,
        swingUnit: 1,
        gain: 0.09,
        reverb: { seconds: 1.3, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.08, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.55, hat: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'F | Dm7 | Gm7 | C7',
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
            // B：B♭ から始めて巡り、C7 で休憩へ
            B: {
                chords: 'Bb | Bb | F | F | Gm7 | C7 | Am7 Dm7 | Gm7 C7',
                lead: `D6:4 F6:4 D6:2 A#5:2 D6:4 | F6:6 D6:2 A#5:4 r:4 | C6:4 A5:4 C6:2 F6:2 C6:4 | A5:6 F5:2 C5:4 r:4 |
                       D6:4 A#5:4 G5:4 A#5:4 | G5:4 C6:4 E6:4 C6:4 | C6:2 A5:2 E5:2 A5:2 D6:2 A5:2 F5:2 A5:2 | G5:2 A#5:2 D6:2 A#5:2 E5:2 G5:2 A#5:2 C6:2`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。C7 で頭の F へ戻る
            C: {
                chords: 'Dm7 | Gm7 | C7 | F | Dm7 | Gm7 | C7 | C7',
                vibes: `D5:8 F5:8 | G5:8 A#5:8 | E5:8 G5:8 | A5:12 r:4 |
                        A5:8 C6:8 | D6:8 A#5:8 | G5:8 E5:8 | G5:12 r:2 C6:2`,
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

    Sound.register('pig-tail', { songs: { curl } });
})();
