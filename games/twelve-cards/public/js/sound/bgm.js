/**
 * 十二枚くらべの BGM：伏せ札の宵（ヘ長調のゆったりしたボサノバ）
 * 選んだわけ：伏せた札を一枚ずつ開いて考える、静かな時間に合うように。ヴィブラフォンが歌い、ギターが裏で刻む
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A4:4 C5:4 F5:6 E5:2 | D5:4 F5:4 A5:8 | Bb4:4 D5:4 G5:6 F5:2 | E5:8 C5:4 r:4 |
                   A4:4 C5:4 F5:4 A5:4 | F5:6 D5:2 A4:8 | Bb4:4 D5:4 E5:4 G5:4 | F5:12 r:4`;
    const CHORDS = 'Fmaj7 | Dm7 | Gm7 | C7 | Fmaj7 | Dm7 | C7 | F';
    const COMP = 'x..x..x...x..x..';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BEAT = { kick: repeat('x......ox......o', 8, '|'), hat: repeat('o.x.o.x.o.x.o.x.', 8, '|') };

    const main = {
        title: '伏せ札の宵',
        tags: ['おだやか', 'しっとり'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 92,
        gain: 0.09,
        reverb: { seconds: 1.8, tone: 0.45 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.75, pan: -0.1, reverb: 0.3 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.25, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.16, pan: -0.2, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { kick: 0.45, hat: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Fmaj7 | Dm7 | Gm7 | C7', guitar: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, guitar: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Bb | C7 | Am7 | Dm7 | Bb | C7 | F | C7',
                lead: `D5:8 F5:8 | E5:8 G5:8 | C5:8 E5:8 | F5:4 D5:4 A4:8 |
                       F5:4 D5:4 Bb4:4 D5:4 | G5:4 E5:4 C5:4 E5:4 | A5:8 F5:8 | E5:8 r:8`,
                guitar: COMP,
                pad: 'hold',
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('twelve-cards', { songs: { main } });
})();
