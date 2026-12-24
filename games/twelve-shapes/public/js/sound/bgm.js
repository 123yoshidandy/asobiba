/**
 * 五ます形はめの BGM：すき間さがし（ヘ長調の、のんびりした木琴）
 * 選んだわけ：長く考える枠でも、耳に残りすぎないように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A5:8 C6:4 F5:4 | A5:8 F5:8 | D6:8 Bb5:4 F5:4 | G5:8 E5:8 |
                   F5:4 A5:4 C6:8 | A5:8 D6:8 | Bb5:4 G5:4 E5:8 | F5:12 r:4`;
    const CHORDS = 'F | Dm | Bb | C | F | Dm | C7 | F';
    const ARP = '0:2 2 1 2 0 2 1 2';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('x...x...x...x...', 8, '|') };

    const main = {
        title: 'すき間さがし',
        tags: ['のんびり', '考えごと'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 92,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'xylophone', volume: 0.6, pan: -0.1, reverb: 0.22 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.24, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { hat: 0.12 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', comp: ARP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Bb | F | Gm | Dm | Bb | F | Gm | C',
                lead: `D6:8 F5:8 | C6:8 A5:8 | Bb5:8 D6:8 | A5:12 r:4 |
                       F5:8 Bb5:8 | C6:8 F5:8 | G5:8 Bb5:8 | G5:8 E5:4 r:4`,
                comp: ARP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('twelve-shapes', { songs: { main } });
})();
