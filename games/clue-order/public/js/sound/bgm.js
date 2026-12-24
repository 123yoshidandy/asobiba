/**
 * ことばの順番の BGM：ならび屋の昼さがり（ヘ長調の軽いはねる曲）
 * 選んだわけ：相談しながら言葉を考える、のんきで明るい場に合わせて、木琴が短く歌う
 * 1小節は16ステップ
 */
(function () {
    const { repeat } = Sound;

    const CHORDS = 'F | Dm | A# | C7 | F | Am | A# | F';
    const THEME = `C5:4 F5:4 A5:8 | A5:4 F5:4 D5:8 | D5:4 F5:4 A#5:6 F5:2 | G5:4 E5:4 A#4:8 |
                   A5:4 C6:4 F5:8 | E5:4 C6:4 A5:8 | D6:4 A#5:4 F5:4 D5:4 | F5:12 r:4`;
    const COMP = '....x.......x...';
    const BASS = 'R:8 5:4 3:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const noon = {
        title: 'ならび屋の昼さがり',
        tags: ['ゆかい', 'のんびり'],
        genre: 'ポップ',
        melody: ['lead', 'flute'],
        bpm: 108,
        stepsPerBar: 16,
        gain: 0.11,
        reverb: { seconds: 1.2, tone: 0.55 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.65, pan: -0.1, reverb: 0.2 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.2, reverb: 0.25 },
            organ: { instrument: 'organ', mode: 'chords', center: 'E4', voices: 3, volume: 0.18, pan: 0.25, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { kick: 0.4, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | F | C7 | C7', organ: COMP, bass: BASS, drums: { hat: repeat('..o...o...o...o.', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, organ: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Dm | A# | F | C | Dm | A# | C7 | C7',
                flute: 'F5:8 A5:8 | D5:8 F5:8 | A5:16 | G5:8 E5:8 | A5:8 D6:8 | A#5:8 F5:8 | G5:16 | E5:8 r:8',
                organ: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('clue-order', { songs: { main: noon } });
})();
