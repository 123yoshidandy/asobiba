/**
 * 深海の宝わけの BGM：泡の底（ホ短調のゆったりした三拍子ふう）
 * 選んだわけ：暗い海の底を少しずつ下りていく感じに。ベルが光のように鳴り、持続する和音が水を包む
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:8 B5:8 | C6:6 B5:2 G5:8 | A5:8 E5:8 | F#5:12 r:4 |
                   G5:8 E5:8 | C6:8 A5:8 | B5:4 A5:4 F#5:4 D#5:4 | E5:12 r:4`;
    const CHORDS = 'Em | Cmaj7 | Am7 | B7 | Em | Am7 | B7 | Em';
    const BASS = 'R:8 5:8';
    const BEAT = { kick: repeat('x...............', 8, '|'), hat: repeat('....o.......o...', 8, '|') };

    const main = {
        title: '泡の底',
        tags: ['しっとり', '神秘的'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 80,
        gain: 0.09,
        reverb: { seconds: 2.6, tone: 0.35 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'bell', volume: 0.5, pan: -0.1, reverb: 0.45 },
            harp: { instrument: 'pluck', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.25, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.2, pan: -0.2, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.35, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | Cmaj7 | Am7 | B7', pad: 'hold', bass: BASS },
            A: { chords: CHORDS, lead: THEME, pad: 'hold', harp: 'x...x...x...x...', bass: BASS },
            B: {
                chords: 'G | D | C | Em | Am7 | Cmaj7 | B7 | B7',
                lead: `D6:8 B5:8 | A5:8 F#5:8 | G5:8 E5:8 | B5:12 r:4 |
                       C6:8 E6:8 | E6:8 B5:8 | D#6:8 B5:8 | F#5:12 r:4`,
                pad: 'hold',
                harp: 'x...x...x...x...',
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('deep-treasure', { songs: { main } });
})();
