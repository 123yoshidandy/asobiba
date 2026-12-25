/**
 * ことばなぞり の BGM：葉かげの筆（ト長調の、木琴がころがる穏やかな曲）
 * 選んだわけ：じっと盤を見て言葉を探すので、考えの邪魔をしない柔らかい音と、ゆるい揺れにした
 * A は主題、B は少し高いところで問いかけ、C は鈴だけの休み。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `B4:4 D5:4 G5:6 F#5:2 | E5:4 G5:4 E5:8 | C5:4 E5:4 A5:6 G5:2 | F#5:4 A5:4 D5:8 |
                   B4:4 D5:4 G5:6 A5:2 | B5:4 G5:4 E5:8 | C6:4 A5:4 F#5:4 A5:4 | G5:12 r:4`;
    const CHORDS_A = 'G | Em | Am | D | G | Em | D | G';

    const COMP = 'x.......x.......';
    const BASS = 'R:6 r:2 5:6 r:2';
    const BEAT = { hat: repeat('....o.......o...', 8, '|'), kick: repeat('o...............', 8, '|') };

    const leaves = {
        title: '葉かげの筆',
        tags: ['穏やか', '軽やか'],
        genre: 'アコースティック',
        melody: ['lead'],
        bpm: 88,
        swing: 0.1,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.55, pan: -0.05, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.28, pan: 0.3, reverb: 0.4, delay: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.18, pan: -0.25, reverb: 0.4 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.42, pan: 0.2, reverb: 0.25 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.45, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.3, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | Am | D', keys: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | G | Am | Em | C | G | A | D',
                lead: `E5:6 G5:2 C6:8 | D5:6 G5:2 B5:8 | C5:6 E5:2 A5:8 | B4:6 E5:2 G5:8 |
                       G5:6 E5:2 C6:8 | B5:6 G5:2 D5:8 | C#5:6 E5:2 A5:8 | F#5:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: {
                chords: 'Em | C | G | D | Em | Am | D | D',
                bell: `B5:8 G5:8 | E6:8 C6:8 | D6:8 B5:8 | A5:16 |
                       G5:8 E6:8 | C6:8 A5:8 | F#5:8 A5:8 | D6:12 r:4`,
                strings: 'hold',
                bass: 'R:8 5:8'
            },
            A2: { label: 'A（戻り）', chords: CHORDS_A, lead: THEME, strings: 'hold', keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('word-trail', { songs: { main: leaves } });
})();
