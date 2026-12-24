/**
 * 木の実おしだしの BGM：森の台の上で（ヘ長調の、のんびりしたカリンバ）
 * 選んだわけ：板の往復に合う、ゆったりした手触りにするため
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A5:4 C6:4 F5:8 | D5:4 F5:4 A5:8 | Bb5:4 D6:4 F5:8 | G5:4 E5:4 C5:8 |
                   F5:4 A5:4 C6:8 | A5:8 D5:8 | G5:4 Bb5:4 D6:8 | C6:12 r:4`;
    const CHORDS = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const COMP = '1:4 2:4 3:4 2:4';
    const BASS = 'R:6 r:2 5:6 r:2';
    const BEAT = { hat: repeat('x...x...x...x...', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: '森の台の上で',
        tags: ['のんびり', '楽しい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 98,
        gain: 0.1,
        reverb: { seconds: 1.3, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.75, pan: -0.1, reverb: 0.2 },
            comp: { instrument: 'guitar', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 0.42, levels: { rim: 0.18, hat: 0.13 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', comp: COMP, bass: BASS, drums: { hat: repeat('x...x...x...x...', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, comp: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Bb | C | Am | Dm | Bb | C | F | C',
                lead: `D6:8 Bb5:8 | E6:8 C6:8 | C6:4 A5:4 E5:8 | F5:4 A5:4 D6:8 |
                       Bb5:8 F5:8 | G5:8 C6:8 | A5:4 F5:4 C5:8 | G5:12 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('coin-pusher', { songs: { main } });
})();
