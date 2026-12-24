/**
 * どうぶつダービーの BGM：はらっぱ競走（ハ長調・はずむポルカ）
 * 選んだわけ：どうぶつたちが重なりながら走る、にぎやかでのどかな競走に
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:2 G5:2 C6:4 G5:2 E5:2 G5:4 | A5:2 C6:2 A5:4 F5:8 | B5:2 D6:2 B5:4 G5:8 | C6:2 B5:2 C6:2 G5:2 E5:8 |
                   E5:2 G5:2 C6:4 G5:2 E5:2 G5:4 | F5:2 A5:2 C6:4 D6:4 C6:4 | B5:4 G5:4 D6:4 B5:4 | C6:8 r:8`;
    const ANSWER = `A5:4 C6:4 E6:6 C6:2 | A5:4 F5:4 C6:8 | G5:4 C6:4 E6:6 C6:2 | B5:4 G5:4 D6:8 |
                    A5:4 C6:4 E6:6 C6:2 | A5:4 F5:4 D6:8 | B5:2 C6:2 D6:4 B5:4 G5:4 | G5:4 B5:4 D6:8`;
    const BASS = 'R:4 r:4 5:4 r:4';
    const CHANK = '....x.......x...';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const turf = {
        title: 'はらっぱ競走',
        tags: ['明るい', 'にぎやか'],
        genre: '童謡・マーチ',
        melody: ['lead'],
        bpm: 116,
        gain: 0.1,
        reverb: { seconds: 1.4, tone: 0.55 },
        delay: { time: 0.5, feedback: 0.18, tone: 2600, reverb: 0.15 },
        humanize: { time: 0.004, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.1, reverb: 0.2, delay: 0.08 },
            keys: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, strum: 0.006, volume: 0.45, pan: 0.28, brightness: 0.65, gate: 0.3, reverb: 0.15 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.26, cutoff: 1100, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.8, cutoff: 440, decay: 0.2, sustain: 0.3, release: 0.05, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 8000, levels: { kick: 0.7, snare: 0.45, hat: 0.25 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'C | F | G | G7',
                keys: CHANK,
                bass: BASS,
                drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') }
            },
            A: {
                chords: 'C | F | G | C | C | F | G | C',
                lead: THEME,
                keys: CHANK,
                bass: BASS,
                drums: DRUMS
            },
            B: {
                chords: 'Am | F | C | G | Am | Dm | G | G7',
                lead: ANSWER,
                keys: CHANK,
                pad: 'hold',
                bass: BASS,
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('animal-derby', { songs: { turf } });
})();
