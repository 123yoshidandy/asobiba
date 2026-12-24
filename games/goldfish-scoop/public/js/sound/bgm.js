/**
 * 金魚すくいの BGM：水面の灯り（ヘ長調の、ゆれるカリンバと笛）
 * 選んだわけ：夏の夜店の明るさと、静かに紙を動かす間の両方に合うように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `C6:6 A5:2 F5:8 | D6:6 Bb5:2 F5:8 | E5:4 G5:4 C6:8 | A5:12 r:4 |
                   F5:6 A5:2 D6:8 | Bb5:6 G5:2 D5:8 | G5:4 Bb5:4 E5:8 | F5:12 r:4`;
    const CHORDS = 'F | Bb | C | F | Dm | Gm | C7 | F';
    const ARP = '0:2 1 2 1 0 2 1 2';
    const BASS = 'R:6 5:2 R:8';
    const BEAT = { shaker: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const main = {
        title: '水面の灯り',
        tags: ['夏', 'のんびり'],
        genre: '和風',
        melody: ['lead'],
        bpm: 90,
        gain: 0.1,
        reverb: { seconds: 2, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.8, pan: -0.1, reverb: 0.3 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.2, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.35, levels: { shaker: 0.1 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Bb | C | F', comp: ARP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Dm | Am | Bb | F | Gm | Dm | Gm | C',
                lead: `D6:8 A5:8 | C6:8 E5:8 | D6:8 F5:8 | C6:12 r:4 |
                       Bb5:8 G5:8 | A5:8 F5:8 | D5:4 G5:4 Bb5:8 | G5:8 E5:4 r:4`,
                comp: ARP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('goldfish-scoop', { songs: { main } });
})();
