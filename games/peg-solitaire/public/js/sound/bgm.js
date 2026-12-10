/**
 * ペグソリティアの BGM：木の盤（ニ短調・4拍子・ゆったり）
 * 選んだわけ：駒を1つずつ飛ばして、盤を見つめて考える遊びなので、カリンバのまろやかな主題に、ハープ風の分散和音とやわらかいベースを合わせた、静かな曲にした
 * 主題 A の次の A' は、後半の和音を変える。B は relative major（ヘ長調）で明るく高く。休憩の C は、主旋律を減らして、パッドで包む
 * 最後の A（ベル）は、伸ばしている所にオルゴールで答える。ループの最後は A7（V）で、頭のニ短調に戻る
 */
(function () {
    const A = 'D5:4 F5:2 A5:2 D6:4 C6:2 A5:2 | Bb5:4 A5:2 F5:2 D5:4 F5:4 | A5:4 C6:2 A5:2 F5:4 A5:4 | G5:4 E5:2 G5:2 C6:4 G5:4'
        + ' | D5:4 F5:2 A5:2 D6:4 E6:2 D6:2 | Bb5:4 D6:2 Bb5:2 G5:4 D5:4 | E5:4 G5:2 A5:2 C#6:4 A5:4 | D5:8 A4:4 r:4';
    const A2 = 'D5:4 F5:2 A5:2 D6:4 C6:2 A5:2 | Bb5:4 A5:2 F5:2 D5:4 F5:4 | A5:4 C6:2 A5:2 F5:4 A5:4 | G5:4 E5:2 G5:2 C6:4 G5:4'
        + ' | D5:4 F5:2 A5:2 D6:4 C6:4 | Bb5:4 G5:2 Bb5:2 D6:8 | D6:4 Bb5:2 F5:2 Bb5:4 D5:4 | E5:4 G5:2 A5:2 C#6:6 r:2';
    const B = 'C6:4 A5:2 C6:2 A5:4 F5:2 A5:2 | G5:4 C6:2 G5:2 E5:4 G5:4 | A5:4 F5:2 A5:2 D6:4 A5:4 | Bb5:4 D6:2 Bb5:2 F5:4 D5:4'
        + ' | C6:4 A5:2 F5:2 A5:4 C6:4 | G5:4 E5:2 G5:2 C6:8 | Bb5:4 G5:2 D5:2 G5:4 Bb5:4 | C#6:4 A5:2 G5:2 E5:4 A5:4';
    const REST = 'r:8 A5:8 | F5:8 D5:8 | r:8 Bb5:8 | E5:8 C#5:4 E5:4 | r:8 F5:8 | D5:8 F5:4 D5:4 | G5:12 r:4 | E5:8 G5:4 A5:4';
    // 最後の A で、主旋律が伸ばしている所に、オルゴールで短く答える
    const ECHO = 'r:16 | r:8 F5:4 r:4 | r:16 | r:12 E5:2 G5:2 | r:16 | r:8 D6:4 r:4 | r:16 | r:12 A5:2 C#6:2';

    const CHORDS_A = 'Dm | Bb | F | C | Dm | Gm | A7 | Dm';
    const CHORDS_A2 = 'Dm | Bb | F | C | Dm | Gm | Bb | A7';
    const CHORDS_B = 'F | C | Dm | Bb | F | C | Gm | A7';
    const CHORDS_C = 'Dm | Bb | Gm | A7 | Dm | Bb | Gm | A7';

    const ARP = '0:2 1 2 1 3 2 1 2';
    const KEYS = 'x-----x---x-----';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: 'x.......x.......',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const woodenBoard = {
        title: '木の盤',
        tags: ['落ち着いた', '神秘的'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 84,
        gain: 0.1,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.6, pan: -0.05, reverb: 0.3, delay: 0.12 },
            bell: { instrument: 'musicBox', volume: 0.3, pan: 0.3, reverb: 0.35, delay: 0.15 },
            arp: { instrument: 'pluck', brightness: 0.55, mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.6, release: 0.9, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 1, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 5000, levels: { kick: 0.35, hat: 0.25 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。A7 で主題へ
            intro: { label: 'イントロ', chords: 'Dm | Bb | Gm | A7', keys: KEYS, bass: BASS },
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

    Sound.register('peg-solitaire', { songs: { woodenBoard } });
})();
