/**
 * すきま送りの BGM：風の高原
 * 選んだわけ：札がすき間へ次々に渡っていくので、風が抜けるような、軽いト長調の3拍子にした
 */
(function () {
    const A = 'B5:8 D6:4 | G5:8 B5:4 | C6:8 E6:4 | D6:12 | B5:8 G5:4 | A5:8 C6:4 | B5:4 A5:4 G5:4 | A5:8 r:4';
    const A_END = 'B5:8 D6:4 | G5:8 B5:4 | C6:8 E6:4 | D6:12 | E6:8 C6:4 | D6:8 B5:4 | A5:4 B5:4 F#5:4 | G5:12';
    const B = 'E6:8 D6:4 | B5:12 | C6:8 B5:4 | G5:12 | A5:8 C6:4 | B5:8 D6:4 | C#6:8 E6:4 | D6:8 r:4';

    const CHORDS_A = 'G | Em | C | G | Em | Am | G | D';
    const CHORDS_A_END = 'G | Em | C | G | C | G | D7 | G';
    const CHORDS_B = 'Em | G | C | Em | Am | G | A | D';

    const ARP = '0:2 1 2 1 2 1';
    const BASS = 'R:4 r:8';
    const KEYS = '....x...x...';
    const DRUMS = { kick: 'x...........', hat: '....x...x...' };

    const windyPlateau = {
        title: '風の高原',
        tags: ['軽やか', 'さわやか'],
        genre: 'ワルツ',
        melody: ['lead'],
        stepsPerBar: 12,
        bpm: 112,
        gain: 0.115,
        reverb: { seconds: 2.0, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.14, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: -0.05, reverb: 0.3, delay: 0.08 },
            arp: { instrument: 'pluck', brightness: 0.45, mode: 'arp', from: 'G3', volume: 0.34, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.24, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.26, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.68, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 5000, levels: { kick: 0.3, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', arp: ARP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS, keys: KEYS },
            A2: { label: "A'", chords: CHORDS_A_END, lead: A_END, arp: ARP, bass: BASS, keys: KEYS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('montana-gaps', { songs: { windyPlateau } });
})();
