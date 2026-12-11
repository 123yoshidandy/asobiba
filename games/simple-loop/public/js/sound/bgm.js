/**
 * シンプルループの BGM：ぐるりと一周（ト長調・軽いボサノバ風）
 * 選んだわけ：黒マスをよけながら、盤をぐるりと1周する穏やかなパズルなので、まるく巡る旋律を、マリンバとエレピのやわらかい刻みで歌わせた
 * 主題はマリンバ。B は明るいハ長調へ開けて、弦を足す。休憩の C は、ドラムとエレピを抜いてパッドを敷く。ループの終わりは D7（V7）でト長調の頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'D5:2 G5:2 B5:4 A5:2 G5:2 F#5:4 | E5:4 G5:2 B5:2 D6:4 B5:4 | C6:4 B5:2 A5:2 G5:4 E5:4 | F#5:4 A5:4 C6:4 A5:2 F#5:2'
        + ' | B5:4 D6:2 G6:2 F#6:4 D6:4 | D6:4 B5:2 D6:2 F#6:6 r:2 | E6:4 D6:2 C6:2 B5:4 G5:4 | A5:4 G5:2 A5:2 F#5:4 A5:4';
    const BRIDGE = 'G5:4 E6:4 D6:4 C6:4 | B5:4 D6:4 F#6:4 D6:4 | E6:6 D6:2 B5:4 G5:4 | A5:4 C6:4 E6:8'
        + ' | G6:4 E6:4 C6:4 E6:4 | F#6:4 D6:4 A5:4 C6:4 | B5:2 D6:2 G6:8 B5:4 | C6:4 E6:4 A5:4 F#5:4';
    const REST = 'r:8 D6:8 | r:8 B5:8 | r:8 G5:8 | A5:16 | r:8 B5:8 | G5:16 | r:8 E6:8 | A5:16';
    const COUNTER = 'r:16 | r:12 G5:4 | r:16 | r:12 A5:4 | r:16 | r:12 B5:4 | r:16 | r:12 C6:4';

    const CHORDS_A = 'Gmaj7 | Em7 | Am7 | D7 | Gmaj7 | Bm7 | Cmaj7 | D7sus4:8 D7:8';
    const CHORDS_B = 'Cmaj7 | Bm7 | Em7 | Am7 | Cmaj7 | D7 | Gmaj7 | Am7:8 D7:8';
    const CHORDS_C = 'Gmaj7 | Em7 | Cmaj7 | D7 | Gmaj7 | Em7 | Am7 | D7sus4:8 D7:8';

    const KEYS = '.x..x.x...x.x.x.';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: repeat('x.....x...x.....', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const loopAround = {
        title: 'ぐるりと一周',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 100,
        gain: 0.11,
        swing: 0.03,
        swingUnit: 2,
        reverb: { seconds: 1.7, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 1.1, pan: -0.05, reverb: 0.25, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.4, pan: 0.2, reverb: 0.22 },
            counter: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.5, release: 0.8, reverb: 0.4 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.25, pan: 0.1, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.62, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.42, snare: 0.26, hat: 0.24 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。D7 で主題へ
            intro: { label: 'イントロ', chords: 'Gmaj7 | Em7 | Am7 | D7sus4:8 D7:8', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, keys: KEYS, bass: BASS, drums: DRUMS },
            // A'：ベルの合いの手を足す
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, counter: COUNTER, keys: KEYS, bass: BASS, drums: DRUMS },
            // B2：弦を足して盛り上げる
            B2: { label: 'B2', chords: CHORDS_B, lead: BRIDGE, keys: KEYS, bass: BASS, drums: DRUMS, strings: 'hold' },
            // 休憩：ドラムとエレピを抜き、パッドと弦をゆっくり。D7 でループの頭へ
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'B2', 'A2']
    };

    Sound.register('simple-loop', { songs: { loopAround } });
})();
