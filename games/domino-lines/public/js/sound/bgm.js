/**
 * ドミノの区切りの BGM：牌ならべの昼（ト長調の軽い4拍子）
 * 選んだわけ：境目を1つずつ決めていくので、歯切れのよい鉄琴ふうの短い節と、歩くような低音にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x.......x.......';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { hat: repeat('....x.......x...', 8, '|') };

    const tiles = {
        title: '牌ならべの昼',
        tags: ['軽やか', '考える'],
        genre: 'ポップ',
        melody: ['bell', 'flute'],
        bpm: 92,
        gain: 0.11,
        reverb: { seconds: 1.3, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            bell: { instrument: 'marimba', volume: 0.6, pan: -0.12, reverb: 0.22 },
            flute: { instrument: 'flute', volume: 0.38, pan: 0.18, reverb: 0.3 },
            piano: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.28, pan: 0.18, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.995, release: 0.15, volume: 0.55, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.12 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', piano: COMP, bass: BASS },
            A: {
                chords: 'G | Em | C | D | G | Bm | C | G',
                bell: 'B4:4 D5:4 G5:8 | E5:4 G5:4 B5:8 | C5:4 E5:4 G5:8 | F#5:4 A5:4 D5:8 | G5:8 D5:8 | F#5:8 B4:8 | E5:4 G5:4 C6:8 | B5:12 r:4',
                piano: COMP,
                bass: BASS,
                drums: BEAT
            },
            B: {
                chords: 'C | D | Bm | Em | Am | D | G | D',
                flute: 'E5:8 G5:8 | F#5:8 A5:8 | D5:8 F#5:8 | G5:12 r:4 | C5:8 E5:8 | F#5:8 A5:8 | G5:12 r:4 | A4:8 D5:8',
                piano: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('domino-lines', { songs: { tiles } });
})();
