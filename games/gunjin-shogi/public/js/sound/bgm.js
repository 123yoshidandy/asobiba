/**
 * 軍人将棋の BGM：見えない前線（行進曲風の、張りつめた速足の曲）
 * 選んだわけ：相手の駒が見えない読み合いに、小太鼓の刻む行進と、ニ短調の少し重い主題
 * 主題（A）はピアノ、A' は金管の和音の合いの手と、笛が答える。B は変ロ長調へ明るく開き、休憩の C は太鼓と低音だけで進む
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）
    const THEME = `D5:3 D5:1 F5:4 A5:4 G5:2 F5:2 | E5:2 F5:2 D5:4 A4:8 |
                   D5:3 D5:1 F5:4 Bb5:4 A5:2 G5:2 | A5:6 G5:2 E5:8 |
                   F5:3 F5:1 A5:4 D6:4 C6:2 A5:2 | Bb5:4 A5:2 G5:2 D5:8 |
                   E5:4 A5:4 G5:2 E5:2 C#5:4 | E5:8 A4:8`;
    const CHORDS_A = 'Dm | Dm | Bb | A | Dm | Gm | A | A';

    // B の主題（変ロ長調へ明るく）
    const THEME_B = `D6:4 D6:2 C6:2 Bb5:8 | A5:4 C6:4 A5:8 |
                     G5:4 Bb5:4 D6:4 G5:4 | E5:2 F5:2 G5:2 A5:2 C#6:8 |
                     D6:4 D6:2 C6:2 Bb5:8 | A5:4 C6:4 F6:8 |
                     E6:4 C#6:2 E6:2 A5:4 E5:4 | A5:16`;
    const CHORDS_B = 'Bb | F | Gm | A | Bb | F | A | A';

    // 笛（A'）：主題が伸ばしている所に答える
    const FLUTE_A = 'r:16 | r:8 A5:4 D6:4 | r:16 | r:8 C#6:4 E6:4 | r:16 | r:8 D6:4 G5:4 | r:16 | r:8 E6:4 A5:4';

    // 金管の和音：拍の頭で短く鳴らす
    const HORN = 'x-..x-..x-..x-..';
    // 低音：行進の「ドン・タッ」
    const BASS = 'R:3 r:1 5:4 R:3 r:1 5:4';
    // 小太鼓と大太鼓
    const MARCH = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('..x...x...x..xx.', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };
    const MARCH_FILL = {
        ...MARCH,
        snare: repeat('..x...x...x..xx.', 7, '|') + '|..x.x.x.xxxxxxxx'
    };

    const march = {
        title: '見えない前線',
        tags: ['緊張感', '軽快'],
        genre: 'マーチ',
        melody: ['lead'],
        bpm: 112,
        gain: 0.109,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.56, pan: -0.08, decay: 0.65, brightness: 0.85, reverb: 0.22, delay: 0.08 },
            flute: { instrument: 'flute', volume: 0.42, pan: 0.28, attack: 0.06, release: 0.2, breath: 0.12, vibrato: 16, reverb: 0.35, delay: 0.1 },
            horn: { instrument: 'brass', mode: 'chords', center: 'D4', voices: 3, volume: 0.6, pan: 0.18, brightness: 2.2, attack: 0.08, release: 0.3, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.993, release: 0.08, volume: 1, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, cutoff: 6000, levels: { kick: 0.7, snare: 0.5, hat: 0.32 } }
        },
        sections: {
            // イントロ：小太鼓だけで始まり、低音と金管が入る
            intro: {
                label: 'イントロ',
                chords: 'Dm | Dm | Gm | A',
                horn: '................|................|x-..x-..x-..x-..|x-..x-..x-..x-..',
                bass: 'r:16 | r:16 | R:3 r:1 5:4 R:3 r:1 5:4 | R:3 r:1 5:4 R:3 r:1 5:4',
                drums: {
                    snare: '..x...x...x..xx.|..x...x...x..xx.|..x...x...x..xx.|..x.x.x.xxxxxxxx',
                    kick: '................|x.......x.......|x.......x.......|x.......x.......'
                }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                bass: BASS,
                drums: MARCH
            },
            // A'：金管の合いの手と、笛が答える
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                flute: FLUTE_A,
                horn: HORN,
                bass: BASS,
                drums: MARCH_FILL
            },
            // B：変ロ長調へ開く
            B: {
                chords: CHORDS_B,
                lead: THEME_B,
                horn: HORN,
                bass: BASS,
                drums: { ...MARCH_FILL, hat: repeat('xoxoxoxoxoxoxoxo', 8, '|') }
            },
            // 休憩：主旋律を抜き、太鼓と低音で進む。笛が長く吹く
            C: {
                chords: 'Dm | Dm | Gm | Gm | Dm | Dm | A | A',
                flute: 'D5:16 | A5:8 G5:8 | Bb5:16 | r:16 | F5:16 | E5:8 D5:8 | C#5:16 | r:16',
                bass: 'R:3 r:1 R:4 R:3 r:1 R:4',
                drums: {
                    kick: repeat('x.......x.......', 8, '|'),
                    snare: repeat('....x.......x...', 7, '|') + '|....x...x.x.xxxx'
                }
            },
            // 最後の A：金管が合わせたまま、頭へ戻る
            A3: {
                label: 'A',
                chords: CHORDS_A,
                lead: THEME,
                flute: FLUTE_A,
                horn: HORN,
                bass: BASS,
                drums: MARCH_FILL
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('gunjin-shogi', { songs: { march } });
})();
