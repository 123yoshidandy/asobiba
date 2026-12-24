/**
 * ピン落としの BGM：星こぼし（ニ長調・4拍子・ゆったりしたきらきら）
 * 選んだわけ：狙いをじっくり決めて、玉が跳ねるのを眺める遊びなので、急がせない速さの、ベルのような旋律にする。
 */
(function () {
    const { repeat } = Sound;
    const A = 'D5:4 F#5:4 A5:4 D6:4 | B5:6 F#5:2 D5:8 | G5:4 B5:4 D6:4 B5:4 | C#6:4 A5:4 E5:8 | F#5:4 A5:4 D6:4 F#6:4 | D6:6 B5:2 F#5:8 | E5:4 G5:4 B5:4 E6:4 | E6:4 C#6:4 A5:4 r:4';
    const B = 'B5:8 G5:4 D5:4 | A5:8 F#5:4 D5:4 | G5:4 B5:4 D6:4 G6:4 | F#6:12 r:4 | E5:4 G5:4 B5:4 D6:4 | C#6:4 A5:4 E5:4 G5:4 | F#5:4 A5:4 D6:4 F#6:4 | E6:4 C#6:4 A5:4 r:4';
    const CHORDS_A = 'D | Bm | G | A | D | Bm | Em | A';
    const CHORDS_B = 'G | D | G | D | Em | A7 | D | A';
    const COMP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: repeat('x...............', 8, '|'), rim: repeat('........x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };
    Sound.register('pin-shot', {
        songs: {
            starDrop: {
                title: '星こぼし', tags: ['のんびり', 'かわいい'], genre: 'ポップ', melody: ['lead'], bpm: 92, gain: 0.11,
                reverb: { seconds: 1.8, tone: 0.55 }, humanize: { time: 0.005, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.5, pan: -0.1, reverb: 0.3 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.22, pan: 0.22, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.35 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.36, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.4, rim: 0.2, hat: 0.15 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'D | Bm | G | A', comp: COMP, pad: 'hold', bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, pad: 'hold', bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, pad: 'hold', bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
