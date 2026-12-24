/**
 * かな札しりとりの BGM：ことばの早足（ヘ長調の、跳ねる軽い曲）
 * 選んだわけ：早く言葉を探すせわしなさを、軽い木琴で。考えの邪魔をしないように低音は短く
 * 1小節は16ステップ
 */
(function () {
    const CHORDS = 'F | Dm | Bb | C | F | Am | Bb | C';
    const THEME = `F5:4 A5:4 C6:4 A5:4 | D5:4 F5:4 A5:8 | Bb4:4 D5:4 F5:4 D5:4 | E5:8 G5:4 r:4 |
                   A5:4 C6:4 A5:4 F5:4 | E5:4 C5:4 A4:8 | D5:4 F5:4 Bb5:8 | G5:12 r:4`;
    const BASS = 'R:8 5:8';
    const HOLD = 'x...............';

    const hop = {
        title: 'ことばの早足',
        tags: ['げんき', 'かろやか'],
        genre: 'ポップ',
        melody: ['lead', 'flute'],
        bpm: 104,
        stepsPerBar: 16,
        gain: 0.1,
        reverb: { seconds: 1.4, tone: 0.55 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.5, pan: -0.15, reverb: 0.25 },
            flute: { instrument: 'flute', volume: 0.35, pan: 0.2, reverb: 0.3 },
            pad: { instrument: 'organ', mode: 'chords', center: 'C4', voices: 3, volume: 0.12, pan: 0.1, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.7 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Bb | F | C', pad: HOLD, bass: BASS },
            A: { chords: CHORDS, lead: THEME, pad: HOLD, bass: BASS },
            B: {
                chords: 'Bb | C | Am | Dm | Bb | C | F | F',
                flute: 'D5:8 F5:8 | E5:8 G5:8 | C5:8 E5:8 | F5:16 | D5:8 Bb4:8 | C5:8 E5:8 | F5:16 | A4:12 r:4',
                pad: HOLD,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('shiritori-cards', { songs: { main: hop } });
})();
