/**
 * 紙ずもうの BGM：とんとん櫓
 * 選んだわけ：土俵をたたく遊びなので、太鼓の刻みと陽気な五音の節を合わせた
 */
(function () {
    const { repeat } = Sound;
    const A = 'D | D | G | D | Bm | G | A | D';
    const THEME = `A4:4 B4:4 D5:4 E5:4 | F#5:8 E5:4 D5:4 | B4:4 D5:4 E5:4 B5:4 | A5:12 r:4 |
                   B5:4 A5:4 F#5:8 | D5:4 E5:4 B4:8 | A4:4 B4:4 E5:4 A5:4 | D5:12 r:4`;
    const B = 'G | D | G | A | Bm | G | A | D';
    const THEME_B = `D5:6 E5:2 B4:8 | A4:6 D5:2 F#5:8 | B5:6 A5:2 D5:8 | E5:12 r:4 |
                     F#5:4 F#5:4 D5:4 B4:4 | D5:4 E5:4 D5:4 B4:4 | A4:4 E5:4 A5:8 | F#5:4 E5:4 D5:8`;
    const BEAT = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:4 5:4 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('paper-sumo', {
        songs: {
            dohyo: {
                title: 'とんとん櫓', tags: ['祭り', '明るい'], genre: '和風', melody: ['lead'], bpm: 100, gain: 0.11,
                reverb: { seconds: 1.4, tone: 0.5 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'pluck', volume: 0.5, pan: -0.1, reverb: 0.25 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.22, pan: 0.22, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.45 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'D | D | G | D', comp: ARP, pad: 'hold', bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
