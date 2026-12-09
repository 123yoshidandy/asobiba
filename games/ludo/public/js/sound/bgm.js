/**
 * ルドーの BGM：サイコロ日和（ハ長調・明るく軽快・ゲーム音楽）
 * 選んだわけ：サイコロを振って駒を進める、にぎやかで気楽な双六の空気を、はずむマリンバの分散和音と、ピアノの歌える主題で出す
 * A は主題、B は F・G へ明るく踏み出す、C はベルのしずくだけの休憩、A' は終わりを E6 へ上げて頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（C | Am | F | G | C | Am | Dm | G7）
    const THEME_HEAD = `E5:4 G5:4 C6:6 G5:2 | A5:4 E5:4 C5:4 E5:4 | F5:4 A5:4 C6:6 A5:2 | B5:4 G5:4 D5:8 |
                        E5:4 G5:4 C6:6 E6:2 | C6:4 B5:4 A5:8 | F5:4 A5:4 D6:4 A5:4`;
    const THEME = `${THEME_HEAD} | G5:4 B5:4 D6:4 B5:4`;
    // A'：終わりを E6 へ上げて、頭の C へ向かう
    const THEME_END = `${THEME_HEAD} | G5:4 B5:4 D6:4 G6:4`;

    // 休憩のベル（C：しずくが落ちる）
    const DROPS = `r:8 E6:4 C6:4 | r:16 | r:8 C6:4 A5:4 | r:16 |
                   r:8 A5:4 E6:4 | r:16 | r:8 F6:4 D6:4 | r:8 B5:4 D6:4`;

    // A' で、主題の伸ばしている所を埋めるベル
    const ECHO = `r:12 G6:4 | r:12 E6:4 | r:12 A6:4 | r:12 D6:4 |
                  r:12 G6:4 | r:12 C6:4 | r:12 F6:4 | r:12 B5:4`;

    // マリンバの8分の分散和音（上下に弾む）
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';

    // 軽い行進のリズム：1拍目と3拍目に太鼓、2・4拍目にリム
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    const dicey = {
        title: 'サイコロ日和',
        tags: ['明るい', '軽快'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 116,
        gain: 0.062,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.25, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.95, pan: -0.08, decay: 1, brightness: 0.75, reverb: 0.22, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.55, pan: 0.35, reverb: 0.4, delay: 0.3 },
            arp: { instrument: 'marimba', mode: 'arp', from: 'C4', volume: 0.5, pan: 0.25, reverb: 0.22, delay: 0.1 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.38, cutoff: 1000, attack: 0.8, reverb: 0.45 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.28, pan: -0.25, attack: 0.5, release: 0.8, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.85, cutoff: 600, decay: 0.8, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.65, cutoff: 6000, levels: { kick: 0.85, rim: 0.4, shaker: 0.3, tom: 0.5, crash: 0.3 } }
        },
        sections: {
            // イントロ：パッドと低いベースだけで始め、後半でマリンバが入る。G7（V）で A へつなぐ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G7',
                pad: 'hold',
                arp: { pattern: `r:16 | r:16 | ${ARP} | ${ARP}` },
                bass: 'R:16'
            },
            A: {
                chords: 'C | Am | F | G | C | Am | Dm | G7',
                lead: THEME,
                arp: ARP,
                bass: 'R:12 5:4',
                drums: { ...DRUMS, tom: repeat('................', 7, '|') + '|..........x.x.x.' }
            },
            // B：F・G の明るい方へ。パッドと弦を足す
            B: {
                chords: 'F | G | Em | Am | F | G | C | G7',
                lead: `A5:4 C6:4 F6:8 | D6:4 B5:4 G5:8 | G5:4 B5:4 E6:8 | C6:4 A5:4 E5:8 |
                       A5:4 C6:4 A5:4 F5:4 | G5:4 B5:4 D6:4 G6:4 | E6:6 D6:2 C6:8 | B5:4 D6:4 G5:8`,
                arp: ARP,
                pad: 'hold',
                strings: 'hold',
                bass: 'R:12 5:4',
                drums: {
                    crash: 'x...............|' + repeat('................', 7, '|'),
                    kick: repeat('x.......x.......', 8, '|'),
                    rim: repeat('....x.......x...', 7, '|') + '|....x.......x.x.',
                    shaker: repeat('o.o.o.o.o.o.o.o.', 8, '|')
                }
            },
            // 休憩：メロディとドラムを抜き、ベルのしずくだけが落ちる。分散和音はゆっくり
            C: {
                chords: 'Am | Am | F | F | C | C | Dm | G7',
                bell: DROPS,
                arp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:16',
                drums: {
                    kick: repeat('................', 6, '|') + '|x.......x.......|x.......x.......'
                }
            },
            // A に、ベルのこだまを足す。G で終えて、頭の C へ戻る
            A2: {
                label: "A'",
                chords: 'C | Am | F | G | C | Am | Dm | G7',
                lead: THEME_END,
                bell: ECHO,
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

    Sound.register('ludo', { songs: { dicey } });
})();
