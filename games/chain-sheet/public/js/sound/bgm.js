/**
 * ガンツ・シェーン・クレバーの BGM：つながる印（ヘ長調の、はねる小曲）
 * 選んだわけ：印がつながる楽しさに合わせて、短い音が次の音を呼ぶように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A5:2 C6:2 F5:4 A5:8 | G5:2 A#5:2 E5:4 G5:8 | F5:4 A5:4 D6:8 | C6:4 A#5:4 D5:8 |
                   A5:2 C6:2 F6:4 C6:8 | A#5:4 G5:4 E5:8 | D5:4 F5:4 A#5:4 G5:4 | F5:12 r:4`;
    const CHORDS = 'F | C7 | Dm | Bb | F | C | Bb | F';
    const ARP = '0:2 2 1 2 0 2 1 2';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: 'つながる印',
        tags: ['軽やか', '楽しい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 104,
        swing: 0.12,
        swingUnit: 2,
        gain: 0.1,
        reverb: { seconds: 1.4, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.85, pan: -0.1, reverb: 0.22 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'F3', volume: 0.3, pan: 0.2, reverb: 0.18 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.65 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { rim: 0.2, hat: 0.14 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C7', comp: ARP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Dm | Am | Bb | F | Gm | Dm | Bb | C',
                lead: `D6:8 A5:8 | C6:8 E5:8 | F5:4 A#5:4 D6:8 | C6:12 r:4 |
                       A#5:8 G5:8 | A5:4 F5:4 D5:8 | D6:4 A#5:4 F5:8 | E5:4 G5:4 C6:4 r:4`,
                comp: ARP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('chain-sheet', { songs: { main } });
})();
