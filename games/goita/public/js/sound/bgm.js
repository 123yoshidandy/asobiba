/**
 * ごいたの BGM：床の間の囲み（イ短調寄りの都節ふう・4分の4拍子のゆったりした曲）
 * 選んだわけ：漁師町の座敷で駒を打ち合う遊びなので、琴のようにはじく短い節を低い持続音が支える
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const A = `A4:4 C5:4 E5:6 C5:2 | D5:4 F5:4 A5:8 | E5:6 C5:2 A4:4 C5:4 | B4:4 G#4:4 E4:8 |
               A4:4 E5:4 A5:6 E5:2 | F5:4 D5:4 A4:8 | B4:4 D5:4 G#4:4 B4:4 | A4:12 E4:4`;
    const CHORDS_A = 'Am | Dm | Am | E | Am | Dm | E | Am';
    const COMP = 'x.......x.......';
    const BASS = 'R:8 5:8';
    const WOOD = repeat('x.......x...o...', 8, '|');

    const tokonoma = {
        title: '床の間の囲み',
        tags: ['穏やか', '和風'],
        genre: 'ワールド',
        melody: ['lead', 'vibes'],
        bpm: 76,
        stepsPerBar: 16,
        gain: 0.14,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 1.5, feedback: 0.12, tone: 2000, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.75, volume: 1.0, pan: -0.1, reverb: 0.28, delay: 0.1 },
            vibes: { instrument: 'vibes', volume: 0.55, pan: 0.15, reverb: 0.35, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, brightness: 0.45, volume: 0.36, pan: 0.2, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, sustain: 0.995, release: 0.15, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 6000, levels: { shaker: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | Dm | E | Am', guitar: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: A, guitar: COMP, bass: BASS, drums: { shaker: WOOD } },
            B: {
                chords: 'F | C | Dm | E | F | C | E | E',
                vibes: 'A5:8 F5:8 | G5:8 E5:8 | F5:8 D5:8 | E5:16 | C5:8 F5:8 | E5:8 G5:8 | G#5:8 B5:8 | E5:16',
                guitar: 'x---------------',
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('goita', { songs: { tokonoma } });
})();
