/**
 * ギアの競走の BGM：直線の風（ホ短調の速い8ビート）
 * 選んだわけ：走っている感じを出しつつ、考える邪魔にならないように、旋律は短い合いの手にする
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:2 G5:2 B5:4 A5:2 G5:2 E5:4 | G5:2 E5:2 C5:4 E5:8 | F#5:2 A5:2 D6:4 C6:2 A5:2 F#5:4 | B5:12 r:4 |
                   E5:2 G5:2 B5:4 D6:2 B5:2 G5:4 | C6:4 B5:2 A5:2 G5:8 | A5:4 F#5:4 D#5:4 F#5:4 | E5:12 r:4`;
    const CHORDS = 'Em | C | D | Bm | Em | C | B7 | Em';
    const COMP = 'x.x.x.x.x.x.x.x.';
    const BASS = 'R:2 R:2 R:2 R:2 5:2 R:2 R:2 5:2';
    const BEAT = { kick: repeat('x.......x.x.....', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const main = {
        title: '直線の風',
        tags: ['疾走', '明るい緊張'],
        genre: 'ロック',
        melody: ['lead'],
        bpm: 136,
        gain: 0.085,
        reverb: { seconds: 1.1, tone: 0.55 },
        humanize: { time: 0.004, velocity: 0.1 },
        parts: {
            lead: { instrument: 'softLead', volume: 0.6, pan: -0.1, reverb: 0.2 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, volume: 0.24, pan: 0.25, reverb: 0.15 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { kick: 0.45, snare: 0.3, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | Em | C | D', guitar: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, guitar: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | D | Em | Em | C | D | B7 | B7',
                lead: `G5:8 E5:8 | A5:8 F#5:8 | B5:6 G5:2 E5:8 | r:8 B4:4 E5:4 |
                       C6:8 G5:8 | D6:8 A5:8 | B5:4 A5:4 F#5:4 D#5:4 | B4:12 r:4`,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('gear-race', { songs: { main } });
})();
