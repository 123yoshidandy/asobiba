/**
 * スターバトルの BGM：星のきらめき（ト長調・4拍子・軽やか）
 * 選んだわけ：盤に星を置いていく、夜空のような明るい時間なので、ト長調の軽い速さで、マリンバの主題に、ベルの分散和音のきらめきと、やわらかいパッドを合わせた。ドラムは使わない
 * B は C（4度）から始まって明るく広がる。休憩の C は、マリンバを抜いて、パッドとベルだけにする。ループの最後は D（V）で、頭のト長調に戻る
 */
(function () {
    const A = 'G4:2 B4:2 D5:4 B4:2 D5:2 G5:4 | E5:4 D5:2 B4:2 G4:4 B4:4 | C5:2 E5:2 G5:4 E5:2 C5:2 E5:4 | D5:4 F#5:4 A5:4 F#5:2 D5:2'
        + ' | G5:4 D5:2 B4:2 G4:4 D5:4 | B4:2 D5:2 F#5:4 D5:2 B4:2 F#4:4 | E5:4 G5:4 C6:4 G5:4 | A5:4 F#5:4 D5:4 r:4';
    const A2 = 'G4:2 B4:2 D5:4 B4:2 D5:2 G5:4 | E5:4 D5:2 B4:2 G4:4 B4:4 | C5:2 E5:2 G5:4 E5:2 C5:2 E5:4 | D5:4 F#5:4 A5:4 F#5:2 D5:2'
        + ' | G5:4 D5:2 B4:2 G4:4 D5:4 | B4:2 D5:2 F#5:4 D5:2 B4:2 F#4:4 | E5:4 G5:4 C6:4 G5:4 | G5:12 r:4';
    const B = 'E5:2 G5:2 C6:4 B5:2 G5:2 E5:4 | D5:2 G5:2 B5:4 A5:2 G5:2 D5:4 | C5:2 E5:2 A5:4 G5:2 E5:2 C5:4 | F#5:4 A5:4 D6:8'
        + ' | C6:4 B5:2 A5:2 G5:4 E5:4 | G5:4 B5:4 D6:4 B5:4 | A5:4 C6:4 E6:4 C6:4 | D6:6 C6:2 A5:4 F#5:4';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D';
    const CHORDS_A2 = 'G | Em | C | D | G | Bm | C | G';
    const CHORDS_B = 'C | G | Am | D | C | G | Am | D7';

    const BASS = 'R:8 5:4 R:4';
    const BELL = '0:2 r:2 2 r:2 1 r:2 2:2 r:2';

    const starryBoard = {
        title: '星のきらめき',
        tags: ['明るい', '軽快'],
        genre: 'ライトポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 108,
        gain: 0.15,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.47, pan: -0.1, reverb: 0.25, delay: 0.12 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G4', voices: 3, volume: 0.2, pan: 0.1, attack: 0.7, release: 1, reverb: 0.45 },
            bell: { instrument: 'bell', mode: 'arp', from: 'G5', volume: 0.2, pan: 0.3, reverb: 0.5, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.6, gate: 0.85 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | D | D7', pad: 'hold', bell: BELL, bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, pad: 'hold', bass: BASS, bell: BELL },
            B: { label: 'B', chords: CHORDS_B, lead: B, pad: 'hold', bass: BASS, bell: BELL },
            // 休憩：マリンバとベースを抜き、パッドとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', bell: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('star-battle', { songs: { starryBoard } });
})();
