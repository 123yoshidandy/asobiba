/**
 * スラントの BGM：斜めの小道（ト長調・4拍子・軽やかに）
 * 選んだわけ：斜線を一本ずつ引いていく、軽く弾む遊びなので、マリンバの明るい主題に、ハープの分散和音と軽いドラムを合わせた。盤を見つめて長く遊ぶので、うるさくしない
 * B は和音の流れを変えて少し高く、休憩の C はドラムとハープを抜いて、マリンバをゆっくりに。最後の A' は弦を足す。ループの最後は D7（V7）で、頭のト長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const A = 'B4:4 D5:4 G5:4 D5:4 | E5:4 D5:2 B4:2 G4:4 B4:4 | C5:4 E5:4 G5:4 E5:4 | D5:6 C5:2 B4:4 A4:4'
        + ' | B4:4 D5:4 G5:4 B5:4 | A5:4 F#5:4 D5:4 F#5:4 | E5:4 G5:4 C6:4 G5:4 | F#5:4 A5:4 D6:4 r:4';
    const A2 = 'B4:4 D5:4 G5:4 D5:4 | E5:4 D5:2 B4:2 G4:4 B4:4 | C5:4 E5:4 G5:4 E5:4 | D5:6 C5:2 B4:4 A4:4'
        + ' | D6:4 B5:4 G5:4 B5:4 | A5:4 F#5:4 D5:4 B4:4 | C6:4 G5:4 E5:4 G5:4 | A5:6 F#5:2 D5:8';
    const B = 'G5:4 E5:4 C5:4 E5:4 | A4:4 C5:4 E5:4 A5:4 | F#5:6 A5:2 D6:8 | B5:4 G5:4 D5:4 G5:4'
        + ' | G5:4 C6:4 E6:4 C6:4 | E5:4 A5:4 C6:4 A5:4 | D6:4 C6:4 A5:4 F#5:4 | A5:4 F#5:4 D5:4 r:4';
    const REST = 'D5:16 | B4:16 | C5:8 E5:8 | A4:16 | D5:16 | G4:8 B4:8 | E5:16 | F#5:8 A5:8';

    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D7';
    const CHORDS_B = 'C | Am | D | G | C | Am | D | D7';
    const CHORDS_C = 'G | Em | C | D | G | Em | C | D7';

    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 5:2 R:6 5:2';
    const DRUMS = {
        kick: repeat('x...x...x...x...', 8, '|'),
        hat: repeat('..o...o...o...o.', 8, '|')
    };

    const slantPath = {
        title: '斜めの小道',
        tags: ['明るい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 104,
        gain: 0.1,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.9, pan: -0.05, reverb: 0.25, delay: 0.1 },
            arp: { instrument: 'pluck', brightness: 0.7, mode: 'arp', from: 'G3', volume: 0.55, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: -0.2, attack: 0.5, release: 0.8, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.9, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.4, hat: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D7', arp: ARP, bass: BASS },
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

    Sound.register('slant', { songs: { slantPath } });
})();
