/**
 * クリークの BGM：せせらぎ（ト長調・4拍子・軽く流れる）
 * 選んだわけ：小川（クリーク）の名前どおり、八分音符で水がさらさら流れるような主題を、ピアノとマリンバの細かい分散和音で。数字を一つずつ読み進める落ち着いた時間なので、速さは控えめ、ドラムは使わない
 * B は C 〜 Am に開けて景色を変える。休憩の C は、ピアノを抜いて、パッドとマリンバだけにする。ループの最後は D（V）で、頭のト長調に戻る
 */
(function () {
    const A = 'B4:2 D5:2 G5:4 F#5:2 E5:2 D5:4 | E5:2 G5:2 B5:4 A5:2 G5:2 E5:4 | C5:2 E5:2 G5:4 E5:2 C5:2 E5:4 | D5:2 F#5:2 A5:4 F#5:2 D5:2 A4:4'
        + ' | G5:2 B5:2 D6:4 B5:2 G5:2 D5:4 | F#5:2 D5:2 B4:4 D5:2 F#5:2 B5:4 | A5:2 G5:2 E5:4 C5:2 E5:2 A4:4 | F#5:4 A5:4 D6:8';
    const A2 = 'B4:2 D5:2 G5:4 F#5:2 E5:2 D5:4 | E5:2 G5:2 B5:4 A5:2 G5:2 E5:4 | C5:2 E5:2 G5:4 E5:2 C5:2 E5:4 | D5:2 F#5:2 A5:4 F#5:2 D5:2 A4:4'
        + ' | G5:2 B5:2 D6:4 B5:2 G5:2 D5:4 | F#5:2 D5:2 B4:4 D5:2 F#5:2 B5:4 | A5:2 C6:2 E6:4 C6:2 A5:2 E5:4 | B4:4 D5:4 G5:8';
    const B = 'E5:4 G5:4 C6:4 G5:4 | D5:4 G5:4 B5:4 G5:4 | C5:4 E5:4 A5:4 E5:4 | B4:4 E5:4 G5:4 B5:4'
        + ' | E6:6 D6:2 C6:4 G5:4 | B5:6 A5:2 G5:4 D5:4 | C6:4 A5:4 E5:4 C5:4 | A5:4 F#5:4 D5:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | Em | C | D | G | Bm | Am | D';
    const CHORDS_A2 = 'G | Em | C | D | G | Bm | Am | G';
    const CHORDS_B = 'C | G | Am | Em | C | G | Am | D';

    const BASS = 'R:8 5:4 R:4';
    const RIPPLE = '0:2 1:2 2:2 1:2 0:2 1:2 2:2 1:2';

    const creekBed = {
        title: 'せせらぎ',
        tags: ['穏やか', '思索'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 92,
        gain: 0.1,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.65, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.05, reverb: 0.3, delay: 0.1 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.35, pan: 0.1, attack: 0.8, release: 1.1, reverb: 0.5 },
            ripple: { instrument: 'marimba', mode: 'arp', from: 'G4', volume: 0.28, pan: 0.3, reverb: 0.4, delay: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.7, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', pad: 'hold', bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, pad: 'hold', bass: BASS, ripple: RIPPLE },
            B: { label: 'B', chords: CHORDS_B, lead: B, pad: 'hold', bass: BASS, ripple: RIPPLE },
            // 休憩：ピアノとベースを抜き、パッドとマリンバだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', ripple: RIPPLE }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('creek', { songs: { creekBed } });
})();
