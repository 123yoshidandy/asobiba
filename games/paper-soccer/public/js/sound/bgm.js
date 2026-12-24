/**
 * 紙サッカーの BGM：放課後の鉛筆（ト長調のはねる4拍子）
 * 選んだわけ：放課後の机で遊ぶ軽さに合わせて、親指ピアノの短い旋律と、ゆるい打楽器にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const main = {
        title: '放課後の鉛筆',
        tags: ['軽やか', '遊び'],
        genre: 'ポップ',
        melody: ['lead', 'clarinet'],
        bpm: 112,
        swing: 0.18,
        gain: 0.1,
        reverb: { seconds: 1.2, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.12 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.7, pan: -0.15, reverb: 0.25 },
            clarinet: { instrument: 'clarinet', volume: 0.35, pan: 0.2, reverb: 0.25 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.5, volume: 0.28, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.995, release: 0.15, volume: 0.6, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { kick: 0.35, snare: 0.2, hat: 0.12 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', guitar: COMP, bass: BASS },
            A: {
                chords: 'G | Em | C | D | G | Bm | C | G',
                lead: `D5:4 G5:4 B5:4 G5:4 | E5:4 G5:4 B5:8 | C6:4 G5:4 E5:4 G5:4 | A5:8 F#5:8 |
                       B5:4 D6:4 B5:4 G5:4 | F#5:4 B5:4 D6:8 | E5:4 G5:4 C6:4 E6:4 | G5:12 r:4`,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            },
            B: {
                chords: 'Em | C | G | D | Em | C | Am | D',
                clarinet: 'B4:8 E5:8 | C5:8 E5:8 | D5:12 r:4 | A4:8 D5:8 | G5:8 E5:8 | E5:8 C5:8 | A4:8 C5:8 | D5:16',
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('paper-soccer', { songs: { main } });
})();
