/**
 * 見下ろしレースの BGM：周回ロード（イ長調・4拍子で、前へ前へと走る）
 * 選んだわけ：アクセルを踏みっぱなしの気持ちよさに合う、8分の刻みの軽いロック
 * A は矩形波の主題、B は F#m へ回って高く歌い、C は主題を抜いて刻みだけで走る
 */
(function () {
    const { repeat } = Sound;

    const HEAD = `A4:2 C#5:2 E5:4 A5:4 E5:4 | F#5:4 E5:2 C#5:2 E5:8 | D5:2 F#5:2 A5:4 F#5:4 D5:4 | E5:8 B4:4 G#4:4 |
                  A4:2 C#5:2 E5:4 A5:4 C#6:4 | B5:4 A5:2 F#5:2 A5:8 | D6:4 B5:4 G#5:4 E5:4`;
    const THEME = `${HEAD} | A5:8 r:8`;
    const CHORDS_A = 'A | F#m | D | E | A | D | E | A';
    const BASS = 'R:2 R:2 R:2 R:2 5:2 5:2 R:2 5:2';
    const COMP = 'x-x-..x-x-x-..x-';
    const DRUMS = { kick: repeat('x.......x.x.....', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const lapRoad = {
        title: '周回ロード',
        tags: ['明るい', '激しい'],
        genre: 'ロック',
        melody: ['lead'],
        bpm: 144,
        gain: 0.13,
        reverb: { seconds: 1.0, tone: 0.5 },
        delay: { time: 0.5, feedback: 0.12, tone: 2600, reverb: 0.15 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'softLead', volume: 0.4, pan: -0.08, reverb: 0.18, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.36, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'sawtooth', cutoff: 320, envelope: 0.6, decay: 0.3, sustain: 0.5, release: 0.05, volume: 0.42, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.95, levels: { hat: 0.4, kick: 0.6, snare: 0.45 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'A | A | D | E',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: COMP, bass: BASS, drums: DRUMS },
            B: {
                chords: 'F#m | D | A | E | F#m | D | E | E',
                lead: `C#6:8 A5:4 F#5:4 | D6:8 A5:8 | E6:4 C#6:4 A5:8 | B5:12 G#5:4 |
                       F#5:4 A5:4 C#6:4 A5:4 | D6:4 F#6:4 D6:4 A5:4 | B5:8 G#5:8 | E5:8 r:8`,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            C: {
                chords: 'D | E | A | A | D | E | A | A',
                keys: 'x-------x-------',
                bass: BASS,
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B', 'A', 'C']
    };

    Sound.register('top-racer', { songs: { lapRoad } });
})();
