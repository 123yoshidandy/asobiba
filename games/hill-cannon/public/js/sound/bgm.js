/**
 * 丘ごえ砲台の BGM：丘を越えて行く、のんびりした行進
 */
(function () {
    const CHORDS_A = 'F | C | Dm | Bb | F | C | Bb | C';
    const THEME = `A4:4 C5:4 F5:8 |
                   E5:4 C5:4 G4:8 |
                   F4:4 A4:4 D5:8 |
                   D5:4 Bb4:4 F4:8 |
                   C5:6 A4:2 F5:8 |
                   G5:4 E5:4 C5:8 |
                   F5:4 D5:4 Bb4:8 |
                   E5:8 G5:8`;

    const CHORDS_B = 'Dm | Am | Bb | F | Gm | Dm | Bb | C';
    const SONG_B = `D5:8 A4:4 F4:4 |
                   E5:8 C5:4 A4:4 |
                   F5:6 D5:2 Bb4:8 |
                   C5:12 A4:4 |
                   D5:4 Bb4:4 G4:8 |
                   F5:4 D5:4 A4:8 |
                   D5:4 F5:4 Bb5:8 |
                   G5:8 E5:8`;

    const ARP = '0 2 1 2 0 2 1 2';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: 'x.......x.......', snare: '....x.......x.x.', hat: 'x.x.x.x.x.x.x.x.' };

    const ridgeline = {
        title: '稜線の行進',
        tags: ['明るい', 'のんびり'],
        genre: 'マーチ',
        melody: ['lead'],
        bpm: 96,
        gain: 0.12,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.14, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.34, pan: 0.08, reverb: 0.3, delay: 0.1 },
            keys: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.36, pan: -0.2, brightness: 0.5, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.22, pan: 0.15, attack: 0.5, release: 1, brightness: 0.4, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.8, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.65, snare: 0.3, hat: 0.14 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | C | Bb | C', keys: ARP, bass: BASS, drums: { snare: '....x.......x.x.' } },
            A: { chords: CHORDS_A, lead: THEME, keys: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: ARP, strings: 'hold', bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: ARP, strings: 'hold', bass: BASS, drums: { kick: 'x.......x.......', hat: '..x...x...x...x.' } }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('hill-cannon', { songs: { ridgeline } });
})();
