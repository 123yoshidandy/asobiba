/**
 * 大富豪の BGM：縁側のトランプ（ハ長調・4拍子で、ゆったり弾む）
 * 選んだわけ：家族や友だちと卓を囲んで遊ぶトランプなので、のんびりした五音の節を、琴のようにはじく弦で
 * A は主題、A' は鈴が答える。B は F から巡って C に落ち着く。休憩の C はビブラフォンだけが歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。ドレミソラの五音を中心に、和音の構成音へ置く
    const THEME_HEAD = `E5:4 G5:4 A5:4 G5:4 | E5:6 D5:2 C5:8 | A5:4 C6:4 A5:4 G5:4 | G5:8 D5:4 E5:4 |
                        E5:4 G5:4 C6:4 A5:4 | G5:6 E5:2 C5:8 | D5:4 F5:4 A5:4 C6:4`;
    const THEME = `${THEME_HEAD} | B5:8 G5:4 D5:4`;
    // A' の終わり：G で伸ばして、B の F へ
    const THEME_TURN = `${THEME_HEAD} | B5:8 G5:8`;
    const CHORDS_A = 'C | Am | F | G | C | Am | Dm | G';

    // A' の鈴：主題が伸ばしている所に、短く答える
    const BELL = `r:16 | r:8 E6:4 G6:4 | r:16 | r:8 B5:4 D6:4 |
                  r:16 | r:8 E6:4 A6:4 | r:16 | r:12 D6:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const engawa = {
        title: '縁側のトランプ',
        tags: ['落ち着いた', '明るい'],
        genre: '和風',
        melody: ['lead'],
        bpm: 96,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.09,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.75, volume: 0.9, pan: -0.08, reverb: 0.22, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.15, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.4, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.5, kick: 0.5, snare: 0.4 } }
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
            // A'：鈴が答え、G で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: BELL,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：F から巡って、C に落ち着く
            B: {
                chords: 'F | G | Em | Am | Dm | G | C | C',
                lead: `C6:6 A5:2 F5:8 | D6:6 B5:2 G5:8 | B5:4 G5:4 E5:4 G5:4 | A5:8 E5:8 |
                       F5:4 A5:4 D6:4 A5:4 | B5:4 D6:4 B5:4 G5:4 | C6:8 G5:4 E5:4 | E5:8 r:8`,
                keys: 'x-------x---x---',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：弦を抜き、ビブラフォンがゆっくり歌う。太鼓も抜く。G で頭の C へ戻る
            C: {
                chords: 'Am | F | C | G | Am | F | G | G',
                vibes: `E5:16 | C5:8 A4:8 | G5:16 | D5:8 B4:8 |
                        A5:8 E5:8 | F5:8 C5:8 | D5:16 | G5:8 B5:4 D6:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('daifugo', { songs: { engawa } });
})();
