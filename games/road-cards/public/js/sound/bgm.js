/**
 * BGM「どこまでも街道」：ト長調の8ビート。走り続ける感じが出るように、ベースを8分で刻み、主題は上へ伸びる形にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = '..x...x...x...x-';
    const BASS = 'R:2 R:2 5:2 R:2 R:2 R:2 5:2 3:2';
    const BEAT = {
        kick: repeat('x.....x.x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };
    const highway = {
        title: 'どこまでも街道',
        tags: ['爽快', '速め'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 126,
        gain: 0.09,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.68, pan: -0.08, reverb: 0.22 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { kick: 0.45, hat: 0.4, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | D | C | D', keys: COMP, bass: BASS },
            A: { chords: 'G | D | Em | C | G | D | C | D', lead: `B5:4 D6:4 G5:6 B5:2 | A5:4 D6:4 F#6:8 | G5:4 B5:4 E6:6 B5:2 | C6:4 E6:4 G5:8 |
                D6:6 B5:2 G5:4 D6:4 | F#6:6 D6:2 A5:8 | E6:4 C6:4 G5:4 C6:4 | D6:8 A5:4 F#5:4`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'C | D | Bm | Em | C | D | G | D', lead: `E6:8 G5:4 C6:4 | F#6:8 A5:4 D6:4 | D6:6 F#5:2 B5:8 | E6:6 G5:2 B5:8 |
                C6:4 E6:4 G6:6 E6:2 | A5:4 D6:4 F#6:6 D6:2 | B5:4 D6:4 G6:8 | F#6:4 D6:4 A5:8`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('road-cards', { songs: { highway } });
})();
