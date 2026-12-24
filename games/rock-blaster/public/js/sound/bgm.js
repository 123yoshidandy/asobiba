/**
 * 岩くだき宇宙船の BGM：星くずの航路（イ短調・一定に刻む低音）
 * 選んだわけ：広い空間を漂いながら撃つ遊びなので、浮遊感のある和音の上に、前へ進む刻みを置く
 */
(function () {
    const { repeat } = Sound;
    const A = 'Am | F | C | G | Am | F | G | Am';
    const THEME = `A4:6 E5:2 C5:8 | A4:6 F5:2 C5:8 | G4:4 C5:4 E5:4 G5:4 | D5:12 B4:4 |
                   E5:6 C5:2 A4:8 | F5:6 C5:2 A4:8 | B4:4 D5:4 G5:4 B5:4 | A5:12 r:4`;
    const B = 'Dm | Am | F | C | Dm | Am | E | E';
    const THEME_B = `D5:8 F5:8 | E5:8 C5:8 | F5:4 A5:4 C6:8 | G5:8 E5:8 |
                     F5:4 D5:4 A5:8 | E5:4 C5:4 A4:8 | G#4:8 B4:8 | E5:12 r:4`;
    const BEAT = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:2 R:2 R:2 R:2 R:2 R:2 5:2 R:2';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('rock-blaster', {
        songs: {
            drift: {
                title: '星くずの航路', tags: ['浮遊感', '緊張感'], genre: 'エレクトロ', melody: ['lead'], bpm: 116, gain: 0.11,
                reverb: { seconds: 2, tone: 0.55 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'vibes', volume: 0.55, pan: -0.1, reverb: 0.3 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.24, pan: 0.22, reverb: 0.25 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.25, reverb: 0.35 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.45 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Am | F | Am | G', comp: ARP, pad: 'hold', bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
