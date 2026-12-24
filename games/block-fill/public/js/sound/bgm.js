/**
 * ブロック詰めの BGM：積み木の午後（ヘ長調・4拍子・のんびり）
 * 選んだわけ：時間の制限がなく、置き場所をゆっくり考える遊びなので、エレピの和音の上に丸いピアノの主題を置いた
 * A（主題）・A'（終わりを変える）・B（長い音で開く）・C（休憩）。ループの最後は C7 で頭に戻る
 */
(function () {
    const HEAD = 'A4:4 C5:2 F5:2 A5:4 F5:4 | F5:4 D5:2 A4:2 D5:8 | D5:4 F5:2 A#5:2 F5:4 D5:4 | E5:4 G5:2 C5:2 E5:8'
        + ' | C6:4 A5:2 F5:2 C5:4 F5:4 | F5:2 A5:2 D6:4 A5:8';
    const A = HEAD + ' | A#5:4 G5:4 D5:4 G5:4 | E5:4 G5:4 C5:8';
    const A2 = HEAD + ' | D5:4 G5:4 A#5:4 G5:4 | C6:4 G5:4 E5:4 r:4';
    const B = 'D5:6 F5:2 A#5:8 | E5:6 G5:2 C6:8 | E5:6 C5:2 A4:8 | F5:6 A5:2 D5:8 | F5:4 D5:4 A#4:8 | G5:4 E5:4 C5:8 | A5:4 F5:4 C6:8 | G5:4 E5:4 C5:4 r:4';
    const REST = 'r:8 C5:8 | A4:16 | r:8 D5:8 | E5:16 | r:8 A5:8 | F5:16 | r:8 A#4:8 | G4:12 r:4';

    const CHORDS_A = 'F | Dm | Bb | C | F | Dm | Gm | C7';
    const CHORDS_B = 'Bb | C | Am | Dm | Bb | C | F | C7';
    const KEYS = 'x-----x-x-------';
    const BASS = 'R:6 R:2 5:6 r:2';
    const DRUMS = { kick: 'x.........x.....', snare: '....o.......o...', hat: 'x...x...x...x...' };

    const buildingDay = {
        title: '積み木の午後',
        tags: ['落ち着いた', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 100,
        gain: 0.11,
        reverb: { seconds: 1.7, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'piano', volume: 0.66, pan: 0.04, reverb: 0.22, delay: 0.08 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.32, pan: -0.22, reverb: 0.3 },
            arp: { instrument: 'marimba', mode: 'arp', from: 'A3', volume: 0.26, pan: 0.25, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.72, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5000, levels: { kick: 0.32, snare: 0.18, hat: 0.22 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'F | Dm | Gm | C7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, keys: KEYS, bass: BASS, drums: DRUMS, arp: '0:2 1 2 1' },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' },
            C: { label: 'C', chords: CHORDS_A, lead: REST, arp: '0:4 2:4 1:4 2:4', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('block-fill', { songs: { buildingDay } });
})();
