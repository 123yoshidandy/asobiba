/**
 * 潜水艦さがしの BGM：深い海のしずく（ニ短調のゆったりした曲。鈴の音がソナーのように遠くで鳴る）
 * 選んだわけ：音に耳をすまして考える遊びに、静かで奥行きのある調べ
 * A はフルートの主題、B は弦を厚くして明るい所を巡り、A へ戻る
 */
(function () {
    const THEME = `D5:8 F5:4 A5:4 | A#5:12 A5:4 | G5:8 A#5:4 D6:4 | C#6:8 A5:8 |
                   D6:8 A5:4 F5:4 | A#5:8 D6:4 F6:4 | E6:4 C#6:4 A5:4 G5:4 | D5:12 r:4`;
    const CHORDS_A = 'Dm | Bb | Gm | A7 | Dm | Bb | A7 | Dm';
    const BRIDGE = `A5:8 C6:8 | E6:8 C6:8 | D6:8 A#5:8 | A5:12 r:4 |
                    A#5:8 D6:8 | C6:8 A5:8 | A#5:4 A5:4 G5:4 A#5:4 | A5:12 r:4`;
    const PING = 'x...............';

    const deep = {
        title: '深い海のしずく',
        tags: ['静か', '神秘的'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 76,
        gain: 0.2,
        reverb: { seconds: 2.6, tone: 0.4 },
        delay: { time: 0.75, feedback: 0.3, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.08 },
        parts: {
            lead: { instrument: 'flute', volume: 0.42, attack: 0.08, release: 0.4, vibrato: 4, reverb: 0.45, delay: 0.2 },
            ping: { instrument: 'bell', mode: 'chords', center: 'A5', voices: 1, volume: 0.16, pan: 0.3, reverb: 0.5, delay: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: -0.1, attack: 0.8, release: 0.9, brightness: 0.45, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.45, gate: 0.95 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Bb | Gm | A7', strings: 'hold', ping: PING },
            A: { chords: CHORDS_A, lead: THEME, strings: 'hold', ping: PING, bass: 'R:8 5:8' },
            B: { chords: 'F | C | Bb | F | Gm | F | Gm | A7', lead: BRIDGE, strings: 'hold', bass: 'R:8 5:8' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('sub-hunt', { songs: { deep } });
})();
