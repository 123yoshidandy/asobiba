/**
 * ザ・マインドの BGM：息をあわせて（ニ長調の、間の多い静かな曲）
 * 選んだわけ：間合いを数える邪魔にならないように、拍を打つ打楽器を抜き、鐘と弦が長く鳴る
 * 1小節は16ステップ
 */
(function () {
    const CHORDS = 'D | Bm | G | A | D | F#m | G | D';
    const THEME = `F#5:8 A5:8 | D5:12 r:4 | B4:8 D5:8 | C#5:12 r:4 |
                   A5:8 F#5:8 | C#5:8 A4:8 | G5:8 B4:8 | D5:12 r:4`;
    const BASS = 'R:16';
    const HOLD = 'x...............';

    const breath = {
        title: '息をあわせて',
        tags: ['しずか', 'ふしぎ'],
        genre: '環境音楽',
        melody: ['lead', 'flute'],
        bpm: 66,
        stepsPerBar: 16,
        gain: 0.1,
        reverb: { seconds: 2.4, tone: 0.45 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.55, pan: -0.15, reverb: 0.4 },
            flute: { instrument: 'flute', volume: 0.35, pan: 0.2, reverb: 0.45 },
            pad: { instrument: 'organ', mode: 'chords', center: 'D4', voices: 3, volume: 0.14, pan: 0.1, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.95 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | G | D | A', pad: HOLD, bass: BASS },
            A: { chords: CHORDS, lead: THEME, pad: HOLD, bass: BASS },
            B: {
                chords: 'G | D | Em | A | G | Bm | Em | A',
                flute: 'D5:16 | F#5:16 | G5:16 | E5:12 r:4 | B5:16 | F#5:16 | E5:16 | C#5:12 r:4',
                pad: HOLD,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('quiet-order', { songs: { main: breath } });
})();
