/**
 * 四面押し石の BGM：石を打つ午後（イ短調の、間を置いた静かな曲）
 * 選んだわけ：長く考える盤の勝負。琴を思わせるはじく音がぽつぽつ鳴り、低い弦がゆっくり支える
 */
(function () {
    const CHORDS = 'Am | F | G | Em | Am | Dm | E7 | Am';
    const THEME = `A5:8 C6:4 E6:4 | F5:8 A5:8 | G5:4 B5:4 D6:8 | E5:12 r:4 |
                   C6:8 A5:4 E5:4 | D5:4 F5:4 A5:8 | G#5:8 B5:4 D6:4 | A5:12 r:4`;
    const KEYS = 'x-------x-------';
    const BASS = 'R:8 5:8';
    const DRUMS = { hat: '....x.......x...' };

    const main = {
        title: '石を打つ午後',
        tags: ['静か', '落ち着き'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 84,
        gain: 0.1,
        reverb: { seconds: 2, tone: 0.45 },
        humanize: { time: 0.01, velocity: 0.12 },
        parts: {
            lead: { instrument: 'pluck', volume: 0.75, pan: 0.05, reverb: 0.35 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.26, pan: -0.15, attack: 0.8, release: 1.2, brightness: 0.4, reverb: 0.45 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0.2, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.7, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { hat: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | F | G | Am', strings: 'hold', bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: KEYS, bass: BASS },
            B: {
                chords: 'F | G | C | Am | Dm | Am | B7 | E7',
                lead: `A5:4 C6:4 F5:8 | B5:4 D6:4 G5:8 | E6:8 C6:4 G5:4 | A5:12 r:4 |
                       F5:8 D5:4 A5:4 | C6:8 E5:8 | B5:4 F#5:4 D#5:8 | E5:8 G#5:8`,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('four-stones', { songs: { main } });
})();
