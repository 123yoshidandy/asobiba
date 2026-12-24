/**
 * BGM「凪の前の航海」：ニ短調の舟歌ふう。船が揺れる付点の主題と、宣言を読み合う時間に合う落ち着いた歩き方にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x...x-..x...x-..';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x..xx..xx..xx..x', 8, '|')
    };
    const voyage = {
        title: '凪の前の航海',
        tags: ['冒険', '中速'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 108,
        gain: 0.09,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.08, reverb: 0.22 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { kick: 0.45, hat: 0.4, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | F | A7 | Dm', keys: COMP, bass: BASS },
            A: { chords: 'Dm | Dm | Bb | C | Dm | F | A7 | Dm', lead: `D5:6 F5:2 A5:6 F5:2 | A5:4 F5:4 D5:8 | Bb5:6 A5:2 F5:6 D5:2 | E5:4 G5:4 C6:8 |
                D6:6 A5:2 F5:6 A5:2 | C6:4 A5:4 F5:8 | E5:4 A5:4 C#6:4 E6:4 | D6:8 A5:4 D5:4`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'F | C | Gm | Dm | F | C | Gm | A7', lead: `A5:4 C6:4 F6:6 C6:2 | G5:4 C6:4 E6:8 | G5:6 Bb5:2 D6:6 Bb5:2 | A5:4 F5:4 D5:8 |
                F5:4 A5:4 C6:6 A5:2 | E5:4 G5:4 C6:8 | D6:4 Bb5:4 G5:4 Bb5:4 | C#6:4 A5:4 E5:8`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('pirate-tricks', { songs: { voyage } });
})();
