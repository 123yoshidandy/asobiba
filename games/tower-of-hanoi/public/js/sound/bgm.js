/**
 * ハノイの塔の BGM：積み木の塔（ト長調・4拍子・おだやか）
 * 選んだわけ：円盤を1枚ずつ積み替えて、先の手順を数えながら考える遊びなので、マリンバの丸い主題に、はじく弦の分散和音とやわらかいエレピを合わせた、数えるように進む軽い曲にした
 * 主題 A の次の A' は、後半の和音を変えて D7 で終える。B は下属和音（ハ長調）から始めて、少し高く。休憩の C は、主旋律を減らして、パッドで包む
 * 最後の A（弦）は、主題に弦を足して厚くする。ループの最後は D（V）で、頭のト長調に戻る
 */
(function () {
    const A = 'B4:4 D5:2 G5:2 B5:4 A5:2 G5:2 | G5:4 E5:2 G5:2 B5:4 G5:4 | E5:4 G5:2 E5:2 C5:4 E5:4 | D5:4 F#5:2 A5:2 D6:4 A5:4'
        + ' | B4:4 D5:2 G5:2 B5:4 D6:2 B5:2 | G5:4 B5:2 G5:2 E5:4 G5:4 | E5:4 A5:2 C6:2 A5:4 E5:4 | F#5:4 A5:2 F#5:2 D5:8';
    const A2 = 'B4:4 D5:2 G5:2 B5:4 A5:2 G5:2 | G5:4 E5:2 G5:2 B5:4 G5:4 | E5:4 G5:2 E5:2 C5:4 E5:4 | D5:4 F#5:2 A5:2 D6:4 A5:4'
        + ' | B4:4 D5:2 G5:2 B5:4 A5:4 | G5:4 B5:2 G5:2 E5:8 | C6:4 G5:2 E5:2 C5:4 E5:4 | D5:4 F#5:2 A5:2 C6:2 B5:2 A5:2 F#5:2';
    const B = 'E5:4 G5:2 C6:2 A5:4 G5:4 | D5:4 G5:2 B5:2 G5:4 D5:4 | E5:4 A5:2 C6:2 A5:4 E5:4 | F#5:4 A5:2 D6:2 A5:4 F#5:4'
        + ' | G5:4 B5:2 E6:2 B5:4 G5:4 | F#5:4 B5:2 D6:2 B5:4 F#5:4 | E5:4 G5:2 C6:2 G5:4 E5:4 | A5:4 F#5:2 A5:2 D6:8';
    const REST = 'r:8 B5:8 | G5:8 E5:8 | r:8 G5:8 | F#5:8 A5:4 F#5:4 | r:8 D6:8 | B5:8 F#5:8 | E5:12 r:4 | F#5:8 A5:4 D6:4';

    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const CHORDS_A2 = 'G | Em | C | D | G | Em | C | D7';
    const CHORDS_B = 'C | G/B | Am | D | Em | Bm | C | D';
    const CHORDS_C = 'G | Em | C | D | G | Bm | Am | D';

    const ARP = '0:2 1 2 1 3 2 1 2';
    const KEYS = 'x-----x---x-----';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: 'x.......x.......',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const hanoiTower = {
        title: '積み木の塔',
        tags: ['落ち着いた', '軽快'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 96,
        gain: 0.105,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.1 },
            arp: { instrument: 'pluck', brightness: 0.5, mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.6, release: 0.9, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 5000, levels: { kick: 0.35, hat: 0.25 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。D で主題へ
            intro: { label: 'イントロ', chords: 'G | Em | C | D', keys: KEYS, bass: BASS },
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

    Sound.register('tower-of-hanoi', { songs: { hanoiTower } });
})();
