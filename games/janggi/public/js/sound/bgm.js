/**
 * チャンギの BGM：宮の庭で向き合う、ゆったりした五音の曲（ホ短調。はじく弦と笛に、軽い太鼓）
 * 選んだわけ：じっくり陣を組んで、跳び越える一手をねらう対局。はずむ太鼓で間をとりながら、笛が短い主題を返す
 */
(function () {
    const THEME = `E5:6 G5:2 B5:8 | A5:4 G5:4 E5:8 | A5:6 G5:2 E5:4 C5:4 | C5:4 D5:4 E5:8 |
                   D5:4 G5:4 B5:6 A5:2 | A5:8 F#5:4 D5:4 | E5:4 G5:4 A5:4 G5:4 | E5:12 B4:4`;
    const CHORDS_A = 'Em | Em | Am | Am | G | D | Em | Em';

    const CHORDS_B = 'C | G | Am | Em | C | G | D | D';
    const SONG_B = `E5:6 G5:2 C6:8 | B5:4 G5:4 D5:8 | C5:4 E5:4 A5:8 | B5:6 A5:2 G5:8 |
                    G5:4 E5:4 C5:8 | D5:4 G5:4 B5:8 | A5:4 F#5:4 D5:8 | A5:6 B5:2 D6:8`;

    const ARP = '0 2 1 2 0 2 1 2';
    const BASS = 'R:6 r:2 5:4 R:4';
    const DRUMS = { kick: 'x.....x.x.......', snare: '....x.......x.x.' };

    const courtyard = {
        title: '宮の庭',
        tags: ['落ち着いた'],
        genre: '五音音階',
        melody: ['lead'],
        bpm: 92,
        gain: 0.13,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.42, pan: 0.1, breath: 0.08, vibrato: 14, reverb: 0.3, delay: 0.14 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'B3', volume: 0.45, pan: -0.2, brightness: 0.65, reverb: 0.25, delay: 0.08 },
            strings: { instrument: 'strings', mode: 'chords', center: 'B3', voices: 3, volume: 0.26, pan: 0.15, attack: 0.6, release: 1, brightness: 0.45, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.3, levels: { kick: 0.7, snare: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | Em | Am | D', harp: ARP, bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` } },
            A: { chords: CHORDS_A, lead: THEME, harp: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, harp: ARP, strings: 'hold', bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, harp: ARP, strings: 'hold', bass: BASS, drums: { kick: 'x.......x.......' } }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('janggi', { songs: { courtyard } });
})();
