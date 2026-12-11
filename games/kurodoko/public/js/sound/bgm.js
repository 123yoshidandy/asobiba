/**
 * クロドコの BGM：静かな部屋（ニ短調・4拍子・ゆっくり）
 * 選んだわけ：数字をたよりに、白と黒をじっくり読み解いていく静かな時間なので、速さを抑えたニ短調で、ピアノの短い主題に、広がるパッドと、ときどき落ちるベルを合わせた。ドラムは使わない
 * B は平行調のヘ長調に開ける。休憩の C は、ピアノを抜いて、パッドとベルだけにする。ループの最後は A7（V7）で、頭のニ短調に戻る
 */
(function () {
    const A = 'A4:4 D5:4 F5:4 E5:2 D5:2 | D5:6 C5:2 Bb4:4 r:4 | G4:4 Bb4:4 D5:4 C5:4 | C#5:8 E5:4 A4:4'
        + ' | A4:4 D5:4 F5:4 A5:4 | G5:4 F5:4 E5:4 C5:4 | D5:4 Bb4:4 G4:4 Bb4:4 | C#5:4 E5:4 G5:2 E5:2 A4:4';
    const A2 = 'A4:4 D5:4 F5:4 E5:2 D5:2 | D5:6 C5:2 Bb4:4 r:4 | G4:4 Bb4:4 D5:4 C5:4 | C#5:8 E5:4 A4:4'
        + ' | A4:4 D5:4 F5:4 A5:4 | G5:4 F5:4 E5:4 C5:4 | D5:4 Bb4:4 G4:4 A4:4 | D5:12 r:4';
    const B = 'A5:6 G5:2 F5:4 C5:4 | E5:4 G5:4 C6:4 G5:4 | D6:6 C6:2 Bb5:4 F5:4 | A5:4 F5:4 C5:8'
        + ' | D5:4 G5:4 Bb5:4 G5:4 | F5:4 A5:4 D6:4 A5:4 | Bb5:4 D6:4 F6:4 D6:4 | C#6:6 E6:2 A5:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'Dm | Bb | Gm | A | Dm | F | Gm | A7';
    const CHORDS_A2 = 'Dm | Bb | Gm | A | Dm | F | Gm | Dm';
    const CHORDS_B = 'F | C | Bb | F | Gm | Dm | Bb | A';

    const BASS = 'R:8 5:4 R:4';
    const BELL = '0:2 r:2 2 r:2 1 r:6';

    const quietRoom = {
        title: '静かな部屋',
        tags: ['静か', '思索'],
        genre: 'アンビエント',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 84,
        gain: 0.1,
        reverb: { seconds: 2.4, tone: 0.45 },
        delay: { time: 0.79, feedback: 0.22, tone: 2000, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.05, reverb: 0.3, delay: 0.1 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: 0.1, attack: 0.9, release: 1.2, reverb: 0.5 },
            bell: { instrument: 'bell', mode: 'arp', from: 'D5', volume: 0.3, pan: 0.3, reverb: 0.5, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.7, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Gm | A | A7', pad: 'hold', bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, pad: 'hold', bass: BASS, bell: BELL },
            B: { label: 'B', chords: CHORDS_B, lead: B, pad: 'hold', bass: BASS, bell: BELL },
            // 休憩：ピアノとベースを抜き、パッドとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', bell: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('kurodoko', { songs: { quietRoom } });
})();
