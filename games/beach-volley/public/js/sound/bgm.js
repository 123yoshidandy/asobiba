/**
 * ビーチバレーの BGM：波打ちぎわのサーブ
 * 選んだわけ：夏の砂浜らしい明るい長調で、裏打ちの和音とはずむベースを置いた
 */
(function () {
    const { repeat } = Sound;
    const A = 'G | Em | C | D | G | Em | Am | D';
    const THEME = `B4:2 D5:2 G5:4 D5:4 B4:4 | G5:4 E5:4 B4:8 | C5:2 E5:2 G5:4 E5:4 C5:4 | D5:8 A5:8 |
                   G5:4 B5:4 G5:4 D5:4 | E5:4 G5:4 B5:8 | A5:4 E5:4 C5:4 E5:4 | D5:12 r:4`;
    const B = 'C | D | Bm | Em | C | D | G | G';
    const THEME_B = `E5:6 G5:2 C6:8 | A5:6 F#5:2 D5:8 | D5:4 F#5:4 B5:8 | G5:4 E5:4 B4:8 |
                     C5:4 E5:4 G5:8 | D5:4 F#5:4 A5:8 | B4:4 D5:4 G5:8 | G5:12 r:4`;
    const BEAT = { kick: repeat('x.....x.x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:6 5:2 R:4 5:4';
    const OFF = 'r:2 0:2 r:2 1:2 r:2 2:2 r:2 1:2';
    Sound.register('beach-volley', {
        songs: {
            shore: {
                title: '波打ちぎわのサーブ', tags: ['明るい', '軽快'], genre: 'ポップ', melody: ['lead'], bpm: 116, gain: 0.11,
                reverb: { seconds: 1.5, tone: 0.55 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'vibes', volume: 0.5, pan: -0.1, reverb: 0.25 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'G3', volume: 0.24, pan: 0.22, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.18, reverb: 0.3 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.3, kick: 0.45 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'G | Em | C | D', comp: OFF, pad: 'hold', bass: BASS },
                    A: { chords: A, lead: THEME, comp: OFF, pad: 'hold', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: OFF, pad: 'hold', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
