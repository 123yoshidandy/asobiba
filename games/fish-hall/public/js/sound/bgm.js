/**
 * 小さな水族館の BGM：青い回廊（ト長調のゆるやかなワルツ）
 * 選んだわけ：水の中を眺めて歩く、ゆったりした拍に。オルゴール風の旋律が漂う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `B5:4 D6:4 G5:4 | A5:8 F#5:4 | G5:4 E5:4 C6:4 | B5:12 |
                   C6:4 A5:4 E5:4 | D6:8 B5:4 | A5:4 F#5:4 D5:4 | G5:12`;
    const CHORDS = 'G | D | C | G | Am | G | D7 | G';
    const COMP = '....x...x...';
    const BASS = 'R:8 r:4';
    const BEAT = { hat: repeat('....o...o...', 8, '|'), kick: repeat('x...........', 8, '|') };

    const main = {
        title: '青い回廊',
        tags: ['ゆったり', '静か'],
        genre: 'ワルツ',
        melody: ['lead'],
        bpm: 92,
        stepsPerBar: 12,
        gain: 0.09,
        reverb: { seconds: 2.2, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.85, pan: -0.1, reverb: 0.35 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.22, pan: 0.15, reverb: 0.3 },
            harp: { instrument: 'pluck', mode: 'chords', center: 'G4', voices: 3, volume: 0.18, pan: 0.3, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.25, hat: 0.15 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | D | C | G', harp: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, harp: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Em | C | Am | D | Em | C | D7 | D7',
                lead: `G5:8 B5:4 | E6:8 C6:4 | C6:4 B5:4 A5:4 | F#5:12 |
                       B5:8 G5:4 | C6:8 E5:4 | F#5:4 A5:4 C6:4 | D5:12`,
                pad: repeat('x...........', 8, '|'),
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('fish-hall', { songs: { main } });
})();
