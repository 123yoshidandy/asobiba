/**
 * ミニブリッジの BGM：午後のサロン（ヘ長調の室内楽。フルートが歌い、ピアノが和音を刻む）
 * 選んだわけ：4人が向き合って点を数え、ゆっくり考える遊びに、落ち着いた午後の調べ
 * A はフルートの主題、A' は弦が和音を支え、B は少し明るい所を巡ってから A' へ戻る
 */
(function () {
    const THEME = `A5:4 C6:4 F6:8 | E6:4 D6:4 C6:8 | D6:4 F6:4 A#5:8 | C6:4 A#5:4 G5:8 |
                   A5:4 C6:4 D6:4 C6:4 | A#5:4 G5:4 E5:4 G5:4 | G5:4 A#5:4 G5:4 E5:4 | F5:12 r:4`;
    const CHORDS_A = 'F | C | Bb | C7 | Am | Gm | C7 | F';
    const BRIDGE = `D6:6 C6:2 A#5:4 D6:4 | C6:6 A#5:2 A5:4 C6:4 | A#5:4 D6:4 G5:4 A#5:4 | A5:4 F5:4 C6:8 |
                    D6:4 F6:4 D6:4 A#5:4 | C6:4 E6:4 C6:4 A5:4 | A#5:4 A5:4 G5:4 E5:4 | G5:12 r:4`;
    const COMP = 'R:4 r:4 5:4 r:4';

    const salon = {
        title: '午後のサロン',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'クラシック',
        melody: ['lead'],
        bpm: 92,
        gain: 0.2,
        reverb: { seconds: 1.8, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, attack: 0.05, release: 0.3, vibrato: 4, reverb: 0.35 },
            keys: { instrument: 'piano', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: -0.15, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'F4', voices: 3, volume: 0.22, pan: 0.2, attack: 0.5, release: 0.6, brightness: 0.55, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, volume: 0.45, gate: 0.85 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Gm | C7', keys: 'x...x...x...x...', bass: COMP },
            A: { chords: CHORDS_A, lead: THEME, keys: 'x...x...x...x...', bass: COMP },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: 'x...x...x...x...', strings: 'hold', bass: COMP },
            B: { chords: 'Bb | F | Gm | F | Bb | Am | C7 | C7', lead: BRIDGE, strings: 'hold', bass: 'R:8 5:8' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'A2']
    };

    Sound.register('mini-bridge', { songs: { salon } });
})();
