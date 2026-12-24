/**
 * 隊列撃ちの BGM：紙の行進
 * 選んだわけ：足並みをそろえて迫る隊列に合わせ、四つ打ちの低音が歩く短調の行進にした
 */
(function () {
    const { repeat } = Sound;
    const A = 'Em | Em | C | D | Em | Am | B | Em';
    const THEME = `E5:4 E5:2 F#5:2 G5:4 E5:4 | B4:8 E5:4 r:4 | C5:4 E5:4 G5:4 E5:4 | F#5:6 E5:2 D5:8 |
                   G5:4 G5:2 F#5:2 E5:4 B4:4 | C5:4 E5:4 A5:8 | F#5:4 D#5:4 B4:4 D#5:4 | E5:12 r:4`;
    const B = 'G | D | Am | Em | G | D | B | B';
    const THEME_B = `D5:4 G5:4 B5:8 | A5:4 F#5:4 D5:8 | C5:4 E5:4 A5:4 C6:4 | B5:12 r:4 |
                     B5:4 G5:4 D5:8 | A5:4 F#5:4 A4:8 | B4:4 D#5:4 F#5:8 | B5:12 r:4`;
    const BEAT = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:4 5:4 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('march-guard', {
        songs: {
            march: {
                title: '紙の行進', tags: ['緊張感', '行進'], genre: 'マーチ', melody: ['lead'], bpm: 108, gain: 0.11,
                reverb: { seconds: 1.4, tone: 0.5 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'square', volume: 0.5, pan: -0.1, reverb: 0.25 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.22, pan: 0.22, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.45 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Em | Em | C | D', comp: ARP, pad: 'hold', bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
