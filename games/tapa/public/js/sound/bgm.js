/**
 * タパの BGM：ひとすじの道（ト長調・4拍子・やや軽やか）
 * 選んだわけ：黒をひとすじにつなげていく、細い道をたどるようなパズルなので、カリンバの粒だつ主題を、ギターの分散和音とストリングスのパッドで支えて、足どりの軽いト長調にした。ドラムは使わない
 * B は C から始めて、明るく上へ開ける。休憩の C は、カリンバを抜いて、ギターとパッドだけにする。ループの最後は D（V）で、頭のトに戻る
 */
(function () {
    const A = 'G4:2 B4:2 D5:4 B4:2 G4:2 A4:4 | E4:2 G4:2 B4:4 G4:2 E4:2 G4:4 | C5:4 E5:4 G5:4 E5:4 | D5:4 C5:2 B4:2 A4:4 r:4'
        + ' | B4:2 D5:2 G5:4 D5:2 B4:2 G4:4 | B4:4 G4:2 E4:2 G4:8 | A4:4 C5:4 E5:4 C5:4 | D5:8 F#5:4 A4:4';
    const B = 'E5:4 G5:4 C6:4 G5:4 | D5:4 G5:4 B5:4 G5:4 | C6:4 A5:4 E5:4 A5:4 | B5:4 G5:4 E5:8'
        + ' | A5:4 C6:4 F6:4 C6:4 | G5:4 E5:4 C5:8 | F#5:4 A5:4 D6:4 A5:4 | F#5:6 E5:2 D5:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const CHORDS_B = 'C | G | Am | Em | F | C | D | D';

    const BASS = 'R:6 5:2 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1 0 1 2 1 0 1 2 1';

    const singleRoad = {
        title: 'ひとすじの道',
        tags: ['軽やか', '思索'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 104,
        gain: 0.15,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.577, feedback: 0.2, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.45, pan: -0.1, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.25, pan: 0.1, attack: 0.5, release: 0.8, reverb: 0.4 },
            comp: { instrument: 'guitar', mode: 'arp', from: 'G3', volume: 0.4, pan: 0.25, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.6, gate: 0.85 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | C | D | D', pad: 'hold', bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS },
            B: { label: 'B', chords: CHORDS_B, lead: B, pad: 'hold', bass: BASS, comp: ARP },
            // 休憩：カリンバとベースを抜き、ギターとパッドだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', comp: ARP },
            A2: { label: "A'", chords: CHORDS_A, lead: A, pad: 'hold', bass: BASS, comp: ARP }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('tapa', { songs: { singleRoad } });
})();
