/**
 * BGM「路地裏の足音」：ホ短調のしのび足。爪弾くベースと鉄琴で、だれが持っているかを探る静かな疑いの空気を出した
 */
(function () {
    const { repeat } = Sound;
    const COMP = '....x-......x-..';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };
    const alley = {
        title: '路地裏の足音',
        tags: ['怪しい', 'ゆったり'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 92,
        gain: 0.09,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.85, pan: -0.08, reverb: 0.22 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { kick: 0.45, hat: 0.4, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | Am | B7 | Em', keys: COMP, bass: BASS },
            A: { chords: 'Em | Am | Em | B7 | Em | Am | B7 | Em', lead: `E5:4 r:2 G5:2 B5:4 r:4 | A5:4 r:2 C6:2 E6:4 r:4 | G5:4 B5:4 E6:6 B5:2 | F#5:4 A5:4 D#6:8 |
                B5:4 r:2 G5:2 E5:4 r:4 | C6:4 r:2 A5:2 E5:4 r:4 | B5:4 F#5:4 D#5:4 F#5:4 | E5:12 r:4`, keys: COMP, bass: BASS, drums: BEAT },
            B: { chords: 'C | G | Am | Em | C | G | F#m7b5 | B7', lead: `E6:6 C6:2 G5:8 | D6:6 B5:2 G5:8 | C6:4 E6:4 A5:8 | B5:4 G5:4 E5:8 |
                G5:4 C6:4 E6:8 | B5:4 D6:4 G6:8 | E6:4 C6:4 A5:4 F#5:4 | B5:8 D#6:4 F#5:4`, keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'B']
    };
    Sound.register('culprit-cards', { songs: { alley } });
})();
