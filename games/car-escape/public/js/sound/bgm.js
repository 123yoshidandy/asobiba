/**
 * 車の出口あけの BGM：駐車場の昼下がり（ヘ長調・4拍子）
 * 選んだわけ：車を少しずつどかす段取りの遊びなので、クラリネットののんびりした節と、歩くようなベースにした
 */
(function () {
    const A = 'A4:4 C5:2 F5:2 A5:4 F5:4 | D5:4 F5:2 A5:2 D6:4 A5:4 | G5:4 A#4:2 D5:2 G5:4 D5:4 | E5:4 G5:2 A#5:2 G5:8 | F5:4 C5:2 A4:2 C5:4 F5:4 | A5:4 F5:2 D5:2 F5:8 | D5:4 F5:2 A#5:2 D6:4 A#5:4 | C6:4 G5:2 E5:2 C5:8';
    const B = 'D6:8 A#5:4 F5:4 | C6:8 A5:4 F5:4 | A#5:4 G5:4 D5:8 | E5:4 G5:4 C6:8 | F5:4 A#5:4 D6:4 F6:4 | C6:4 A5:4 F5:8 | E5:4 C5:4 G5:4 A#5:4 | A5:4 F5:8 r:4';

    const CHORDS_A = 'F | Dm | Gm | C7 | F | Dm | Bb | C7';
    const CHORDS_B = 'Bb | F | Gm | C7 | Bb | F | C7 | F';

    const ARP = '0:4 1 2 1';
    const KEYS = '....x.......x...';
    const BASS = 'R:4 3:4 5:4 3:4';
    const DRUMS = { kick: 'x.......x.......', hat: 'x...x.x.x...x.x.' };

    const parkingSwing = {
        title: '駐車場の昼下がり',
        tags: ['明るい','軽快'],
        genre: 'ジャズ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 108,
        gain: 0.115,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.08 },
            arp: { instrument: 'pluck', brightness: 0.45, mode: 'arp', from: 'A3', volume: 0.36, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.72, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5000, levels: { kick: 0.35, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Gm | C7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('car-escape', { songs: { parkingSwing } });
})();
