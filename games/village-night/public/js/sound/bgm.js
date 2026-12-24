/**
 * 村の夜の BGM：灯りの消えた道（ニ短調のゆっくりした曲）
 * 選んだわけ：正体をさぐる静かな緊張に合い、長い話し合いのじゃまをしないように。木管が歌い、弦をはじく音が夜を刻む
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:8 F5:4 A5:4 | G5:12 E5:4 | F5:8 D5:4 A4:4 | C#5:12 r:4 |
                   D5:4 F5:4 A5:8 | Bb5:8 G5:8 | A5:4 G5:4 E5:4 C#5:4 | D5:12 r:4`;
    const CHORDS = 'Dm | C | Dm | A | Dm | Gm | A7 | Dm';
    const COMP = 'x.......x.......';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('....x.......o...', 8, '|'), kick: repeat('x...............', 8, '|') };

    const main = {
        title: '灯りの消えた道',
        tags: ['しずか', 'ふしぎ'],
        genre: '劇伴',
        melody: ['lead'],
        bpm: 80,
        gain: 0.1,
        reverb: { seconds: 2.2, tone: 0.4 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'flute', volume: 0.6, pan: -0.1, reverb: 0.3 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.3, pan: 0.25, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { kick: 0.3, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Dm | A | A', harp: repeat('0 1 2 1 0 1 2 1', 4, '|'), bass: BASS },
            A: { chords: CHORDS, lead: THEME, harp: repeat('0 1 2 1 0 1 2 1', 8, '|'), bass: BASS, drums: BEAT },
            B: {
                chords: 'Bb | F | Gm | A | Bb | C | A7 | A7',
                lead: `F5:8 D5:8 | A5:8 F5:8 | G5:8 Bb5:8 | A5:12 r:4 |
                       D5:8 F5:8 | E5:8 G5:8 | C#5:8 E5:8 | A4:12 r:4`,
                pad: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: { label: 'しずかな区間', chords: CHORDS, pad: COMP, harp: repeat('0:4 1:4 2:4 1:4', 8, '|'), bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'C']
    };

    Sound.register('village-night', { songs: { main } });
})();
