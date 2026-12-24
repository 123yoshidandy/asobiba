/**
 * PK戦の BGM：スタンドの手拍子（ニ長調・行進の拍）
 * 選んだわけ：1本ごとに応援を受けて蹴る場面なので、手拍子のような拍と明るい旋律にする
 */
(function () {
    const { repeat } = Sound;
    const A = 'D | G | A | D | Bm | G | A | D';
    const THEME = `D5:4 D5:2 D5:2 F#5:4 A5:4 | B5:6 A5:2 G5:8 | A5:4 A5:2 A5:2 C#6:4 E5:4 | F#5:12 r:4 |
                   D6:4 B5:4 F#5:4 B5:4 | G5:4 B5:4 D6:8 | C#6:4 A5:4 E5:4 A5:4 | D5:12 r:4`;
    const B = 'G | D | G | D | Em | A | D | A';
    const THEME_B = `B5:8 G5:8 | A5:8 F#5:8 | G5:4 B5:4 D6:8 | F#5:4 A5:4 D6:8 |
                     E5:4 G5:4 B5:8 | C#5:4 E5:4 A5:8 | D5:4 F#5:4 A5:4 D6:4 | C#6:4 A5:4 E5:4 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.x.....x...', 8, '|'), hat: repeat('o...o...o...o...', 8, '|') };
    const BASS = 'R:4 5:4 R:4 5:4';
    const KEYS = 'x---x---x---x---';
    Sound.register('penalty-kick', {
        songs: {
            stadium: {
                title: 'スタンドの手拍子', tags: ['にぎやか', '行進'], genre: 'マーチ', melody: ['lead'], bpm: 112, gain: 0.11,
                reverb: { seconds: 1.4, tone: 0.5 }, humanize: { time: 0.004, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.55, pan: -0.1, reverb: 0.25 },
                    keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.2 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.65, gate: 0.7 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.25, kick: 0.5, snare: 0.3 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'D | G | D | A', keys: KEYS, bass: BASS, drums: { hat: repeat('o...o...o...o...', 4, '|') } },
                    A: { chords: A, lead: THEME, keys: KEYS, bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, keys: KEYS, bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
