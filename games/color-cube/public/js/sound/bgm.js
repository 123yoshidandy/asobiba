/**
 * 色そろえキューブの BGM：回る面（ハ長調の、軽いマリンバ）
 * 選んだわけ：手順を考えるのをじゃませず、回す手に軽く乗れるように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:4 G5:4 C6:8 | B5:4 G5:4 D5:8 | A5:4 C6:4 E5:8 | F5:4 A5:4 C6:8 |
                   G5:4 E5:4 C5:8 | D5:4 F5:4 A5:8 | B5:4 D6:4 G5:8 | C6:12 r:4`;
    const CHORDS = 'C | G | Am | F | C | Dm | G | C';
    const ARP = '0:2 1 2 1 0 1 2 1';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('x...x...x...x...', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: '回る面',
        tags: ['軽やか', '考えごと'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 100,
        gain: 0.1,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.9, pan: -0.1, reverb: 0.22 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.28, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.65 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { rim: 0.2, hat: 0.14 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | Am | F | G', comp: ARP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Am | Em | F | C | Dm | Am | F | G',
                lead: `C6:8 A5:8 | B5:8 G5:8 | A5:4 C6:4 F5:8 | E5:12 r:4 |
                       F5:8 A5:8 | E5:4 A5:4 C6:8 | A5:4 F5:4 C6:8 | B5:8 D6:4 r:4`,
                comp: ARP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('color-cube', { songs: { main } });
})();
