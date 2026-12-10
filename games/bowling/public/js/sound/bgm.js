/**
 * ボウリングの BGM：ボウリング場の夕べ（ト長調・明るく軽快・ゲーム音楽）
 * 選んだわけ：ピンの音とボールの転がる音に負けない、はずむエレピのコードと、歌えるピアノの主題で、ボウリング場の
 *             にぎやかで気楽な空気を出す。A は主題、A' は終わりを D6 へ上げて頭へ戻る、B は C・D へ明るく踏み出す、C はベルのしずくだけの休憩
 * 流れ：イントロ → A A' B C A A'（ループ）。2周目からは、ベルとストリングスが加わる
 */
(function () {
    const { repeat } = Sound;

    // A の主題（G | Em | C | D | G | Em | Am | D7）
    const THEME_HEAD = `B4:4 D5:4 G5:6 D5:2 | E5:4 G5:4 B5:6 G5:2 | C5:4 E5:4 G5:4 E5:4 | D5:4 F#5:4 A5:8 |
                        B4:4 D5:4 G5:6 B5:2 | A5:2 G5:2 E5:4 G5:8 | C5:4 E5:4 A5:6 E5:2`;
    const THEME = `${THEME_HEAD} | F#5:4 A5:4 C6:4 A5:4`;
    // A'：終わりを D6 へ上げて、頭の G へ向かう
    const THEME_END = `${THEME_HEAD} | F#5:4 A5:4 D6:8`;

    // B の主題（C | D | Bm | Em | C | D | G | D7）
    const THEME_B = `E5:4 G5:4 C6:8 | F#5:4 A5:4 D6:8 | D5:4 F#5:4 B5:8 | G5:4 B5:4 E6:8 |
                     C6:4 B5:4 A5:4 G5:4 | A5:4 F#5:4 D5:8 | B5:6 G5:2 D6:8 | A5:4 C6:4 F#5:4 A5:4`;

    // 休憩のベル（C：しずくが落ちる）。Em | Em | C | C | G | G | D | D7
    const DROPS = `r:8 B5:4 G5:4 | r:16 | r:8 E5:4 G5:4 | r:16 |
                   r:8 D5:4 B4:4 | r:16 | r:8 F#5:4 A5:4 | r:12 C6:4`;

    // A' で、主題の伸ばしている所を埋めるベル
    const ECHO = `r:12 D6:4 | r:12 B5:4 | r:12 G5:4 | r:12 A5:4 |
                  r:12 D6:4 | r:12 E5:4 | r:12 C6:4 | r:12 D6:4`;

    // マリンバの8分の分散和音
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';

    // エレピの刻み：2拍目と4拍目のうらに、軽く
    const KEYS = '.x..x..x.x..x.x.';

    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const alley = {
        title: 'ボウリング場の夕べ',
        tags: ['明るい', '軽快'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 108,
        gain: 0.062,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.95, pan: -0.08, decay: 1, brightness: 0.75, reverb: 0.2, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.5, pan: 0.35, reverb: 0.4, delay: 0.3 },
            arp: { instrument: 'marimba', mode: 'arp', from: 'D4', volume: 0.48, pan: 0.25, reverb: 0.2, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.36, pan: -0.2, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.36, cutoff: 1000, attack: 0.8, reverb: 0.45 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0, pan: 0.2, attack: 0.5, release: 0.8, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.85, cutoff: 600, decay: 0.8, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.62, cutoff: 6000, levels: { kick: 0.85, snare: 0.4, hat: 0.3, tom: 0.5, crash: 0.3 } }
        },
        sections: {
            // イントロ：パッドと低いベースだけで始め、後半でマリンバが入る。D7（V）で A へつなぐ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D7',
                pad: 'hold',
                arp: { pattern: `r:16 | r:16 | ${ARP} | ${ARP}` },
                bass: 'R:16'
            },
            A: {
                chords: 'G | Em | C | D | G | Em | Am | D7',
                lead: THEME,
                arp: ARP,
                keys: KEYS,
                bass: 'R:12 5:4',
                drums: { ...DRUMS, tom: repeat('................', 7, '|') + '|..........x.x.x.' }
            },
            // A'：終わりを D6 へ上げて、頭の G へ戻る。ベルのこだまを足す
            A2: {
                label: "A'",
                chords: 'G | Em | C | D | G | Em | Am | D7',
                lead: THEME_END,
                bell: ECHO,
                arp: ARP,
                keys: KEYS,
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: { ...DRUMS, tom: repeat('................', 7, '|') + '|..........x...x.' }
            },
            // B：C・D の明るい方へ。パッドを足す
            B: {
                chords: 'C | D | Bm | Em | C | D | G | D7',
                lead: THEME_B,
                arp: ARP,
                keys: KEYS,
                pad: 'hold',
                strings: 'hold',
                bass: 'R:12 5:4',
                drums: {
                    crash: 'x...............|' + repeat('................', 7, '|'),
                    kick: repeat('x.......x.......', 8, '|'),
                    snare: repeat('....x.......x...', 7, '|') + '|....x.......x.x.',
                    hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
                }
            },
            // 休憩：メロディとドラムを抜き、ベルのしずくだけが落ちる。分散和音はゆっくり
            C: {
                chords: 'Em | Em | C | C | G | G | D | D7',
                bell: DROPS,
                arp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:16',
                drums: {
                    kick: repeat('................', 6, '|') + '|x.......x.......|x.......x.......'
                }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'A2'],
        // 2周目から、ストリングスが入る
        lapVariations: [{ strings: { volume: 0.26 } }]
    };

    Sound.register('bowling', { songs: { alley } });
})();
