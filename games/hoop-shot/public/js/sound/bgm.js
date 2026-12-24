/**
 * シュート練習の BGM：放課後の体育館
 * 選んだわけ：球をつくような低いはね方と、軽いカリンバで、何本でも投げたくなる調子にした
 */
(function () {
    const { repeat } = Sound;
    const A = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const THEME = `A5:4 C6:4 F5:8 | r:4 D5:4 F5:4 A5:4 | Bb5:6 F5:2 D5:8 | E5:4 G5:4 C6:8 |
                   C6:4 A5:4 F5:4 A5:4 | D6:8 A5:8 | G5:4 Bb5:4 D6:4 Bb5:4 | C6:12 r:4`;
    const B = 'Bb | C | Am | Dm | Bb | C | F | F';
    const THEME_B = `D5:8 F5:4 Bb5:4 | G5:8 E5:8 | C6:4 A5:4 E5:8 | F5:4 A5:4 D6:8 |
                     Bb5:4 F5:4 D5:8 | E5:4 G5:4 C6:8 | A5:4 C6:4 F5:8 | F5:12 r:4`;
    const BEAT = { kick: repeat('x.....x.x.......', 8, '|'), rim: repeat('....o.......o...', 8, '|'), shaker: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:6 R:2 5:4 R:4';
    Sound.register('hoop-shot', {
        songs: {
            gym: {
                title: '放課後の体育館', tags: ['軽快', 'のんびり'], genre: 'ファンク', melody: ['lead'], bpm: 100, gain: 0.11,
                reverb: { seconds: 1.6, tone: 0.45 }, humanize: { time: 0.004, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'kalimba', volume: 0.55, pan: -0.1, reverb: 0.25 },
                    comp: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.18, pan: 0.18, reverb: 0.25 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.42, gate: 0.55 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.45, rim: 0.35, shaker: 0.25 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', comp: 'hold', bass: BASS, drums: { shaker: repeat('..o...o...o...o.', 4, '|') } },
                    A: { chords: A, lead: THEME, comp: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'B', 'A', 'B']
            }
        }
    });
})();
