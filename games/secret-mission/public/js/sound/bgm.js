/**
 * BGM「合言葉の灯」：イ短調のしのび足。腹を探り合う時間に合わせて、間をあけた低めの主題にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x.......x..x....';
    const BASS = 'R:6 5:2 R:4 3:4';
    const BEAT = {
        kick: repeat('x.........x.....', 8, '|'),
        snare: repeat('............o...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };
    const shadow = {
        title: '合言葉の灯',
        tags: ['ミステリー', 'ゆったり'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 92,
        gain: 0.09,
        reverb: { seconds: 1.8, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.12 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.75, pan: -0.1, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.45, pan: 0.2, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { kick: 0.4, hat: 0.3, snare: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | Dm | E7 | Am', keys: COMP, bass: BASS },
            A: { chords: 'Am | Am | Dm | E7 | Am | F | Dm | E7', lead: `A4:4 C5:4 E5:8 | E5:6 D5:2 C5:8 | D5:4 F5:4 A5:8 | G#5:4 E5:4 B4:8 |
                A5:6 E5:2 C5:8 | A5:4 F5:4 C5:8 | F5:4 D5:4 A4:8 | B4:4 D5:4 G#5:8`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'F | G | C | Am | Dm | Am | F | E7', lead: `C6:8 A5:8 | B5:8 G5:8 | E5:4 G5:4 C6:8 | A5:4 C6:4 E5:8 |
                D5:4 F5:4 A5:8 | C5:4 E5:4 A5:8 | F5:4 A5:4 C6:8 | B5:4 G#5:4 E5:8`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('secret-mission', { songs: { shadow } });
})();
