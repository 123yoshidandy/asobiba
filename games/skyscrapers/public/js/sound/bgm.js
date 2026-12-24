/**
 * ビルの見える数の BGM：見上げる街角（ニ長調・4拍子・ゆったり軽いスウィング）
 * 選んだわけ：下から上へ見上げる遊びなので、旋律がゆるやかに登っていくビブラフォンの曲にした。
 * B はト長調から始める。休憩の C はドラムを抜く。最後の A はフルートの長い音を足す。ループの最後は A7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'D5:4 F#5:4 A5:4 C#6:4 | B5:8 F#5:4 D5:4 | E5:4 G5:4 B5:4 D6:4 | C#6:8 A5:4 G5:4 | F#5:4 A5:4 D6:8 | C#6:4 A5:4 E5:4 F#5:4 | G5:4 B5:4 D6:4 B5:4 | A5:8 E5:4 G5:4';
    const A2 = 'D5:4 F#5:4 A5:4 F#5:4 | D5:4 F#5:4 B5:8 | G5:4 B5:4 D6:4 B5:4 | A5:4 E5:4 C#5:4 E5:4 | A5:6 F#5:2 D5:8 | E5:4 F#5:4 A5:4 C#6:4 | B5:6 G5:2 E5:4 D5:4 | E5:4 G5:4 A5:8';
    const B = 'B5:6 D6:2 A5:8 | A5:6 C#6:2 E5:8 | A5:4 C#6:4 F#5:8 | F#5:4 B5:4 D6:8 | G5:4 E5:4 G5:4 B5:4 | A5:4 F#5:4 A5:4 C#6:4 | D6:8 B5:4 G5:4 | C#6:4 A5:4 G5:4 E5:4';
    const REST = 'r:8 F#5:8 | r:8 D5:8 | r:8 B5:8 | r:8 C#6:8 | r:8 A5:8 | r:8 F#5:8 | r:8 G5:8 | r:8 E5:8';

    const CHORDS_A = 'D | Bm7 | Em7 | A7 | D | F#m7 | G | A7';
    const CHORDS_B = 'G | A7 | F#m7 | Bm7 | Em7 | F#m7 | G | A7';
    const CHORDS_C = 'D | Bm7 | G | A7 | D | Bm7 | Em7 | A7';

    const KEYS = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 r:4';
    const DRUMS = {
        kick: repeat('x.........x.....', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const skylineStroll = {
        title: '見上げる街角',
        tags: ['おしゃれ', 'ゆったり'],
        genre: 'ラウンジ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 92,
        gain: 0.1,
        swing: 0.1,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.1, reverb: 0.3, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.42, pan: 0.15, reverb: 0.3 },
            pad: { instrument: 'strings', mode: 'chords', center: 'A3', voices: 3, volume: 0.22, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            flute: { instrument: 'flute', mode: 'chords', center: 'A4', voices: 1, volume: 0.2, pan: 0.3, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.8, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 3200, levels: { kick: 0.45, snare: 0.35, hat: 0.45 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: CHORDS_A.split(' | ').slice(0, 4).join(' | '), keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：ドラムとベースを抜き、旋律はまばらに
            C: { label: 'C', chords: CHORDS_C, lead: REST, keys: KEYS, pad: 'hold' },
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, flute: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('skyscrapers', { songs: { skylineStroll } });
})();
