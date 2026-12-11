/**
 * タタミバリの BGM：縁側の午後（ホ短調・五音の旋律で、琴のようなはじく音がゆっくり歌う）
 * 選んだわけ：い草の香る畳の部屋で、線を一本ずつ引いていく静かな手仕事なので、ホ短調の五音音階の主題を、琴に近いはじく音で歌わせた
 * 主題に、カリンバの分散和音とパッド、はじくベースを合わせる。B は明るいハ長調へ開けて、フルートが同じ旋律に寄り添い、
 * 休憩の C は琴を抜いて弦とパッドだけにし、最後の A は和太鼓のような低い太鼓を足す。ループの終わりは B7（V7）で頭のホ短調に戻る
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'E5:4 G5:2 A5:2 B5:4 A5:4 | G5:4 E5:4 G5:6 r:2 | A5:4 B5:2 A5:2 G5:4 E5:4 | B5:8 A5:4 F#5:4'
        + ' | E5:4 G5:4 B5:4 D6:4 | D6:4 B5:4 G5:4 A5:4 | A5:6 G5:2 E5:4 D5:4 | B5:4 A5:4 F#5:4 D#5:4';
    const THEME_END = 'E5:4 G5:2 A5:2 B5:4 A5:4 | G5:4 E5:4 G5:6 r:2 | A5:4 B5:2 A5:2 G5:4 E5:4 | B5:8 A5:4 F#5:4'
        + ' | E5:4 G5:4 B5:4 D6:4 | D6:4 B5:4 G5:4 A5:4 | A5:6 G5:2 E5:4 D5:4 | E5:12 r:4';
    const BRIDGE = 'G5:4 E5:2 G5:2 C6:8 | B5:4 D6:4 G5:8 | A5:4 C6:4 E6:4 C6:4 | B5:6 G5:2 E5:8'
        + ' | E5:4 G5:4 C6:4 G5:4 | A5:4 F#5:4 D6:8 | E6:6 D6:2 B5:4 G5:4 | F#5:4 B5:4 A5:4 F#5:4';
    const FLUTE = 'r:16 | r:16 | E5:8 G5:8 | r:16 | r:16 | r:16 | B5:8 G5:8 | r:16';
    const REST = 'r:8 B5:8 | A5:16 | r:8 G5:8 | F#5:16 | r:8 E5:8 | C6:16 | r:8 B5:8 | D#6:8 r:8';

    const CHORDS_A = 'Em7 | C | Am7 | B7 | Em7 | G | Am7 | B7';
    const CHORDS_A2 = 'Em7 | C | Am7 | B7 | Em7 | G | Am7 | Em7';
    const CHORDS_B = 'C | G | Am7 | Em7 | C | D | Em7 | B7';
    const CHORDS_C = 'Em7 | Am7 | Cmaj7 | B7 | Em7 | Am7 | Cmaj7 | B7';

    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 r:2 5:4 R:4';
    const TAIKO = {
        kick: repeat('x.......x.......', 8, '|'),
        tom: repeat('........x.x.....', 8, '|')
    };

    const engawa = {
        title: '縁側の午後',
        tags: ['落ち着いた', '和風'],
        genre: '和風',
        melody: ['lead'],
        bpm: 86,
        gain: 0.125,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.62, sustain: 0.996, volume: 1.4, pan: -0.1, reverb: 0.3, delay: 0.14 },
            flute: { instrument: 'flute', volume: 0.26, pan: 0.2, reverb: 0.4 },
            arp: { instrument: 'kalimba', mode: 'arp', from: 'E4', volume: 0.26, pan: 0.25, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.27, pan: -0.2, attack: 0.6, release: 0.9, reverb: 0.45 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.26, pan: 0.1, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.62, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 3200, levels: { kick: 0.5, tom: 0.4 } }
        },
        sections: {
            // イントロ：分散和音とベースだけで4小節。A で主題へ
            intro: { label: 'イントロ', chords: 'Em7 | C | Am7 | B7', arp: ARP, pad: 'hold', bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, arp: ARP, pad: 'hold', bass: BASS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, flute: FLUTE, arp: ARP, strings: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: THEME_END, arp: ARP, pad: 'hold', bass: BASS },
            // 休憩：琴・分散和音・ベースを抜き、弦とパッドをゆっくり。旋律は琴が1小節おきにそっと
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold' },
            // 最後の A：太鼓を足す。B7 でループの頭へ
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, arp: ARP, pad: 'hold', bass: BASS, drums: TAIKO }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'A3']
    };

    Sound.register('tatamibari', { songs: { engawa } });
})();
