/**
 * 石の道の BGM：川辺の石積み（ト長調・4分の3拍子のゆるやかな歌）
 * 選んだわけ：木の盤に石を積んでいく静かなゲームなので、木の鍵盤の丸い音と、素朴な笛で
 * 1小節は12ステップ
 */
(function () {
    const { repeat } = Sound;

    const A = `D5:4 G5:4 B5:4 | A5:8 F#5:4 | E5:4 G5:4 C6:4 | B5:12 |
               D6:4 B5:4 G5:4 | C6:8 E5:4 | F#5:4 A5:4 D6:4 | G5:12`;
    const CHORDS_A = 'G | D | C | G | G | C | D | G';
    const COMP = 'x...o...o...';
    const BASS = 'R:8 5:4';
    const SHAKER = repeat('x...o...o...', 8, '|');

    const riverbank = {
        title: '川辺の石積み',
        tags: ['穏やか', '考える'],
        genre: 'フォーク',
        meter: '3/4',
        melody: ['lead', 'flute'],
        bpm: 90,
        stepsPerBar: 12,
        gain: 0.14,
        reverb: { seconds: 1.7, tone: 0.5 },
        delay: { time: 2, feedback: 0.16, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.7, pan: -0.1, tremolo: 3, reverb: 0.3, delay: 0.1 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.2, reverb: 0.3 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.55, volume: 0.42, pan: 0.2, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.28, sustain: 0.994, release: 0.12, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 6000, levels: { shaker: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | G | D', guitar: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: A, guitar: COMP, bass: BASS, drums: { shaker: SHAKER } },
            B: {
                chords: 'Em | C | G | D | Em | C | D | D',
                flute: 'B5:12 | C6:8 E6:4 | D6:12 | A5:12 | G5:8 B5:4 | E6:8 C6:4 | D6:12 | A5:12',
                guitar: COMP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('stone-road', { songs: { riverbank } });
})();
