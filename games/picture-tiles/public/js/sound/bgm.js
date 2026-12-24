/**
 * BGM「おやつの卓」：ハ長調の明るい行進ふう。子どもと遊ぶ卓に合わせて、覚えやすい跳ねる主題にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x...x-..x...x.x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };
    const picnic = {
        title: 'おやつの卓',
        tags: ['かわいい', '中速'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 112,
        gain: 0.09,
        reverb: { seconds: 1.2, tone: 0.6 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.1, reverb: 0.2 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.42, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { kick: 0.45, hat: 0.3, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | F | G7 | C', keys: COMP, bass: BASS },
            A: { chords: 'C | Am | F | G7 | C | Am | Dm | G7', lead: `E5:4 G5:4 C6:4 G5:4 | A5:4 E5:4 C5:8 | F5:4 A5:4 C6:4 A5:4 | G5:4 B5:4 D6:8 |
                E6:4 C6:4 G5:4 C6:4 | C6:4 A5:4 E5:8 | F5:4 A5:4 D6:4 A5:4 | B5:4 G5:4 D5:8`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'F | G | Em | Am | Dm | G | C | G7', lead: `A5:8 C6:8 | B5:8 D6:8 | G5:4 B5:4 E6:8 | C6:4 E6:4 A5:8 |
                D5:4 F5:4 A5:8 | G5:4 B5:4 D6:8 | C6:4 G5:4 E5:4 G5:4 | B5:4 D6:4 F5:8`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('picture-tiles', { songs: { picnic } });
})();
