/**
 * クリベッジの BGM：ペグの歌（ト長調・4拍子で、軽く跳ねる）
 * 選んだわけ：酒場や食卓で、ペグを進めながら点を数え合うゲームなので、マリンバの主題とビブラフォンの短い合いの手で、素朴で軽い雰囲気にした
 * A は主題、A' はビブラフォンが答える。B は C から D・Bm へ巡って G に戻る。休憩の C はビブラフォンだけが歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の構成音の上で、軽く歌う
    const THEME_HEAD = `B5:6 D6:2 B5:4 G5:4 | G5:4 B5:4 E6:6 B5:2 | E6:6 C6:2 G5:4 E5:4 | A5:4 D6:4 F#6:4 D6:4 |
                        D6:6 B5:2 G5:4 B5:4 | E6:4 B5:4 G5:4 B5:4 | C6:4 E6:4 G5:4 C6:4`;
    const THEME = `${THEME_HEAD} | D6:8 A5:4 F#5:4`;
    // A' の終わり：A で伸ばして、B の C へ
    const THEME_TURN = `${THEME_HEAD} | D6:8 B5:4 A5:4`;
    const CHORDS_A = 'G | Em | C | D | G | Em | C | D';

    // A' のビブラフォン：主題が伸ばしている所に、短く答える
    const VIBES_ANSWER = `r:16 | r:8 B5:4 G5:4 | r:16 | r:8 F#5:4 A5:4 |
                          r:16 | r:8 G5:4 E5:4 | r:16 | r:12 A5:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const peg = {
        title: 'ペグの歌',
        tags: ['軽快', '明るい'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 108,
        swing: 0.12,
        swingUnit: 2,
        gain: 0.137,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.14, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.08, reverb: 0.22, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.8, pan: 0.25, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.6, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.45, kick: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。D で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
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
            // A'：ビブラフォンが答え、D で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: VIBES_ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：C から D・Bm へ巡って、G で落ち着く
            B: {
                chords: 'C | D | Bm | Em | C | D | G | D',
                lead: `G5:4 C6:4 E6:4 C6:4 | A5:4 D6:4 A5:4 F#5:4 | B5:4 D6:4 F#6:4 D6:4 | G5:4 B5:4 E6:8 |
                       E6:4 G5:4 C6:4 E6:4 | F#6:4 D6:4 A5:4 D6:4 | B5:4 D6:4 G5:8 | A5:8 F#5:4 A5:4`,
                keys: 'x-------x---x---',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。太鼓も抜く。D から頭の G へ戻る
            C: {
                chords: 'Em | C | G | D | Em | C | D | D',
                vibes: `B5:16 | G5:8 E5:8 | D6:16 | A5:8 F#5:8 |
                        G5:8 B5:8 | E5:8 G5:8 | A5:8 F#5:8 | A5:8 D6:4 A5:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('cribbage', { songs: { peg } });
})();
