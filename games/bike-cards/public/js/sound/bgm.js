/**
 * BGM「追い風の道」：ニ長調の速い走り。ペダルを踏む八分の伴奏の上で、遠くを見るような主題が伸びる
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x.x.x.x.x.x.x.x.';
    const BASS = 'R:2 R:2 5:2 5:2 R:2 R:2 5:2 5:2';
    const BEAT = {
        kick: repeat('x...x...x...x...', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };
    const breeze = {
        title: '追い風の道',
        tags: ['スポーツ', '速め'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 132,
        gain: 0.085,
        reverb: { seconds: 1.3, tone: 0.6 },
        humanize: { time: 0.004, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.08, reverb: 0.22 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.35, pan: 0.25, reverb: 0.18 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { kick: 0.45, hat: 0.35, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | G | A7 | D', keys: COMP, bass: BASS },
            A: { chords: 'D | A | Bm | G | D | A | G | A7', lead: `A5:8 F#5:4 A5:4 | E5:8 C#5:4 E5:4 | F#5:8 D5:4 F#5:4 | G5:8 B5:8 |
                D6:8 A5:4 F#5:4 | C#6:8 A5:4 E5:4 | B5:4 D6:4 G5:8 | A5:4 C#6:4 E5:8`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'G | A | F#m | Bm | G | D | Em | A7', lead: `B5:4 D6:4 B5:8 | C#6:4 E6:4 A5:8 | A5:4 C#6:4 F#5:8 | B5:4 D6:4 F#5:8 |
                G5:4 B5:4 D6:8 | F#5:4 A5:4 D6:8 | E5:4 G5:4 B5:8 | C#6:4 A5:4 E5:4 G5:4`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('bike-cards', { songs: { breeze } });
})();
