/**
 * かくれ数列の BGM：手がかりの小部屋（ニ短調の、ゆったりしたスウィング風）
 * 選んだわけ：相手の並びを少しずつ読み解く、静かな推理の時間。ヴィブラフォンが問いかけ、エレピとベースがそっと支える
 * A は主題、A' はベルが合いの手を入れる。B はヘ長調に開け、C は伴奏を薄くしてひと休み。戻りの A はパッドが支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A4:2 D5:2 F5:4 E5:2 D5:2 A4:4 | G5:4 D5:2 Bb4:2 D5:4 G5:4 | E5:4 C#5:4 A4:2 C#5:2 E5:4 | F5:6 E5:2 D5:8 |
                   F5:2 D5:2 Bb4:4 D5:4 F5:4 | G5:2 F5:2 D5:4 Bb4:4 G5:4 | A5:4 G5:4 E5:4 C#5:4 | D5:12 r:4`;
    const CHORDS_A = 'Dm | Gm | A7 | Dm | Bb | Gm | A7 | Dm';

    const ANSWER = 'r:16 | r:16 | r:16 | r:12 A5:2 D6:2 | r:16 | r:16 | r:16 | r:12 F5:2 A5:2';

    const COMP = '....x.......x...';
    const BASS = 'R:6 r:2 5:6 r:2';
    const BEAT = {
        hat: repeat('o...o.o.o...o.o.', 8, '|'),
        snare: repeat('....o.......o...', 8, '|')
    };

    const clue = {
        title: '手がかりの小部屋',
        tags: ['静か', '推理'],
        genre: 'ラウンジ風',
        melody: ['lead'],
        bpm: 90,
        gain: 0.09,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.85, pan: -0.1, reverb: 0.3, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.25, pan: 0.3, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, pan: -0.2, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.35, pan: 0.25, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.35, snare: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Bb | Gm | A7', keys: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | C | Dm | Bb | Gm | C7 | F | A7',
                lead: `A5:6 F5:2 C5:8 | G5:6 E5:2 C5:8 | F5:4 A5:4 D5:8 | D5:4 F5:4 Bb4:8 |
                       Bb4:4 D5:4 G5:8 | E5:4 G5:4 C5:8 | F5:4 A5:4 C6:8 | E5:4 C#5:4 A4:8`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: { chords: 'Gm | Dm | Bb | A7', lead: 'D5:16 | F5:16 | D5:16 | C#5:12 r:4', keys: 'x...............', bass: 'R:16' },
            A3: { label: 'A（戻り）', chords: CHORDS_A, lead: THEME, pad: 'hold', keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('hidden-row', { songs: { clue } });
})();
