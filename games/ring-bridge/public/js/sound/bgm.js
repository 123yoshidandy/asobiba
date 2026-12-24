/**
 * 輪と橋の BGM：六角の庭（ニ短調のゆったりした4拍子）
 * 選んだわけ：じっくり読む盤なので、ハープふうの分散和音に、低い笛を長く乗せた。打楽器は置かない
 */
(function () {
    const ARP = 'x.x.x.x.x.x.x.x.';
    const BASS = 'R:8 5:8';

    const main = {
        title: '六角の庭',
        tags: ['静か', '考える'],
        genre: 'アンビエント',
        melody: ['flute', 'bell'],
        bpm: 84,
        gain: 0.11,
        reverb: { seconds: 2.2, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            flute: { instrument: 'flute', volume: 0.45, pan: -0.1, reverb: 0.4 },
            bell: { instrument: 'marimba', volume: 0.5, pan: 0.15, reverb: 0.4 },
            harp: { instrument: 'pluck', mode: 'chords', center: 'D4', voices: 3, brightness: 0.45, sustain: 0.996, release: 0.3, volume: 0.3, pan: 0.2, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, sustain: 0.996, release: 0.2, volume: 0.55, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Bb | F | C', harp: ARP, bass: BASS },
            A: {
                chords: 'Dm | Bb | F | C | Dm | Gm | A7 | Dm',
                flute: 'D5:8 F5:4 A5:4 | Bb5:12 F5:4 | A5:8 F5:4 C5:4 | E5:12 r:4 | F5:8 E5:4 D5:4 | G5:8 Bb5:8 | A5:8 C#5:8 | D5:12 r:4',
                harp: ARP,
                bass: BASS
            },
            B: {
                chords: 'Bb | C | Am | Dm | Gm | C | F | A7',
                bell: 'D5:4 F5:4 Bb5:8 | E5:4 G5:4 C6:8 | C5:4 E5:4 A5:8 | F5:4 A5:4 D5:8 | Bb4:4 D5:4 G5:8 | C5:4 E5:4 G5:8 | A5:8 F5:8 | E5:12 r:4',
                harp: ARP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('ring-bridge', { songs: { main } });
})();
