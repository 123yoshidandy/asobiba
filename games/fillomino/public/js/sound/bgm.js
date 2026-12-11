/**
 * フィルオミノの BGM：すきまを埋める散歩（ヘ長調・4拍子・のんびり弾む）
 * 選んだわけ：空きのマスに数字を1つずつ置いて、盤が埋まっていく、穏やかな積み重ねの遊びなので、カリンバの丸い主題に、ビブラフォンの分散和音と軽いドラムを合わせた。長く遊ぶので、うるさくしない
 * B は和音の流れを変えて少し高く、休憩の C はドラムとベースを抜いて、カリンバをゆっくりに。最後の A' は弦を足す。ループの最後は C7（V7）で、頭のヘ長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const A = 'A4:4 C5:4 F5:4 C5:4 | D5:4 A4:4 F4:4 A4:4 | Bb4:4 D5:4 F5:4 D5:4 | C5:6 E5:2 G5:4 E5:4'
        + ' | A4:4 C5:4 F5:4 A5:4 | G5:4 F5:4 D5:4 F5:4 | Bb4:4 D5:4 G5:4 D5:4 | C5:4 E5:4 G5:4 r:4';
    const A2 = 'A4:4 C5:4 F5:4 C5:4 | D5:4 A4:4 F4:4 A4:4 | Bb4:4 D5:4 F5:4 D5:4 | C5:6 E5:2 G5:4 E5:4'
        + ' | F5:4 A5:4 C6:4 A5:4 | G5:4 F5:4 D5:4 A4:4 | Bb4:4 D5:4 G5:4 Bb5:4 | G5:6 E5:2 C5:8';
    const B = 'D5:4 F5:4 Bb5:4 F5:4 | C5:4 F5:4 A5:4 F5:4 | D5:4 G5:4 Bb5:4 G5:4 | E5:4 G5:4 C6:4 G5:4'
        + ' | D6:4 C6:4 Bb5:4 F5:4 | A5:4 C6:4 F6:4 C6:4 | Bb5:4 G5:4 D5:4 G5:4 | E5:4 G5:4 Bb5:4 r:4';
    const REST = 'C5:16 | A4:16 | D5:8 F5:8 | E5:16 | C5:16 | F5:8 A5:8 | D5:16 | G5:8 Bb4:8';

    const CHORDS_A = 'F | Dm | Bb | C | F | Dm | Gm | C7';
    const CHORDS_B = 'Bb | F | Gm | C | Bb | F | Gm | C7';
    const CHORDS_C = 'F | Dm | Bb | C | F | Dm | Gm | C7';

    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 5:2 R:6 5:2';
    const DRUMS = {
        kick: repeat('x...x...x...x...', 8, '|'),
        hat: repeat('..o...o...o...o.', 8, '|')
    };

    const fillWalk = {
        title: 'すきまを埋める散歩',
        tags: ['穏やか', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 96,
        gain: 0.074,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.9, pan: -0.05, reverb: 0.25, delay: 0.1 },
            arp: { instrument: 'vibes', mode: 'arp', from: 'F3', volume: 0.42, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: -0.2, attack: 0.5, release: 0.8, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 1.1, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1.1, cutoff: 5000, levels: { kick: 0.4, hat: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C7', arp: ARP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, arp: ARP, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, drums: DRUMS },
            // 休憩：ドラムとベースを抜き、ゆっくりした主旋律と弦
            C: { label: 'C', chords: CHORDS_C, lead: REST, arp: '0:4 2:4 1:4 2:4', strings: 'hold' },
            A3: { label: 'A（弦）', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS, drums: DRUMS, strings: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('fillomino', { songs: { fillWalk } });
})();
