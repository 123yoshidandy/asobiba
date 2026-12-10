/**
 * チェッカーの BGM：昼下がりの遊戯室（フォーク調・ハ長調で、軽く弾むように）
 * 選んだわけ：木の盤に駒を並べて、のんびり指す昼下がり。素朴で明るく、考えごとの邪魔にならない
 * ギターが拍をそっと刻み、ベースが根音と5度を交互に踏む。ピアノが歌いやすい主題を、和音の音で長く置く
 * A' は終わりを C7 にして、ヘ長調へ開く B へ渡す。B は弦を足さず、ピアノの音域を少し下げて落ち着かせる
 * 休憩の C はピアノを抜き、フルートがひとりで歌う。最後は G7 で頭の C へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（前半7小節は A' でも同じ）。長い音は和音の音にし、経過音は短くする
    const THEME_HEAD = `E5:4 G5:4 C6:4 G5:4 | A5:6 G5:2 F5:4 A5:4 | G5:4 E5:4 G5:4 C6:4 | B5:6 A5:2 G5:8 |
                        C6:4 B5:2 A5:2 E5:4 A5:4 | A5:6 G5:2 F5:4 D5:4 | D6:4 B5:4 G5:4 D5:4`;
    const THEME = `${THEME_HEAD} | E5:12 r:4`;
    // A' の終わり：C7 で止めて、B の F へ
    const THEME_TURN = `${THEME_HEAD} | E5:4 G5:4 Bb5:4 G5:4`;
    const CHORDS_HEAD = 'C | F | C | G7 | Am | F | G7';
    const CHORDS_A = `${CHORDS_HEAD} | C`;
    const CHORDS_A2 = `${CHORDS_HEAD} | C7`;

    // B：ヘ長調の方へ開く。Am で落ち着き、G7 から C へ
    const CHORDS_B = 'F | G | Em | Am | Dm | G7 | C | G7';
    const SONG_B = `C6:6 A5:2 F5:4 A5:4 | B5:6 G5:2 D6:4 B5:4 | G5:4 B5:4 G5:4 E5:4 | A5:6 C6:2 E5:8 |
                    D6:4 A5:4 F5:4 A5:4 | B5:6 D6:2 G5:8 | E5:4 G5:4 C6:8 | D6:4 B5:4 G5:4 F5:4`;

    // 休憩：フルートがひとりで歌う。G7 で頭の C へ戻る
    const CHORDS_C = 'C | Am | F | G7 | C | Am | Dm | G7';
    const FLUTE_C = `E5:8 G5:8 | A5:8 C6:8 | A5:8 F5:8 | B5:12 D6:4 |
                     C6:8 G5:8 | E5:8 A5:8 | D6:8 A5:8 | B5:8 D6:8`;

    // ギターは拍をそっと刻み、ベースは根音と5度。ドラムは小さく（キックは半拍、リムは裏、シェイカーは8分）
    const STRUM = 'x...o...x...o...';
    const BASS = 'R:4 5:4 R:4 5:4';
    const KICK = repeat('x.......x.......', 8, '|');
    const RIM = repeat('....x.......x...', 8, '|');
    const SHAKER = repeat('x.o.x.o.x.o.x.o.', 8, '|');
    const DRUMS = { kick: KICK, shaker: SHAKER };
    const DRUMS_RIM = { ...DRUMS, rim: RIM };

    // フォーク調：ギターとピアノ、フルート
    const parlorfolk = {
        title: '昼下がりの遊戯室',
        tags: ['明るい', '落ち着いた'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 104,
        swing: 0.05,
        swingUnit: 2,
        gain: 0.108,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2000, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.08, decay: 0.8, brightness: 0.75, reverb: 0.22, delay: 0.08 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.42, pan: 0.18, breath: 0.06, vibrato: 10, reverb: 0.35, delay: 0.2 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, strum: 0.012, gate: 0.45, brightness: 0.4, volume: 0.62, pan: -0.25, reverb: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.36, pan: 0.22, warmth: 0.7, release: 0.4, reverb: 0.25 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 320, envelope: 0.5, decay: 0.4, sustain: 0.5, release: 0.1, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 7500, levels: { kick: 0.5, rim: 0.45, shaker: 0.3 } }
        },
        sections: {
            // イントロ：ギターとベースだけ。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | F | G7 | G7',
                guitar: STRUM,
                bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` },
                drums: { kick: repeat('x.......x.......', 4, '|'), shaker: repeat('x.o.x.o.x.o.x.o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: STRUM,
                bass: BASS,
                drums: DRUMS
            },
            // A'：リムが入り、エレピが和音を伸ばす。C7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                guitar: STRUM,
                keys: 'hold',
                bass: BASS,
                drums: DRUMS_RIM
            },
            // B：ヘ長調の方へ開く。エレピは続け、ベースは同じ
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                guitar: STRUM,
                keys: 'hold',
                bass: BASS,
                drums: DRUMS_RIM
            },
            // 休憩：ピアノを抜き、フルートがひとりで歌う。ギターは小節の頭だけ。G7 で頭の C へ戻る
            C: {
                chords: CHORDS_C,
                flute: FLUTE_C,
                guitar: 'x...............',
                bass: 'R:12 5:4',
                drums: { shaker: SHAKER }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('checkers', { songs: { parlorfolk } });
})();
