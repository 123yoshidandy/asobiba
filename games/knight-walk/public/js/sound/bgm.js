/**
 * 騎士の散歩の BGM：跳ね橋の番兵（変ロ長調・4拍子・行進の速さ）
 * 選んだわけ：桂馬のように跳んで回る遊びなので、大きく跳ねるクラリネットの旋律にした。
 * B は変ホ長調から始める。休憩の C はドラムを抜く。最後の A はアコーディオンを足す。ループの最後は F7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'Bb4:4 F5:4 D5:4 Bb5:4 | G5:4 D5:4 Bb4:4 G5:4 | C5:4 G5:4 Eb5:4 C6:4 | A5:4 Eb5:4 C5:8 | D5:4 Bb5:4 F5:4 D6:4 | A5:4 F5:4 D5:4 A5:4 | G5:4 Bb5:4 Eb5:4 G5:4 | F5:4 A5:4 C6:4 r:4';
    const A2 = 'F5:4 D5:4 F5:4 Bb5:4 | D6:4 Bb5:4 G5:8 | Eb5:4 C5:4 G5:4 Bb5:4 | C6:4 A5:4 F5:8 | Bb5:4 F5:4 D5:4 F5:4 | F5:4 A5:4 C6:8 | Eb5:4 G5:4 Bb5:4 G5:4 | A5:4 Eb5:4 F5:4 r:4';
    const B = 'G5:6 Bb5:2 Eb5:8 | A5:6 C6:2 F5:8 | F5:4 A5:4 D5:8 | D5:4 G5:4 Bb5:8 | Eb5:4 G5:4 C6:8 | D6:4 A5:4 F5:8 | Bb5:4 G5:4 Eb5:8 | C5:4 Eb5:4 A5:8';
    const REST = 'r:8 D5:8 | r:8 Bb4:8 | r:8 G5:8 | r:8 C5:8 | r:8 F5:8 | r:8 A4:8 | r:8 G5:8 | r:8 Eb5:8';

    const CHORDS_A = 'Bb | Gm7 | Cm7 | F7 | Bb | Dm7 | Eb | F7';
    const CHORDS_B = 'Eb | F7 | Dm7 | Gm7 | Cm7 | Dm7 | Eb | F7';
    const CHORDS_C = 'Bb | Gm7 | Cm7 | F7 | Bb | Dm7 | Eb | F7';

    const KEYS = '....x.......x...';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const knightSong = {
        title: '跳ね橋の番兵',
        tags: ['元気', 'かろやか'],
        genre: 'マーチ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 112,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.5, pan: -0.1, reverb: 0.25, delay: 0.08 },
            keys: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, volume: 0.36, pan: 0.2, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.24, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            acc: { instrument: 'accordion', mode: 'chords', center: 'A4', voices: 1, volume: 0.16, pan: 0.3, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.8, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.65, cutoff: 3200, levels: { kick: 0.4, snare: 0.3, hat: 0.4 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: CHORDS_A.split(' | ').slice(0, 4).join(' | '), keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：ドラムとベースを抜き、旋律はまばらに
            C: { label: 'C', chords: CHORDS_C, lead: REST, keys: KEYS, pad: 'hold' },
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, acc: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('knight-walk', { songs: { knightSong } });
})();
