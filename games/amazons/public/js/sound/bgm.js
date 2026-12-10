/**
 * アマゾンの BGM：月夜の狩人（ニ短調・ゆっくり歩く4拍子で、フルートが歌う）
 * 選んだわけ：女王が矢を構えて、盤の上で間合いをはかる対局。月明かりの森を歩くような、静かな緊張感のある曲にした
 * フルートが主題を息長く歌い、マリンバの分散和音が足もとを刻む。低いタムが遠くの足音のように拍を打つ
 * A' では、カリンバが合いの手を入れる。B は、ヘ長調の側へ明るく開く。休憩の C は、フルートがひとりで歌い、A7 でニ短調の頭へ戻る
 * 矢を放つ音（shoot）と、矢が刺さる音（stick）は、この曲の効果音として足した
 */
(function () {
    const { repeat } = Sound;
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };

    // A の主題（8小節）。拍の頭には和音の音を置く
    const THEME_HEAD = `A5:4 D6:4 C6:2 A5:2 F5:4 | D6:6 C6:2 Bb5:4 F5:4 | A5:4 C6:4 F6:4 E6:2 C6:2 | E6:6 D6:2 C6:4 G5:4 |
                        D6:4 F6:4 E6:2 D6:2 A5:4 | D6:4 Bb5:4 F6:6 D6:2 | Bb5:4 D6:4 G6:4 F6:2 D6:2`;
    const THEME = `${THEME_HEAD} | C#6:6 E6:2 A5:4 C#6:4`;
    // A' の終わり：A7 から、頭の Dm へ向かって上る
    const THEME_TURN = `${THEME_HEAD} | E6:4 C#6:4 A5:4 E5:4`;
    const CHORDS_A = 'Dm | Bb | F | C | Dm | Bb | Gm | A7';

    // A' の合いの手：主題が伸ばしている小節に、カリンバが短く答える
    const ANSWER = 'r:16 | r:12 F6:2 D6:2 | r:16 | r:12 G6:2 E6:2 | r:16 | r:12 D6:2 F6:2 | r:16 | r:16';

    // B：ヘ長調の側から、A7sus4 → A7 で頭へ
    const B_CHORDS = 'F | C | Dm | Bb | F | C/E | Gm7 | A7sus4:8 A7:8';
    const B_THEME = `C6:4 F6:4 E6:4 C6:4 | C6:4 E6:4 G6:8 | A5:4 D6:4 F6:8 | D6:4 Bb5:4 F5:4 D6:4 |
                     A5:4 C6:4 F6:8 | E6:4 G5:4 C6:8 | Bb5:4 D6:4 G6:4 F6:4 | A5:8 C#6:4 E6:4`;

    // 休憩：フルートがひとりで歌う
    const C_CHORDS = 'Dm | Bb | Gm | C | F | Bb | Gm7 | A7sus4:8 A7:8';
    const FLUTE_C = 'A5:16 | F5:8 D6:8 | D6:16 | E6:8 C6:8 | A5:16 | D6:8 Bb5:8 | G5:8 Bb5:8 | A5:8 C#6:8';

    // 分散和音は、1小節で上がって下りる。ベースは1拍目と3拍目
    const ARP = '0:2 1 2 3 2 1 2 1';
    const BASS = 'R:8 5:8';
    // 低いタムが、足音のように打つ
    const STEPS = {
        kick: repeat('x.......x.......', 8, '|'),
        tomLow: repeat('..........x.....', 8, '|'),
        hat: repeat('..o...o...o...o.', 8, '|')
    };

    const moonlit = {
        title: '月夜の狩人',
        tags: ['神秘的', '緊張感'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 100,
        gain: 0.09,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.09 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: -0.05, breath: 0.06, vibrato: 10, reverb: 0.32, delay: 0.14 },
            // A' の合いの手
            bell: { instrument: 'kalimba', volume: 0.42, pan: 0.25, reverb: 0.4, delay: 0.2 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'D4', volume: 0.38, pan: 0.2, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.4, pan: -0.2, attack: 0.7, release: 0.9, brightness: 0.45, reverb: 0.45 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.5, sustain: 0.5, release: 0.1, volume: 0.42, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1.0, cutoff: 8000, levels: { kick: 0.4, tomLow: 0.5, hat: 0.35 } }
        },
        sections: {
            // イントロ：分散和音と、ベースから。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | Gm | A7sus4:8 A7:8',
                comp: ARP,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: STEPS
            },
            // A'：カリンバが合いの手を入れ、ストリングスが薄く敷く
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: STEPS
            },
            // B：分散和音をゆっくりにして、ドラムを減らす
            B: {
                chords: B_CHORDS,
                lead: B_THEME,
                comp: '0:4 2 1 3 2 1 3 1',
                strings: 'hold',
                bass: 'R:16',
                drums: { kick: repeat('x...............', 8, '|') }
            },
            // 休憩：ドラムを抜き、フルートがひとりで歌う
            C: {
                chords: C_CHORDS,
                lead: FLUTE_C,
                comp: '0:4 1 2 1',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    // 効果音：矢を放つ（しゅっ）と、矢が刺さる（とん）
    const effects = {
        shoot: [
            { instrument: { instrument: 'drums', kit: 'brush' }, notes: 'swish:2', unit: 0.08, volume: db(-11), cutoff: 3200 }
        ],
        stick: [
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'D4:1', unit: 0.05, volume: db(-26) },
            { instrument: soft, notes: 'rim:1@0.4', volume: db(-32) }
        ]
    };

    Sound.register('amazons', { songs: { moonlit }, effects });
})();
