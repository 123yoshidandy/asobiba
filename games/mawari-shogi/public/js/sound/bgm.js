/**
 * まわり将棋の BGM：縁側ぐるり（ニ長調の五音・はずむ）
 * 選んだわけ：盤の外周をぐるぐる回る遊びなので、同じ形がめぐる、五音音階の明るい節にした。笛が歌い、はじく弦が拍を回す
 */
(function () {
    const { repeat } = Sound;

    // A（8小節）：D | Bm | G | A | D | Bm | Em A | D
    const THEME = `D5:4 E5:2 F#5:2 A5:4 F#5:4 | B5:6 A5:2 F#5:8 | D5:4 E5:4 B5:4 A5:2 G5:2 | E5:8 A4:4 C#5:4 |
                   D5:2 F#5:2 A5:4 D6:4 A5:4 | B5:4 D6:4 F#5:8 | G5:4 E5:4 A5:4 E5:4 | D5:12 r:4`;
    const CHORDS_A = 'D | Bm | G | A | D | Bm | Em:8 A:8 | D';

    // B（8小節）：G から開いて、A で頭へ戻る
    const BRIDGE = `B5:8 D6:4 B5:4 | A5:8 F#5:8 | G5:4 B5:4 E5:8 | F#5:8 D5:8 |
                    B5:4 A5:4 G5:4 D5:4 | A5:4 F#5:4 D5:8 | E5:4 G5:4 B5:4 A5:4 | E5:8 C#5:4 r:4`;
    const CHORDS_B = 'G | D | Em | Bm | G | D | Em | A';

    const PLUCK = '0:2 2:2 1:2 2:2 0:2 2:2 1:2 2:2';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), rim: repeat('....x.......x.x.', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const veranda = {
        title: '縁側ぐるり',
        tags: ['軽快', '明るい'],
        genre: '和風',
        melody: ['lead'],
        bpm: 104,
        gain: 0.115,
        swing: 0.08,
        swingUnit: 2,
        reverb: { seconds: 1.5, tone: 0.5 },
        humanize: { time: 0.005, velocity: 0.07 },
        parts: {
            lead: { instrument: 'flute', volume: 0.55, pan: -0.08, reverb: 0.28 },
            koto: { instrument: 'pluck', mode: 'arp', from: 'D4', brightness: 0.7, volume: 0.45, pan: 0.22, reverb: 0.25 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.22, pan: 0.05, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, volume: 0.7, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.6, rim: 0.35, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | Bm | G | A', koto: PLUCK, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, koto: PLUCK, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, koto: PLUCK, pad: 'hold', bass: BASS, drums: DRUMS },
            C: { label: '間', chords: 'D | Bm | G | A', koto: PLUCK, pad: 'hold', bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B', 'A', 'C']
    };

    Sound.register('mawari-shogi', { songs: { veranda } });
})();
