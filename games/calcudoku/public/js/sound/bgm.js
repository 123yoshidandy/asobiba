/**
 * 計算ナンプレの BGM：そろばんの行進（ト長調・4拍子・軽く跳ねる）
 * 選んだわけ：数を足したり掛けたりして組み立てるパズルなので、玉をはじくような軽いビブラフォンとカリンバに、ギターの刻みを合わせた。ほかの数字パズルの落ち着いた短調（キラーナンプレ）や、静かな曲と雰囲気を変えて、明るい長調で小気味よく進める
 * A' は後半の終わり方を変える。B は C（IV）から始めて少し開け、D（V）で盛り上げる。休憩の C は、主旋律を伸ばす音だけにして、ギターを抜く。最後の A は、弦と分散和音を足す
 * ループの最後は D7（V7）で、頭のト長調に戻る
 */
(function () {
    const A = 'B5:4 D6:2 B5:2 G5:4 B5:4 | G5:4 B5:2 G5:2 E5:4 G5:4 | E6:4 C6:2 E6:2 G5:4 E5:4 | D6:4 A5:2 F#5:2 A5:4 D5:4'
        + ' | B5:4 D6:2 G6:2 D6:4 B5:4 | G5:4 B5:2 E6:2 B5:4 G5:4 | A5:4 C6:2 E6:2 C6:4 A5:4 | F#5:4 A5:2 C6:2 A5:4 D6:4';
    const A2 = 'B5:4 D6:2 B5:2 G5:4 B5:4 | G5:4 B5:2 G5:2 E5:4 G5:4 | E6:4 C6:2 E6:2 G5:4 E5:4 | D6:4 A5:2 F#5:2 A5:4 D5:4'
        + ' | B5:4 D6:2 G6:2 D6:4 B5:4 | G5:4 B5:2 E6:2 B5:4 G5:4 | A5:4 C6:2 E6:2 C6:4 A5:4 | D6:4 C6:2 A5:2 F#5:4 A5:4';
    const B = 'G5:4 C6:2 E6:2 G6:4 E6:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | E6:4 C6:2 A5:2 C6:4 E6:4 | B5:4 G5:2 E5:2 G5:4 B5:4'
        + ' | C6:4 E6:2 G6:2 E6:4 C6:4 | A5:4 D6:2 F#6:2 D6:4 A5:4 | B5:4 D6:2 F#6:2 D6:4 B5:4 | A5:4 C6:2 D6:2 F#5:4 A5:4';
    const REST = 'r:8 B5:8 | r:8 G5:8 | r:8 E5:8 | r:8 D5:8 | r:8 B5:8 | r:8 G5:8 | r:8 A5:8 | D6:12 r:4';

    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D7';
    const CHORDS_B = 'C | G | Am | Em | C | D | Bm | D7';

    const COMP = 'x..x..x...x..x..';
    const BASS = 'R:4 r:2 R:2 5:4 R+:4';
    const ARP = '0:2 1 2 1 0 1 2 1';
    const DRUMS = {
        kick: 'x.....x.x.......',
        snare: '....x.......x...',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const abacusParade = {
        title: 'そろばんの行進',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 108,
        gain: 0.1,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.05 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.1 },
            comp: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, volume: 0.56, pan: 0.2, reverb: 0.2 },
            spark: { instrument: 'kalimba', mode: 'arp', from: 'D4', volume: 0.24, pan: -0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'G3', voices: 3, volume: 0.28, pan: -0.2, attack: 0.6, release: 0.9, reverb: 0.45 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.55, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5000, levels: { kick: 0.35, snare: 0.2, hat: 0.22 } }
        },
        sections: {
            // イントロ：ギターとベースだけで4小節。D7 で主題へ
            intro: { label: 'イントロ', chords: 'G | Em | C | D7', comp: COMP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, comp: COMP, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, comp: COMP, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, comp: COMP, bass: BASS, drums: DRUMS, pad: 'hold' },
            // 休憩：ドラムとギターを抜き、パッドと遅い分散和音
            C: { label: 'C', chords: CHORDS_A, lead: REST, spark: '0:4 2:4 1:4 2:4', pad: 'hold', bass: 'R:16' },
            // 最後の A：分散和音と弦を足す
            A3: { label: 'A（きらめき）', chords: CHORDS_A, lead: A2, comp: COMP, spark: ARP, bass: BASS, drums: DRUMS, strings: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('calcudoku', { songs: { abacusParade } });
})();
