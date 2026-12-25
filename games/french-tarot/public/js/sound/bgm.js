/**
 * フレンチタロットの BGM：裏町のカフェ（イ短調・3拍子で、アコーディオンが回る）
 * 選んだわけ：フランスのカフェで札を囲むゲームなので、アコーディオンの主題を、ピアノの刻みとベースのワルツで支えた
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:4 A5:4 C6:4 | B5:8 G#5:4 | A5:4 E5:4 C5:4 | D5:6 E5:2 F5:4 |
                   F5:4 D5:4 A5:4 | G#5:4 E5:4 B5:4 | C6:8 A5:4 | A5:12`;
    const CHORDS_A = 'Am | E7 | Am | Dm | Dm | E7 | Am | Am';
    const COMP = '....o-..o-..';
    const BASS = 'R:4 r:8';
    const BRUSH = { hat: repeat('....o...o...', 8, '|') };

    const song = {
        title: '裏町のカフェ',
        tags: ['おしゃれ', 'ワルツ'],
        genre: 'ワルツ',
        melody: ['lead'],
        bpm: 138,
        stepsPerBar: 12,
        swing: 0,
        gain: 0.13,
        reverb: { seconds: 1.8, tone: 0.5 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'accordion', volume: 0.6, pan: -0.12, reverb: 0.22 },
            flute: { instrument: 'flute', volume: 0.55, pan: 0.22, reverb: 0.3 },
            comp: { instrument: 'piano', mode: 'chords', center: 'C4', voices: 3, volume: 0.42, pan: 0.16, reverb: 0.2, gate: 0.6 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { hat: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | E7 | Am | E7', comp: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: THEME, comp: COMP, bass: BASS, drums: BRUSH },
            B: {
                chords: 'C | G7 | C | A7 | Dm | Am | B7 | E7',
                lead: `G5:8 E5:4 | F5:4 D5:4 B4:4 | C5:4 E5:4 G5:4 | A5:8 C#5:4 |
                       D5:4 F5:4 A5:4 | E5:8 C5:4 | D#5:4 F#5:4 A5:4 | G#5:12`,
                comp: COMP,
                bass: BASS,
                drums: BRUSH
            },
            C: {
                chords: 'F | C | E7 | Am | F | C | E7 | E7',
                flute: `A5:8 F5:4 | G5:8 E5:4 | B5:8 G#5:4 | A5:12 |
                        C6:8 A5:4 | G5:8 C5:4 | B4:4 D5:4 G#5:4 | E5:12`,
                comp: COMP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'C']
    };

    Sound.register('french-tarot', { songs: { main: song } });
})();
