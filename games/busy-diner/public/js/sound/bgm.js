/**
 * いそがし食堂の BGM：のれんの向こう（ヘ長調・小走りのマリンバ）
 * 選んだわけ：注文をさばいて店を回す遊びなので、軽い足どりで気が散らない曲にする
 */
(function () {
    const { repeat } = Sound;
    const A = 'F | Dm | Bb | C | F | Am | Bb | C';
    const THEME = `F5:4 A5:4 C6:4 A5:4 | D6:4 A5:4 F5:8 | Bb5:4 D6:4 F5:4 Bb5:4 | G5:4 E5:4 C5:8 |
                   A5:2 r:2 A5:2 r:2 C6:4 F5:4 | E5:4 A5:4 C6:8 | D6:4 Bb5:4 F5:4 D5:4 | C5:4 E5:4 G5:4 r:4`;
    const B = 'Bb | F | Gm | C | Bb | F | C | F';
    const THEME_B = `D6:6 Bb5:2 F5:8 | C6:6 A5:2 F5:8 | Bb5:4 G5:4 D5:4 G5:4 | E5:4 G5:4 C6:8 |
                     F5:4 Bb5:4 D6:4 F6:4 | C6:4 A5:4 F5:8 | G5:4 C6:4 E5:4 G5:4 | F5:12 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.o.x.o.x.o.x.o.', 8, '|') };
    const BASS = 'R:4 r:4 5:4 r:4';
    const ARP = '0 2 1 2 0 2 1 2';
    Sound.register('busy-diner', {
        songs: {
            noren: {
                title: 'のれんの向こう', tags: ['軽快', 'あたたかい'], genre: 'ポップ', melody: ['lead'], bpm: 112, gain: 0.11,
                reverb: { seconds: 1.1, tone: 0.5 }, humanize: { time: 0.004, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.45, pan: -0.1, reverb: 0.2 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.24, pan: 0.22, reverb: 0.12 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.7 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.25, kick: 0.45, snare: 0.22 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'F | Bb | F | C', comp: ARP, bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
