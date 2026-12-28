/**
 * Guess Who?の BGM：虫めがねの午後（ト長調の、首をかしげながら歩くような曲）
 * 選んだわけ：質問を考える間も急かさないように、マリンバが問いかけて笛が答える
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const CHORDS = 'G | Em | C | D7 | G | Bm | C | G';
    const THEME = `D5:4 B4:4 G4:4 B4:4 | E5:6 D5:2 B4:8 | C5:4 E5:4 G5:8 | F#5:4 E5:4 D5:8 |
                   B4:4 D5:4 G5:8 | F#5:4 D5:4 B4:8 | E5:4 G5:4 C5:4 E5:4 | D5:4 B4:4 G4:8`;
    const COMP = '....x.......x...';
    const BASS = 'R:8 5:8';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') };

    const lens = {
        title: '虫めがねの午後',
        tags: ['ゆかい', 'かわいい'],
        genre: 'ポップ',
        melody: ['lead', 'flute'],
        bpm: 100,
        stepsPerBar: 16,
        gain: 0.11,
        reverb: { seconds: 1.1, tone: 0.5 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.65, pan: -0.15, reverb: 0.18 },
            flute: { instrument: 'flute', volume: 0.42, pan: 0.2, reverb: 0.25 },
            organ: { instrument: 'organ', mode: 'chords', center: 'D4', voices: 3, volume: 0.16, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.72, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.35, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | G | D7 | D7', organ: COMP, bass: BASS, drums: { hat: repeat('....o.......o...', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, organ: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | G | Am | D7 | C | Bm | Am | D7',
                flute: 'E5:8 G5:8 | D5:16 | C5:8 E5:8 | F#5:8 A5:8 | G5:8 E5:8 | D5:8 F#5:8 | E5:8 C5:8 | D5:8 r:8',
                organ: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('face-guess', { songs: { main: lens } });
})();
