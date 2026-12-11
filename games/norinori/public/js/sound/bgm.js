/**
 * のりのりの BGM：ドミノ行進（ヘ長調・4拍子・軽快）
 * 選んだわけ：黒いドミノを2つずつ並べていく、小気味よい作業なので、ヘ長調の軽い速さで、カリンバの短い主題に、エレピの和音とベルの分散和音を合わせた。ドラムは使わない
 * B は変ロ長調（4度）から始まって広がる。休憩の C は、カリンバを抜いて、エレピとベルだけにする。ループの最後は C（V）で、頭のヘ長調に戻る
 */
(function () {
    const A = 'A4:2 C5:2 F5:4 E5:2 C5:2 A4:4 | E5:4 C5:2 E5:2 A5:4 E5:4 | D5:2 F5:2 Bb5:4 A5:2 F5:2 D5:4 | E5:4 G5:4 C6:4 G5:2 E5:2'
        + ' | A5:4 F5:2 C5:2 A4:4 C5:4 | D5:2 F5:2 A5:4 F5:2 D5:2 A4:4 | D5:4 G5:4 Bb5:4 G5:4 | E5:4 D5:2 C5:2 G4:4 r:4';
    const A2 = 'A4:2 C5:2 F5:4 E5:2 C5:2 A4:4 | E5:4 C5:2 E5:2 A5:4 E5:4 | D5:2 F5:2 Bb5:4 A5:2 F5:2 D5:4 | E5:4 G5:4 C6:4 G5:2 E5:2'
        + ' | A5:4 F5:2 C5:2 A4:4 C5:4 | D5:2 F5:2 A5:4 F5:2 D5:2 A4:4 | D5:4 G5:4 Bb5:4 G5:4 | G4:2 C5:2 E5:4 G5:8';
    const B = 'F5:4 D5:4 Bb4:4 D5:4 | C5:4 F5:4 A5:4 F5:4 | G5:4 Bb5:4 D6:4 Bb5:4 | A5:4 E5:4 C#5:4 E5:4'
        + ' | D6:4 Bb5:4 F5:4 D5:4 | A5:4 F5:4 D5:4 F5:4 | G5:4 D5:4 Bb4:4 D5:4 | G4:4 C5:4 E5:4 G5:4';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'F | Am | Bb | C | F | Dm | Gm | C';
    const CHORDS_A2 = 'F | Am | Bb | C | F | Dm | Gm | C';
    const CHORDS_B = 'Bb | F | Gm | A7 | Bb | Dm | Gm | C';

    const BASS = 'R:8 5:4 R:4';
    const BELL = '0:2 r:2 2 r:2 1 r:2 2:2 r:2';

    const dominoMarch = {
        title: 'ドミノ行進',
        tags: ['明るい', '軽快'],
        genre: 'ライトポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 116,
        gain: 0.15,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.4, pan: -0.1, reverb: 0.25, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'F4', voices: 3, volume: 0.32, pan: 0.1, reverb: 0.3 },
            bell: { instrument: 'bell', mode: 'arp', from: 'F5', volume: 0.2, pan: 0.3, reverb: 0.5, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.6, gate: 0.85 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Bb | C | C7', keys: 'hold', bell: BELL, bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, keys: 'hold', bass: BASS, bell: BELL },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: 'hold', bass: BASS, bell: BELL },
            // 休憩：カリンバとベースを抜き、エレピとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, keys: 'hold', bell: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('norinori', { songs: { dominoMarch } });
})();
