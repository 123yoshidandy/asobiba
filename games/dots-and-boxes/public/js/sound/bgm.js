/**
 * ドット&ボックスの BGM：ノートの余白（のんびりした長調。ト長調・テンポ92）
 * 選んだわけ：方眼のノートの上で、鉛筆で点をつないでいくような、考えながら聞ける軽い曲
 * ピアノの主題に、カリンバの分散和音とベルのしずくを重ね、休憩の区間ではメロディを抜いて静かにする
 */
(function () {
    const { repeat } = Sound;

    // A の主題：和音の構成音を拍の頭に置いた、歌えるくらいの動き（Em の 2 小節目は上へ、D の 4 小節目で次へ渡す）
    const THEME = `B5:6 A5:2 G5:4 D5:4 | E5:4 G5:4 B5:6 A5:2 | C6:6 B5:2 G5:4 E5:4 | D5:4 F#5:4 A5:8 |
                   B5:6 A5:2 G5:4 B5:4 | G5:4 B5:4 E5:8 | A5:4 C6:4 E5:4 G5:4 | F#5:4 A5:4 D6:8`;
    // A'：後半の 2 小節を変えて、C から D7 で頭の G へ戻る
    const THEME_END = `B5:6 A5:2 G5:4 D5:4 | E5:4 G5:4 B5:6 A5:2 | C6:6 B5:2 G5:4 E5:4 | D5:4 F#5:4 A5:8 |
                       B5:6 A5:2 G5:4 B5:4 | G5:4 B5:4 E5:8 | E5:4 G5:4 C6:8 | F#5:4 A5:4 D5:8`;

    // ベルのしずく（A' で、主題の伸ばしている所に足す）
    const DROPS = `r:8 D6:4 r:4 | r:8 B5:4 r:4 | r:8 E6:4 r:4 | r:8 A5:4 r:4 |
                   r:8 D6:4 r:4 | r:8 G5:4 r:4 | r:8 C6:4 r:4 | r:8 F#5:4 r:4`;

    // カリンバの8分の分散和音
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';

    // 軽い拍：キックは1・3拍、リムは2・4拍、シェイカーは8分
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('..o...o...o...o.', 8, '|')
    };

    const notebook = {
        title: 'ノートの余白',
        tags: ['のんびり'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 92,
        gain: 0.069,
        reverb: { seconds: 2.4, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.3, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.95, pan: -0.05, decay: 1, brightness: 0.75, reverb: 0.25, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.55, pan: 0.35, reverb: 0.4, delay: 0.3 },
            arp: { instrument: 'kalimba', mode: 'arp', from: 'C4', volume: 0.45, pan: 0.25, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'pad', mode: 'chords', center: 'G3', voices: 3, volume: 0.38, cutoff: 900, attack: 1.0, reverb: 0.5 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.85, cutoff: 260, decay: 0.8, sustain: 0.5, release: 0.3, gate: 0.95 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 6000, levels: { kick: 0.8, rim: 0.4, shaker: 0.3, tom: 0.5, crash: 0.3 } }
        },
        sections: {
            // イントロ：パッドと低いベースだけで始め、後半でカリンバが入る。最後は D（属和音）で A へつなぐ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                pad: 'hold',
                arp: { pattern: `r:16 | r:16 | ${ARP} | ${ARP}` },
                bass: 'R:16'
            },
            A: {
                chords: 'G | Em | C | D | G | Em | Am7 | D7',
                lead: THEME,
                arp: ARP,
                bass: 'R:12 5:4',
                drums: DRUMS
            },
            // B：C から始めて、高めの音で歌う。パッドを足す
            B: {
                chords: 'C | D | Bm | Em | C | D | G | D7',
                lead: `E5:4 G5:4 C6:8 | D6:6 C6:2 A5:4 F#5:4 | B5:4 D6:4 F#5:8 | G5:4 B5:4 E5:4 G5:4 |
                       C6:4 E5:4 G5:4 C6:4 | D6:4 A5:4 F#5:4 A5:4 | B5:6 A5:2 G5:8 | A5:4 F#5:4 D5:8`,
                arp: ARP,
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: {
                    kick: repeat('x.......x.......', 8, '|'),
                    rim: repeat('....x.......x...', 7, '|') + '|....x.......x.x.',
                    shaker: repeat('..o...o...o...o.', 8, '|')
                }
            },
            // 休憩：メロディとドラムを抜き、ベルのしずくだけが落ちる。分散和音はゆっくり
            C: {
                chords: 'G | G | Em | Em | Am7 | Am7 | D7sus4 | D7',
                bell: `r:8 D6:4 B5:4 | r:16 | r:8 E6:4 B5:4 | r:16 |
                       r:8 C6:4 A5:4 | r:16 | r:8 G5:4 A5:4 | r:8 F#5:4 A5:4`,
                arp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:16',
                drums: {
                    kick: repeat('................', 6, '|') + '|x.......x.......|x.......x.......'
                }
            },
            // A に、ベルのしずくを足す。D7 で終えて、頭の G へ戻る
            A2: {
                label: "A'",
                chords: 'G | Em | C | D | G | Em | C | D7',
                lead: THEME_END,
                bell: DROPS,
                arp: ARP,
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: DRUMS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('dots-and-boxes', { songs: { notebook } });
})();
