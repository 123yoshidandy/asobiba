/**
 * どんぐりの小道の BGM：生け垣のかくれんぼ（イ短調・小走りの木の音）
 * 選んだわけ：追われながら道を選ぶので、急ぎ足の拍と短く跳ねる主旋律にして、長調の B で一息つかせる
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Am | G | F | E7 | Am | C | Dm | E7';
    const THEME = `A4:2 C5:2 E5:4 A5:4 E5:4 | D5:2 G5:2 B5:4 D6:8 | C6:4 A5:4 F5:4 A5:4 | B5:6 G#5:2 E5:8 |
                   E5:2 A5:2 C6:4 E6:4 C6:4 | G5:4 E5:4 C6:8 | D6:4 A5:4 F5:4 D5:4 | E5:12 r:4`;
    const CHORDS_B = 'C | G | Am | F | C | G | E7 | E7';
    const THEME_B = `E6:8 C6:4 G5:4 | D6:8 B5:4 G5:4 | C6:6 E6:2 A5:8 | A5:4 C6:4 F6:8 |
                     G5:4 C6:4 E6:4 G6:4 | D6:8 B5:8 | B5:4 G#5:4 D6:4 B5:4 | E6:12 r:4`;
    const BEAT = {
        kick: repeat('x.......x..x....', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };
    const BASS = 'R:2 r:2 5:2 r:2 R:2 r:2 5:2 r:2';
    const ARP = '0 1 2 1 0 1 2 1';

    Sound.register('acorn-maze', {
        songs: {
            hedge: {
                title: '生け垣のかくれんぼ',
                tags: ['緊張感', 'コミカル'],
                genre: 'ポップ',
                melody: ['lead'],
                bpm: 122,
                gain: 0.12,
                reverb: { seconds: 0.9, tone: 0.5 },
                humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.55, pan: -0.1, reverb: 0.18 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.26, pan: 0.22, reverb: 0.12 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.62, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.28, kick: 0.5, snare: 0.25 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Am | G | F | E7', bass: BASS, drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') } },
                    A: { chords: CHORDS_A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                    B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'B', 'A', 'B']
            }
        }
    });
})();
