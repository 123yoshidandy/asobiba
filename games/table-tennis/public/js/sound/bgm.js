/**
 * 卓球の BGM：白い球のステップ
 * 選んだわけ：打ち合いの拍に合わせ、はずむ分散和音と裏打ちのハイハットを置いた
 */
(function () {
    const { repeat } = Sound;
    const A = 'C | Am | F | G | C | Am | Dm | G';
    const THEME = `E5:2 G5:2 C6:4 G5:4 E5:4 | A5:4 E5:4 C5:8 | F5:2 A5:2 C6:4 A5:4 F5:4 | G5:8 D5:8 |
                   E5:4 G5:4 E5:4 C5:4 | C6:4 A5:4 E5:8 | D5:4 F5:4 A5:4 F5:4 | G5:12 r:4`;
    const B = 'F | G | Em | Am | F | G | C | C';
    const THEME_B = `A5:6 F5:2 C5:8 | B5:6 G5:2 D5:8 | G5:4 E5:4 B4:8 | A5:4 E5:4 C5:8 |
                     F5:4 A5:4 C6:8 | G5:4 B5:4 D5:8 | E5:4 G5:4 C6:8 | C6:12 r:4`;
    const BEAT = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:4 5:4 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('table-tennis', {
        songs: {
            rally: {
                title: '白い球のステップ', tags: ['軽快', '明るい'], genre: 'ポップ', melody: ['lead'], bpm: 132, gain: 0.11,
                reverb: { seconds: 1.4, tone: 0.5 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'vibes', volume: 0.5, pan: -0.1, reverb: 0.25 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.22, pan: 0.22, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.45 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'C | Am | F | G', comp: ARP, pad: 'hold', bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
