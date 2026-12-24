/**
 * アーチェリーの BGM：高原の風見（ヘ長調・ゆったりした分散和音）
 * 選んだわけ：風を読んで息を整える遊びなので、拍を抑えた、間のある旋律にする
 */
(function () {
    const { repeat } = Sound;
    const A = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const THEME = `C5:8 F5:4 A5:4 | A5:8 F5:8 | D5:4 F5:4 Bb5:8 | G5:12 r:4 |
                   A5:8 C6:4 A5:4 | F5:8 D5:8 | G5:4 Bb5:4 D6:8 | C6:12 r:4`;
    const B = 'Bb | F | Gm | C | Bb | Am | Gm | C';
    const THEME_B = `D6:8 Bb5:8 | C6:8 A5:8 | Bb5:8 G5:8 | E5:8 G5:8 |
                     F5:8 Bb5:8 | E5:8 A5:8 | D5:8 G5:8 | E5:12 r:4`;
    const BEAT = { hat: repeat('....o.......o...', 8, '|'), kick: repeat('x...............', 8, '|') };
    const BASS = 'R:8 5:8';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('archery', {
        songs: {
            'meadow-wind': {
                title: '高原の風見', tags: ['のんびり', '静か'], genre: 'ポップ', melody: ['lead'], bpm: 88, gain: 0.12,
                reverb: { seconds: 2, tone: 0.5 }, humanize: { time: 0.006, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'vibes', volume: 0.55, pan: -0.1, reverb: 0.3 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.28, pan: 0.22, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, reverb: 0.35 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.85 },
                    drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.3 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', comp: ARP, pad: 'hold', bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
