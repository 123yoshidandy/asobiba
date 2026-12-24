/**
 * 染めひろげの BGM：色うつりの午後（ハ長調の軽い4拍子）
 * 選んだわけ：石が次々に染まる明るさに合わせて、木琴ふうの粒がころがる曲にした。考える邪魔にならないよう打楽器は控えめ
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x...x...x...x...';
    const BASS = 'R:6 R:2 5:4 R:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const main = {
        title: '色うつりの午後',
        tags: ['軽やか', '考える'],
        genre: 'ポップ',
        melody: ['lead', 'flute'],
        bpm: 104,
        gain: 0.11,
        reverb: { seconds: 1.4, tone: 0.5 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.65, pan: -0.15, reverb: 0.25 },
            flute: { instrument: 'flute', volume: 0.4, pan: 0.2, reverb: 0.3 },
            piano: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.28, pan: 0.2, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.995, release: 0.15, volume: 0.6, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { kick: 0.35, hat: 0.15 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | Am | F | G', piano: COMP, bass: BASS },
            A: {
                chords: 'C | Am | F | G | C | Em | F | C',
                lead: `E5:4 G5:4 C6:4 G5:4 | A5:6 E5:2 C5:8 | F5:4 A5:4 C6:4 A5:4 | G5:6 D5:2 B4:8 |
                       E5:4 G5:4 E5:4 C5:4 | B4:4 E5:4 G5:8 | A5:4 F5:4 A5:4 C6:4 | C6:12 r:4`,
                piano: COMP,
                bass: BASS,
                drums: BEAT
            },
            B: {
                chords: 'F | G | Em | Am | Dm | G | C | G',
                flute: 'A5:8 F5:8 | B5:8 G5:8 | G5:8 E5:8 | A5:12 r:4 | F5:8 D5:8 | G5:8 B5:8 | C6:12 r:4 | D5:8 G5:8',
                piano: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('spread-stones', { songs: { main } });
})();
