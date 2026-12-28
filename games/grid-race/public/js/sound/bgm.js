/**
 * レーストラックの BGM：目盛りの坂道（ニ長調の速い8ビート）
 * 選んだわけ：少しずつ速さを上げていく走りに合わせて、前へ進む低音と、短い合いの手の旋律にした
 */
(function () {
    const { repeat } = Sound;
    const COMP = 'x.x...x.x.x...x.';
    const BASS = 'R:2 R:2 5:2 R:2 R:2 R:2 5:2 5:2';
    const BEAT = { kick: repeat('x.......x.x.....', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const main = {
        title: '目盛りの坂道',
        tags: ['疾走', '明るい'],
        genre: 'ロック',
        melody: ['lead', 'brass'],
        bpm: 132,
        gain: 0.085,
        reverb: { seconds: 1.0, tone: 0.55 },
        humanize: { time: 0.004, velocity: 0.1 },
        parts: {
            lead: { instrument: 'softLead', volume: 0.55, pan: -0.1, reverb: 0.2 },
            brass: { instrument: 'brass', volume: 0.3, pan: 0.2, reverb: 0.2 },
            piano: { instrument: 'piano', mode: 'chords', center: 'E4', voices: 3, volume: 0.24, pan: 0.25, reverb: 0.15 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { kick: 0.45, snare: 0.28, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | D | G | A', piano: COMP, bass: BASS },
            A: {
                chords: 'D | Bm | G | A | D | F#m | G | D',
                lead: `F#5:2 A5:2 D6:4 A5:4 F#5:4 | D5:2 F#5:2 B5:4 F#5:8 | G5:2 B5:2 D6:4 B5:4 G5:4 | A5:6 E5:2 C#5:8 |
                       F#5:4 A5:4 D6:4 F#6:4 | E6:4 C#6:4 A5:8 | G5:2 B5:2 D6:2 B5:2 G6:4 D6:4 | D6:12 r:4`,
                piano: COMP,
                bass: BASS,
                drums: BEAT
            },
            B: {
                chords: 'Bm | G | D | A | Bm | G | Em | A',
                brass: 'B4:8 D5:8 | D5:8 B4:8 | A4:12 r:4 | C#5:8 E5:8 | F#5:8 D5:8 | G5:8 D5:8 | E5:8 B4:8 | A4:8 C#5:8',
                piano: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('grid-race', { songs: { main } });
})();
