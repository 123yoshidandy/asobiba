/**
 * 三角と白い四角の BGM：窓辺の折り紙（ヘ長調・4拍子・ゆっくり）
 * 選んだわけ：形を折り合わせる遊びなので、静かに折り返すカリンバの旋律とエレピの和音にした。
 * B は変ロ長調から始める。休憩の C はドラムを抜く。最後の A はオルゴールを足す。ループの最後は C7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'A4:4 C5:4 F5:8 | F5:4 D5:4 A4:8 | Bb4:4 D5:4 G5:4 F5:4 | E5:8 G5:4 Bb5:4 | A5:8 F5:4 C5:4 | E5:4 C5:4 A5:8 | D5:4 F5:4 Bb5:4 F5:4 | G5:4 E5:4 C5:8';
    const A2 = 'C5:4 F5:4 A5:4 C6:4 | A5:8 F5:8 | D5:4 G5:4 Bb5:8 | G5:4 E5:4 Bb4:8 | F5:4 A5:4 C6:8 | C6:4 A5:4 E5:8 | F5:4 D5:4 Bb4:4 D5:4 | E5:4 G5:4 C5:8';
    const B = 'D5:8 F5:4 Bb5:4 | G5:8 E5:8 | C5:4 E5:4 G5:8 | A5:6 F5:2 D5:8 | Bb5:4 G5:4 D5:8 | A5:4 E5:4 C5:8 | D5:4 F5:4 Bb5:8 | G5:4 Bb5:4 E5:8';
    const REST = 'r:8 C5:8 | r:8 A4:8 | r:8 D5:8 | r:8 E5:8 | r:8 A5:8 | r:8 C5:8 | r:8 F5:8 | r:8 G5:8';

    const CHORDS_A = 'F | Dm7 | Gm7 | C7 | F | Am7 | Bb | C7';
    const CHORDS_B = 'Bb | C7 | Am7 | Dm7 | Gm7 | Am7 | Bb | C7';
    const CHORDS_C = 'F | Dm7 | Gm7 | C7 | F | Am7 | Bb | C7';

    const KEYS = 'x-------x-------';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const cornerSong = {
        title: '窓辺の折り紙',
        tags: ['しずか', 'ゆったり'],
        genre: 'アンビエント',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 84,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.75, pan: -0.1, reverb: 0.32, delay: 0.14 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.4, pan: 0.15, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.24, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            box: { instrument: 'musicBox', mode: 'arp', from: 'C5', volume: 0.22, pan: 0.3, reverb: 0.45, delay: 0.2 },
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
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, box: '0:4 r:4 2:4 r:4' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('white-corners', { songs: { cornerSong } });
})();
