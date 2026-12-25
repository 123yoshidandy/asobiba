/**
 * 掼蛋の BGM：川辺の夕涼み（ト長調・4拍子で、五音の節がゆるやかに跳ねる）
 * 選んだわけ：水辺の卓を四人で囲み、味方と目配せしながら打つ夕方を思わせる曲
 * A は弦をはじく主題、A' は鈴が答える。B は C から巡って G に落ち着き、C は笛がゆったり歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：G | Em | C | D | G | Em | Am | D
    const HEAD = `B4:4 D5:4 E5:4 D5:4 | G5:6 E5:2 B4:8 | C5:4 E5:4 G5:4 E5:4 | D5:8 A4:8 |
                  B4:4 D5:4 G5:4 D5:4 | E5:4 G5:4 E5:4 B4:4 | C5:4 E5:4 A5:4 E5:4`;
    const THEME = `${HEAD} | F#5:8 D5:8`;
    const THEME_TURN = `${HEAD} | D5:4 F#5:4 A5:8`;
    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';

    const BELL = `r:16 | r:8 G5:4 B5:4 | r:16 | r:8 F#5:4 A5:4 |
                  r:16 | r:8 B5:4 G5:4 | r:16 | r:12 A5:4`;

    const COMP = 'x---x-----x-----';
    const BASS = 'R:6 R:2 5:8';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const kawabe = {
        title: '川辺の夕涼み',
        tags: ['落ち着いた', '明るい'],
        genre: '中華風',
        melody: ['lead'],
        bpm: 92,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.14,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.7, volume: 0.9, pan: -0.1, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.28, pan: 0.3, reverb: 0.3, delay: 0.15 },
            flute: { instrument: 'flute', volume: 0.3, pan: 0.1, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.38, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { hat: 0.45, kick: 0.45 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME_TURN, bell: BELL, keys: COMP, bass: BASS, drums: DRUMS },
            B: {
                chords: 'C | D | Bm | Em | Am | D | G | G',
                lead: `E5:6 G5:2 C6:8 | D6:6 A5:2 F#5:8 | D5:4 F#5:4 B5:4 F#5:4 | G5:8 E5:8 |
                       A4:4 C5:4 E5:4 A5:4 | F#5:4 A5:4 F#5:4 D5:4 | G5:8 D5:4 B4:4 | G4:8 r:8`,
                keys: 'x-------x---x---',
                bass: BASS,
                drums: DRUMS
            },
            C: {
                chords: 'Em | C | G | D | Em | C | D | D',
                flute: `B4:16 | E5:8 G5:8 | D5:16 | A4:8 F#5:8 |
                        G5:8 E5:8 | C5:8 E5:8 | D5:16 | F#5:8 A5:4 r:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('guandan', { songs: { kawabe } });
})();
