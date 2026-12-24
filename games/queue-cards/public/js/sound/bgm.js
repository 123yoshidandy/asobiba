/**
 * ぎょうれつ札の BGM：ならんで行進（ニ短調の、こっそり歩くような行進曲）
 * 選んだわけ：札の列が少しずつ伸びて、縮む。忍び足のマリンバに、低いはじく音が歩調を刻む
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F5:4 A5:4 F5:4 | G5:4 Bb5:4 D5:8 | E5:4 C#5:4 A4:4 C#5:4 | D5:8 A4:4 r:4 |
                   F5:4 A5:4 D5:4 F5:4 | Bb4:4 D5:4 G5:8 | A4:4 C#5:4 E5:4 G5:4 | F5:8 D5:4 r:4`;
    const CHORDS = 'Dm | Gm | A7 | Dm | Dm | Gm | A7 | Dm';
    const COMP = '....x.......x...';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....o.......o.o.', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const main = {
        title: 'ならんで行進',
        tags: ['ゆかい', '軽やか'],
        genre: '行進曲',
        melody: ['lead'],
        bpm: 104,
        gain: 0.09,
        reverb: { seconds: 1.3, tone: 0.45 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.85, pan: -0.1, reverb: 0.2 },
            clarinet: { instrument: 'clarinet', volume: 0.4, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { kick: 0.45, snare: 0.35, hat: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Dm | A7 | A7', keys: COMP, bass: BASS, drums: { hat: repeat('..x...x...x...x.', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | C | Bb | F | Gm | Dm | A7 | A7',
                clarinet: `A4:8 C5:8 | G4:8 E5:8 | D5:8 F5:8 | C5:8 A4:8 |
                           Bb4:8 D5:8 | F5:8 D5:8 | C#5:8 E5:8 | A4:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('queue-cards', { songs: { main } });
})();
