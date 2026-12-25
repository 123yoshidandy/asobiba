/**
 * だるま打ちの BGM：縁日の遊びらしい、歯切れのよい木の音
 */
(function () {
    const CHORDS_A = 'C | Am | F | G | C | Am | Dm | G';
    const THEME = `C5:4 G5:4 E5:4 G5:4 |
                   C5:6 E5:2 A5:8 |
                   C6:4 F5:4 C6:4 F5:4 |
                   G5:12 D5:4 |
                   C5:4 E5:4 G5:8 |
                   C6:6 A5:2 C6:8 |
                   D6:4 A5:4 D5:4 A4:4 |
                   D5:8 B4:8`;

    const CHORDS_B = 'F | G | Em | Am | F | G | C | G';
    const SONG_B = `F5:4 C6:4 A5:4 F5:4 |
                   G5:8 D6:4 B5:4 |
                   G5:6 E5:2 G5:8 |
                   E5:12 C5:4 |
                   A4:6 C5:2 A4:8 |
                   D5:4 B4:4 D5:4 B4:4 |
                   E5:4 G5:4 C6:4 G5:4 |
                   B5:8 G5:8`;

    const ARP = '0 1 2 1 0 2 1 2';
    const BASS = 'R:6 r:2 5:4 R:4';
    const DRUMS = { kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.' };

    const matsuri = {
        title: '縁日の槌',
        tags: ['楽しい','軽快'],
        genre: 'お祭り',
        melody: ['lead'],
        bpm: 112,
        gain: 0.12,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.36, pan: 0.1, reverb: 0.25, delay: 0.12 },
            keys: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.42, pan: -0.2, brightness: 0.55, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.22, pan: 0.15, attack: 0.6, release: 1, brightness: 0.4, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.65, snare: 0.3, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | Am | F | G', keys: ARP, bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` } },
            A: { chords: CHORDS_A, lead: THEME, keys: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: ARP, strings: 'hold', bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: ARP, strings: 'hold', bass: BASS, drums: { kick: 'x.......x.......' } }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('daruma-knock', { songs: { matsuri } });
})();
