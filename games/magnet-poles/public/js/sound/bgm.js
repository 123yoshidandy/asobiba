/**
 * 磁石の向きの BGM：引きあう午後（ト長調・4拍子・中くらいの速さ）
 * 選んだわけ：＋と−の組を考える遊びなので、上がる音と下がる音が対になるマリンバの旋律にした。
 * B はハ長調から始める。休憩の C はドラムを抜く。最後の A はベルを足す。ループの最後は D7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'G4:2 B4:2 D5:4 B4:4 G5:4 | E5:2 G5:2 B5:4 G5:8 | C5:2 E5:2 G5:4 E5:4 C6:4 | A5:4 F#5:4 D5:8 | B5:2 G5:2 D5:4 G5:4 B5:4 | D5:2 F#5:2 A5:4 F#5:8 | E5:4 G5:4 C6:4 G5:4 | F#5:4 A5:4 D5:4 r:4';
    const A2 = 'D5:4 G5:4 B5:4 G5:4 | B5:6 G5:2 E5:8 | E5:4 G5:4 E5:4 C5:4 | D5:4 F#5:4 A5:8 | G5:4 D5:4 B4:4 D5:4 | B4:4 D5:4 F#5:8 | G5:4 E5:4 C5:4 E5:4 | A5:4 F#5:4 D5:4 r:4';
    const B = 'E5:6 G5:2 C6:8 | D6:6 C6:2 A5:8 | B5:4 F#5:4 D5:8 | G5:6 B5:2 E5:8 | C5:4 E5:4 G5:4 A5:4 | B4:4 D5:4 F#5:4 A5:4 | G5:8 E5:4 C5:4 | D5:4 F#5:4 A5:4 C6:4';
    const REST = 'r:8 D5:8 | r:8 B4:8 | r:8 G5:8 | r:8 F#5:8 | r:8 B5:8 | r:8 D5:8 | r:8 E5:8 | r:8 A5:8';

    const CHORDS_A = 'G | Em7 | C | D7 | G | Bm7 | C | D7';
    const CHORDS_B = 'C | D7 | Bm7 | Em7 | Am7 | Bm7 | C | D7';
    const CHORDS_C = 'G | Em7 | C | D7 | G | Bm7 | Am7 | D7';

    const KEYS = '0:2 2 1 2 3 2 1 2';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const magnetSong = {
        title: '引きあう午後',
        tags: ['かろやか', 'のどか'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 100,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.75, pan: -0.1, reverb: 0.22, delay: 0.1 },
            keys: { instrument: 'guitar', mode: 'arp', from: 'B3', volume: 0.42, pan: 0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.24, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            bell: { instrument: 'bell', mode: 'arp', from: 'C5', volume: 0.14, pan: 0.3, reverb: 0.45, delay: 0.2 },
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
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, bell: '0:4 r:4 1:4 r:4' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('magnet-poles', { songs: { magnetSong } });
})();
