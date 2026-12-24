/**
 * 分岐の駅の BGM：快速列車（ト長調・車輪の刻みのような分散和音）
 * 選んだわけ：次々に来る電車をさばく遊びなので、一定の刻みで進み、急かしすぎない曲にする
 */
(function () {
    const { repeat } = Sound;
    const A = 'G | Em | C | D | G | Bm | C | D';
    const THEME = `D5:4 G5:4 B5:6 A5:2 | G5:4 E5:4 B4:8 | C5:4 E5:4 G5:4 C6:4 | B5:4 A5:4 F#5:8 |
                   D5:4 G5:4 D6:6 B5:2 | A5:4 F#5:4 D5:8 | E5:4 G5:4 C6:4 B5:4 | A5:8 F#5:4 r:4`;
    const B = 'C | G | Am | Em | C | G | D | D';
    const THEME_B = `E6:6 C6:2 G5:8 | D6:6 B5:2 G5:8 | C6:4 A5:4 E5:4 A5:4 | B5:4 G5:4 E5:8 |
                     E5:4 G5:4 C6:4 E6:4 | D6:4 B5:4 G5:8 | A5:4 D6:4 F#5:4 A5:4 | D6:12 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x.x.', 8, '|'), hat: repeat('xoooxoooxoooxooo', 8, '|') };
    const BASS = 'R:4 5:4 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('rail-switch', {
        songs: {
            kaisoku: {
                title: '快速列車', tags: ['軽快', '明るい'], genre: 'ポップ', melody: ['lead'], bpm: 120, gain: 0.11,
                reverb: { seconds: 1.2, tone: 0.5 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'piano', volume: 0.45, pan: -0.1, reverb: 0.2 },
                    comp: { instrument: 'marimba', mode: 'arp', from: 'C4', volume: 0.2, pan: 0.22, reverb: 0.12 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.7 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.22, kick: 0.45, snare: 0.2 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'G | C | G | D', comp: ARP, bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
