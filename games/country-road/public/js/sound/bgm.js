/**
 * カントリーロードの BGM：麦畑の道（ニ長調・のんびりしたカントリー風）
 * 選んだわけ：国から国へ、田舎道をのんびり歩いていく輪のパズルなので、アコーディオンの素朴な旋律を、ギターのかき鳴らしとやわらかいベースで支える。
 * B はロ短調から G・A へ道を曲がり、弦を足して景色を広げる。休憩の C は、ドラムとギターを抜いてパッドを敷く。ループの終わりは A7（V7）でニ長調の頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'F#5:4 A5:2 F#5:2 D5:4 F#5:4 | G5:4 B5:2 G5:2 D5:4 G5:4 | F#5:4 A5:4 D6:4 A5:2 F#5:2 | E5:4 G5:2 E5:2 C#5:4 E5:4'
        + ' | D5:2 F#5:2 A5:4 F#5:4 D5:4 | B5:4 D6:2 B5:2 G5:4 B5:4 | C#6:4 E6:2 C#6:2 A5:4 G5:4 | D6:8 A5:4 F#5:4';
    const BRIDGE = 'D6:4 B5:2 D6:2 F#6:4 D6:4 | B5:4 D6:2 B5:2 G5:4 B5:4 | A5:4 F#5:2 A5:2 D6:8 | E6:4 C#6:2 E6:2 A5:4 C#6:4'
        + ' | F#5:4 B5:4 D6:4 B5:4 | G5:2 B5:2 D6:4 B5:4 G5:4 | E6:4 D6:2 B5:2 G5:4 B5:4 | E6:4 D6:4 C#6:4 A5:4';
    const REST = 'r:8 A5:8 | r:8 F#5:8 | r:8 B5:8 | E5:16 | r:8 F#5:8 | r:8 D6:8 | r:8 G5:8 | A5:16';
    const COUNTER = 'r:16 | r:12 D6:4 | r:16 | r:12 E6:4 | r:16 | r:12 D6:4 | r:16 | r:12 C#6:4';

    const CHORDS_A = 'D | G | D | A7 | D | G | A7 | D:8 A7:8';
    const CHORDS_B = 'Bm | G | D | A | Bm | G | Em7 | A7sus4:8 A7:8';
    const CHORDS_C = 'D | Bm | G | A7 | D | Bm | Em7 | A7sus4:8 A7:8';

    const STRUM = 'x...x.x.x...x.x.';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const wheatRoad = {
        title: '麦畑の道',
        tags: ['落ち着いた', '軽快'],
        genre: 'カントリー',
        melody: ['lead'],
        bpm: 104,
        gain: 0.167,
        swing: 0.05,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.07 },
        parts: {
            lead: { instrument: 'accordion', volume: 0.6, pan: -0.06, attack: 0.04, release: 0.2, vibrato: 4.5, reverb: 0.25, delay: 0.08 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, strum: 0.015, brightness: 0.6, gate: 0.5, volume: 0.5, pan: 0.25, reverb: 0.2 },
            counter: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.5, release: 0.8, reverb: 0.4 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.25, pan: 0.1, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.62, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.42, snare: 0.26, hat: 0.24 } }
        },
        sections: {
            // イントロ：ギターとベースだけで4小節。A7 で主題へ
            intro: { label: 'イントロ', chords: 'D | G | Em7 | A7sus4:8 A7:8', guitar: STRUM, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, guitar: STRUM, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, guitar: STRUM, bass: BASS, drums: DRUMS },
            // A'：ベルの合いの手を足す
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, counter: COUNTER, guitar: STRUM, bass: BASS, drums: DRUMS },
            // B2：弦を足して盛り上げる
            B2: { label: 'B2', chords: CHORDS_B, lead: BRIDGE, guitar: STRUM, bass: BASS, drums: DRUMS, strings: 'hold' },
            // 休憩：ドラムとギターを抜き、パッドと弦をゆっくり。A7 でループの頭へ
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'B2', 'A2']
    };

    Sound.register('country-road', { songs: { countryLane: wheatRoad } });
})();
