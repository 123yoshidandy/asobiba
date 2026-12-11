/**
 * ましゅの BGM：真珠の糸（ニ長調・軽やかに）
 * 選んだわけ：丸を1つずつ糸でつないで、1つの輪にしていくパズルなので、ギターの分散和音が糸のように続く、明るく静かな曲にした
 * フルートの主題に、ギターの分散和音とはじく弦のベース。B は弦を足し、A' はベルの合いの手を足し、休憩の C はドラムを抜いてパッドを敷く
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'F#5:4 A5:4 D6:6 A5:2 | B5:4 A5:4 F#5:8 | G5:4 B5:4 D6:6 B5:2 | A5:6 G5:2 E5:8 | F#5:4 A5:4 D6:6 E6:2 | D6:4 B5:4 A5:8 | G5:4 B5:4 E6:4 D6:4 | C#6:8 r:4 E5:4';
    const THEME_END = 'F#5:4 A5:4 D6:6 A5:2 | B5:4 A5:4 F#5:8 | G5:4 B5:4 D6:6 B5:2 | A5:6 G5:2 E5:8 | F#5:4 A5:4 D6:6 E6:2 | D6:4 B5:4 A5:8 | E6:6 D6:2 B5:8 | C#6:4 E6:4 A5:8';
    const BRIDGE = 'D6:6 B5:2 G5:8 | C#6:6 E6:2 A5:8 | A5:4 C#6:4 F#5:8 | B5:6 D6:2 F#5:8 | G5:4 B5:4 D6:8 | E6:6 C#6:2 A5:8 | F#5:4 A5:4 D6:8 | E6:4 C#6:4 A5:4 G5:4';
    const REST = 'r:8 D6:8 | C#6:16 | r:8 B5:8 | A5:16 | r:8 B5:8 | A5:16 | r:8 D6:8 | C#6:16';
    const COUNTER = 'r:16 | r:8 F#5:4 A5:4 | r:16 | r:8 E6:4 C#6:4 | r:16 | r:8 B5:8 | r:16 | r:12 E6:4';

    const CHORDS_A = 'D | Bm7 | G | A7 | D | Bm7 | Em7 | A7';
    const CHORDS_B = 'G | A | F#m7 | Bm7 | G | A | D | A7';
    const CHORDS_C = 'Gmaj7 | F#m7 | Em7 | A7 | Gmaj7 | F#m7 | Bm7 | A7';

    const COMP = '0:2 1 2 1 0 1 2 1';
    const BASS = 'R:6 R:2 r:2 5:2 R:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const pearlString = {
        title: '真珠の糸',
        tags: ['軽快', 'おしゃれ'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 104,
        gain: 0.105,
        swing: 0.06,
        swingUnit: 2,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: -0.05, reverb: 0.3, delay: 0.1 },
            comp: { instrument: 'guitar', mode: 'arp', from: 'D4', volume: 0.5, pan: 0.2, reverb: 0.25 },
            counter: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: -0.25, attack: 0.6, release: 0.9, reverb: 0.45 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.25, pan: 0.1, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.7, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5500, levels: { kick: 0.45, snare: 0.28, hat: 0.28 } }
        },
        sections: {
            // イントロ：ギターとベースだけで4小節。A7 で主題へ
            intro: { label: 'イントロ', chords: 'D | Bm7 | G | A7', comp: COMP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, comp: COMP, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, comp: COMP, bass: BASS, drums: DRUMS, strings: 'hold' },
            // A'：ベルの合いの手を足し、A7 から頭へ戻る
            A2: { label: "A'", chords: CHORDS_A, lead: THEME_END, counter: COUNTER, comp: COMP, bass: BASS, drums: DRUMS },
            // 休憩：ドラムとギターを抜き、パッドと弦をゆっくり。A7 でループの頭へ
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C']
    };

    Sound.register('masyu', { songs: { pearlString } });
})();
