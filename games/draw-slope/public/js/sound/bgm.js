/**
 * 線引き坂の BGM：黒板の午後（ヘ長調・4拍子・のんびりした木琴）
 * 選んだわけ：線の引き方をゆっくり考える遊びなので、間のある、やわらかい旋律にする。
 */
(function () {
    const A = 'F5:6 A5:2 C6:8 | A5:4 F5:4 D5:8 | Bb4:4 D5:4 F5:4 Bb5:4 | G5:12 r:4 | A5:6 C6:2 F6:8 | D6:4 A5:4 F5:8 | D5:4 G5:4 Bb5:4 D6:4 | C6:12 r:4';
    const B = 'D5:8 F5:4 Bb5:4 | C5:8 F5:4 A5:4 | Bb5:4 G5:4 D5:4 G5:4 | E5:12 r:4 | F5:8 D5:4 Bb4:4 | A5:8 F5:4 C5:4 | D5:4 F5:4 Bb5:4 D6:4 | C6:4 G5:4 E5:4 r:4';
    const CHORDS_A = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const CHORDS_B = 'Bb | F | Gm | C | Bb | F | Bb | C';
    const COMP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 5:8';
    Sound.register('draw-slope', {
        songs: {
            chalk: {
                title: '黒板の午後', tags: ['のんびり', 'かわいい'], genre: 'ポップ', melody: ['lead'], bpm: 86, gain: 0.11,
                reverb: { seconds: 1.6, tone: 0.5 }, humanize: { time: 0.005, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.5, pan: -0.1, reverb: 0.25 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.2, pan: 0.22, reverb: 0.18 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.18, reverb: 0.35 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.34, gate: 0.6 }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', comp: COMP, pad: 'hold', bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, pad: 'hold', bass: BASS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, pad: 'hold', bass: BASS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
