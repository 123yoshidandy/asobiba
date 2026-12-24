/**
 * 星ふる町まもりの BGM：夜空の見張り番（イ短調の、刻むシンセ）
 * 選んだわけ：緊張感を出しつつ、狙いを読む間を邪魔しない速さに
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A4:8 C5:4 E5:4 | F5:8 C5:8 | E5:4 G5:4 C6:8 | B5:8 D5:8 |
                   A5:4 E5:4 C5:8 | A5:8 F5:8 | G#5:8 E5:8 | A5:12 r:4`;
    const CHORDS = 'Am | F | C | G | Am | F | E | Am';
    const COMP = '1:2 2:2 3:2 2:2 1:2 2:2 3:2 2:2';
    const BASS = 'R:4 R:4 5:4 R:4';
    const BEAT = { hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: '夜空の見張り番',
        tags: ['緊張感', '夜'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 104,
        gain: 0.1,
        reverb: { seconds: 1.3, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.75, pan: -0.1, reverb: 0.2 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.42, levels: { rim: 0.18, hat: 0.13 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | F | C | G', comp: COMP, bass: BASS, drums: { hat: repeat('x...x...x...x...', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, comp: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Dm | Am | Dm | E | F | G | E | E',
                lead: `D5:4 F5:4 A5:8 | C6:8 A5:8 | F5:4 A5:4 D6:8 | B5:8 G#5:8 |
                       A5:4 C6:4 F5:8 | G5:4 B5:4 D6:8 | E6:8 B5:8 | G#5:12 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('sky-shield', { songs: { main } });
})();
