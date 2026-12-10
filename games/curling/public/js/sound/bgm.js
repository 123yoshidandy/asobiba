/**
 * カーリングの BGM：氷の上のストーン（ニ長調・ゲーム音楽・爽やか）
 * 選んだわけ：冷たく澄んだ氷と、狙いを定める集中を、軽い8ビートとマリンバの分散和音、ピアノの明るい主題で出す
 * A は軽やかな主題、B は G・F#m・Bm へ踏み出して盛り上げ、C はベルのしずくだけの静けさ（石が滑る間）、
 * A' はホルンとベルのこだまを足して、頭の D へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（D | A | Bm | G | D | A | Em | A7）
    const THEME_HEAD = `F#5:4 A5:4 D6:8 | C#6:6 B5:2 A5:8 | D6:4 B5:4 F#5:8 | G5:6 B5:2 D6:8 |
                        A5:4 F#5:4 D5:4 F#5:4 | E6:6 D6:2 C#6:8 | B5:4 G5:4 E5:8`;
    const THEME = `${THEME_HEAD} | G5:6 A5:2 C#6:8`;
    // A'：終わりを E6 へ上げて、頭の D へ向かう
    const THEME_END = `${THEME_HEAD} | A5:4 C#6:4 E6:8`;

    // 凪のベル（C：氷の上を滑るしずく）
    const DROPS = `r:8 F#6:4 D6:4 | r:16 | r:8 D6:4 B5:4 | r:16 |
                   r:8 B5:4 G5:4 | r:16 | r:8 E6:4 D6:4 | r:8 C#6:4 E6:4`;

    // A' で、主題の伸ばしている所を埋めるベル
    const ECHO = `r:12 F#6:4 | r:12 E6:4 | r:12 D6:4 | r:12 B5:4 |
                  r:12 F#6:4 | r:12 E6:4 | r:12 G5:4 | r:12 C#6:4`;

    // マリンバの8分の分散和音（上下に揺れる）
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';

    // 軽い8ビート：1拍目と3拍目に太鼓、2・4拍目にリム
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    // 氷の上のストーン：ピアノの主題と、ホルンの呼びかけ
    const ice = {
        title: '氷の上のストーン',
        tags: ['爽やか'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 108,
        gain: 0.064,
        reverb: { seconds: 2.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.28, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.95, pan: -0.08, decay: 1, brightness: 0.7, reverb: 0.25, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.55, pan: 0.35, reverb: 0.45, delay: 0.35 },
            arp: { instrument: 'marimba', mode: 'arp', from: 'A3', volume: 0.5, pan: 0.25, reverb: 0.25, delay: 0.12 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.4, cutoff: 900, attack: 1, reverb: 0.5 },
            // 低い弦：B で和音を伸ばして、厚みを足す
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.3, pan: -0.25, attack: 0.5, release: 0.8, reverb: 0.5 },
            // ホルンの呼びかけ：A' の頭と B の区切りで、和音を伸ばす
            horn: { instrument: 'brass', mode: 'chords', center: 'G3', voices: 3, volume: 0.45, pan: 0.2, brightness: 2.5, attack: 0.12, release: 0.5, reverb: 0.5 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.85, cutoff: 260, decay: 0.8, sustain: 0.5, release: 0.3, gate: 0.95 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 6000, levels: { kick: 0.85, rim: 0.4, shaker: 0.3, tom: 0.5, crash: 0.3 } }
        },
        sections: {
            // イントロ：パッドと低いベースだけで始め、後半でマリンバが入る。A7（V）で D へつなぐ
            intro: {
                label: 'イントロ',
                chords: 'D | Bm | G | A7',
                pad: 'hold',
                arp: { pattern: `r:16 | r:16 | ${ARP} | ${ARP}` },
                bass: 'R:16'
            },
            A: {
                chords: 'D | A | Bm | G | D | A | Em | A7',
                lead: THEME,
                arp: ARP,
                bass: 'R:12 5:4',
                // 終わりにタムを入れて、B へ渡す
                drums: { ...DRUMS, tom: repeat('................', 7, '|') + '|..........x.x.x.' }
            },
            // B：G・F#m・Bm の明るい方へ。パッドと弦を足し、区切りでホルンが伸ばす
            B: {
                chords: 'G | A | F#m | Bm | G | A | D | A7',
                lead: `B5:8 D6:4 B5:4 | C#6:6 E6:2 A5:8 | A5:4 C#6:4 F#5:8 | D6:6 B5:2 F#5:8 |
                       G5:4 B5:4 D6:4 B5:4 | C#6:4 E6:4 C#6:4 A5:4 | D6:6 A5:2 F#5:8 | E5:4 G5:4 C#6:8`,
                arp: ARP,
                pad: 'hold',
                strings: 'hold',
                horn: repeat('................', 3, '|') + '|o-----------....|' + repeat('................', 3, '|') + '|o-----------....',
                bass: 'R:12 5:4',
                drums: {
                    crash: 'x...............|' + repeat('................', 7, '|'),
                    kick: repeat('x.......x.......', 8, '|'),
                    rim: repeat('....x.......x...', 7, '|') + '|....x.......x.x.',
                    shaker: repeat('o.o.o.o.o.o.o.o.', 8, '|')
                }
            },
            // 休憩（凪）：メロディとドラムを抜き、ベルのしずくだけが落ちる。分散和音はゆっくり
            C: {
                chords: 'Bm | Bm | G | G | Em | Em | A7sus4 | A7',
                bell: DROPS,
                arp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:16',
                drums: {
                    kick: repeat('................', 6, '|') + '|x.......x.......|x.......x.......'
                }
            },
            // A に、ホルンの呼びかけとベルのこだまを足す。A7 で終えて、頭の D へ戻る
            A2: {
                label: "A'",
                chords: 'D | A | Bm | G | D | A | Em | A7',
                lead: THEME_END,
                bell: ECHO,
                horn: repeat('o-----------....|', 1) + repeat('................', 7, '|'),
                arp: ARP,
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: {
                    kick: repeat('x.......x.......', 8, '|'),
                    rim: repeat('....x.......x...', 8, '|'),
                    shaker: repeat('o.o.o.o.o.o.o.o.', 8, '|'),
                    tom: repeat('................', 7, '|') + '|..........x...x.'
                }
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('curling', { songs: { ice } });
})();
