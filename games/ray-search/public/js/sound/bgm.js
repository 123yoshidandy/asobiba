/**
 * ブラックボックスの BGM：暗室の灯り（ト長調の、ゆっくり澄んだ曲）
 * 選んだわけ：見えない箱の中を一手ずつ探る静けさに合うように。鉄琴が歌い、やわらかい和音が下で支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 G5:4 B5:8 | A5:8 E5:8 | G5:4 E5:4 C5:8 | D5:12 r:4 |
                   B4:4 D5:4 G5:8 | E5:8 A5:8 | F#5:4 A5:4 D5:8 | G5:12 r:4`;
    const CHORDS = 'G | Am | C | D | G | Am | D7 | G';
    const PAD = 'x...............';
    const BASS = 'R:8 5:8';

    const main = {
        title: '暗室の灯り',
        tags: ['しずか', 'すずしい'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 74,
        gain: 0.1,
        reverb: { seconds: 2.4, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.5, pan: -0.1, reverb: 0.35 },
            arp: { instrument: 'musicBox', mode: 'arp', from: 'D4', volume: 0.2, pan: 0.3, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.22, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.65, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | G | D | D', arp: repeat('0:4 1:4 2:4 1:4', 4, '|'), bass: BASS },
            A: { chords: CHORDS, lead: THEME, pad: PAD, bass: BASS },
            B: {
                chords: 'Em | C | G | D | Em | C | D7 | D7',
                lead: `B4:8 E5:8 | C5:8 G5:8 | B5:8 G5:8 | A5:12 r:4 |
                       G5:8 E5:8 | E5:8 C5:8 | D5:8 F#5:8 | A5:12 r:4`,
                pad: PAD,
                arp: repeat('0:4 1:4 2:4 1:4', 8, '|'),
                bass: BASS
            },
            C: { label: 'しずかな区間', chords: CHORDS, pad: PAD, arp: repeat('0:4 1:4 2:4 1:4', 8, '|'), bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'C']
    };

    Sound.register('ray-search', { songs: { lanterns: main } });
})();
