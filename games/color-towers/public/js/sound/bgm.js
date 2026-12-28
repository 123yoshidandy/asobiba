/**
 * カミサドの BGM：色ガラスの回廊（ニ短調・4分の4拍子の静かな刻み）
 * 選んだわけ：色の受け渡しを考え込む盤ゲームなので、ビブラフォンの澄んだ短い音を、低い弦がゆっくり支える
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const A = `D5:4 F5:4 A5:6 F5:2 | G5:4 A#5:4 D6:8 | C6:4 A5:4 F5:6 A5:2 | E5:4 G5:4 C#6:8 |
               D6:4 A5:4 F5:6 A5:2 | A#5:4 G5:4 D5:8 | E5:4 A5:4 C#6:6 A5:2 | D5:8 A5:8`;
    const CHORDS_A = 'Dm | Gm | F | A | Dm | Gm | A | Dm';
    const COMP = 'x.......x.......';
    const BASS = 'R:8 5:8';
    const SHAKER = repeat('....o.......o...', 8, '|');

    const corridor = {
        title: '色ガラスの回廊',
        tags: ['静か', '考える'],
        genre: 'アンビエント',
        melody: ['lead', 'flute'],
        bpm: 84,
        stepsPerBar: 16,
        gain: 0.14,
        reverb: { seconds: 2, tone: 0.5 },
        delay: { time: 3, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.75, pan: -0.1, tremolo: 4, reverb: 0.3, delay: 0.15 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.2, reverb: 0.35 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.5, volume: 0.4, pan: 0.2, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, sustain: 0.995, release: 0.15, volume: 0.6, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 6000, levels: { shaker: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Gm | Dm | A', guitar: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: A, guitar: COMP, bass: BASS, drums: { shaker: SHAKER } },
            B: {
                chords: 'A# | C | F | Dm | A# | C | A | A',
                flute: 'F5:16 | E5:16 | A5:8 C6:8 | A5:16 | D6:8 A#5:8 | G5:8 E5:8 | E5:16 | C#5:16',
                guitar: COMP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('color-towers', { songs: { corridor } });
})();
