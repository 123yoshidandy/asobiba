/**
 * スタチューパークの BGM：石像の庭の午後（ヘ長調・4拍子・ゆったりしたテンポ）
 * 選んだわけ：陽だまりの公園に、石像が静かに並んでいるようなパズルなので、ビブラフォンの澄んだ音の主題に、エレピのやわらかい刻みと、カリンバの小さな分散和音を合わせた。形をじっくり置いていくじゃまをしないよう、音は少なめで、ドラムは軽く
 * A' は終わりの小節を変え、B は ト短調から始めて下属和音へ流す。休憩の C はドラムとエレピの刻みを抜き、カリンバとパッドだけにする。ループの最後は C7（V7）で、頭のヘ長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const A = 'C5:4 F5:4 A5:4 G5:2 F5:2 | D5:4 F5:4 A5:4 F5:2 D5:2 | D5:4 F5:4 Bb5:4 A5:2 F5:2 | E5:4 G5:4 C6:4 G5:2 E5:2'
        + ' | C5:4 F5:4 A5:4 C6:4 | E5:4 A5:4 C6:4 A5:2 E5:2 | D5:4 F5:4 D6:4 Bb5:4 | G5:4 Bb5:4 G5:4 E5:4';
    const A2 = 'C5:4 F5:4 A5:4 G5:2 F5:2 | D5:4 F5:4 A5:4 F5:2 D5:2 | D5:4 F5:4 Bb5:4 A5:2 F5:2 | E5:4 G5:4 C6:4 G5:2 E5:2'
        + ' | C5:4 F5:4 A5:4 C6:4 | E5:4 A5:4 C6:4 A5:2 E5:2 | D5:4 F5:4 D6:4 Bb5:4 | G5:2 Bb5:2 C6:4 Bb5:4 G5:4';
    const B = 'D5:4 G5:4 Bb5:4 D6:4 | E5:4 G5:4 C6:4 G5:4 | A5:4 C6:4 A5:4 F5:4 | F5:4 A5:4 D6:4 A5:4'
        + ' | Bb5:4 D6:4 Bb5:4 F5:4 | A5:4 C6:4 F5:4 A5:4 | G5:4 Bb5:4 D6:4 Bb5:4 | C6:4 Bb5:4 G5:4 E5:4';
    const REST = 'A5:8 C6:8 | F5:16 | D6:8 Bb5:8 | C6:16 | C6:8 A5:8 | E5:16 | D5:8 G5:8 | Bb5:8 G5:8';

    const CHORDS_A = 'F | Dm | Bb | C | F | Am | Bb | C7';
    const CHORDS_B = 'Gm | C | F | Dm | Bb | F/A | Gm | C7';
    const CHORDS_C = 'Fmaj7 | Dm7 | Bbmaj7 | C | Fmaj7 | Am7 | Gm7 | C7';

    const KEYS = 'x-----x---x-----';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BELL = '0:2 1 2 1 0 1 2 1';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };

    const statueWalk = {
        title: '石像の庭の午後',
        tags: ['落ち着いた', '明るい'],
        genre: 'やすらぎのポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 88,
        gain: 0.095,
        swing: 0,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.08 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.75, pan: -0.1, reverb: 0.3, delay: 0.12 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.35, pan: 0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.7, release: 1, reverb: 0.45 },
            bell: { instrument: 'kalimba', mode: 'arp', from: 'C4', volume: 0.3, pan: 0.3, reverb: 0.4, delay: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.85, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 5000, levels: { kick: 0.35, snare: 0.2, hat: 0.18 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。C7 でなく C で主題へ
            intro: { label: 'イントロ', chords: 'F | Dm7 | Bb | C', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, keys: KEYS, pad: 'hold', bass: BASS, bell: BELL, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：ドラムとエレピの刻みを抜き、カリンバとパッドだけにする
            C: { label: 'C', chords: CHORDS_C, lead: REST, pad: 'hold', bell: BELL, bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('statue-park', { songs: { statueWalk } });
})();
