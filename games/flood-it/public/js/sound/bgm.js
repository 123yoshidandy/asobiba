/**
 * フラッドイットの BGM：満ち潮（ヘ長調・4拍子・ゆったり）
 * 選んだわけ：色が少しずつ盤に広がっていくのを眺めながら、先の手を考える遊びなので、フルートの伸びやかな主題に、カリンバの分散和音をさざ波のように重ね、満ちてくる水のようにゆったり進む曲にした
 * 主題 A の次の A' は、後半の和音を変えて C7 で終える。B は高く、少し明るく。休憩の C は、主旋律を減らして、パッドで包む
 * 最後の A（弦）は、主題に弦を足して厚くする。ループの最後は C（V）で、頭のヘ長調に戻る
 */
(function () {
    const A = 'A4:4 C5:2 F5:2 A5:4 G5:2 F5:2 | F5:4 D5:2 F5:2 A5:4 F5:4 | D5:4 F5:2 D5:2 Bb4:4 D5:4 | C5:4 E5:2 G5:2 C6:4 G5:4'
        + ' | A4:4 C5:2 F5:2 A5:4 C6:2 A5:2 | F5:4 A5:2 F5:2 D5:4 F5:4 | D5:4 G5:2 Bb5:2 G5:4 D5:4 | E5:4 G5:2 E5:2 C5:8';
    const A2 = 'A4:4 C5:2 F5:2 A5:4 G5:2 F5:2 | F5:4 D5:2 F5:2 A5:4 F5:4 | D5:4 F5:2 D5:2 Bb4:4 D5:4 | C5:4 E5:2 G5:2 C6:4 G5:4'
        + ' | A4:4 C5:2 F5:2 A5:4 G5:4 | F5:4 A5:2 F5:2 D5:8 | G5:4 Bb5:2 G5:2 D5:4 Bb4:4 | C5:4 E5:2 G5:2 Bb5:2 A5:2 G5:2 E5:2';
    const B = 'C6:4 A5:2 F5:2 A5:4 C6:4 | Bb5:4 G5:2 D5:2 G5:4 Bb5:4 | A5:4 F5:2 C5:2 F5:4 A5:4 | G5:4 E5:2 C5:2 E5:4 G5:4'
        + ' | A5:4 D6:2 A5:2 F5:4 A5:4 | G5:4 Bb5:2 G5:2 D5:4 G5:4 | A5:4 C6:2 A5:2 F5:4 C5:4 | G5:4 E5:2 G5:2 C6:8';
    const REST = 'r:8 C6:8 | A5:8 F5:8 | r:8 A5:8 | G5:8 E5:4 G5:4 | r:8 F5:8 | D5:8 A4:8 | Bb4:12 r:4 | C5:8 E5:4 G5:4';

    const CHORDS_A = 'F | Dm | Bb | C | F | Dm | Gm | C';
    const CHORDS_A2 = 'F | Dm | Bb | C | F | Dm | Gm | C7';
    const CHORDS_B = 'F | Gm | F/A | C | Dm | Gm | F | C';
    const CHORDS_C = 'F | Dm | Bb | C | F | Dm | Gm | C';

    const ARP = '0:2 1 2 1 3 2 1 2';
    const KEYS = 'x-----x---x-----';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: 'x.......x.......',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const floodTide = {
        title: '満ち潮',
        tags: ['落ち着いた', 'のびやか'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 92,
        gain: 0.078,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'flute', volume: 0.6, pan: -0.05, reverb: 0.3, delay: 0.1 },
            arp: { instrument: 'kalimba', mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.6, release: 0.9, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 5000, levels: { kick: 0.35, hat: 0.25 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。C で主題へ
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, strings: 'hold' },
            // 休憩：ドラムを抜き、パッドと遅い分散和音
            C: { label: 'C', chords: CHORDS_C, lead: REST, arp: '0:4 2:4 1:4 3:4', pad: 'hold', bass: 'R:16' },
            A3: { label: 'A（弦）', chords: CHORDS_A2, lead: A2, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, strings: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('flood-it', { songs: { floodTide } });
})();
