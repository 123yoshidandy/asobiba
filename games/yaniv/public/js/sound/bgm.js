/**
 * ヤニブの BGM：ヤニブの夜市（ニ短調・4拍子で、弾むクレズマー風）
 * 選んだわけ：ヤニブはイスラエル生まれのトランプなので、市場の夜に楽団が奏でるような、ニ短調（A7 から D へ戻る響き）の弾む旋律にした
 * A はクラリネットの主題、A' はアコーディオンの合いの手が入る。B は変ロ長調（Bb・F）へ明るく開き、休憩の C はアコーディオンだけがゆっくり歌って太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。Dm と A7 の構成音を、細かく弾ませる
    const THEME_HEAD = `D5:2 F5:2 A5:2 D6:2 C#6:4 A5:4 | F5:2 A5:2 D6:2 F6:2 E6:8 | E6:4 C#6:4 A5:4 G5:2 A5:2 | D6:8 A5:4 F5:4 |
                        Bb5:2 D6:2 G6:2 D6:2 Bb5:4 G5:4 | A5:2 D6:2 F6:2 D6:2 A5:4 F5:4 | E6:2 D6:2 C#6:2 D6:2 E6:4 G6:4`;
    const THEME = `${THEME_HEAD} | D6:12 A5:4`;
    // A' の終わり：A7 の E で伸ばして、B の変ロ長調へ
    const THEME_TURN = `${THEME_HEAD} | E6:8 C#6:8`;
    const CHORDS_A = 'Dm | Dm | A7 | Dm | Gm | Dm | A7 | Dm';

    // A' のアコーディオン：主題が伸ばしている所に、短く答える
    const ACC_ANSWER = `r:16 | r:12 A5:2 D6:2 | r:16 | r:12 F5:2 A5:2 |
                        r:16 | r:12 D5:2 F5:2 | r:16 | r:12 C#6:4`;

    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const yaniv = {
        title: 'ヤニブの夜市',
        tags: ['軽快', '神秘的'],
        genre: 'クレズマー',
        melody: ['lead'],
        bpm: 124,
        swing: 0.06,
        swingUnit: 2,
        gain: 0.125,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.14, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.58, pan: -0.06, attack: 0.04, release: 0.2, vibrato: 5, reverb: 0.25, delay: 0.08 },
            acc: { instrument: 'accordion', volume: 0.6, pan: 0.25, attack: 0.04, release: 0.2, reverb: 0.3, delay: 0.12 },
            keys: { instrument: 'accordion', mode: 'chords', center: 'D4', voices: 3, volume: 0.6, pan: 0.2, cutoff: 2200, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.5, volume: 0.85, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.45, kick: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：アコーディオンの和音とベースだけ。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Dm | Gm | A7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：アコーディオンが答え、A7 の E で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                acc: ACC_ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：変ロ長調へ開き、A7 で止まる
            B: {
                chords: 'Bb | F | Gm | A7 | Bb | F | A7 | A7',
                lead: `D6:4 F6:4 D6:4 Bb5:4 | C6:4 A5:4 F5:4 A5:4 | D6:4 Bb5:4 G5:4 D6:4 | E6:8 C#6:4 A5:4 |
                       F6:4 D6:4 Bb5:4 D6:4 | A5:4 C6:4 F6:4 C6:4 | E6:4 G6:4 E6:4 C#6:4 | E6:8 r:8`,
                keys: '..x...x...x...x.',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：クラリネットを抜き、アコーディオンがゆっくり歌う。太鼓も抜く。A7 で頭の Dm へ戻る
            C: {
                chords: 'Dm | Gm | A7 | Dm | Bb | Gm | A7 | A7',
                acc: `A5:8 F5:4 A5:4 | Bb5:8 D6:4 Bb5:4 | C#6:8 E6:4 C#6:4 | D6:12 r:4 |
                      D6:8 F6:4 D6:4 | G5:4 Bb5:4 D6:8 | E6:8 C#6:4 A5:4 | E6:8 G5:4 A5:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('yaniv', { songs: { yaniv } });
})();
