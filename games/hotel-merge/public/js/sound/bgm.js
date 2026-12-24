/**
 * ホテルの合併の BGM：夜のロビー（ヘ長調の落ち着いたボサノバ）
 * 選んだわけ：株の値段と相談しながら考える時間に合うように。ビブラフォンがゆったり歌う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A5:6 G5:2 F5:4 C5:4 | D5:6 F5:2 A5:8 | G5:6 A#5:2 D6:4 A#5:4 | C6:12 r:4 |
                   A5:6 C6:2 A5:4 F5:4 | A#5:6 A5:2 G5:4 D5:4 | E5:4 G5:4 A#5:4 G5:4 | F5:12 r:4`;
    const CHORDS = 'Fmaj7 | Dm7 | Gm7 | C7 | Fmaj7 | Gm7 | C7 | Fmaj7';
    const COMP = 'x..x..x...x..x..';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BEAT = { kick: repeat('x..xx..xx..xx..x', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('x..x..x...x..x..', 8, '|') };

    const main = {
        title: '夜のロビー',
        tags: ['落ち着き', 'おしゃれ'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 118,
        gain: 0.09,
        reverb: { seconds: 1.6, tone: 0.5 },
        humanize: { time: 0.008, velocity: 0.12 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.8, pan: -0.1, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.35, rim: 0.25, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Fmaj7 | Dm7 | Gm7 | C7', keys: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, keys: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'A#maj7 | Am7 | Gm7 | C7 | A#maj7 | Am7 | Gm7 | C7',
                lead: `D6:8 A5:8 | C6:8 G5:8 | A#5:4 A5:4 G5:8 | E5:12 r:4 |
                       F5:4 A5:4 D6:8 | E5:4 G5:4 C6:8 | D6:4 A#5:4 G5:8 | G5:8 E5:4 r:4`,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('hotel-merge', { songs: { main } });
})();
