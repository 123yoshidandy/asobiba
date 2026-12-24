/**
 * からくり迷路の BGM：歯車の小道（ニ短調・4分の4拍子の、刻みのはっきりした曲）
 * 選んだわけ：板がかたりと動く仕掛けの迷路を考えながら歩くので、時計のような刻みに短いはじく節を乗せる
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const A = `D5:4 F5:4 A5:4 F5:4 | G5:4 A#5:4 D6:8 | C6:4 A5:4 F5:4 A5:4 | E5:4 C#5:4 A4:8 |
               D5:4 A5:4 F5:4 D5:4 | A#4:4 D5:4 G5:8 | E5:4 G5:4 C#5:4 E5:4 | D5:12 A4:4`;
    const CHORDS_A = 'Dm | Gm | F | A | Dm | Gm | A | Dm';
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 8:4 5:4 8:4';
    const TICK = repeat('x.o.x.o.x.o.x.oo', 8, '|');

    const karakuri = {
        title: '歯車の小道',
        tags: ['軽快', '知的'],
        genre: 'ワールド',
        melody: ['lead', 'vibes'],
        bpm: 100,
        stepsPerBar: 16,
        gain: 0.14,
        reverb: { seconds: 1.3, tone: 0.5 },
        delay: { time: 1.5, feedback: 0.14, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.9, pan: -0.1, reverb: 0.25, delay: 0.1 },
            vibes: { instrument: 'pluck', brightness: 0.6, volume: 0.6, pan: 0.15, reverb: 0.3, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.5, volume: 0.36, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.993, release: 0.08, volume: 0.6, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 7000, levels: { shaker: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Gm | A | Dm', guitar: COMP, bass: BASS, drums: { shaker: repeat('x.o.x.o.x.o.x.oo', 4, '|') } },
            A: { chords: CHORDS_A, lead: A, guitar: COMP, bass: BASS, drums: { shaker: TICK } },
            B: {
                chords: 'A# | F | Gm | Dm | A# | F | A | A',
                vibes: 'D5:8 F5:8 | C5:8 A5:8 | A#4:8 D5:8 | A5:16 | F5:8 A#5:8 | A5:8 C6:8 | E5:8 A5:8 | C#5:8 E5:8',
                guitar: 'x-------x-------',
                bass: 'R:8 5:8'
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('shift-maze', { songs: { karakuri } });
})();
