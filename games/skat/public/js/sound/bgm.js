/**
 * スカートの BGM：ビアホールのポルカ（ト長調の2拍子で、アコーディオンが跳ねる）
 * 選んだわけ：ドイツ生まれのトランプ遊びに、酒場で踊るような、軽くて賑やかなポルカ
 * 2拍子なので、1小節は8ステップ（16分音符8個）。1拍目にベースの根音、2拍目に5度、その裏拍に和音を刻む（ウンパ・ウンパ）
 * A' はクラリネットが対旋律で寄り添い、B はハ長調へ移って明るく歌う。休憩の C はビブラフォンが和音の音を伸ばし、A'' で主題に戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（16小節）：和音は CHORDS_A。長い音は和音の構成音にして、経過音は短く
    const THEME_HEAD = `B4:2 D5:2 G5:2 D5:2 | B5:4 A5:2 G5:2 | F#5:2 A5:2 D6:2 A5:2 | B5:4 G5:4 |
                        B4:2 D5:2 G5:2 D5:2 | E5:2 G5:2 C6:4 | B5:2 A5:2 F#5:2 A5:2 | G5:4 D5:4 |
                        B4:2 D5:2 G5:2 B5:2 | B5:4 G5:2 E5:2 | C6:4 A5:2 E5:2 | F#5:2 A5:2 D6:4 |
                        D6:2 B5:2 G5:2 B5:2 | C6:2 G5:2 E5:2 G5:2 | A5:2 F#5:2 A5:2 C6:2`;
    const THEME = `${THEME_HEAD} | B5:4 G5:4`;
    // A' の終わり：G7 の和音で、B の C へ
    const THEME_TURN = `${THEME_HEAD} | D6:2 B5:2 G5:2 F5:2`;
    // A'' の終わり：D7 の和音で、頭の G へ戻る
    const THEME_BACK = `${THEME_HEAD} | A5:2 F#5:2 A5:2 C6:2`;
    const CHORDS_A = 'G | G | D7 | G | G | C | D7 | G | G | Em | Am | D7 | G | C | D7';

    // B の主題（16小節、ハ長調）
    const THEME_B = `E5:2 G5:2 C6:2 G5:2 | C6:4 B5:2 C6:2 | D6:2 B5:2 G5:2 B5:2 | F5:2 G5:2 B5:4 |
                     C6:2 B5:2 C6:2 E5:2 | A5:4 C6:2 A5:2 | B5:2 G5:2 D5:2 G5:2 | C6:4 G5:4 |
                     E5:2 E5:2 G5:2 C6:2 | C6:2 B5:2 A5:2 E5:2 | D5:2 F5:2 A5:2 C6:2 | B5:4 G5:2 B5:2 |
                     C6:2 G5:2 E5:2 G5:2 | F5:2 A5:2 C6:4 | C6:2 A5:2 E5:2 A5:2 | A5:2 F#5:2 A5:2 C6:2`;
    const CHORDS_B = 'C | C | G7 | G7 | C | F | G7 | C | C | Am | Dm7 | G7 | C | F | Am | D7';

    // A' のクラリネット：和音の3度か5度を、ゆったり重ねる
    const CLARINET = `D5:8 | G5:8 | A5:8 | B5:8 | D5:8 | E5:8 | F#5:8 | G5:8 |
                      D5:8 | E5:8 | E5:8 | F#5:8 | D5:8 | E5:8 | F#5:8 | D5:8`;

    // C（休憩）のビブラフォン：和音の構成音を、長く伸ばす
    const VIBES = `D5:8 | B5:8 | A5:8 | G5:8 | B5:4 D6:4 | C6:8 | A5:8 | G5:8 |
                   B5:8 | G5:8 | E5:4 A5:4 | F#5:8 | D6:8 | E5:8 | A5:8`;

    const BASS = 'R:4 5:4';
    const OFFBEAT = '..x...x.';
    const KICK = repeat('x...x...', 16, '|');
    const HAT = repeat('..x...x.', 16, '|');

    const polka = {
        title: 'ビアホールのポルカ',
        tags: ['軽快', '明るい'],
        genre: 'ポルカ',
        melody: ['lead'],
        bpm: 120,
        stepsPerBar: 8,
        gain: 0.125,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.12, tone: 2400, reverb: 0.15 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'accordion', volume: 1.15, pan: -0.05, reverb: 0.2, delay: 0.05 },
            clarinet: { instrument: 'clarinet', volume: 0.3, pan: 0.3, attack: 0.08, release: 0.2, vibrato: 5, reverb: 0.25 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.12 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, volume: 0.5, pan: 0.25, reverb: 0.12 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 320, envelope: 0.6, decay: 0.3, sustain: 0.5, release: 0.06, volume: 0.4, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 6500, levels: { kick: 0.5, hat: 0.35 } }
        },
        sections: {
            // イントロ：ベースとギターの刻みだけ。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | C | G | D7',
                guitar: OFFBEAT,
                bass: BASS
            },
            A: {
                chords: CHORDS_A + ' | G',
                lead: THEME,
                guitar: OFFBEAT,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // A'：クラリネットが対旋律で寄り添い、G7 で B の C へ
            A2: {
                label: "A'",
                chords: CHORDS_A + ' | G7',
                lead: THEME_TURN,
                clarinet: CLARINET,
                guitar: OFFBEAT,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // B：ハ長調。ドラムは半分に
            B: {
                chords: CHORDS_B,
                lead: THEME_B,
                guitar: OFFBEAT,
                bass: BASS,
                drums: { kick: repeat('x.......', 16, '|'), hat: HAT }
            },
            // 休憩：アコーディオンを休ませ、ビブラフォンが歌う。D7 で頭の G へ
            C: {
                chords: CHORDS_A + ' | D7',
                vibes: `${VIBES} | A5:8`,
                guitar: '..x.....',
                bass: 'R:8',
                drums: { hat: repeat('..x...x.', 16, '|') }
            },
            // A''：主題に戻り、D7 で頭の G へ
            A3: {
                label: "A''",
                chords: CHORDS_A + ' | D7',
                lead: THEME_BACK,
                clarinet: CLARINET,
                guitar: OFFBEAT,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('skat', { songs: { polka } });
})();
