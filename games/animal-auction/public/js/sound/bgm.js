/**
 * どうぶつ市の BGM：市の朝の呼び声
 * 選んだわけ：にぎやかな市の立つ朝らしい、木の鍵盤とはずむ低音の長調にした
 */
(function () {
    const { repeat } = Sound;
    const A = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const THEME = `A4:2 C5:2 F5:4 C5:2 A4:2 C5:4 | D5:4 F5:4 A5:8 | Bb4:2 D5:2 F5:4 D5:4 Bb4:4 | C5:6 E5:2 G5:8 |
                   F5:4 A5:4 F5:2 C5:2 A4:4 | D5:2 E5:2 F5:4 D5:8 | G5:4 D5:4 Bb4:4 D5:4 | C5:12 r:4`;
    const B = 'Bb | C | Am | Dm | Bb | C | F | F';
    const THEME_B = `D5:6 F5:2 Bb5:8 | G5:6 E5:2 C5:8 | C5:4 E5:4 A5:8 | F5:4 D5:4 A4:8 |
                     Bb4:4 D5:4 F5:8 | C5:4 E5:4 G5:8 | A4:4 C5:4 F5:8 | F5:12 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o..o....o..o..', 8, '|') };
    const BASS = 'R:4 r:2 5:2 R:4 5:4';
    const ARP = '0 2 1 2 0 2 1 2';
    Sound.register('animal-auction', {
        songs: {
            market: {
                title: '市の朝の呼び声', tags: ['明るい', '軽快'], genre: 'ポップ', melody: ['lead'], bpm: 108, gain: 0.11,
                reverb: { seconds: 1.3, tone: 0.5 }, humanize: { time: 0.004, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'vibes', volume: 0.48, pan: -0.12, reverb: 0.22 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'F3', volume: 0.24, pan: 0.2, reverb: 0.18 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.17, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { hat: 0.3, kick: 0.45 } }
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
