/**
 * ZÈRTZの BGM：潮の引く庭（ホ短調のゆっくりした3拍子）
 * 選んだわけ：盤が少しずつ欠けていく読み合いに合わせて、鉄琴の粒がまばらに落ちる静かな曲にした
 * 1小節は12ステップ
 */
(function () {
    const tide = {
        title: '潮の引く庭',
        tags: ['静か', '考える'],
        genre: 'ワルツ',
        melody: ['lead', 'flute'],
        bpm: 92,
        stepsPerBar: 12,
        gain: 0.13,
        reverb: { seconds: 2.2, tone: 0.45 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.7, pan: -0.15, reverb: 0.35 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.2, reverb: 0.3 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.45, volume: 0.35, pan: 0.25, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, sustain: 0.995, release: 0.15, volume: 0.6, gate: 0.85 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | C | Am | B7', guitar: 'x...x...x...', bass: 'R:12' },
            A: {
                chords: 'Em | C | G | D | Am | Em | B7 | Em',
                lead: `B5:8 G5:4 | E5:8 G5:4 | D5:4 G5:4 B5:4 | A5:12 |
                       C6:8 A5:4 | B5:8 G5:4 | F#5:4 A5:4 D#5:4 | E5:12`,
                guitar: 'x...x...x...',
                bass: 'R:8 5:4'
            },
            B: {
                chords: 'C | G | Am | Em | C | D | B7 | B7',
                flute: 'E5:12 | D5:12 | C5:8 E5:4 | G5:12 | G5:8 E5:4 | F#5:8 A5:4 | B5:12 | D#5:12',
                guitar: 'x...x...x...',
                bass: 'R:8 5:4'
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('vanishing-rings', { songs: { main: tide } });
})();
