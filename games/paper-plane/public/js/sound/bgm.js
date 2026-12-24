/**
 * 紙飛行機の BGM：追い風の丘
 * 選んだわけ：風に乗る心地よさに合わせ、3拍子の笛とつまびきで、ふわりと流れる曲にした
 */
(function () {
    const A = 'D | G | D | A | Bm | G | A | D';
    const THEME = `F#5:4 A5:4 D6:4 | B5:8 G5:4 | A5:4 F#5:4 D5:4 | E5:12 |
                   D5:4 F#5:4 B5:4 | D6:8 B5:4 | C#6:4 A5:4 E5:4 | D6:8 r:4`;
    const B = 'G | D | Em | A | G | D | A | D';
    const THEME_B = `B5:4 D6:4 G5:4 | A5:12 | G5:4 B5:4 E5:4 | C#5:4 E5:4 A5:4 |
                     D6:4 B5:4 G5:4 | F#5:8 A5:4 | E5:4 A5:4 C#6:4 | D6:12`;
    Sound.register('paper-plane', {
        songs: {
            breeze: {
                title: '追い風の丘', tags: ['のんびり', '明るい'], genre: 'ワルツ', melody: ['lead'], bpm: 108, gain: 0.11, stepsPerBar: 12,
                reverb: { seconds: 2, tone: 0.55 }, humanize: { time: 0.005, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'ocarina', volume: 0.4, pan: -0.1, reverb: 0.3 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.22, pan: 0.22, reverb: 0.25 },
                    pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.14, reverb: 0.35 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.8 }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'D | G | D | A', comp: '0 1 2', pad: 'hold', bass: 'R:12' },
                    A: { chords: A, lead: THEME, comp: '0 1 2', pad: 'hold', bass: 'R:12' },
                    B: { chords: B, lead: THEME_B, comp: '0 2 1', pad: 'hold', bass: 'R:8 5:4' }
                },
                intro: ['intro'],
                loop: ['A', 'B', 'A']
            }
        }
    });
})();
