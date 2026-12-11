/**
 * ヤジリンの BGM：まっすぐな矢（ホ短調・ドリア・軽いファンク）
 * 選んだわけ：矢印がまっすぐ先を指すパズルなので、はずむベースとエレピの刻みに、シンセのリードがまっすぐ駆け上がる、歯切れのよい曲にした
 * シンセのリードに、エレピの刻みとシンセベース。A' はカリンバの合いの手を足し、B2 は弦を足し、休憩の C はドラムを抜いてパッドを敷く
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'E5:2 G5:2 B5:4 A5:2 G5:2 E5:4 | F#5:2 A5:2 C#6:4 B5:2 A5:2 E5:4 | D6:6 C#6:2 A5:4 F#5:4 | B5:4 D6:4 F#6:4 E6:2 D6:2 | G5:2 B5:2 E6:6 D6:2 B5:4 | C#6:2 E6:2 A6:4 G6:2 E6:2 C#6:4 | E6:4 D6:2 C6:2 B5:4 G5:4 | B5:4 E6:4 D#6:4 B5:4';
    const BRIDGE = 'G5:4 E6:4 D6:4 C6:4 | A5:4 D6:4 F#6:4 E6:4 | D6:6 B5:2 G5:4 B5:4 | E6:4 D6:4 B5:8 | C6:4 E6:4 A5:4 C6:4 | D6:2 F#6:2 A6:4 F#6:4 D6:4 | G5:2 B5:2 D6:4 G6:8 | F#6:4 D#6:4 B5:4 r:4';
    const REST = 'r:8 B5:8 | E6:16 | r:8 C6:8 | B5:16 | r:8 G5:8 | E6:16 | r:8 A5:8 | B5:16';
    const COUNTER = 'r:16 | r:12 B5:4 | r:16 | r:12 D6:4 | r:16 | r:12 E6:4 | r:16 | r:12 D#6:4';

    const CHORDS_A = 'Em7 | A7 | Dmaj7 | Bm7 | Em7 | A7 | Cmaj7 | B7sus4:8 B7:8';
    const CHORDS_B = 'Cmaj7 | D7 | G | Em7 | Am7 | D7 | G | B7';
    const CHORDS_C = 'Em7 | Cmaj7 | Am7 | B7sus4:8 B7:8 | Em7 | Cmaj7 | D7 | B7sus4:8 B7:8';

    const KEYS = 'x..x..x.x.x..x..';
    const BASS = 'R:2 r:2 R:2 r:2 5:2 r:2 R+:2 r:2';
    const DRUMS = {
        kick: repeat('x..x..x...x..x..', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const arrowRun = {
        title: 'まっすぐな矢',
        tags: ['軽快', 'おしゃれ'],
        genre: 'ファンク',
        melody: ['lead'],
        bpm: 122,
        gain: 0.105,
        swing: 0.04,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.07 },
        parts: {
            lead: { instrument: 'softLead', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.42, pan: 0.2, reverb: 0.22 },
            counter: { instrument: 'kalimba', volume: 0.34, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.5, release: 0.8, reverb: 0.4 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.25, pan: 0.1, reverb: 0.4 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.6, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5500, levels: { kick: 0.45, snare: 0.28, hat: 0.26 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。B7 で主題へ
            intro: { label: 'イントロ', chords: 'Em7 | A7 | Em7 | B7sus4:8 B7:8', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, keys: KEYS, bass: BASS, drums: DRUMS },
            // A'：カリンバの合いの手を足す
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, counter: COUNTER, keys: KEYS, bass: BASS, drums: DRUMS },
            // B2：弦を足して盛り上げる
            B2: { label: 'B2', chords: CHORDS_B, lead: BRIDGE, keys: KEYS, bass: BASS, drums: DRUMS, strings: 'hold' },
            // 休憩：ドラムとエレピを抜き、パッドと弦をゆっくり。B7 でループの頭へ
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'B2', 'A2']
    };

    Sound.register('yajilin', { songs: { arrowRun } });
})();
