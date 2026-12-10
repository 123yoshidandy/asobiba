/**
 * 倉庫番の BGM：夜の倉庫（イ短調・4拍子・ゆったりと一定の歩み）
 * 選んだわけ：荷物を1つずつ押して運ぶ、地道で静かな作業なので、マリンバの丸い主題を、ゆるい足取りのベースとやわらかいドラムで支えた。考え込むパズルなので、明るすぎず暗すぎない短調にした
 * 主題 A の次の A' は、後半の動きを変える。B は relative major（ハ長調）で少し開ける。休憩の C は、主旋律を減らして、パッドと弦で包む
 * 最後の A（ベル）は、伸ばしている所にベルで答える。ループの最後は E7（V）で、頭のイ短調に戻る
 */
(function () {
    const A = 'A4:4 C5:2 E5:2 A5:4 E5:4 | F5:4 A5:2 F5:2 C5:4 A4:4 | G4:4 C5:2 E5:2 G5:4 E5:4 | D5:4 G5:2 B5:2 D6:4 B5:4'
        + ' | A4:4 C5:2 E5:2 A5:4 C6:4 | A5:4 F5:2 C5:2 A4:4 F5:4 | G5:4 D5:2 B4:2 G5:4 D5:4 | E5:4 G#5:2 B5:2 E5:8';
    const A2 = 'A4:4 C5:2 E5:2 A5:4 E5:4 | F5:4 A5:2 F5:2 C5:4 A4:4 | G4:4 C5:2 E5:2 G5:4 E5:4 | D5:4 G5:2 B5:2 D6:4 B5:4'
        + ' | A4:4 C5:2 E5:2 A5:4 C6:4 | C6:4 A5:2 F5:2 A5:8 | B5:4 G5:2 D5:2 G5:4 B4:4 | E5:4 B4:2 G#4:2 E5:4 r:4';
    const B = 'E5:4 G5:2 E5:2 C6:4 G5:4 | D5:4 G5:2 B5:2 G5:4 D5:4 | C5:4 E5:2 A5:2 E5:4 C5:4 | B4:4 E5:2 G5:2 B5:4 G5:4'
        + ' | A5:4 C6:2 A5:2 F5:4 C5:4 | E5:4 G5:2 C6:2 G5:8 | D5:4 B4:2 G5:2 B5:4 D6:4 | E5:4 G#5:2 B5:2 E6:4 B5:4';
    const REST = 'r:8 E5:8 | A4:8 C5:8 | r:8 C5:8 | D5:8 G5:8 | r:8 E5:8 | A5:8 C5:8 | D5:8 B4:8 | E5:12 r:4';
    // 最後の A で、主旋律が伸ばしている所に、ベルで短く答える
    const ECHO = 'r:16 | r:8 C6:4 r:4 | r:16 | r:12 B5:2 G5:2 | r:16 | r:8 F5:4 r:4 | r:16 | r:12 B5:2 G#5:2';

    const CHORDS_A = 'Am | F | C | G | Am | F | G | E7';
    const CHORDS_A2 = 'Am | F | C | G | Am | F | G | E7';
    const CHORDS_B = 'C | G | Am | Em | F | C | G | E7';
    const CHORDS_C = 'Am | F | C | G | Am | F | G | E7';

    const ARP = '0:2 1 2 1 0 1 2 1';
    const KEYS = 'x-----x---x-----';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const DRUMS = {
        kick: 'x.....x...x.....',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const nightWarehouse = {
        title: '夜の倉庫',
        tags: ['落ち着いた', '緊張感'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 92,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.62, pan: -0.05, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.35, delay: 0.15 },
            arp: { instrument: 'pluck', brightness: 0.45, mode: 'arp', from: 'A3', volume: 0.4, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.32, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.6, release: 0.9, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 5000, levels: { kick: 0.35, hat: 0.25 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。E7 で主題へ
            intro: { label: 'イントロ', chords: 'Am | F | G | E7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, strings: 'hold' },
            // 休憩：ドラムを抜き、パッドと遅い分散和音
            C: { label: 'C', chords: CHORDS_C, lead: REST, arp: '0:4 2:4 1:4 2:4', pad: 'hold', bass: 'R:16' },
            A3: { label: 'A（ベル）', chords: CHORDS_A2, lead: A2, bell: ECHO, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('sokoban', { songs: { nightWarehouse } });
})();
