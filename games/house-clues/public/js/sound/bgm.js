/**
 * 手がかりの家の BGM：午後のお茶（ヘ長調の、のんびりした曲）
 * 選んだわけ：ご近所の家を1軒ずつ考える、くつろいだ時間に合うように。オカリナが歌い、ギターが軽く刻む
 */
(function () {
    const { repeat } = Sound;

    const THEME = `C5:4 F5:4 A5:8 | G5:8 E5:8 | F5:4 D5:4 Bb4:8 | A4:12 r:4 |
                   A4:4 C5:4 F5:8 | D5:8 F5:8 | E5:4 G5:4 C5:8 | F5:12 r:4`;
    const CHORDS = 'F | C | Bb | F | F | Dm | C7 | F';
    const COMP = 'x...x...x...x...';
    const BASS = 'R:8 5:8';
    const BEAT = { shaker: repeat('..x...x...x...x.', 8, '|'), kick: repeat('x...............', 8, '|') };

    const main = {
        title: '午後のお茶',
        tags: ['のんびり', 'あたたかい'],
        genre: 'アコースティック',
        melody: ['lead'],
        bpm: 86,
        gain: 0.1,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.007, velocity: 0.09 },
        parts: {
            lead: { instrument: 'ocarina', volume: 0.5, pan: -0.1, reverb: 0.25 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'C4', voices: 3, strum: 0.012, volume: 0.28, pan: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.65, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 0.5, levels: { kick: 0.25, shaker: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | F | C7 | C7', guitar: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, guitar: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Dm | Am | Bb | F | Gm | Dm | C7 | C7',
                lead: `F5:8 D5:8 | E5:8 C5:8 | D5:8 F5:8 | C5:12 r:4 |
                       Bb4:8 D5:8 | A4:8 F5:8 | E5:8 G5:8 | C5:12 r:4`,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: { label: 'しずかな区間', chords: CHORDS, guitar: COMP, bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'C']
    };

    Sound.register('house-clues', { songs: { teatime: main } });
})();
