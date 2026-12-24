/**
 * つかんで運ぶクレーンの BGM：ねらって運ぶ（ハ長調の、はねる電子ピアノ）
 * 選んだわけ：遊び場の明るさを出しつつ、位置を合わせる手を急かさないように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `C5:4 E5:4 G5:8 | A5:4 G5:4 E5:8 | F5:4 A5:4 C6:8 | B5:4 D6:4 G5:8 |
                   E5:4 G5:4 C6:8 | C6:4 A5:4 E5:8 | D5:4 G5:4 B5:8 | C6:12 r:4`;
    const CHORDS = 'C | Am | F | G | C | Am | G | C';
    const COMP = 'r:4 1:2 r:2 r:4 2:2 r:2';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { hat: repeat('x...x...x...x...', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: 'ねらって運ぶ',
        tags: ['軽やか', '楽しい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 112,
        gain: 0.1,
        reverb: { seconds: 1.2, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.1, reverb: 0.2 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { rim: 0.18, hat: 0.13 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | Am | F | G', comp: COMP, bass: BASS, drums: { hat: repeat('x...x...x...x...', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, comp: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | G | Em | Am | F | G | Dm | G',
                lead: `A5:8 F5:8 | B5:8 G5:8 | G5:4 B5:4 E5:8 | A5:12 r:4 |
                       C6:8 A5:8 | D6:8 B5:8 | F5:4 A5:4 D6:8 | D6:8 B5:4 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('prize-crane', { songs: { main } });
})();
