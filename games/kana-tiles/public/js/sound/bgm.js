/**
 * かな牌ならべの BGM：縁側の盤（ト長調の、ゆったりした曲）
 * 選んだわけ：じっくり考える対戦なので、打楽器を使わず、撥弦と笛をゆっくり鳴らす
 * 1小節は16ステップ
 */
(function () {
    const CHORDS = 'G | Em | C | D | G | Bm | C | D';
    const THEME = `B4:4 D5:4 G5:8 | G5:8 E5:8 | E5:4 G5:4 C6:8 | A5:12 r:4 |
                   D6:8 B5:8 | F#5:4 D5:4 B4:8 | C5:4 E5:4 G5:4 E5:4 | F#5:12 r:4`;
    const BASS = 'R:8 5:8';
    const HOLD = 'x...............';

    const veranda = {
        title: '縁側の盤',
        tags: ['しずか', 'あたたか'],
        genre: '環境音楽',
        melody: ['lead', 'flute'],
        bpm: 76,
        stepsPerBar: 16,
        gain: 0.1,
        reverb: { seconds: 2, tone: 0.45 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'pluck', volume: 0.5, pan: -0.15, reverb: 0.3 },
            flute: { instrument: 'flute', volume: 0.35, pan: 0.2, reverb: 0.4 },
            pad: { instrument: 'organ', mode: 'chords', center: 'D4', voices: 3, volume: 0.13, pan: 0.1, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | G | D', pad: HOLD, bass: BASS },
            A: { chords: CHORDS, lead: THEME, pad: HOLD, bass: BASS },
            B: {
                chords: 'C | D | Bm | Em | C | D | G | G',
                flute: 'E5:16 | F#5:16 | D5:16 | G5:12 r:4 | G5:8 E5:8 | F#5:8 A5:8 | G5:16 | D5:12 r:4',
                pad: HOLD,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('kana-tiles', { songs: { main: veranda } });
})();
