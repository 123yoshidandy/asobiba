/**
 * なかま外れはだれ の BGM：ないしょの輪（ト長調・忍び足のピチカート）
 * 選んだわけ：話し合いの後ろで流れるので、少しだけ怪しく、声のじゃまをしない曲にする
 */
(function () {
    const { repeat } = Sound;
    const A = 'G | Em | C | D | G | Em | Am | D';
    const THEME = `D5:4 r:4 G5:4 r:4 | E5:4 r:4 B5:8 | E5:4 r:4 G5:4 C6:4 | A5:6 F#5:2 D5:8 |
                   B5:4 r:4 G5:4 r:4 | G5:4 r:4 E5:8 | C5:4 E5:4 A5:4 E5:4 | F#5:8 D5:4 r:4`;
    const B = 'C | D | Bm | Em | C | D | G | G';
    const THEME_B = `E5:6 G5:2 C6:8 | F#5:6 A5:2 D6:8 | D5:4 F#5:4 B5:4 F#5:4 | G5:12 r:4 |
                     C6:4 G5:4 E5:4 G5:4 | D6:4 A5:4 F#5:4 A5:4 | B5:4 D6:4 B5:4 G5:4 | G5:12 r:4`;
    const BEAT = { kick: repeat('x...............', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:4 r:4 5:4 r:4';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('odd-word-out', {
        songs: {
            circle: {
                title: 'ないしょの輪', tags: ['落ち着き', '軽快'], genre: 'ポップ', melody: ['lead'], bpm: 92, gain: 0.105,
                reverb: { seconds: 1.2, tone: 0.45 }, humanize: { time: 0.005, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.38, pan: -0.1, reverb: 0.22 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.2, pan: 0.2, reverb: 0.15 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { hat: 0.2, kick: 0.35 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'G | Em | C | D', comp: ARP, bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
