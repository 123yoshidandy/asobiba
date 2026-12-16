/**
 * アクアリウムの BGM：潮だまり（ヘ長調・3拍子・おだやか）
 * 選んだわけ：水槽の水面がゆれるような、ゆったりした3拍子。はじく弦（ハープ風）の主題に、エレピの和音とベルのしずくを重ねる。B は変ロ長調から始めて色を変え、休憩の C は、主題を抜いて、パッドとベルだけにする
 * ループの最後は C7（V）で、頭のヘ長調に戻る
 */
(function () {
    const A = 'C5:4 A4:2 C5:2 F5:4 | D5:4 F5:2 A5:2 F5:4 | D5:4 F5:2 D5:2 Bb4:4 | E5:4 G5:2 E5:2 C5:4'
        + ' | A5:4 F5:2 C5:2 A4:4 | D5:2 F5:2 A5:4 F5:4 | G5:4 Bb5:2 G5:2 D5:4 | E5:4 G5:2 Bb5:2 G5:4';
    const B = 'D6:4 Bb5:2 F5:2 D5:4 | C6:4 A5:2 F5:2 C5:4 | Bb5:4 G5:2 D5:2 G5:4 | G5:4 E5:2 C5:2 E5:4'
        + ' | F5:4 D5:2 F5:2 Bb5:4 | A5:4 E5:2 C5:2 A4:4 | F5:4 A5:2 D6:2 A5:4 | G5:4 E5:4 G5:4';
    const REST = 'r:12 | r:12 | r:12 | r:12 | r:12 | r:12 | r:12 | r:12';

    const CHORDS_A = 'F | Dm | Bb | C | F | Dm | Gm | C7';
    const CHORDS_B = 'Bb | F/A | Gm | C | Bb | Am | Dm | C';
    const CHORDS_C = 'Dm | Bb | F | C | Dm | Bb | F | C';

    const BASS = 'R:4 5:4 5:4';
    const BELL = '0:2 1 2 1 2 1';
    const KEYS = 'x---o---o---';
    const DRUMS = { kick: 'x...........', hat: 'x...x...x...' };

    const tidePool = {
        title: '潮だまり',
        tags: ['落ち着いた', '明るい'],
        genre: 'ワルツ',
        melody: ['lead'],
        stepsPerBar: 12,
        bpm: 92,
        gain: 0.145,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.22, tone: 2000, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.75, volume: 0.62, pan: -0.1, reverb: 0.3, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.5, pan: 0.15, reverb: 0.3 },
            bell: { instrument: 'bell', mode: 'arp', from: 'F5', volume: 0.28, pan: 0.3, reverb: 0.45, delay: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.32, pan: 0, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.75, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', levels: { hat: 0.45 }, volume: 0.5 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Bb | C', keys: KEYS, bass: 'R:12' },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, bass: BASS, bell: BELL, drums: DRUMS, pad: 'hold' },
            // 休憩：主題・ベース・ドラムを抜き、パッドとベルだけ
            C: { label: 'C', chords: CHORDS_C, lead: REST, bell: BELL, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A']
    };

    Sound.register('aquarium', { songs: { tidePool } });
})();
