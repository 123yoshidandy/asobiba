/**
 * 八郷合戦の BGM：収穫の市のにぎわいの、弾む4拍の踊り
 */
(function () {
    const CHORDS_A = 'D | A | Bm | G | D | A | G | A';
    const THEME = `F#5:4 D5:4 A4:4 D5:4 |
                   E5:6 C#5:2 A4:8 |
                   D5:4 F#5:4 B5:8 |
                   G5:4 D5:4 B4:8 |
                   A5:4 F#5:4 D5:4 F#5:4 |
                   E5:4 A5:4 C#5:8 |
                   B4:4 D5:4 G5:8 |
                   E5:8 C#5:8`;

    const CHORDS_B = 'G | D | Em | Bm | G | D | A | D';
    const SONG_B = `B4:8 D5:4 G5:4 |
                   F#5:8 A5:4 D5:4 |
                   G5:6 E5:2 B4:8 |
                   D5:12 F#5:4 |
                   G5:4 B5:4 D5:8 |
                   A5:4 F#5:4 D5:8 |
                   C#5:4 E5:4 A5:8 |
                   F#5:8 D5:8`;

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:6 r:2 5:4 R:4';
    const DRUMS = { kick: 'x.....x.x.......', snare: '....x.......x...', hat: '..x...x...x...x.' };

    const harvestfair = {
        title: '収穫の市',
        tags: ['明るい', 'にぎやか'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 110,
        gain: 0.12,
        reverb: { seconds: 1.3, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.12, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.33, pan: 0.05, reverb: 0.22, delay: 0.1 },
            keys: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.38, pan: -0.22, brightness: 0.6, reverb: 0.18 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.2, pan: 0.18, attack: 0.5, release: 0.9, brightness: 0.45, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.65, snare: 0.32, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | G | D | A', keys: ARP, bass: BASS },
            A: { chords: CHORDS_A, lead: THEME, keys: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: ARP, strings: 'hold', bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: ARP, strings: 'hold', bass: BASS, drums: { kick: 'x.......x.......', hat: '..x...x...x...x.' } }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('region-majority', { songs: { harvestfair } });
})();
