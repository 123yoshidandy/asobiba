/**
 * 駒の山崩しの BGM：縁側の一手（イ短調の、和風で静かな曲）
 * 選んだわけ：そっと指を引く間を邪魔しないように、琴のようなつまびきと、控えめな拍にする
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const CHORDS = 'Am | Dm | Am | E7 | Am | F | Dm | E7';
    const THEME = `A4:4 B4:4 C5:8 | D5:4 F5:4 A5:8 | E5:4 C5:4 A4:8 | B4:6 C5:2 B4:8 |
                   A5:4 E5:4 C5:8 | F5:4 C5:4 A4:8 | D5:4 E5:4 F5:4 D5:4 | E5:12 r:4`;
    const BASS = 'R:8 5:8';
    const BEAT = { kick: repeat('x...............', 8, '|'), hat: repeat('........o.......', 8, '|') };

    const porch = {
        title: '縁側の一手',
        tags: ['しずか', 'のんびり'],
        genre: '和風',
        melody: ['lead', 'flute'],
        bpm: 80,
        stepsPerBar: 16,
        gain: 0.11,
        reverb: { seconds: 1.8, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', volume: 0.6, pan: -0.15, reverb: 0.3 },
            flute: { instrument: 'flute', volume: 0.38, pan: 0.2, reverb: 0.35 },
            pad: { instrument: 'organ', mode: 'chords', center: 'C4', voices: 3, volume: 0.12, pan: 0.15, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { kick: 0.3, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | Am | E7 | E7', pad: 'x...............', bass: BASS, drums: { hat: repeat('........o.......', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, pad: 'x...............', bass: BASS, drums: BEAT },
            B: {
                chords: 'F | G | C | Am | Dm | Am | F | E7',
                flute: 'A5:8 C6:8 | B5:8 D6:8 | G5:16 | E5:12 r:4 | F5:8 A5:8 | C5:8 E5:8 | A5:16 | G#5:12 r:4',
                pad: 'x...............',
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('shogi-pile', { songs: { main: porch } });
})();
