/**
 * スライドパズルの BGM：時計じかけ（ト長調・4拍子・軽やか）
 * 選んだわけ：タイルをかちかちとすべらせる遊びなので、マリンバの弾む主題に、オルガンの短い刻み（時計の針の音）とハープ風の分散和音を合わせた、軽やかな曲にした
 * 主題 A の次の A' は、後半の和音を変える。B は下属調（ハ長調）の響きで、明るく高く。休憩の C は、主旋律を減らして、パッドで包む
 * 最後の A（ベル）は、伸ばしている所にベルで答える。ループの最後は D7（V）で、頭のト長調に戻る
 */
(function () {
    const A = 'G5:2 B5:2 D6:4 B5:2 A5:2 G5:4 | E5:4 G5:2 B5:2 A5:4 G5:4 | C6:4 B5:2 A5:2 G5:4 E5:4 | D5:4 F#5:2 A5:2 D6:4 A5:4'
        + ' | G5:2 B5:2 D6:4 E6:2 D6:2 B5:4 | E6:4 D6:2 B5:2 G5:4 B5:4 | C6:4 B5:2 A5:2 E5:4 A5:4 | D6:4 C6:2 A5:2 F#5:4 D5:4';
    const A2 = 'G5:2 B5:2 D6:4 B5:2 A5:2 G5:4 | E5:4 G5:2 B5:2 A5:4 G5:4 | C6:4 B5:2 A5:2 G5:4 E5:4 | D5:4 F#5:2 A5:2 D6:4 A5:4'
        + ' | G5:2 B5:2 D6:4 E6:2 D6:2 B5:4 | E6:4 D6:2 C6:2 G5:4 E5:4 | C6:4 A5:2 C6:2 E6:8 | D6:4 A5:2 F#5:2 A5:6 r:2';
    const B = 'E6:4 C6:2 E6:2 D6:4 C6:4 | D6:4 B5:2 D6:2 G5:4 B5:4 | C6:4 A5:2 C6:2 E6:4 C6:4 | B5:4 G5:2 B5:2 E6:8'
        + ' | C6:4 E6:2 D6:2 C6:4 G5:4 | D6:4 A5:2 F#5:2 A5:8 | G5:4 B5:2 E6:2 D6:4 B5:4 | A5:4 C6:2 A5:2 F#5:4 D5:4';
    const REST = 'r:8 B5:8 | G5:8 E5:8 | r:8 C6:8 | A5:8 F#5:4 A5:4 | r:8 G5:8 | E5:8 G5:4 E5:4 | C6:12 r:4 | A5:8 C6:4 D6:4';
    // 最後の A で、主旋律が伸ばしている所に、ベルで短く答える
    const ECHO = 'r:16 | r:8 B5:4 r:4 | r:16 | r:12 F#5:2 A5:2 | r:16 | r:8 E6:4 r:4 | r:16 | r:12 C6:2 D6:2';

    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D7';
    const CHORDS_A2 = 'G | Em | C | D | G | C | Am | D7';
    const CHORDS_B = 'C | G | Am | Em | C | D | Em | D7';
    const CHORDS_C = 'Em | C | Am | D7 | Em | C | Am | D7';

    const ARP = '0:2 1 2 1 3 2 1 2';
    const KEYS = '--x---x---x---x-';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: 'x.......x.......',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const clockwork = {
        title: '時計じかけ',
        tags: ['軽やか', 'かわいい'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 104,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.35, delay: 0.15 },
            arp: { instrument: 'pluck', brightness: 0.6, mode: 'arp', from: 'C4', volume: 0.7, pan: 0.2, reverb: 0.3 },
            keys: { instrument: 'organ', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: -0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: -0.25, attack: 0.6, release: 0.9, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 1, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 5000, levels: { kick: 0.35, hat: 0.25 } }
        },
        sections: {
            // イントロ：オルガンの刻みとベースだけで4小節。D7 で主題へ
            intro: { label: 'イントロ', chords: 'G | Em | Am | D7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, strings: 'hold' },
            // 休憩：ドラムを抜き、パッドと遅い分散和音
            C: { label: 'C', chords: CHORDS_C, lead: REST, arp: '0:4 2:4 1:4 3:4', pad: 'hold', bass: 'R:16' },
            A3: { label: 'A（ベル）', chords: CHORDS_A2, lead: A2, bell: ECHO, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('sliding-puzzle', { songs: { clockwork } });
})();
