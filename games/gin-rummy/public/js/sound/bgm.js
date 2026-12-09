/**
 * ジンラミーの BGM：ジンの夜（ハ長調・4拍子で、ゆったり跳ねる）
 * 選んだわけ：2人で向かい合って、手札をじっくり読み合うラミーなので、ピアノの主題とビブラフォンの短い合いの手で、静かな酒場のような雰囲気にした
 * A は主題、A' はビブラフォンが答える。B は F から G へ巡って C に戻る。休憩の C はビブラフォンだけが歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の構成音の上で、ゆったり歌う
    const THEME_HEAD = `E5:6 G5:2 C6:8 | A5:4 C6:4 E6:4 C6:4 | D6:6 A5:2 F5:8 | B5:4 D6:4 G5:8 |
                        E6:4 C6:4 G5:4 E5:4 | C6:6 A5:2 E5:8 | F5:4 A5:4 C6:4 A5:4`;
    const THEME = `${THEME_HEAD} | B5:8 D6:4 G5:4`;
    // A' の終わり：G で伸ばして、B の F へ
    const THEME_TURN = `${THEME_HEAD} | D6:8 B5:8`;
    const CHORDS_A = 'C | Am | Dm | G | C | Am | F | G';

    // A' のビブラフォン：主題が伸ばしている所に、短く答える
    const VIBES_ANSWER = `r:16 | r:8 E6:4 G5:4 | r:16 | r:8 D6:4 G5:4 |
                          r:16 | r:8 A5:4 E5:4 | r:16 | r:12 B5:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const gin = {
        title: 'ジンの夜',
        tags: ['落ち着いた', 'ラウンジ'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 92,
        swing: 0.2,
        swingUnit: 2,
        gain: 0.137,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.16, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', brightness: 0.7, volume: 0.72, pan: -0.08, reverb: 0.24, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.8, pan: 0.25, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.6, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.45, kick: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。G で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G',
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
            // A'：ビブラフォンが答え、G で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: VIBES_ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：F から G へ巡って、G で落ち着く
            B: {
                chords: 'F | Em | Dm | G | Am | F | G | G',
                lead: `A5:4 C6:4 F5:4 C6:4 | G5:4 B5:4 E6:4 B5:4 | F5:4 A5:4 D6:4 A5:4 | B5:8 G5:4 D5:4 |
                       C6:4 E6:4 C6:4 A5:4 | A5:4 C6:4 A5:4 F5:4 | D6:8 B5:4 G5:4 | B5:8 r:8`,
                keys: 'x-------x---x---',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンがゆっくり歌う。太鼓も抜く。G で頭の C へ戻る
            C: {
                chords: 'Am | F | C | G | Am | F | G | G',
                vibes: `E6:16 | C6:8 A5:8 | G5:16 | D6:8 B5:8 |
                        C6:8 E6:8 | A5:8 C6:8 | D6:8 B5:8 | G5:8 B5:4 D6:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('gin-rummy', { songs: { gin } });
})();
