/**
 * インヤンの BGM：白と黒のたそがれ（イ長調・4拍子・ゆったり）
 * 選んだわけ：白と黒がちょうど半分ずつ、すっと分かれてつながっていく盤の静けさに合わせて、明るすぎないイ長調で、マリンバの短い旋律と、広がるパッド・ベルを重ねた。ドラムは使わない
 * A は F#m（vi）まで行って戻り、B は vi から始めて明るく開ける。休憩の C は、マリンバとベースを抜いて、パッドとベルだけにする。ループの最後は E（V）で、頭の A に戻る
 */
(function () {
    const A = 'E5:4 C#5:4 A4:4 C#5:4 | F#5:6 E5:2 C#5:4 A4:4 | D5:4 F#5:4 A5:4 F#5:4 | G#5:6 F#5:2 E5:4 B4:4'
        + ' | C#5:4 E5:4 A5:6 G#5:2 | F#5:4 A5:4 C#6:4 A5:4 | B5:4 A5:2 F#5:2 D5:4 F#5:4 | E5:8 G#5:4 B4:4';
    const A2 = 'E5:4 C#5:4 A4:4 C#5:4 | F#5:6 E5:2 C#5:4 A4:4 | D5:4 F#5:4 A5:4 F#5:4 | G#5:6 F#5:2 E5:4 B4:4'
        + ' | A4:4 C#5:4 E5:4 A5:4 | F#5:4 C#6:4 A5:4 F#5:4 | B5:4 A5:2 F#5:2 D5:4 F#5:4 | B4:4 E5:4 G#5:4 B5:4';
    const B = 'C#6:6 B5:2 A5:4 F#5:4 | F#5:4 A5:4 D6:4 A5:4 | C#6:4 A5:4 E5:4 A5:4 | B5:6 G#5:2 E5:8'
        + ' | D6:4 B5:4 F#5:4 B5:4 | C#6:4 A5:4 E5:4 C#5:4 | D5:4 F#5:4 A5:4 F#5:4 | G#5:4 E5:4 B4:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'A | F#m | D | E | A | F#m | Bm | E';
    const CHORDS_B = 'F#m | D | A/C# | E | Bm | A | D | E';

    const BASS = 'R:8 5:4 R:4';
    const BELL = '0:2 r:2 2 r:2 1 r:6';
    const HARP = '0:2 1 2 1 2 1 2 1';

    const dusk = {
        title: '白と黒のたそがれ',
        tags: ['落ち着いた', '明るい'],
        genre: 'ライトポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 96,
        gain: 0.13,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.12 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: 0.1, attack: 0.9, release: 1.2, reverb: 0.5 },
            bell: { instrument: 'bell', mode: 'arp', from: 'E5', volume: 0.3, pan: 0.3, reverb: 0.5, delay: 0.25 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'A3', brightness: 0.75, volume: 0.4, pan: -0.25, reverb: 0.3, delay: 0.1 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.7, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'A | F#m | D | E', pad: 'hold', bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, pad: 'hold', bass: BASS, bell: BELL, harp: HARP },
            B: { label: 'B', chords: CHORDS_B, lead: B, pad: 'hold', bass: BASS, bell: BELL, harp: HARP },
            // 休憩：マリンバとベースを抜き、パッドとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', bell: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('yin-yang', { songs: { dusk } });
})();
