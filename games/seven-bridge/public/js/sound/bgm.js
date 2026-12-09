/**
 * セブンブリッジの BGM：七つの橋（ト長調・4拍子で、軽く跳ねる）
 * 選んだわけ：手札を組んで橋をかけていくラミー系なので、軽く跳ねる拍に、はじく弦の主題を橋のように渡していく
 * A は主題、A' は鈴が答える。B は C から D へ巡って G に戻る。休憩の C はビブラフォンだけが歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。ソ・シ・レを中心に、和音の構成音へ置く
    const THEME_HEAD = `D5:4 G5:4 B5:4 A5:4 | G5:6 E5:2 B5:8 | C6:4 B5:4 G5:4 E5:4 | A5:6 F#5:2 D5:8 |
                        B5:4 D6:4 B5:4 G5:4 | G5:4 B5:4 D6:4 B5:4 | A5:4 C6:4 A5:4 E5:4`;
    const THEME = `${THEME_HEAD} | F#5:4 A5:4 D6:4 A5:4`;
    // A' の終わり：D で伸ばして、B の C へ
    const THEME_TURN = `${THEME_HEAD} | D6:8 A5:8`;
    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';

    // A' の鈴：主題が伸ばしている所に、短く答える
    const BELL = `r:16 | r:8 B6:4 D6:4 | r:16 | r:8 F#6:4 A5:4 |
                  r:16 | r:8 G6:4 B5:4 | r:16 | r:12 A5:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const bridge = {
        title: '七つの橋',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 108,
        swing: 0.14,
        swingUnit: 2,
        gain: 0.137,
        reverb: { seconds: 1.5, tone: 0.5 },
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
            // A'：鈴が答え、D で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: BELL,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：C から D へ巡って、G に落ち着く
            B: {
                chords: 'C | D | Bm | Em | Am | D | G | G',
                lead: `E5:4 G5:4 C6:4 G5:4 | F#5:4 A5:4 D6:4 A5:4 | D5:4 F#5:4 B5:4 F#5:4 | E5:4 G5:4 B5:4 G5:4 |
                       C6:4 A5:4 E5:4 A5:4 | D6:4 A5:4 F#5:4 A5:4 | B5:8 G5:4 D5:4 | G5:8 r:8`,
                keys: 'x-------x---x---',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：弦を抜き、ビブラフォンがゆっくり歌う。太鼓も抜く。D で頭の G へ戻る
            C: {
                chords: 'Em | C | G | D | Em | C | D | D',
                vibes: `B5:16 | G5:8 E5:8 | D6:16 | A5:8 F#5:8 |
                        G5:8 B5:8 | E5:8 C6:8 | A5:8 D6:8 | F#5:8 A5:4 D6:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('seven-bridge', { songs: { bridge } });
})();
