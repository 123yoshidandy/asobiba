/**
 * キラーナンプレの BGM：ケージの時計（イ短調・4拍子・歯車のように刻む）
 * 選んだわけ：ケージの合計を組み立てていく、からくりを解くようなパズルなので、短調の落ち着いた雰囲気に、歯車のように規則正しく刻むエレピとマリンバを合わせた。ほかの数字パズルの明るい長調と、雰囲気を変えた
 * A' は後半の終わり方を変える。B は D 短調から始めて少し開け、E（V）で盛り上げる。休憩の C は、主旋律を伸ばす音だけにして、エレピを抜く。最後の A は、弦と分散和音を足す
 * ループの最後は E7（V7）で、頭のイ短調に戻る
 */
(function () {
    const A = 'E5:2 A5:2 C6:4 B5:2 A5:2 E5:4 | F5:2 A5:2 C6:4 A5:4 F5:4 | E5:2 G5:2 C6:4 B5:2 G5:2 E5:4 | D5:2 G5:2 B5:4 A5:2 G5:2 D5:4'
        + ' | E5:2 A5:2 C6:4 E6:4 C6:4 | C6:4 A5:2 F5:2 A5:4 C6:4 | B5:4 G5:2 B5:2 D6:4 B5:4 | E5:2 G#5:2 B5:4 D6:4 B5:2 G#5:2';
    const A2 = 'E5:2 A5:2 C6:4 B5:2 A5:2 E5:4 | F5:2 A5:2 C6:4 A5:4 F5:4 | E5:2 G5:2 C6:4 B5:2 G5:2 E5:4 | D5:2 G5:2 B5:4 A5:2 G5:2 D5:4'
        + ' | E5:2 A5:2 C6:4 E6:4 C6:4 | C6:4 A5:2 F5:2 A5:4 D6:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | E6:4 D6:2 B5:2 G#5:4 B5:4';
    const B = 'F5:2 A5:2 D6:4 A5:4 F5:4 | E5:2 A5:2 C6:4 A5:4 E5:4 | F5:2 A5:2 C6:4 A5:4 F5:4 | G5:2 C6:2 E6:4 C6:4 G5:4'
        + ' | A5:2 D6:2 F6:4 D6:4 A5:4 | G5:2 B5:2 D6:4 B5:4 G5:4 | G#5:2 B5:2 E6:4 B5:4 G#5:4 | B5:4 G#5:4 D6:4 B5:2 G#5:2';
    const REST = 'r:8 E5:8 | r:8 F5:8 | r:8 E5:8 | r:8 D5:8 | r:8 E5:8 | r:8 F5:8 | r:8 D5:8 | E5:12 r:4';

    const CHORDS_A = 'Am | F | C | G | Am | F | G | E7';
    const CHORDS_B = 'Dm | Am | F | C | Dm | G | E | E7';

    const COMP = 'x.x.x.x.x.x.x.x.';
    const BASS = 'R:6 r:2 R:4 5:4';
    const ARP = '0:2 1 2 1 0 1 2 1';
    const DRUMS = {
        kick: 'x.......x.x.....',
        snare: '....x.......x...',
        hat: 'x.x.x.x.x.x.x.xx'
    };

    const cageClockwork = {
        title: 'ケージの時計',
        tags: ['落ち着き', '思案'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 96,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.05 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.1 },
            comp: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.42, pan: 0.2, reverb: 0.2 },
            spark: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.4, pan: -0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: -0.2, attack: 0.6, release: 0.9, reverb: 0.45 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5000, levels: { kick: 0.35, snare: 0.2, hat: 0.22 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。E7 で主題へ
            intro: { label: 'イントロ', chords: 'Am | F | G | E7', comp: COMP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, comp: COMP, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, comp: COMP, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, comp: COMP, bass: BASS, drums: DRUMS, pad: 'hold' },
            // 休憩：ドラムとエレピを抜き、パッドと遅い分散和音
            C: { label: 'C', chords: CHORDS_A, lead: REST, spark: '0:4 2:4 1:4 2:4', pad: 'hold', bass: 'R:16' },
            // 最後の A：分散和音と弦を足す
            A3: { label: 'A（きらめき）', chords: CHORDS_A, lead: A2, comp: COMP, spark: ARP, bass: BASS, drums: DRUMS, strings: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('killer-sudoku', { songs: { cageClockwork } });
})();
