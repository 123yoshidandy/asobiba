/**
 * BGM「十の札の宵」：ト長調の軽い二拍子。点を取り合う駆け引きに合わせて、跳ねる主題と少し考える中間部を交互にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = '..x...x-..x...x-';
    const BASS = 'R:4 8:4 5:4 8:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o..o', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };
    const matsuri = {
        title: '十の札の宵',
        tags: ['和風', '中速'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 116,
        gain: 0.09,
        reverb: { seconds: 1.3, tone: 0.55 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.1, reverb: 0.2 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.42, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { kick: 0.45, hat: 0.35, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | D7 | G', keys: COMP, bass: BASS },
            A: { chords: 'G | Em | C | D7 | G | Em | Am | D7', lead: `D5:4 G5:4 B5:4 G5:4 | E5:4 G5:4 B5:8 | C6:4 G5:4 E5:4 G5:4 | F#5:4 A5:4 D5:8 |
                G5:4 B5:4 D6:4 B5:4 | G5:4 E5:4 B5:8 | A5:4 C6:4 E6:4 C6:4 | A5:4 F#5:4 D5:8`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'Em | Bm | C | G | Am | Em | A7 | D7', lead: `B5:8 G5:8 | F#5:8 D5:8 | E5:4 G5:4 C6:8 | B5:4 D6:4 G5:8 |
                C6:8 A5:8 | B5:8 E5:8 | C#6:4 A5:4 E5:4 G5:4 | A5:4 C6:4 F#5:8`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('two-ten-jack', { songs: { matsuri } });
})();
