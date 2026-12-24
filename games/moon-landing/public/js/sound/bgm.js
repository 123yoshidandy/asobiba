/**
 * 月への着陸の BGM：静かの海へ
 * 選んだわけ：宇宙の広さが出るゆったりした鐘とパッドで、ていねいな操作のじゃまをしない
 */
(function () {
    const A = 'Am | F | C | G | Am | F | Dm | E';
    const THEME = `A5:8 E5:8 | F5:12 C6:4 | G5:8 E5:8 | D5:12 r:4 |
                   C6:8 A5:8 | A5:12 F5:4 | D5:8 F5:4 A5:4 | G#5:12 r:4`;
    const B = 'C | G | Am | Em | F | C | Dm | G';
    const THEME_B = `E5:4 G5:4 C6:8 | B5:8 D5:8 | C6:4 A5:4 E5:8 | G5:12 B5:4 |
                     A5:8 C6:8 | G5:8 E5:8 | F5:4 A5:4 D6:8 | B5:12 r:4`;
    Sound.register('moon-landing', {
        songs: {
            orbit: {
                title: '静かの海へ', tags: ['静か', 'ゆったり'], genre: 'アンビエント', melody: ['lead'], bpm: 76, gain: 0.11,
                reverb: { seconds: 2.8, tone: 0.4 }, humanize: { time: 0.006, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'bell', volume: 0.32, pan: -0.1, reverb: 0.45 },
                    arp: { instrument: 'musicBox', mode: 'arp', from: 'A3', volume: 0.14, pan: 0.25, reverb: 0.4 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.24, reverb: 0.45 },
                    bass: { instrument: 'pad', mode: 'bass', octave: 2, volume: 0.3, gate: 0.95 }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Am | F | C | G', pad: 'hold', bass: 'R:16', arp: '0 1 2 1' },
                    A: { chords: A, lead: THEME, pad: 'hold', bass: 'R:16', arp: '0 1 2 1' },
                    B: { chords: B, lead: THEME_B, pad: 'hold', bass: 'R:8 5:8', arp: '0 2 1 2' }
                },
                intro: ['intro'],
                loop: ['A', 'B']
            }
        }
    });
})();
