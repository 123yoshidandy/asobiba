/**
 * 海戦ゲームの BGM：霧の港の艦隊（イ短調の行進曲調・ゲーム音楽・緊張感）
 * 選んだわけ：見えない敵を探る静かな緊張と、命中の高まりを、ゆっくりした行進のリズムと、ホルンの呼びかけで出す
 * A は探る主題、B は明るい方へ踏み出す（F・G・C）、C はベルのしずくだけの凪、A' はホルンを足して頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（Am | F | C | G | Am | F | Dm | E7）
    const THEME_HEAD = `A4:4 C5:4 E5:8 | F5:6 E5:2 C5:8 | E5:4 G5:4 C6:8 | B5:6 A5:2 G5:8 |
                        A5:4 E5:4 C5:4 E5:4 | A5:6 G5:2 F5:8 | D5:4 F5:4 A5:8`;
    const THEME = `${THEME_HEAD} | G#5:6 E5:2 B4:8`;
    // A'：終わりを E6 へ上げて、頭の Am へ向かう
    const THEME_END = `${THEME_HEAD} | G#5:4 B5:4 E6:8`;

    // 凪のベル（C：しずくが落ちる）
    const DROPS = `r:8 E6:4 C6:4 | r:16 | r:8 C6:4 A5:4 | r:16 |
                   r:8 A5:4 F5:4 | r:16 | r:8 B5:4 A5:4 | r:8 G#5:4 B5:4`;

    // A' で、主題の伸ばしている所を埋めるベル
    const ECHO = `r:12 E6:4 | r:12 C6:4 | r:12 G5:4 | r:12 D6:4 |
                  r:12 E6:4 | r:12 C6:4 | r:12 F5:4 | r:12 B5:4`;

    // マリンバの8分の分散和音（上下に揺れる）
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';

    // 行進のリズム：1拍目と3拍目に太鼓、2・4拍目にリム
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    // 霧の港：ピアノの主題と、ホルンの呼びかけ
    const harbor = {
        title: '霧の港の艦隊',
        tags: ['緊張感'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 96,
        gain: 0.064,
        reverb: { seconds: 2.8, tone: 0.4 },
        delay: { time: 0.75, feedback: 0.3, tone: 1900, reverb: 0.3 },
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
            // イントロ：パッドと低いベースだけで始め、後半でマリンバが入る。E7（V）で A へつなぐ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | Dm | E7',
                pad: 'hold',
                arp: { pattern: `r:16 | r:16 | ${ARP} | ${ARP}` },
                bass: 'R:16'
            },
            A: {
                chords: 'Am | F | C | G | Am | F | Dm | E7',
                lead: THEME,
                arp: ARP,
                bass: 'R:12 5:4',
                // 終わりにタムを入れて、B へ渡す
                drums: { ...DRUMS, tom: repeat('................', 7, '|') + '|..........x.x.x.' }
            },
            // B：F・G の明るい方へ。パッドと弦を足し、区切りでホルンが伸ばす
            B: {
                chords: 'F | G | Em | Am | F | G | C | E7',
                lead: `C6:8 A5:4 F5:4 | B5:6 D6:2 G5:8 | E5:4 G5:4 B5:8 | C6:6 B5:2 A5:8 |
                       A5:4 C6:4 A5:8 | B5:4 D6:4 B5:4 G5:4 | E6:6 D6:2 C6:8 | B5:4 G#5:4 E5:8`,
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
                chords: 'Am | Am | F | F | Dm | Dm | E7sus4 | E7',
                bell: DROPS,
                arp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:16',
                drums: {
                    kick: repeat('................', 6, '|') + '|x.......x.......|x.......x.......'
                }
            },
            // A に、ホルンの呼びかけとベルのこだまを足す。E7 で終えて、頭の Am へ戻る
            A2: {
                label: "A'",
                chords: 'Am | F | C | G | Am | F | Dm | E7',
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

    Sound.register('battleship', { songs: { harbor } });
})();
