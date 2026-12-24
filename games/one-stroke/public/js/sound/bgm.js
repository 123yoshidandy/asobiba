/**
 * 一筆書きの BGM：インクの道（ニ長調・4拍子・すべるように）
 * 選んだわけ：線を切らずに引き続ける遊びなので、ビブラフォンの長く残る主題を、途切れない分散和音で支えた
 * 主題 A の次の A' は終わりを変え、B で少し開き、休憩の C はパッドに任せる。ループの最後は A7 で頭に戻る
 */
(function () {
    const HEAD = 'F#5:4 A5:2 F#5:2 D5:4 A4:4 | B4:4 D5:2 F#5:2 B5:4 F#5:4 | G5:4 B5:2 G5:2 D5:8 | E5:4 C#5:2 E5:2 A5:4 E5:4'
        + ' | F#5:4 A5:2 F#5:2 D6:4 A5:4 | B5:4 F#5:2 D5:2 B4:8';
    const A = HEAD + ' | E5:4 G5:2 B5:2 G5:4 E5:4 | C#5:4 E5:2 G5:2 A5:8';
    const A2 = HEAD + ' | G5:4 E5:2 B4:2 E5:4 G5:4 | E5:4 C#5:4 A4:4 r:4';
    const B = 'B4:4 D5:4 G5:8 | C#5:4 E5:4 A5:8 | A5:4 F#5:4 C#5:8 | D5:4 F#5:4 B5:8 | D6:4 B5:2 G5:2 D5:8 | C#6:4 A5:2 E5:2 C#5:8 | D5:4 F#5:4 A5:8 | E5:4 G5:4 C#5:8';
    const REST = 'r:8 F#5:8 | D5:8 B4:8 | r:8 D5:8 | C#5:16 | r:8 A5:8 | F#5:8 D5:8 | r:8 G5:8 | E5:12 r:4';

    const CHORDS_A = 'D | Bm | G | A | D | Bm | Em | A7';
    const CHORDS_B = 'G | A | F#m | Bm | G | A | D | A7';
    const ARP = '0:2 1 2 3 2 1 2 1';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: 'x.......x.......', hat: '..x...x...x...x.' };

    const inkTrail = {
        title: 'インクの道',
        tags: ['落ち着いた'],
        genre: 'アンビエント',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 96,
        gain: 0.11,
        reverb: { seconds: 2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.62, pan: 0.05, reverb: 0.25, delay: 0.1 },
            arp: { instrument: 'pluck', mode: 'arp', from: 'A3', brightness: 0.45, volume: 0.42, pan: -0.22, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, pan: 0.15, attack: 0.6, release: 0.9, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.7, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 5000, levels: { kick: 0.32, hat: 0.24 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | Bm | G | A7', arp: ARP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' },
            C: { label: 'C', chords: CHORDS_A, lead: REST, arp: '0:4 2:4 1:4 2:4', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('one-stroke', { songs: { inkTrail } });
})();
