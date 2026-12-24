/**
 * ブリスコラの BGM：食堂の午後（ヘ長調・4分の4拍子のゆったりした跳ね）
 * 選んだわけ：村の食堂の卓で、のんびり札を打ち合うゲームなので、はじく弦の短い歌をアコーディオンが支える
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const A = `F5:4 A5:2 C6:6 A5:4 | A#5:4 D6:2 F5:6 D6:4 | C6:4 A5:2 F5:6 A5:4 | G5:4 E5:2 C5:6 E5:4 |
               F5:4 A5:2 C6:6 F6:4 | D6:4 A#5:2 F5:6 A#5:4 | C6:4 G5:2 E5:6 G5:4 | F5:8 A5:4 C6:4`;
    const CHORDS_A = 'F | A# | F | C | F | A# | C | F';
    const COMP = '....x.......x...';
    const BASS = 'R:8 5:8';
    const SHAKER = repeat('x.o.x.o.x.o.x.o.', 8, '|');

    const trattoria = {
        title: '食堂の午後',
        tags: ['明るい', '穏やか'],
        genre: 'ワールド',
        melody: ['lead', 'vibes'],
        bpm: 92,
        stepsPerBar: 16,
        gain: 0.14,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 1.5, feedback: 0.14, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.7, volume: 1.0, pan: -0.1, reverb: 0.22, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.15, tremolo: 4, reverb: 0.3, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.55, volume: 0.42, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.994, release: 0.1, volume: 0.6, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 7000, levels: { shaker: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | A# | F | C', guitar: COMP, bass: BASS, drums: { shaker: repeat('x.o.x.o.x.o.x.o.', 4, '|') } },
            A: { chords: CHORDS_A, lead: A, guitar: COMP, bass: BASS, drums: { shaker: SHAKER } },
            B: {
                chords: 'Dm | Gm | C | F | Dm | Gm | C | C',
                vibes: 'D5:8 F5:4 A5:4 | A#5:8 G5:8 | E5:4 G5:4 C6:8 | A5:16 | F5:8 A5:4 D6:4 | D6:8 A#5:8 | C6:8 G5:8 | E5:8 G5:8',
                guitar: 'x-------x-------',
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('briscola', { songs: { trattoria } });
})();
