/**
 * さいころ六軒の BGM：夜の商店街（ハ長調の跳ねるスウィング）
 * 選んだわけ：店先にサイコロを並べて競う、にぎやかな夜の通り。ピアノが歌い、歩くようなベースが続く
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:4 G5:4 C6:4 G5:4 | E5:4 A5:4 C6:8 | F5:4 A5:4 D6:4 A5:4 | G5:4 B5:4 D6:8 |
                   C6:4 G5:4 E5:4 G5:4 | A5:4 E5:4 C5:8 | D5:4 F5:4 G5:4 B5:4 | C6:12 r:4`;
    const CHORDS = 'C | Am | Dm7 | G7 | C | Am | G7 | C';
    const COMP = '....x.......x.x.';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....o.......o...', 8, '|'), hat: repeat('x...x.x.x...x.x.', 8, '|') };

    const main = {
        title: '夜の商店街',
        tags: ['にぎやか', '軽やか'],
        genre: 'スウィング',
        melody: ['lead'],
        bpm: 118,
        swing: 0.3,
        gain: 0.09,
        reverb: { seconds: 1.2, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.12 },
        parts: {
            lead: { instrument: 'piano', volume: 0.8, pan: -0.1, reverb: 0.2 },
            brass: { instrument: 'brass', mode: 'chords', center: 'D4', voices: 3, volume: 0.17, pan: 0.3, reverb: 0.25 },
            organ: { instrument: 'organ', mode: 'chords', center: 'C4', voices: 3, volume: 0.14, pan: -0.25, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { kick: 0.45, snare: 0.35, hat: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | Am | Dm7 | G7', brass: COMP, bass: BASS, drums: { hat: repeat('x...x.x.x...x.x.', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, brass: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'F | C | Dm7 | G7 | F | Em | Dm7 | G7',
                lead: `A5:8 C6:8 | G5:8 E5:8 | F5:4 A5:4 D5:8 | G5:4 F5:4 D5:8 |
                       C6:8 A5:8 | B5:8 G5:8 | A5:4 F5:4 D5:4 F5:4 | G5:8 r:8`,
                organ: 'hold',
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('dice-shops', { songs: { main } });
})();
