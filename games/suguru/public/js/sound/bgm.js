/**
 * スグルの BGM：ブロックの散歩道（ト長調・4拍子・軽く跳ねるスウィング）
 * 選んだわけ：数字を1つずつ置いていく、小さな箱を順に歩くような遊びなので、ト長調のおだやかなスウィングにして、マリンバの旋律にエレピのコードを合わせた
 * B はハ長調から始めて、イ短調・ロ短調と寄り道する。休憩の C は、マリンバをまばらにして、ドラムを抜き、パッドとエレピだけにする。
 * 最後の A はベルを足して明るくする。ループの最後は D7（V7）で、頭のト長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const A = 'B4:4 D5:4 G5:4 F#5:2 D5:2 | E5:4 G5:4 B5:4 G5:2 E5:2 | C5:4 E5:4 A5:4 G5:2 E5:2 | F#5:4 A5:4 D6:6 r:2'
        + ' | B4:4 D5:4 G5:4 B5:2 D6:2 | D6:4 B5:4 F#5:4 A5:2 B5:2 | C6:4 B5:4 G5:4 E5:4 | F#5:4 A5:4 C6:4 A5:2 F#5:2';
    const A2 = 'B4:4 D5:4 G5:4 F#5:2 D5:2 | E5:4 G5:4 B5:4 G5:2 E5:2 | C5:4 E5:4 A5:4 G5:2 E5:2 | F#5:4 A5:4 D6:6 r:2'
        + ' | G5:4 B5:4 D6:4 B5:4 | B5:4 F#5:4 D5:4 F#5:4 | E5:4 G5:4 C6:4 B5:2 G5:2 | A5:4 F#5:4 D5:4 C5:2 A4:2';
    const B = 'E5:4 G5:4 B5:4 C6:4 | A5:6 G5:2 E5:4 C5:4 | B5:4 D6:4 F#5:4 A5:4 | G5:6 E5:2 B4:8'
        + ' | G5:4 C6:4 B5:4 G5:2 E5:2 | E5:4 A5:4 C6:4 A5:4 | G5:6 E5:2 C5:4 A4:4 | A4:4 C5:4 F#5:4 A5:4';
    const REST = 'r:8 D6:8 | r:8 B5:8 | r:8 G5:8 | r:8 A5:8 | r:8 B5:8 | r:8 G5:8 | r:8 E5:8 | r:8 F#5:8';

    const CHORDS_A = 'G | Em7 | Am7 | D7 | G | Bm7 | C | D7';
    const CHORDS_A2 = 'G | Em7 | Am7 | D7 | G | Bm7 | C | D7';
    const CHORDS_B = 'C | Am7 | Bm7 | Em7 | C | Am7 | Am7 | D7';
    const CHORDS_C = 'G | Em7 | C | D7 | G | Em7 | Am7 | D7';

    const KEYS = 'x-----x---x-----';
    const BASS = 'R:4 r:2 5:2 R:4 3:4';
    const BELL = '0:2 r:2 2 r:2 1 r:6';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.x.o.', 8, '|')
    };

    const blockWalk = {
        title: 'ブロックの散歩道',
        tags: ['軽快', 'おしゃれ'],
        genre: 'ジャズ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 100,
        gain: 0.105,
        swing: 0.12,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.65, pan: -0.1, reverb: 0.25, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.5, pan: 0.15, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.28, pan: -0.2, attack: 0.8, release: 1.0, reverb: 0.45 },
            bell: { instrument: 'bell', mode: 'arp', from: 'D5', volume: 0.3, pan: 0.3, reverb: 0.45, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.85, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 3200, levels: { kick: 0.5, snare: 0.4, hat: 0.5 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em7 | Am7 | D7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, keys: KEYS, bass: BASS, drums: DRUMS },
            // 休憩：ドラムとベースを抜き、パッドとエレピだけ。旋律は1小節おきにそっと
            C: { label: 'C', chords: CHORDS_C, lead: REST, keys: 'x-------x-------', pad: 'hold' },
            // 最後の A：ベルを足す
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS, bell: BELL }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'A3']
    };

    Sound.register('suguru', { songs: { blockWalk } });
})();
