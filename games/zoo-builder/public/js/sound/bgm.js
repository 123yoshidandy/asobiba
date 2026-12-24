/**
 * どうぶつ園づくりの BGM：ひなたの園内（ハ長調ののんびりしたカリプソ）
 * 選んだわけ：晴れた日の園内を歩く明るさに。木琴が歌い、裏拍のギターがはずむ
 */
(function () {
    const { repeat } = Sound;

    const THEME = `G5:4 E5:2 G5:6 C6:4 | A5:4 F5:4 C5:8 | B4:4 D5:2 G5:6 F5:4 | E5:12 r:4 |
                   G5:4 E5:2 G5:6 C6:4 | D6:4 C6:4 A5:8 | B5:4 G5:4 D5:4 F5:4 | E5:4 D5:4 C5:8`;
    const CHORDS = 'C | F | G7 | C | C | F | G7 | C';
    const COMP = '...x..x...x.x...';
    const BASS = 'R:6 R:2 5:4 3:4';
    const BEAT = { kick: repeat('x.....x.x.......', 8, '|'), hat: repeat('x.xxx.xxx.xxx.xx', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const main = {
        title: 'ひなたの園内',
        tags: ['のんびり', '軽やか'],
        genre: 'カリプソ',
        melody: ['lead'],
        bpm: 108,
        gain: 0.09,
        reverb: { seconds: 1.3, tone: 0.55 },
        humanize: { time: 0.006, velocity: 0.12 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.85, pan: -0.1, reverb: 0.2 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { kick: 0.45, snare: 0.25, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | F | G7 | C', guitar: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, guitar: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | C | G7 | C | Am | Dm7 | G7 | G7',
                lead: `A5:8 F5:8 | G5:8 E5:8 | D5:4 G5:4 B5:8 | C6:12 r:4 |
                       A5:8 E5:8 | F5:8 D6:8 | B5:4 G5:4 A5:4 B5:4 | D5:12 r:4`,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('zoo-builder', { songs: { main } });
})();
