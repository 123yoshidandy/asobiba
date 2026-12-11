/**
 * へやわけの BGM：陽だまりの部屋（ト長調・4拍子・やや軽やか）
 * 選んだわけ：部屋をひとつずつ区切って考えていく、明るくて少しはずむ時間なので、マリンバの短い主題に、エレピのパッドと、はじくベース、カリンバのきらめきを合わせた。ドラムは使わない
 * B は属調のニ長調の響きに開ける（Am・D から G へ）。休憩の C は、マリンバを抜いて、パッドとカリンバだけにする。ループの最後は G で、頭に戻る
 */
(function () {
    const A = 'B4:4 D5:4 G5:4 D5:4 | E5:6 D5:2 B4:4 G4:4 | C5:4 E5:4 G5:4 E5:4 | D5:6 C5:2 B4:4 A4:4'
        + ' | B4:4 D5:4 G5:4 B5:4 | A5:4 F#5:4 D5:4 B4:4 | C5:4 E5:4 G5:4 C6:4 | B5:4 A5:4 F#5:4 A5:4';
    const A2 = 'B4:4 D5:4 G5:4 D5:4 | E5:6 D5:2 B4:4 G4:4 | C5:4 E5:4 G5:4 E5:4 | D5:6 C5:2 B4:4 A4:4'
        + ' | B4:4 D5:4 G5:4 B5:4 | A5:4 F#5:4 D5:4 B4:4 | C5:4 E5:4 A5:4 F#5:4 | G5:12 r:4';
    const B = 'A4:4 C5:4 E5:4 C5:4 | F#5:6 E5:2 D5:4 A4:4 | G5:4 B5:4 D6:4 B5:4 | G5:6 F#5:2 E5:8'
        + ' | E5:4 G5:4 C6:4 G5:4 | D5:4 G5:4 B5:4 G5:4 | C6:4 B5:4 A5:4 E5:4 | F#5:6 A5:2 D6:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D';
    const CHORDS_A2 = 'G | Em | C | D | G | Bm | Am | G';
    const CHORDS_B = 'Am | D | G | Em | C | G | Am | D';

    const BASS = 'R:6 5:2 R:4 5:4';
    const SPARK = '0:2 r:2 2 r:2 1:2 r:2 2:2 r:2';

    const sunnyRooms = {
        title: '陽だまりの部屋',
        tags: ['軽やか', '思索'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 104,
        gain: 0.165,
        reverb: { seconds: 1.4, tone: 0.55 },
        delay: { time: 0.58, feedback: 0.2, tone: 2600, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.5, pan: -0.1, reverb: 0.25, delay: 0.12 },
            pad: { instrument: 'epiano', mode: 'chords', center: 'G4', voices: 3, volume: 0.2, pan: 0.15, reverb: 0.35 },
            spark: { instrument: 'kalimba', mode: 'arp', from: 'G5', volume: 0.24, pan: 0.3, reverb: 0.4, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.6, gate: 0.85 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | D | D', pad: 'hold', bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, pad: 'hold', bass: BASS, spark: SPARK },
            B: { label: 'B', chords: CHORDS_B, lead: B, pad: 'hold', bass: BASS, spark: SPARK },
            // 休憩：マリンバとベースを抜き、パッドとカリンバだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', spark: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('heyawake', { songs: { sunnyRooms } });
})();
