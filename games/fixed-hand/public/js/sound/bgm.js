/**
 * ならび固定の BGM：並べ替え禁止の午後（ヘ長調の、歩くような軽いスウィング）
 * 選んだわけ：手札をにらんで切れ目を探す時間が長い。木琴とクラリネットが掛け合い、低音がゆっくり歩く
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A5:4 C6:4 F5:8 | D6:4 C6:4 A5:8 | Bb5:4 D6:4 G5:8 | E5:4 G5:4 C6:8 |
                   F5:4 A5:4 C6:4 F6:4 | D6:8 F5:8 | G5:4 Bb5:4 E5:4 G5:4 | F5:12 r:4`;
    const CHORDS = 'F | Dm | Gm | C7 | F | Bb | C7 | F';
    const COMP = '....x.......x...';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x...x..ox...x..o', 8, '|') };

    const main = {
        title: '並べ替え禁止の午後',
        tags: ['ゆかい', '落ち着き'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 100,
        swing: 0.3,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.45 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.1, reverb: 0.2 },
            clarinet: { instrument: 'clarinet', volume: 0.4, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.25, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.4, hat: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Gm | C7', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Bb | C | Am | Dm | Gm | Bb | C7 | C7',
                clarinet: `D5:8 F5:8 | E5:8 G5:8 | C5:8 E5:8 | F5:8 A5:8 |
                           Bb4:8 D5:8 | F5:8 D5:8 | E5:8 G5:8 | Bb5:12 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('fixed-hand', { songs: { main } });
})();
