/**
 * 光った順の BGM：星あかりの部屋（ヘ長調・オルゴールのような鈴の音）
 * 選んだわけ：覚える遊びなので、静かで耳に残りすぎない曲にする（遊んでいる間は止める）
 * tone0〜5 は、パネルごとの音
 */
(function () {
    const A = 'F | C | Dm | Bb | F | C | Bb | F';
    const THEME = `A5:4 C6:4 F6:8 | E6:4 C6:4 G5:8 | F5:4 A5:4 D6:8 | D6:4 Bb5:4 F5:8 |
                   C6:4 A5:4 F5:4 A5:4 | G5:4 C6:4 E6:8 | D6:4 F6:4 D6:4 Bb5:4 | A5:12 r:4`;
    const B = 'Dm | Am | Bb | F | Gm | Dm | C | C';
    const THEME_B = `F6:8 D6:8 | E6:8 C6:8 | D6:4 F6:4 Bb5:8 | C6:12 r:4 |
                     Bb5:4 D6:4 G5:8 | A5:4 F5:4 D6:8 | C6:6 D6:2 E6:8 | G5:4 C6:4 E6:4 r:4`;
    const ARP = '0 2 1 2 3 2 1 2';
    const BASS = 'R:8 5:8';
    const tone = (note) => [{ instrument: 'marimba', notes: `${note}:3`, unit: 0.1, volume: 0.22 }];
    Sound.register('light-order', {
        songs: {
            hoshi: {
                title: '星あかりの部屋', tags: ['神秘的', '落ち着いた'], genre: 'アンビエント', melody: ['lead'], bpm: 88, gain: 0.11,
                reverb: { seconds: 2.4, tone: 0.5 }, humanize: { time: 0.004, velocity: 0.04 },
                parts: {
                    lead: { instrument: 'bell', volume: 0.28, pan: -0.1, reverb: 0.3 },
                    comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.24, pan: 0.2, reverb: 0.2 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.4 }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'F | Bb | F | C', comp: ARP, bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, bass: BASS },
                    B: { chords: B, lead: THEME_B, comp: ARP, bass: BASS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        },
        effects: {
            tone0: tone('C5'), tone1: tone('E5'), tone2: tone('G5'), tone3: tone('C6'), tone4: tone('D5'), tone5: tone('A5')
        }
    });
})();
