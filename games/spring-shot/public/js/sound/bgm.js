/**
 * ばねだまの BGM：はらっぱ日和（ト長調・はねる木の音）
 * 選んだわけ：狙いを定めて何度も撃つ遊びなので、急がせない中くらいの速さで、木琴の軽い主旋律にする
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const THEME = `D5:4 G5:4 B5:4 G5:4 | E5:4 G5:4 B5:8 | C6:4 G5:4 E5:4 G5:4 | A5:6 F#5:2 D5:8 |
                   G5:4 B5:4 D6:4 B5:4 | E6:4 B5:4 G5:8 | A5:4 C6:4 E5:4 A5:4 | F#5:12 r:4`;
    const CHORDS_B = 'C | D | Bm | Em | C | D | G | D7';
    const THEME_B = `E6:6 C6:2 G5:8 | F#5:4 A5:4 D6:8 | D6:6 B5:2 F#5:8 | G5:4 B5:4 E6:8 |
                     C6:4 E6:4 G5:4 C6:4 | D6:4 A5:4 F#5:8 | G5:4 B5:4 D6:4 G6:4 | F#5:4 A5:4 C6:4 r:4`;
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('..o...o...o...o.', 8, '|')
    };
    const BASS = 'R:4 5:4 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1';

    Sound.register('spring-shot', {
        songs: {
            meadow: {
                title: 'はらっぱ日和',
                tags: ['のんびり', '軽快'],
                genre: 'ポップ',
                melody: ['lead'],
                bpm: 108,
                gain: 0.12,
                reverb: { seconds: 1.1, tone: 0.5 },
                humanize: { time: 0.004, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.55, pan: -0.1, reverb: 0.2 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'B3', volume: 0.28, pan: 0.22, reverb: 0.15 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.22, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.7 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.3, kick: 0.5, snare: 0.25 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'G | Em | C | D', comp: ARP, bass: BASS },
                    A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
