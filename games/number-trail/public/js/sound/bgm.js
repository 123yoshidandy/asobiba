/**
 * 数字の道の BGM：小道をたどって（ハ長調・4拍子・歩く速さ）
 * 選んだわけ：1つずつ次の数へ進む遊びなので、順に上り下りするオカリナの旋律に、ギターの分散和音を合わせた。
 * B はヘ長調から始める。休憩の C はドラムを抜く。最後の A はオルゴールを足す。ループの最後は G7（V7）。
 */
(function () {
    const { repeat } = Sound;

    const A = 'E5:4 G5:2 E5:2 G5:4 C5:4 | C5:4 D5:2 C5:2 E5:4 A5:4 | F5:4 E5:2 F5:2 A5:4 D5:4 | B4:4 A4:2 D5:2 G5:8 | G5:4 A5:2 G5:2 E5:4 C6:4 | B5:4 G5:4 E5:4 D5:2 E5:2 | F5:4 G5:2 A5:2 C6:4 A5:4 | G5:6 F5:2 D5:4 B4:4';
    const A2 = 'C5:4 E5:4 G5:4 C6:4 | A5:4 G5:2 A5:2 E5:8 | D5:4 F5:4 A5:4 C6:4 | B5:4 G5:4 D5:8 | E5:4 G5:4 C6:4 G5:4 | E5:4 G5:4 B5:8 | A5:4 F5:4 C5:4 F5:4 | D5:4 G5:4 B5:4 r:4';
    const B = 'A5:6 G5:2 F5:4 C5:4 | B5:6 A5:2 G5:4 D5:4 | G5:4 B5:4 E5:8 | C6:6 B5:2 A5:4 E5:4 | F5:4 D5:4 F5:4 A5:4 | G5:4 E5:4 G5:4 B5:4 | C6:8 A5:4 F5:4 | D5:4 F5:4 G5:4 B4:4';
    const REST = 'r:8 G5:8 | r:8 E5:8 | r:8 A5:8 | r:8 D5:8 | r:8 E5:8 | r:8 C5:8 | r:8 F5:8 | r:8 D5:8';

    const CHORDS_A = 'C | Am7 | Dm7 | G7 | C | Em7 | F | G7';
    const CHORDS_B = 'F | G | Em7 | Am7 | Dm7 | Em7 | F | G7';
    const CHORDS_C = 'C | Am7 | F | G7 | C | Am7 | Dm7 | G7';

    const KEYS = '0:2 1 2 3 2 1 2 1';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('............x...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };

    const trailSong = {
        title: '小道をたどって',
        tags: ['のどか', 'ゆったり'],
        genre: 'フォーク',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 96,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'ocarina', volume: 0.55, pan: -0.1, reverb: 0.28, delay: 0.1 },
            keys: { instrument: 'guitar', mode: 'arp', from: 'C4', volume: 0.45, pan: 0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.24, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            box: { instrument: 'musicBox', mode: 'arp', from: 'C5', volume: 0.25, pan: 0.3, reverb: 0.45, delay: 0.2 },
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

    Sound.register('number-trail', { songs: { trailSong } });
})();
