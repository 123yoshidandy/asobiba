/**
 * ベジークの BGM：サロンのワルツ（ニ長調の3拍子で、ピアノが歌う）
 * 選んだわけ：フランス生まれの古典的なトランプ遊びに、サロンで流れるような、やわらかなワルツ
 * 1拍目にベース、2・3拍目にギターが刻む。A' はフルートが寄り添い、B はト長調へ寄り道して和音を巡る。
 * 休憩の C は、ピアノを休ませてフルートがゆったり歌い、ストリングスが和音を伸ばす
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節、3拍子）：D | Bm | G | A7 | D | F#m | Em7 | A7
    const THEME_HEAD = `A5:6 F#5:2 A5:4 | B5:4 D6:4 B5:4 | G5:6 B5:2 D6:4 | C#6:8 A5:4 |
                        F#5:4 A5:4 D6:4 | C#6:6 A5:2 F#5:4 | E5:4 G5:4 B5:4`;
    const THEME = `${THEME_HEAD} | G5:4 E5:4 A5:4`;
    // A' の終わり：A7 の和音をのぼって、B の G へ
    const THEME_TURN = `${THEME_HEAD} | A5:4 C#6:4 E6:4`;
    const CHORDS_A = 'D | Bm | G | A7 | D | F#m | Em7 | A7';

    const BASS = 'R:4 r:8';
    const GUITAR = '....x...x...';
    const KICK = repeat('x...........', 8, '|');
    const HAT = repeat('....x...x...', 8, '|');

    const salon = {
        title: 'サロンのワルツ',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ワルツ',
        melody: ['lead'],
        bpm: 112,
        stepsPerBar: 12,
        gain: 0.071,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.85, pan: -0.06, reverb: 0.25, delay: 0.08 },
            flute: { instrument: 'flute', volume: 0.4, pan: 0.2, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: 0.1, reverb: 0.3 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, volume: 0.62, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.45, volume: 1, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, cutoff: 6000, levels: { kick: 0.55, hat: 0.3 } }
        },
        sections: {
            // イントロ：ギターとベースから。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | G | D | A7',
                guitar: GUITAR,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // A'：フルートが和音の高い音で寄り添い、A7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                flute: 'F#6:12 | D6:12 | B5:12 | E6:12 | A5:12 | A5:12 | G5:12 | G5:6 C#6:6',
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // B：ト長調へ寄り道して和音を巡り、A7 で C へ
            B: {
                chords: 'G | D/F# | Em | A7 | Bm | G | A | A7',
                lead: `B5:6 D6:2 G6:4 | F#6:6 D6:2 A5:4 | G5:4 B5:4 E6:4 | E6:8 C#6:4 |
                       D6:4 B5:4 F#5:4 | G5:4 B5:4 D6:4 | E6:6 C#6:2 A5:4 | A5:4 G5:4 E5:4`,
                strings: 'hold',
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: repeat('x.......x...', 8, '|'), hat: HAT }
            },
            // 休憩：ピアノとドラムを抜き、フルートがゆったり歌う。A7 で頭の D へ戻る
            C: {
                chords: 'D | A | Bm | F#m | G | D/F# | Em | A7',
                flute: 'A5:12 | C#6:12 | D6:6 B5:6 | C#6:6 A5:6 | B5:12 | A5:6 F#5:6 | G5:8 B5:4 | E5:4 G5:4 A5:4',
                strings: 'hold',
                guitar: '....x...x...',
                bass: 'R:12'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'A2']
    };

    Sound.register('bezique', { songs: { salon } });
})();
