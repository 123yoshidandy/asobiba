/**
 * ピン抜き玉わけの BGM：順番を考える（ニ長調の、静かな電子ピアノ）
 * 選んだわけ：手を止めて考える時間に、耳ざわりにならないように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `F#5:8 A5:8 | D6:8 B5:8 | G5:4 B5:4 D6:8 | C#6:8 A5:8 |
                   A5:4 F#5:4 D5:8 | B5:4 F#5:4 D5:8 | E5:4 G5:4 B5:8 | A5:12 r:4`;
    const CHORDS = 'D | Bm | G | A | D | Bm | Em | A';
    const COMP = '1:4 2:4 3:4 2:4';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('x...x...x...x...', 8, '|'), rim: repeat('........x.......', 8, '|') };

    const main = {
        title: '順番を考える',
        tags: ['落ち着き', '思考'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 90,
        gain: 0.1,
        reverb: { seconds: 1.3, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.75, pan: -0.1, reverb: 0.2 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 0.42, levels: { rim: 0.18, hat: 0.13 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | Bm | G | A', comp: COMP, bass: BASS, drums: { hat: repeat('x.......x.......', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, comp: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'G | A | F#m | Bm | G | Em | A | A',
                lead: `B5:8 G5:8 | C#6:8 E5:8 | A5:4 C#6:4 F#5:8 | D6:8 B5:8 |
                       D6:4 B5:4 G5:8 | G5:4 B5:4 E5:8 | E5:4 A5:4 C#6:8 | E6:12 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('pin-pull', { songs: { main } });
})();
