/**
 * ビッグツーの BGM：夜市のにぎわい（ト長調・4拍子で、跳ねるように進む）
 * 選んだわけ：屋台の明かりの下で、札を打ち合う人たちの軽いにぎわいを思わせる曲
 * A は弦が主題を歌い、B は鈴を添えて C から巡る
 */
(function () {
    const { repeat } = Sound;

    const THEME = `G5:4 B5:4 D6:4 B5:4 | E6:6 D6:2 B5:8 | C6:4 E6:4 G5:4 C6:4 | A5:8 F#5:4 D5:4 |
                   G5:2 A5:2 B5:4 D6:4 G6:4 | E6:4 B5:4 G5:8 | A5:4 C6:4 E6:4 C6:4 | D6:8 A5:4 r:4`;
    const BRIDGE = `E6:8 C6:4 G5:4 | F#6:8 D6:4 A5:4 | D6:4 B5:4 F#5:4 B5:4 | G5:8 E5:8 |
                    C6:4 E6:4 C6:4 G5:4 | C6:4 A5:4 E5:4 A5:4 | A5:4 D6:4 F#6:4 D6:4 | A5:12 r:4`;

    const COMP = 'x--x--x-x--x--x-';
    const BASS = 'R:4 R:2 5:2 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('x.o.x.o.x.o.x.o.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const yoichi = {
        title: '夜市のにぎわい',
        tags: ['明るい', 'にぎやか'],
        genre: '中華風',
        melody: ['lead'],
        bpm: 112,
        swing: 0.12,
        swingUnit: 2,
        gain: 0.14,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.14, tone: 2400, reverb: 0.15 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.85, volume: 0.9, pan: -0.08, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.25, pan: 0.3, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'G4', voices: 3, volume: 0.38, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 320, envelope: 0.6, decay: 0.35, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.45, kick: 0.55, snare: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', keys: COMP, bass: BASS, drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') } },
            A: { chords: 'G | Em | C | D | G | Em | Am | D', lead: THEME, keys: COMP, bass: BASS, drums: DRUMS },
            B: {
                chords: 'C | D | Bm | Em | C | Am | D | D',
                lead: BRIDGE,
                bell: 'r:16 | r:16 | r:8 B5:4 D6:4 | r:8 B5:4 G5:4 | r:16 | r:16 | r:16 | r:8 F#6:4 D6:4',
                keys: 'x-------x---x---',
                bass: BASS,
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('big-two', { songs: { yoichi } });
})();
