/**
 * 光の跡 の BGM：夜の回路（ホ短調の、電子音で刻む速めの曲）
 * 選んだわけ：通った跡が壁になっていく、詰め合いのゲーム。せわしなくしすぎず、矩形波の主旋律とシンセベースの刻みで、じりじり迫る感じを出した
 * A は主旋律、B は明るい和音へ上がり、休憩の C は鈴がまばらに鳴る。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:2 G5:2 B5:4 G5:2 E5:2 B4:4 | E5:2 G5:2 C6:4 G5:2 E5:2 G5:4 |
                   D5:2 G5:2 B5:4 G5:2 D5:2 B4:4 | D5:2 F#5:2 A5:4 F#5:2 D5:2 A4:4 |
                   E5:2 G5:2 B5:4 E6:2 B5:2 G5:4 | C6:2 B5:2 A5:4 G5:2 A5:2 E5:4 |
                   B4:4 D#5:4 F#5:4 D#5:4 | E5:12 r:4`;
    const CHORDS_A = 'Em | C | G | D | Em | Am | B | Em';

    const COMP = '..x...x...x...x.';
    const BASS = 'R:2 R:2 5:2 R:2 R:2 R:2 5:2 R:2';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), snare: repeat('....x.......x...', 8, '|') };

    const circuit = {
        title: '夜の回路',
        tags: ['疾走', '緊張'],
        genre: 'テクノ',
        melody: ['lead'],
        bpm: 122,
        swing: 0,
        gain: 0.09,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.002, velocity: 0.05 },
        parts: {
            lead: { instrument: 'chip', wave: 'pulse', duty: 0.25, volume: 0.42, pan: -0.05, reverb: 0.2, delay: 0.14 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.35, delay: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.4 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.45, hat: 0.28, snare: 0.32 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'Em | Em | C | B',
                keys: COMP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | D | Em | Em | C | D | B | B',
                lead: `G5:4 E5:2 G5:2 C6:8 | A5:4 F#5:2 A5:2 D6:8 |
                       B5:4 G5:2 B5:2 E6:8 | B5:2 G5:2 E5:4 G5:2 B5:2 E5:4 |
                       C6:4 G5:2 C6:2 E6:8 | D6:4 A5:2 D6:2 F#6:8 |
                       D#6:4 B5:4 F#5:4 B5:4 | B5:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: {
                chords: 'Em | Am | C | B | Em | Am | B | B',
                bell: `B5:8 E6:8 | C6:8 E6:8 | G5:8 C6:8 | F#5:8 B5:8 |
                       G5:8 B5:8 | A5:8 C6:8 | F#5:8 D#6:8 | B5:12 r:4`,
                strings: 'hold',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            A2: { label: 'A（戻り）', chords: CHORDS_A, lead: THEME, strings: 'hold', keys: COMP, bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('light-trails', { songs: { main: circuit } });
})();
