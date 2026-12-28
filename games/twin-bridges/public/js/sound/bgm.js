/**
 * ブリジットの BGM：紙と鉛筆の対戦に合う、川べりを歩くような曲
 */
(function () {
    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const THEME = `B4:4 D5:4 B4:4 D5:4 |
                   G5:6 E5:2 B4:8 |
                   C5:8 G5:4 C5:4 |
                   F#5:12 A5:4 |
                   D5:4 G5:4 D5:8 |
                   E5:8 B4:4 E5:4 |
                   A4:8 C5:4 A4:4 |
                   D5:8 A5:8`;

    const CHORDS_B = 'C | D | Bm | Em | C | Am | D | G';
    const SONG_B = `G5:4 C6:4 G5:4 C6:4 |
                   A5:4 D5:4 A5:4 D6:4 |
                   B5:4 D6:4 B5:8 |
                   E5:12 G5:4 |
                   E5:4 G5:4 E5:4 C5:4 |
                   A4:8 C5:4 A4:4 |
                   D5:4 A5:4 D6:4 A5:4 |
                   B5:8 G5:8`;

    const ARP = '0 1 2 1 0 2 1 2';
    const BASS = 'R:6 r:2 5:4 R:4';
    const DRUMS = { kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.' };

    const riverside = {
        title: '川べりの橋',
        tags: ['落ち着いた','考える'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 96,
        gain: 0.12,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.36, pan: 0.1, reverb: 0.25, delay: 0.12 },
            keys: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.42, pan: -0.2, brightness: 0.55, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.22, pan: 0.15, attack: 0.6, release: 1, brightness: 0.4, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.65, snare: 0.3, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', keys: ARP, bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` } },
            A: { chords: CHORDS_A, lead: THEME, keys: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: ARP, strings: 'hold', bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: ARP, strings: 'hold', bass: BASS, drums: { kick: 'x.......x.......' } }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('twin-bridges', { songs: { riverside } });
})();
