/**
 * アーボレータムの BGM：木もれ日の散歩（ニ長調のゆったりした4拍子）
 * 選んだわけ：じっくり庭を育てる考えどころの多い時間。歩く速さの旋律と、長く伸びる和音にする
 */
(function () {
    const { repeat } = Sound;

    const THEME = `F#5:8 A5:4 D6:4 | B5:8 F#5:8 | G5:4 B5:4 D6:8 | C#6:4 A5:4 E5:8 |
                   D5:4 F#5:4 A5:8 | D6:4 B5:4 G5:8 | A5:4 C#6:4 E5:4 G5:4 | D5:12 r:4`;
    const CHORDS = 'D | Bm | G | A | D | G | A7 | D';
    const BASS = 'R:8 3:4 5:4';
    const BEAT = { hat: repeat('x...x...x...x...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const main = {
        title: '木もれ日の散歩',
        tags: ['おだやか'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 88,
        gain: 0.09,
        reverb: { seconds: 1.8, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.75, pan: -0.1, reverb: 0.3 },
            organ: { instrument: 'organ', mode: 'chords', center: 'D4', voices: 3, volume: 0.13, pan: 0.2, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.65, levels: { kick: 0.25, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | Bm | G | A', organ: 'hold', bass: BASS },
            A: { chords: CHORDS, lead: THEME, organ: 'hold', bass: BASS, drums: BEAT },
            B: {
                chords: 'G | D | Em | A | G | F#m | Em7 | A7',
                lead: `B5:8 D6:8 | A5:8 F#5:8 | G5:4 E5:4 B5:8 | A5:4 C#6:4 E6:8 |
                       D6:8 B5:8 | C#6:8 A5:8 | B5:4 G5:4 E5:4 G5:4 | A5:8 r:8`,
                organ: 'hold',
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('tree-lane', { songs: { main } });
})();
