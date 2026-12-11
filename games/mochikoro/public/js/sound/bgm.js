/**
 * もちころの BGM：おもち日和（ト長調・4拍子・軽く弾むテンポ）
 * 選んだわけ：長方形の島を一つずつ「もちっ」と決めていく、あたたかくて軽い遊びなので、マリンバの丸い音の主題に、エレピのやわらかい刻みと、弾むベースを合わせた。考えるじゃまをしないよう音は少なめ
 * A' は終わりの小節を変え、B はホ短調から始めて C の和音へ流す。休憩の C はドラムとエレピの刻みを抜き、ベルとパッドだけにする。ループの最後は D7（V7）で、頭の G に戻る
 */
(function () {
    const { repeat } = Sound;

    const A = 'B4:4 D5:4 G5:4 F#5:2 E5:2 | E5:4 D5:2 E5:2 G5:4 B4:4 | C5:4 E5:4 G5:4 E5:4 | D5:4 F#5:4 A5:4 F#5:2 D5:2'
        + ' | B4:4 D5:4 G5:4 B5:4 | A5:4 G5:4 E5:4 D5:4 | C5:4 E5:4 A5:4 G5:4 | F#5:4 A5:4 C6:4 A5:4';
    const A2 = 'B4:4 D5:4 G5:4 F#5:2 E5:2 | E5:4 D5:2 E5:2 G5:4 B4:4 | C5:4 E5:4 G5:4 E5:4 | D5:4 F#5:4 A5:4 F#5:2 D5:2'
        + ' | B4:4 D5:4 G5:4 B5:4 | A5:4 G5:4 E5:4 D5:4 | C5:4 E5:4 A5:4 G5:4 | F#5:2 A5:2 C6:4 A5:4 F#5:4';
    const B = 'G5:4 B5:4 G5:4 E5:4 | F#5:4 D5:4 B4:4 D5:4 | E5:4 G5:4 C6:4 G5:4 | D5:4 G5:4 B5:4 G5:4'
        + ' | C5:4 E5:4 A5:4 E5:4 | B4:4 E5:4 G5:4 B5:4 | C6:4 B5:4 G5:4 E5:4 | F#5:4 A5:4 D6:8';
    const REST = 'B4:8 D5:8 | F#5:8 D5:8 | E5:8 G5:8 | D5:16 | G5:8 B5:8 | A5:8 E5:8 | D5:8 F#5:4 A5:4 | C6:8 A5:8';

    const CHORDS_A = 'G | Em7 | C | D | G | Em7 | Am7 | D7';
    const CHORDS_B = 'Em | Bm7 | C | G | Am7 | Em7 | Cmaj7 | D';
    const CHORDS_C = 'Gmaj7 | Bm7 | Cmaj7 | Gmaj7 | Em7 | Am7 | D7sus4:8 D7:8 | D7';

    const KEYS = 'x-----x---x-----';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BELL = '0:2 r:2 2 r:2 1 r:6';
    const DRUMS = {
        kick: repeat('x.......x.x.....', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const mochiDay = {
        title: 'おもち日和',
        tags: ['軽快', '明るい'],
        genre: 'ほっこりポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 100,
        gain: 0.095,
        swing: 0.08,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.75, pan: -0.1, reverb: 0.25, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.35, pan: 0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.45 },
            bell: { instrument: 'bell', mode: 'arp', from: 'D5', volume: 0.25, pan: 0.3, reverb: 0.5, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.85, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.4, snare: 0.25, hat: 0.2 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。D で主題へ
            intro: { label: 'イントロ', chords: 'G | Em7 | C | D', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, keys: KEYS, pad: 'hold', bass: BASS, bell: BELL, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：ドラムとエレピの刻みを抜き、ベルとパッドだけにする
            C: { label: 'C', chords: CHORDS_C, lead: REST, pad: 'hold', bell: '0:4 2:4 1:4 2:4', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('mochikoro', { songs: { mochiDay } });
})();
