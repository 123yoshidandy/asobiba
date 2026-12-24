/**
 * 館の宝石事件の BGM：忍び足の廊下（ホ短調の、少しとぼけた曲）
 * 選んだわけ：宝石さがしの推理らしい軽い緊張に合い、考えるじゃまをしないように。クラリネットが歌い、弦をはじく低音が足音を刻む
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:6 G5:2 B5:8 | A5:6 E5:2 C5:8 | B4:6 D#5:2 F#5:8 | E5:12 r:4 |
                   G5:6 E5:2 C5:8 | A4:6 C5:2 E5:8 | F#5:6 D#5:2 B4:8 | E5:12 r:4`;
    const CHORDS = 'Em | Am | B7 | Em | C | Am | B7 | Em';
    const COMP = '....x.......x...';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { hat: repeat('....x.......x...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const main = {
        title: '忍び足の廊下',
        tags: ['ふしぎ', 'かろやか'],
        genre: '劇伴',
        melody: ['lead'],
        bpm: 92,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.45 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.55, pan: -0.1, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.25, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 0.55, levels: { kick: 0.25, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | Em | B7 | B7', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'G | D | Am | Em | C | G | B7 | B7',
                lead: `D5:8 B4:8 | A4:8 F#5:8 | E5:8 C5:8 | B4:12 r:4 |
                       E5:8 G5:8 | D5:8 B4:8 | B4:8 D#5:8 | F#5:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            C: { label: 'しずかな区間', chords: CHORDS, keys: COMP, bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'C']
    };

    Sound.register('mansion-case', { songs: { main } });
})();
