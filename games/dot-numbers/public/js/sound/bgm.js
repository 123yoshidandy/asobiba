/**
 * 白丸と黒丸の BGM：碁石の小径（ニ短調（ドリア）・4拍子・軽く弾む）
 * 選んだわけ：白と黒の丸を見比べる遊びなので、問いと答えを交わす木琴の旋律にした。
 * B はヘ長調から始める。休憩の C はドラムを抜く。最後の A はビブラフォンを足す。ループの最後は A7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'D5:2 F5:2 A5:4 r:4 F5:4 | B4:2 D5:2 G5:4 r:4 D5:4 | E5:2 G5:2 C6:4 r:4 B5:4 | A5:4 E5:4 C5:8 | F5:2 A5:2 C6:4 A5:4 D5:4 | D5:4 G5:4 B5:8 | B5:4 G5:4 E5:4 D5:4 | C#5:4 E5:4 A5:4 r:4';
    const A2 = 'A5:4 F5:4 D5:4 F5:4 | G5:4 D5:4 B4:8 | G5:4 E5:4 C5:4 E5:4 | E5:4 G5:4 A5:8 | D5:4 F5:4 A5:4 C6:4 | B5:4 G5:4 D5:8 | E5:4 G5:4 B5:4 D6:4 | C#6:4 A5:4 E5:4 r:4';
    const B = 'A5:6 F5:2 C5:8 | B5:6 G5:2 D5:8 | G5:4 E5:4 B4:4 E5:4 | C6:6 A5:2 E5:8 | F5:4 D5:4 A4:4 D5:4 | G5:4 D5:4 B4:8 | E5:4 G5:4 B5:8 | A5:4 G5:4 E5:4 C#5:4';
    const REST = 'r:8 A5:8 | r:8 G5:8 | r:8 E5:8 | r:8 C5:8 | r:8 F5:8 | r:8 D5:8 | r:8 B4:8 | r:8 C#5:8';

    const CHORDS_A = 'Dm7 | G | Cmaj7 | Am7 | Dm7 | G | Em7 | A7';
    const CHORDS_B = 'F | G | Em7 | Am7 | Dm7 | G | Em7 | A7';
    const CHORDS_C = 'Dm7 | G | Cmaj7 | Am7 | Dm7 | G | Em7 | A7';

    const KEYS = '..x...x...x...x.';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const dotSong = {
        title: '碁石の小径',
        tags: ['考える', 'かろやか'],
        genre: 'ジャズ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 104,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'xylophone', volume: 0.6, pan: -0.1, reverb: 0.24, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.4, pan: 0.15, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.24, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            vib: { instrument: 'vibes', mode: 'chords', center: 'A4', voices: 1, volume: 0.2, pan: 0.3, reverb: 0.45 },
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
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, vib: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('dot-numbers', { songs: { dotSong } });
})();
