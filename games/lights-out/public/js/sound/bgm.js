/**
 * ライツアウトの BGM：配電盤（ト長調・4拍子・軽快に）
 * 選んだわけ：ライトを1つずつ消していく、手を動かして考える遊びなので、ヴィブラフォンの明るい主題に、エレピと軽いドラムを合わせた小粋なテクノポップ風にした
 * 主題 A の次の A' は、後半の和音を変える。B は高く、休憩の C は、ドラムを抜いてメロディを減らす。2回目の A はパッドを足し、最後の A' はベルで答える
 */
(function () {
    const A = 'B4:4 D5:2 G5:2 B5:4 A5:2 G5:2 | E5:4 G5:2 B5:2 G5:4 E5:4 | E5:4 G5:2 E5:2 G5:4 D5:2 E5:2 | F#5:6 A5:2 F#5:4 D5:4'
        + ' | B4:4 D5:2 G5:2 B5:4 D6:4 | B5:4 G5:2 E5:2 G5:4 B4:4 | A4:4 C5:2 E5:2 A5:4 G5:2 E5:2 | F#5:4 A5:2 C6:2 A5:4 F#5:2 D5:2';
    const A2 = 'B4:4 D5:2 G5:2 B5:4 A5:2 G5:2 | E5:4 G5:2 B5:2 G5:4 E5:4 | E5:4 G5:2 E5:2 G5:4 D5:2 E5:2 | F#5:6 A5:2 F#5:4 D5:4'
        + ' | D5:4 F#5:2 A5:2 F#5:4 D5:4 | B5:4 G5:2 E5:2 G5:4 B4:4 | A4:4 C5:2 E5:2 A5:4 G5:2 E5:2 | F#5:4 A5:2 C6:2 A5:4 F#5:4';
    const B = 'G5:4 E5:4 G5:4 C6:4 | A5:4 F#5:4 A5:4 D6:4 | D6:4 B5:4 F#5:4 A5:4 | G5:6 B5:2 G5:4 E5:4'
        + ' | E5:2 G5:2 C6:4 B5:4 G5:4 | F#5:4 A5:4 D6:4 A5:4 | C6:4 A5:4 E5:4 A4:4 | F#5:2 A5:2 C6:4 A5:4 F#5:4';
    const REST = 'r:8 B5:8 | G5:8 E5:8 | r:8 D5:4 B4:4 | A5:12 r:4 | r:8 G5:8 | E5:8 G5:4 E5:4 | A5:8 E5:8 | F#5:8 r:4 D5:4';
    // 最後の A' で、主旋律の伸ばしている所にベルで短く答える
    const ECHO = 'r:16 | r:8 B5:4 r:4 | r:16 | r:12 A5:2 F#5:2 | r:16 | r:8 D6:4 r:4 | r:16 | r:12 D6:2 B5:2';

    const CHORDS_A = 'G | Em7 | Cmaj7 | D | G | Em7 | Am7 | D7';
    const CHORDS_A2 = 'G | Em7 | Cmaj7 | D | Bm7 | Em7 | Am7 | D7';
    const CHORDS_B = 'Cmaj7 | D | Bm7 | Em7 | Cmaj7 | D | Am7 | D7';
    const CHORDS_C = 'Em7 | Cmaj7 | G | D | Em7 | Cmaj7 | Am7 | D7';

    const ARP = '0:2 1 2 3 2 1 2 3';
    const KEYS = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = {
        kick: 'x.....x.x.......',
        snare: '....x.......x...',
        hat: 'x.x.x.x.x.x.x.x.'
    };

    const switchboard = {
        title: '配電盤',
        tags: ['軽快', 'おしゃれ'],
        genre: 'テクノポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 112,
        gain: 0.1,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.06 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.55, pan: -0.05, reverb: 0.25, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.28, pan: 0.3, reverb: 0.35, delay: 0.15 },
            arp: { instrument: 'pluck', brightness: 0.7, mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.25 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.35, pan: -0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.3, pan: 0.1, attack: 0.5, release: 0.8, reverb: 0.4 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.9, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 5000, levels: { kick: 0.4, snare: 0.35, hat: 0.3 } }
        },
        sections: {
            // イントロ：エレピとベースだけで4小節。D7 で主題へ
            intro: { label: 'イントロ', chords: 'G | Em7 | Am7 | D7', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' },
            // 休憩：ドラムを抜き、パッドと遅い分散和音
            C: { label: 'C', chords: CHORDS_C, lead: REST, arp: '0:4 2:4 1:4 3:4', pad: 'hold', bass: 'R:16' },
            A3: { label: 'A（パッド）', chords: CHORDS_A, lead: A, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' },
            A4: { label: "A'（ベル）", chords: CHORDS_A2, lead: A2, bell: ECHO, arp: ARP, keys: KEYS, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A4']
    };

    Sound.register('lights-out', { songs: { switchboard } });
})();
