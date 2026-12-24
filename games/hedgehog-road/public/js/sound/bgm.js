/**
 * はりねずみの帰り道の BGM：夕やけの寄り道（ヘ長調・とことこ歩く笛の音）
 * 選んだわけ：間合いを見て1歩ずつ進むので、歩くくらいの速さのあたたかい旋律にする
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const THEME = `C5:4 F5:4 A5:4 F5:4 | D5:4 F5:4 A5:8 | Bb5:4 F5:4 D5:4 F5:4 | G5:6 E5:2 C5:8 |
                   F5:4 A5:4 C6:4 A5:4 | D6:4 A5:4 F5:8 | G5:4 Bb5:4 D5:4 G5:4 | E5:12 r:4`;
    const CHORDS_B = 'Bb | C | Am | Dm | Bb | C | F | C7';
    const THEME_B = `D6:6 Bb5:2 F5:8 | E5:4 G5:4 C6:8 | C6:6 A5:2 E5:8 | F5:4 A5:4 D6:8 |
                     Bb5:4 D6:4 F5:4 Bb5:4 | C6:4 G5:4 E5:8 | F5:4 A5:4 C6:4 F6:4 | E5:4 G5:4 Bb5:4 r:4`;
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('..o...o...o...o.', 8, '|')
    };
    const BASS = 'R:4 r:4 5:4 r:4';
    const ARP = '0 1 2 1 0 1 2 1';

    Sound.register('hedgehog-road', {
        songs: {
            stroll: {
                title: '夕やけの寄り道',
                tags: ['のんびり', 'コミカル'],
                genre: 'ポップ',
                melody: ['lead'],
                bpm: 112,
                gain: 0.12,
                reverb: { seconds: 1.2, tone: 0.5 },
                humanize: { time: 0.004, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'flute', volume: 0.5, pan: -0.08, reverb: 0.25 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.3, pan: 0.22, reverb: 0.15 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.7 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.45, snare: 0.22 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', comp: ARP, bass: BASS },
                    A: { chords: CHORDS_A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                    B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
