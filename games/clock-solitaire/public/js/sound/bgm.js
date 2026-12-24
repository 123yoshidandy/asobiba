/**
 * 時計ソリティアの BGM：振り子のワルツ
 * 選んだわけ：時計の形の遊びなので、振り子のように3拍子で揺れる曲にした
 */
(function () {
    const A = 'A5:4 C6:4 F5:4 | D6:4 A5:4 F5:4 | D6:4 A#5:4 F5:4 | E5:4 G5:4 C6:4 | C6:4 A5:4 F5:4 | E5:4 A5:4 C6:4 | D6:4 F5:4 A#5:4 | G5:4 E5:4 C5:4';
    const B = 'F5:8 D5:4 | G5:8 E5:4 | E5:8 C5:4 | F5:8 A5:4 | D6:8 A#5:4 | C6:8 A5:4 | A#5:8 G5:4 | C6:12';

    const CHORDS_A = 'F | Dm | Bb | C | F | Am | Bb | C7';
    const CHORDS_B = 'Bb | C | Am | Dm | Bb | F | Gm | C';

    const ARP = '0:2 1 2 1 2 1';
    const KEYS = 'x-----------';
    const BASS = 'R:4 r:4 5:4';
    const DRUMS = { kick: 'x...........', hat: '....x...x...' };

    const pendulumWaltz = {
        title: '振り子のワルツ',
        tags: ['落ち着いた','上品'],
        genre: 'ワルツ',
        melody: ['lead'],
        stepsPerBar: 12,
        bpm: 104,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'musicBox', volume: 0.5, pan: -0.05, reverb: 0.25, delay: 0.08 },
            arp: { instrument: 'pluck', brightness: 0.4, mode: 'arp', from: 'A3', volume: 0.34, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.7, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.33, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('clock-solitaire', { songs: { pendulumWaltz } });
})();
