/**
 * ユーコンの BGM：北の丸太小屋
 * 選んだわけ：北の土地の名のソリティアなので、たき火のそばのような、ゆったりしたニ長調にした
 */
(function () {
    const A = 'F#5:4 A5:4 D6:8 | D6:4 B5:4 F#5:8 | G5:4 B5:4 D6:8 | C#6:4 A5:4 E5:8 | F#5:4 D5:4 A5:8 | C#6:4 A5:4 F#5:8 | B5:4 G5:4 D5:8 | E5:4 G5:4 C#5:8';
    const B = 'B5:8 D6:8 | C#6:8 E6:8 | A5:8 F#5:8 | D5:8 F#5:8 | G5:8 B5:8 | A5:8 F#5:8 | G5:8 E5:8 | A5:12 r:4';

    const CHORDS_A = 'D | Bm | G | A | D | F#m | G | A7';
    const CHORDS_B = 'G | A | F#m | Bm | G | D | Em | A';

    const ARP = '0:2 1 2 1 0 1 2 1';
    const KEYS = 'x-------x-------';
    const BASS = 'R:4 r:4 5:4 R:4';
    const DRUMS = { kick: 'x.......x.......', hat: '..x...x...x...x.' };

    const northCabin = {
        title: '北の丸太小屋',
        tags: ['落ち着いた','あたたかい'],
        genre: 'フォーク',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 86,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.58, pan: -0.05, reverb: 0.25, delay: 0.08 },
            arp: { instrument: 'pluck', brightness: 0.4, mode: 'arp', from: 'A3', volume: 0.34, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.7, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.33, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | Bm | G | A7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('yukon', { songs: { northCabin } });
})();
