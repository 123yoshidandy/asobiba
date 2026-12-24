/**
 * ゼロイチならべの BGM：まるとしかくの行進（ヘ長調・4拍子・はねない行進）
 * 選んだわけ：2種類の印を交互に置いていく遊びなので、木琴が2つの音を行き来する、こつこつした曲にした。
 * B は変ロ長調から始める。休憩の C はドラムを抜く。最後の A はベルを足す。ループの最後は C7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'C5:2 F5:2 C5:2 F5:2 A5:4 F5:4 | D5:2 F5:2 D5:2 F5:2 A5:4 C6:4 | Bb4:2 D5:2 G5:4 F5:4 D5:4 | E5:4 G5:4 Bb5:4 G5:4 | A5:4 F5:2 C5:2 F5:4 A5:4 | C6:4 A5:2 E5:2 G5:4 E5:4 | D5:4 F5:4 Bb5:4 D6:4 | C6:6 Bb5:2 G5:4 E5:4';
    const A2 = 'C5:2 F5:2 C5:2 F5:2 A5:4 C6:4 | A5:2 F5:2 A5:2 F5:2 D5:8 | G5:2 Bb5:2 D6:4 Bb5:4 G5:4 | E5:4 G5:4 C6:8 | F5:4 A5:4 C6:4 A5:4 | E5:4 A5:4 C6:4 E5:4 | F5:4 Bb5:4 D6:4 Bb5:4 | G5:4 E5:4 C5:4 r:4';
    const B = 'D5:6 F5:2 Bb5:8 | E5:6 G5:2 C6:8 | C6:4 A5:4 E5:4 G5:4 | F5:8 A5:4 D5:4 | Bb5:6 G5:2 D5:4 G5:4 | A5:6 E5:2 C5:4 E5:4 | F5:4 D5:4 F5:4 Bb5:4 | G5:4 Bb5:4 C6:4 E5:4';
    const REST = 'r:8 A5:8 | r:8 F5:8 | r:8 D5:8 | r:8 E5:8 | r:8 C6:8 | r:8 A5:8 | r:8 Bb5:8 | r:8 G5:8';

    const CHORDS_A = 'F | Dm7 | Gm7 | C7 | F | Am7 | Bb | C7';
    const CHORDS_B = 'Bb | C | Am7 | Dm7 | Gm7 | Am7 | Bb | C7';
    const CHORDS_C = 'F | Dm7 | Bb | C7 | F | Dm7 | Gm7 | C7';

    const KEYS = '0:2 1 2 1 0 1 2 1';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x...x...x...x...', 8, '|')
    };

    const onOffMarch = {
        title: 'まるとしかくの行進',
        tags: ['軽快', 'かわいい'],
        genre: 'マーチ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 108,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'xylophone', volume: 0.6, pan: -0.1, reverb: 0.22, delay: 0.1 },
            keys: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.38, pan: 0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.26, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.4 },
            bell: { instrument: 'bell', mode: 'arp', from: 'C5', volume: 0.24, pan: 0.3, reverb: 0.45, delay: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.45, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 3200, levels: { kick: 0.5, snare: 0.35, hat: 0.4 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: CHORDS_A.split(' | ').slice(0, 4).join(' | '), keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：ドラムとベースを抜き、旋律はまばらに
            C: { label: 'C', chords: CHORDS_C, lead: REST, keys: KEYS, pad: 'hold' },
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, bell: '0:4 r:4 2:4 r:4' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('binary-grid', { songs: { onOffMarch } });
})();
