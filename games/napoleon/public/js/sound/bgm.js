/**
 * ナポレオンの BGM：絵札の行進（ニ長調・4拍子の行進曲）
 * 選んだわけ：ナポレオンの名にふさわしい、胸を張って進む行進曲。ブラスの主題に、アコーディオンのズンチャッ、小太鼓を重ねる
 * A は主題、A' は弦が支える。B は G から巡って、高く歌う。休憩の C はフルートだけが歌い、太鼓を弱める
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。付点のリズムで進み、D・G・A の構成音へ置く
    const THEME = `D5:6 D5:2 F#5:4 A5:4 | B5:6 A5:2 G5:4 B5:4 | A5:6 F#5:2 D5:4 F#5:4 | E5:8 A5:4 E5:4 |
                   D5:6 D5:2 F#5:4 A5:4 | B5:6 D6:2 B5:4 A5:4 | G5:4 B5:4 D6:4 B5:4 | C#6:8 E6:4 A5:4`;
    // A' の終わり：A で伸ばして、B の G へ
    const THEME_TURN = `D5:6 D5:2 F#5:4 A5:4 | B5:6 A5:2 G5:4 B5:4 | A5:6 F#5:2 D5:4 F#5:4 | E5:8 A5:4 E5:4 |
                        D5:6 D5:2 F#5:4 A5:4 | B5:6 D6:2 B5:4 A5:4 | G5:4 B5:4 D6:4 B5:4 | C#6:12 r:4`;
    const CHORDS_A = 'D | G | D | A | D | Bm | G | A';

    // A' の弦：和音の3度と5度を、伸ばして支える
    const STRINGS = `F#4:16 | D5:16 | A4:16 | E5:16 | F#4:16 | F#5:16 | D5:16 | E5:16`;

    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x.x.', 8, '|'), hat: repeat('o.o.o.o.o.o.o.o.', 8, '|') };

    const march = {
        title: '絵札の行進',
        tags: ['明るい', '軽快'],
        genre: '行進曲',
        melody: ['lead'],
        bpm: 112,
        gain: 0.11,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'brass', volume: 1.0, pan: -0.05, reverb: 0.2, delay: 0.06 },
            flute: { instrument: 'flute', volume: 0.4, pan: 0.1, reverb: 0.3, delay: 0.1 },
            strings: { instrument: 'strings', volume: 0.45, pan: 0.2, reverb: 0.3 },
            keys: { instrument: 'accordion', mode: 'chords', center: 'D4', voices: 3, volume: 0.9, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 320, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'acoustic', mode: 'drums', volume: 0.9, levels: { hat: 0.35, kick: 0.5, snare: 0.5 } }
        },
        sections: {
            // イントロ：小太鼓とベース、アコーディオンから。A の和音で主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | G | A | A',
                keys: COMP,
                bass: BASS,
                drums: { snare: repeat('x.x.x.x.x.x.x.xx', 4, '|'), kick: repeat('x.......x.......', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が支え、A で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                strings: STRINGS,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // B：G から巡って、高く歌う
            B: {
                chords: 'G | D/F# | Em | A | G | D | A | A',
                lead: `B5:8 D6:4 B5:4 | A5:8 F#5:4 A5:4 | G5:8 B5:4 E6:4 | E6:8 C#6:4 A5:4 |
                       D6:8 B5:4 G5:4 | F#5:8 A5:4 D6:4 | C#6:8 E6:4 C#6:4 | E6:12 r:4`,
                strings: `D5:16 | A4:16 | G4:16 | C#5:16 | D5:16 | A4:16 | E5:16 | E5:16`,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // 休憩：フルートだけが歌い、太鼓を弱める。A で頭の D へ戻る
            C: {
                chords: 'Bm | G | D | A | Bm | G | A | A',
                flute: `F#5:8 D5:8 | B5:8 G5:8 | A5:8 F#5:8 | E5:8 C#5:8 |
                        D5:8 F#5:8 | G5:8 B5:8 | A5:8 C#6:4 E6:4 | E6:16`,
                keys: '..x.......x.....',
                bass: 'R:8 5:8',
                drums: { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('napoleon', { songs: { march } });
})();
