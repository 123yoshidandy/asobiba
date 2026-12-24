/**
 * 釣りびよりの BGM：水辺の昼下がり（ニ長調・ゆったりした笛と分散和音）
 * 選んだわけ：当たりを待つ時間が長いので、音が少なく、のんびりした曲にする
 */
(function () {
    const A = 'D | Bm | G | A | D | F#m | G | A';
    const THEME = `F#5:8 A5:4 D6:4 | B5:12 r:4 | G5:6 A5:2 B5:4 D6:4 | C#6:8 A5:4 r:4 |
                   F#5:4 E5:4 F#5:4 A5:4 | C#6:8 A5:8 | B5:6 A5:2 G5:4 B5:4 | A5:12 r:4`;
    const B = 'G | D | Em | Bm | G | D | A | A';
    const THEME_B = `D6:8 B5:8 | A5:8 F#5:8 | G5:4 B5:4 E6:8 | D6:12 r:4 |
                     B5:4 D6:4 G5:8 | F#5:4 A5:4 D6:8 | C#6:6 B5:2 A5:8 | E5:4 A5:4 C#6:4 r:4`;
    const ARP = '0 1 2 3 2 1 2 1';
    const BASS = 'R:8 5:8';
    Sound.register('fishing-day', {
        songs: {
            mizube: {
                title: '水辺の昼下がり', tags: ['落ち着いた'], genre: 'アコースティック', melody: ['lead'], bpm: 84, gain: 0.11,
                reverb: { seconds: 2, tone: 0.5 }, humanize: { time: 0.006, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'flute', volume: 0.4, pan: -0.1, reverb: 0.28 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.25, pan: 0.2, reverb: 0.2 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.45 }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'D | G | D | A', comp: ARP, bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, bass: BASS },
                    B: { chords: B, lead: THEME_B, comp: ARP, bass: BASS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
