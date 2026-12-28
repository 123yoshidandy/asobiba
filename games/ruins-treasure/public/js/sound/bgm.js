/**
 * インカの黄金の BGM：地下回廊の灯り（ニ短調・忍び足のボサ）
 * 選んだわけ：暗い遺跡を、たいまつを頼りに一歩ずつ進む緊張と期待に
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F5:4 A5:6 F5:2 | G5:6 F5:2 D5:8 | Bb4:4 D5:4 F5:6 D5:2 | C#5:6 E5:2 A5:8 |
                   D5:4 F5:4 A5:6 C6:2 | Bb5:6 A5:2 G5:8 | E5:4 G5:4 C#5:4 E5:4 | D5:12 r:4`;
    const ANSWER = `F5:6 A5:2 C6:8 | E5:6 G5:2 C6:8 | D5:6 F5:2 Bb5:8 | A5:8 F5:8 |
                    G5:6 Bb5:2 D6:8 | F5:6 A5:2 D6:8 | E5:4 G5:4 Bb5:4 G5:4 | A5:8 C#5:8`;
    const BASS = 'R:6 5:2 R:4 5:4';
    const KEYS = '..x...x...x...x.';
    const DRUMS = {
        kick: repeat('x.....x.x.....x.', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|'),
        rim: repeat('...x..x...x..x..', 8, '|')
    };

    const delve = {
        title: '地下回廊の灯り',
        tags: ['神秘的', '落ち着いた'],
        genre: 'ラテン・ボサノバ',
        melody: ['lead'],
        bpm: 96,
        gain: 0.1,
        reverb: { seconds: 2.2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.28, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.1, reverb: 0.3, delay: 0.18 },
            keys: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, strum: 0.006, volume: 0.4, pan: 0.25, brightness: 0.55, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, cutoff: 900, reverb: 0.5 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.8, cutoff: 360, decay: 0.3, sustain: 0.4, release: 0.08 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 7000, levels: { kick: 0.7, hat: 0.25, rim: 0.4 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'Dm | Gm | Dm | A7',
                pad: 'hold',
                bass: BASS
            },
            A: {
                chords: 'Dm | Gm | Bb | A7 | Dm | Gm | A7 | Dm',
                lead: THEME,
                keys: KEYS,
                bass: BASS,
                drums: DRUMS
            },
            B: {
                chords: 'F | C | Bb | F | Gm | Dm | Gm | A7',
                lead: ANSWER,
                keys: KEYS,
                pad: 'hold',
                bass: BASS,
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('ruins-treasure', { songs: { delve } });
})();
