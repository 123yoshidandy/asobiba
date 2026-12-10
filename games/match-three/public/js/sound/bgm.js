/**
 * ジュエルパズルの BGM：きらめきのかけら（ハ長調・明るい軽快なポップ）
 * 選んだわけ：宝石をそろえていく、気持ちのよいテンポのパズル。長く聞くので、主役のマリンバは歌いやすい動きに留め、
 * エレピの刻みとやわらかい太鼓で軽く支える。A は主題、B は平行調（イ短調）から明るく戻る流れ、
 * A2 は B のあとの主題に、ベルの合いの手を足す。C は休憩で、マリンバと太鼓を抜き、ベルだけがゆっくり歌う
 * 効果音：宝石が消えるときの音（chime1〜6。連鎖が続くほど高い音へ）・特別な宝石ができた音・爆風・レインボー
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'C | G | Am7 | Em7 | F | C | Dm7 | G7';
    const THEME = `E5:4 G5:2 E5:2 C6:4 G5:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | C6:4 E6:2 C6:2 A5:4 E5:4 | G5:4 B5:2 D6:2 E6:6 r:2 |
                   A5:4 C6:2 A5:2 F6:4 C6:4 | E6:4 C6:2 G5:2 E6:4 G6:4 | F6:4 D6:2 A5:2 C6:4 A5:4 | B5:4 D6:2 F6:2 G6:4 D6:2 B5:2`;
    const ANSWER = `r:16 | r:12 E6:2 D6:2 | r:16 | r:12 D6:2 B5:2 | r:16 | r:12 C6:2 E6:2 | r:16 | r:12 D6:2 B5:2`;
    const CHORDS_B = 'Am7 | F | C | G | Am7 | F | Dm7 | G7sus4:8 G7:8';
    const THEME_B = `E6:4 C6:4 A5:4 C6:4 | C6:4 A5:2 F5:2 A5:4 C6:4 | E6:6 D6:2 C6:4 G5:4 | D6:4 B5:4 G5:4 B5:4 |
                     C6:4 E6:4 G6:4 E6:4 | F6:4 C6:4 A5:4 C6:4 | D6:4 F6:4 A5:4 D6:4 | G6:6 F6:2 D6:4 B5:4`;
    const CHORDS_C = CHORDS_A;
    const BELL_C = `E6:8 C6:8 | D6:12 B5:4 | C6:8 E6:8 | E6:12 B5:4 | A5:8 C6:8 | E6:12 G5:4 | F6:8 D6:8 | B5:8 D6:8`;
    const COMP = 'x-----o-x---o-o-';
    const BASS = 'R:6 5:2 R:4 5:4';

    function make({ title, bpm, gain }) {
        const BEAT = {
            kick: repeat('x.......x.......', 8, '|'),
            snare: repeat('....x.......x...', 8, '|'),
            hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
        };
        return {
            title,
            tags: ['明るい', '軽快'],
            genre: 'ポップ',
            melody: ['lead'],
            bpm,
            gain,
            reverb: { seconds: 1.5, tone: 0.5 },
            delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.2 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: 'marimba', volume: 0.7, pan: -0.1, reverb: 0.22, delay: 0.1 },
                bell: { instrument: 'bell', volume: 0.32, pan: 0.25, reverb: 0.3, delay: 0.15 },
                comp: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: 0.2, reverb: 0.2 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.72, gate: 0.85 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { hat: 0.4, kick: 0.5, snare: 0.35 } }
            },
            sections: {
                intro: {
                    label: 'イントロ',
                    chords: 'C | G | Am7 | G7',
                    comp: COMP,
                    bass: BASS,
                    drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') }
                },
                A: { chords: CHORDS_A, lead: THEME, comp: COMP, pad: 'hold', bass: BASS, drums: BEAT },
                B: {
                    chords: CHORDS_B,
                    lead: THEME_B,
                    comp: COMP,
                    pad: 'hold',
                    bass: BASS,
                    drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
                },
                A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, comp: COMP, pad: 'hold', bass: BASS, drums: BEAT },
                // 休憩：マリンバと太鼓を抜き、ベルがゆっくり歌う
                C: {
                    chords: CHORDS_C,
                    bell: BELL_C,
                    comp: 'x-------x-------',
                    pad: 'hold',
                    bass: 'R:12 5:4',
                    drums: { hat: repeat('....o.......o...', 8, '|') }
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A2', 'C', 'A2']
        };
    }

    const songs = {
        jewel: make({ title: 'きらめきのかけら', bpm: 112, gain: 0.113 })
    };

    // 遊びの中の効果音。よく鳴るものは小さく
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    // 消える音：連鎖が続くほど、高い音から始まる（ハ長調の音階を 1 つずつ上がる）
    const chime = (notes, loud) => [
        { instrument: { instrument: 'bell', decay: 0.55 }, notes, unit: 0.06, volume: db(loud), reverb: 0.2 },
        { instrument: { instrument: 'marimba', decay: 0.3 }, notes, unit: 0.06, volume: db(loud - 3) }
    ];
    const effects = {
        chime1: chime('C5:1 E5:2', -35),
        chime2: chime('D5:1 F5:1 A5:2', -34),
        chime3: chime('E5:1 G5:1 C6:2', -33),
        chime4: chime('F5:1 A5:1 D6:2', -32),
        chime5: chime('G5:1 B5:1 E6:2', -31),
        chime6: chime('A5:1 C6:1 F6:2', -30),
        // 特別な宝石ができた：きらっと上がる 4 音
        special: [
            { instrument: { instrument: 'vibes', decay: 0.7, ring: 0.1 }, notes: 'C5:1 E5:1 G5:1 C6:3', unit: 0.07, volume: db(-28), reverb: 0.2 },
            { instrument: { instrument: 'bell', decay: 0.8 }, notes: 'r:2 E6:3', unit: 0.07, volume: db(-38), reverb: 0.2 }
        ],
        // 爆風（ラインボム・爆弾）：低くどんと鳴る
        blast: [
            { instrument: soft, notes: 'tomLow:1@0.6', volume: db(-27) },
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'C3:1', unit: 0.05, volume: db(-31) }
        ],
        // レインボー：虹がかかるように、音階が一気に上がる
        rainbow: [
            { instrument: { instrument: 'vibes', decay: 0.6, ring: 0.1 }, notes: 'C5:1 D5:1 E5:1 G5:1 A5:1 C6:1 E6:1 G6:3', unit: 0.05, volume: db(-29), reverb: 0.25 },
            { instrument: { instrument: 'bell', decay: 0.9 }, notes: 'r:4 C6:2 G6:4', unit: 0.05, volume: db(-37), reverb: 0.25 }
        ]
    };

    Sound.register('match-three', { songs, effects });
})();
