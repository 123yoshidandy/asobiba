/**
 * 積み木ぬきタワーの BGM：そろり、そろり（ト長調の忍び足）
 * 選んだわけ：息をひそめて抜く手元に合うように、短い音の木琴と爪弾きで間を空ける
 */
(function () {
    const { repeat } = Sound;

    const THEME = `G5:4 r:4 B5:4 r:4 | D6:4 r:4 B5:8 | C6:4 r:4 E6:4 r:4 | D6:12 r:4 |
                   E6:4 r:4 D6:4 r:4 | B5:4 r:4 G5:8 | A5:4 B5:4 C6:4 F#5:4 | G5:12 r:4`;
    const CHORDS = 'G | G | C | G | Em | Em | D7 | G';
    const COMP = 'x...x...x...x...';
    const BASS = 'R:4 r:4 5:4 r:4';
    const BEAT = { hat: repeat('....x.......x...', 8, '|'), rim: repeat('............x...', 8, '|') };

    const main = {
        title: 'そろり、そろり',
        tags: ['ほのぼの', '静か'],
        genre: 'ピチカート',
        melody: ['lead'],
        bpm: 96,
        gain: 0.1,
        reverb: { seconds: 1.2, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.15, reverb: 0.25 },
            keys: { instrument: 'pluck', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.65, gate: 0.5 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { hat: 0.2, rim: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | G | C | D7', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | C | G | G | Am | Am | D7 | D7',
                lead: `E6:8 C6:8 | G5:4 C6:4 E6:8 | D6:8 B5:8 | G5:4 B5:4 D6:8 |
                       C6:4 r:4 A5:4 r:4 | E6:4 C6:4 A5:8 | F#5:4 A5:4 C6:4 A5:4 | D6:8 r:8`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('block-tower', { songs: { main } });
})();
