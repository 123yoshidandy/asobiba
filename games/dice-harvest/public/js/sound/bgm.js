/**
 * ヘックメックの BGM：刈り入れの輪舞（ト長調の、村の踊りのポルカ風）
 * 選んだわけ：サイコロを振ってはタイルを束ねていく、収穫祭のにぎわい。アコーディオンが刻み、クラリネット風の笛が軽く跳ねる
 * A は主題、A' はベルが合いの手を入れる。B はハ長調寄りに開け、C は短調めにひと休み。戻りの A はストリングスが支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `G5:2 B5:2 D6:4 B5:2 G5:2 D5:4 | E5:2 G5:2 C6:4 E6:4 C6:4 | D6:2 C6:2 A5:4 F#5:2 A5:2 C6:4 | B5:4 D6:4 G5:4 r:4 |
                   E5:2 G5:2 B5:4 G5:2 E5:2 B5:4 | C6:4 G5:4 E5:2 G5:2 C6:4 | A5:2 F#5:2 D5:4 F#5:2 A5:2 C6:4 | B5:4 G5:8 r:4`;
    const CHORDS_A = 'G | C | D7 | G | Em | C | D7 | G';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = 'r:16 | r:16 | r:16 | r:12 D6:2 B5:2 | r:16 | r:16 | r:16 | r:12 D6:2 B5:2';

    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const harvest = {
        title: '刈り入れの輪舞',
        tags: ['陽気', 'にぎやか'],
        genre: 'ポルカ風（舞曲）',
        melody: ['lead'],
        bpm: 112,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.85, pan: -0.1, reverb: 0.25 },
            bell: { instrument: 'bell', volume: 0.28, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            accordion: { instrument: 'accordion', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.4, snare: 0.4 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'G | C | D7 | D7',
                accordion: COMP,
                bass: BASS,
                drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, accordion: COMP, bass: BASS, drums: BEAT },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, accordion: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | G | Am | Em | C | G | A7 | D7',
                lead: `E5:4 G5:4 C6:4 G5:4 | D6:6 B5:2 G5:8 | C6:4 A5:4 E5:4 A5:4 | B5:6 G5:2 E5:8 |
                       G5:2 C6:2 E6:4 C6:4 G5:4 | B5:4 D6:4 B5:4 G5:4 | C#6:4 A5:4 E5:4 G5:4 | F#5:4 A5:4 C6:4 D6:4`,
                accordion: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: {
                chords: 'Em | C | Am | D7',
                lead: 'G5:8 B5:8 | E5:8 G5:8 | A5:8 C6:8 | F#5:12 r:4',
                accordion: '..x.......x.....',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 4, '|') }
            },
            A3: { label: 'A（戻り）', chords: CHORDS_A, lead: THEME, strings: 'hold', accordion: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('dice-harvest', { songs: { harvest } });
})();
