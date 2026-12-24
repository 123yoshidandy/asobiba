/**
 * 鏡と宝石の BGM：光のすじ（ホ短調の静かな4拍子）
 * 選んだわけ：光の道をたどって考えるので、澄んだ鉄琴ふうの音を間をあけて置き、低い分散和音で支えた。打楽器は置かない
 */
(function () {
    const ARP = 'x...x...x...x...';
    const BASS = 'R:12 5:4';

    const prism = {
        title: '光のすじ',
        tags: ['静か', '考える'],
        genre: 'アンビエント',
        melody: ['bell', 'flute'],
        bpm: 76,
        gain: 0.11,
        reverb: { seconds: 2.4, tone: 0.55 },
        humanize: { time: 0.008, velocity: 0.08 },
        parts: {
            bell: { instrument: 'marimba', volume: 0.55, pan: 0.12, reverb: 0.45 },
            flute: { instrument: 'flute', volume: 0.38, pan: -0.15, reverb: 0.4 },
            pad: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.26, pan: -0.2, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.22, sustain: 0.997, release: 0.25, volume: 0.55, gate: 0.95 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | C | G | D', pad: ARP, bass: BASS },
            A: {
                chords: 'Em | C | G | D | Em | Am | B7 | Em',
                bell: 'B5:8 G5:8 | E5:4 G5:4 C6:8 | B5:8 D5:8 | F#5:12 r:4 | G5:8 E5:8 | C5:4 E5:4 A5:8 | B5:8 D#5:8 | E5:12 r:4',
                pad: ARP,
                bass: BASS
            },
            B: {
                chords: 'C | D | Bm | Em | C | Am | Em | B7',
                flute: 'G5:12 E5:4 | F#5:12 A5:4 | F#5:8 D5:8 | E5:12 r:4 | E5:8 G5:8 | A5:8 C6:8 | B5:12 r:4 | F#5:8 D#5:8',
                pad: ARP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('mirror-light', { songs: { prism } });
})();
