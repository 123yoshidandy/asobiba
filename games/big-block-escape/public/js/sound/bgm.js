/**
 * 大駒の脱出の BGM：裏木戸のみち（ニ短調・3拍子）
 * 選んだわけ：出口まで長い手順をじっくり考える遊びなので、笛の静かな節を、3拍子でゆっくり回るようにした
 */
(function () {
    const A = 'D5:4 F5:4 A5:4 | A#5:6 F5:2 D5:4 | C5:4 F5:4 A5:4 | G5:8 E5:4 | F5:4 A5:4 D6:4 | A#5:4 G5:4 D5:4 | C#5:4 E5:4 G5:4 | D5:12';
    const B = 'A5:8 C6:4 | G5:8 E5:4 | F5:4 E5:4 D5:4 | C5:4 E5:4 A5:4 | A#5:8 D6:4 | C6:4 A5:4 F5:4 | G5:4 A#5:4 D6:4 | C#6:8 r:4';

    const CHORDS_A = 'Dm | Bb | F | C | Dm | Gm | A7 | Dm';
    const CHORDS_B = 'F | C | Dm | Am | Bb | F | Gm | A7';

    const ARP = '0:2 1 2 1 2 1';
    const KEYS = 'x-----------';
    const BASS = 'R:8 5:4';
    const DRUMS = { kick: 'x...........', hat: '....x...x...' };

    const gardenGate = {
        title: '裏木戸のみち',
        tags: ['落ち着いた','緊張感'],
        genre: '和風',
        melody: ['lead'],
        stepsPerBar: 12,
        bpm: 84,
        gain: 0.115,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'flute', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.08 },
            arp: { instrument: 'pluck', brightness: 0.45, mode: 'arp', from: 'A3', volume: 0.36, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.72, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5000, levels: { kick: 0.35, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Bb | Gm | A7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('big-block-escape', { songs: { gardenGate } });
})();
