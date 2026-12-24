/**
 * 四色の数けしの BGM：窓辺の書きもの（ヘ長調のゆるい4拍子）
 * 選んだわけ：紙に×を付けながら次の目を待つ、静かな机の時間。オルゴール風の旋律に低音が寄り添う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A5:4 C6:4 F5:8 | A5:4 F5:4 D5:8 | D5:4 F5:4 A#5:8 | C6:4 G5:4 E5:8 |
                   F5:4 A5:4 C6:8 | D6:4 A5:4 F5:8 | E5:4 G5:4 A#5:4 G5:4 | F5:12 r:4`;
    const CHORDS = 'F | Dm | A# | C | F | Dm | C7 | F';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('x.......x.......', 8, '|'), kick: repeat('x...............', 8, '|') };

    const main = {
        title: '窓辺の書きもの',
        tags: ['おだやか', '軽やか'],
        genre: 'イージーリスニング',
        melody: ['lead'],
        bpm: 96,
        gain: 0.09,
        reverb: { seconds: 1.6, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.75, pan: -0.05, reverb: 0.3 },
            organ: { instrument: 'organ', mode: 'chords', center: 'C4', voices: 3, volume: 0.13, pan: 0.2, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.3, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | A# | C', organ: 'hold', bass: BASS },
            A: { chords: CHORDS, lead: THEME, organ: 'hold', bass: BASS, drums: BEAT },
            B: {
                chords: 'A# | F | Gm | C | A# | Am | Gm7 | C7',
                lead: `D6:8 A#5:8 | C6:8 A5:8 | A#5:4 G5:4 D5:8 | E5:4 G5:4 C6:8 |
                       F5:4 A#5:4 D6:8 | C6:8 E5:8 | D5:4 G5:4 A#5:4 D6:4 | C6:8 r:8`,
                organ: 'hold',
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('four-rows', { songs: { main } });
})();
