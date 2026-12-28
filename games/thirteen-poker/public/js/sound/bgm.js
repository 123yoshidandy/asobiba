/**
 * チャイニーズポーカーの BGM：灯りの卓（イ短調の静かなジャズ）
 * 選んだわけ：13枚の分け方をじっくり考える時間に合うように。ビブラフォンがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `E5:6 A5:2 C6:8 | A5:6 F5:2 D5:8 | D6:6 B5:2 G#5:8 | A5:12 r:4 |
                   C6:4 B5:4 A5:4 E5:4 | F5:4 A5:4 D6:8 | B5:4 G#5:4 E5:4 D5:4 | C5:8 A4:4 r:4`;
    const CHORDS = 'Am7 | Dm7 | E7 | Am7 | Am7 | Dm7 | E7 | Am7';
    const COMP = 'x-----x-x-------';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = { hat: repeat('x...x.x.x...x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const main = {
        title: '灯りの卓',
        tags: ['落ち着き', 'おしゃれ'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 92,
        swing: 0.16,
        swingUnit: 2,
        gain: 0.1,
        reverb: { seconds: 1.8, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.12 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.8, pan: -0.1, reverb: 0.28 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.22 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { rim: 0.25, hat: 0.16 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am7 | Dm7 | E7 | Am7', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'Fmaj7 | G7 | Cmaj7 | Am7 | Fmaj7 | Dm7 | E7 | E7',
                lead: `A5:8 C6:8 | B5:8 D6:8 | E6:4 B5:4 G5:8 | C6:12 r:4 |
                       A5:4 C6:4 E6:8 | F5:4 A5:4 C6:8 | B5:4 G#5:4 D6:4 B5:4 | G#5:8 E5:4 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('thirteen-poker', { songs: { main } });
})();
