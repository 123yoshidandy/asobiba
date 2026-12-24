/**
 * 天までぴょんの BGM：雲をけって（ト長調の、はずむマリンバ）
 * 選んだわけ：跳ねる調子に合う明るさで、足場を見る目のじゃまをしないように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 G5:4 B5:4 D6:4 | A5:8 F#5:8 | G5:4 B5:4 E5:8 | E5:4 G5:4 C6:8 |
                   B5:4 G5:4 D5:8 | F#5:4 A5:4 D6:8 | C6:4 E5:4 G5:8 | A5:4 F#5:4 D5:8`;
    const CHORDS = 'G | D | Em | C | G | D | C | D';
    const COMP = 'r:2 1:2 r:2 2:2 r:2 3:2 r:2 2:2';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: '雲をけって',
        tags: ['軽やか', '楽しい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 126,
        gain: 0.1,
        reverb: { seconds: 1.3, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.75, pan: -0.1, reverb: 0.2 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.42, levels: { rim: 0.18, hat: 0.13 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | D | Em | C', comp: COMP, bass: BASS, drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, comp: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | D | Bm | Em | C | D | Am | D',
                lead: `E6:8 C6:8 | D6:8 A5:8 | B5:4 D6:4 F#5:8 | G5:8 E5:8 |
                       G5:4 C6:4 E6:8 | F#5:8 D6:8 | E5:4 A5:4 C6:8 | D6:12 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('sky-hopper', { songs: { main } });
})();
