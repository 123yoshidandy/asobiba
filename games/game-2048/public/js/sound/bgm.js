/**
 * 2048 スライドの BGM：夜明けのひかり（ハ長調・やわらかい電子ポップ）
 * 選んだわけ：タイルを滑らせて、少しずつ大きな数へ育てていくゲームなので、せかさずに、じんわり明るくなっていく曲にした。
 * エレピの主題に、はじく伴奏と薄いパッドを添え、太鼓は控えめにする。
 * A は主題、A' はベルが合いの手を入れて B へ。B はヘ長調から開け、休憩の C はエレピを抜いてベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'C | G | Am7 | Fmaj7 | C | G | Fmaj7 | G7';
    // 主題（8小節）。長い音は和音の音に置く
    const THEME_HEAD = `E5:4 G5:4 C6:6 B5:2 | D6:4 B5:4 G5:8 | C6:4 E6:4 A5:4 G5:4 | A5:6 G5:2 E5:8 |
                        E5:4 G5:4 C6:6 D6:2 | E6:4 D6:4 B5:8 | C6:4 A5:4 G5:4 A5:4`;
    const THEME = `${THEME_HEAD} | B5:6 A5:2 G5:8`;
    // A' の終わり：B の頭の Fmaj7 へつなぐ
    const THEME_TURN = `${THEME_HEAD} | B5:4 D6:4 F6:4 D6:4`;
    // A' の合いの手：エレピが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:16 | r:12 E6:2 G6:2 | r:16 | r:16 | r:12 G6:2 E6:2 | r:16 | r:12 D6:2 B5:2`;

    const ARP = '0:2 1 2 1 2 1 2 1';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const BEAT = { kick: repeat('x.....x.x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const dawn = {
        title: '夜明けのひかり',
        tags: ['落ち着いた', '明るい'],
        genre: 'ポップ・エレクトロ',
        melody: ['lead'],
        bpm: 96,
        gain: 0.125,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'epiano', volume: 0.6, pan: -0.1, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.36, pan: 0.25, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: 0, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { hat: 0.45, kick: 0.5 } }
        },
        sections: {
            // イントロ：はじく伴奏とベースだけ。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | G | Am7 | G7',
                comp: ARP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                comp: ARP,
                pad: 'hold',
                bass: BASS,
                drums: BEAT
            },
            // B：ヘ長調から開けて、G7 で頭の C へ戻る
            B: {
                chords: 'Fmaj7 | G | Em7 | Am7 | Dm7 | G | C | G7',
                lead: `A5:4 C6:4 F6:8 | D6:4 B5:4 G5:8 | B5:4 E6:4 G5:4 B5:4 | C6:4 E6:4 A5:8 |
                       D6:4 F6:4 A5:4 C6:4 | B5:4 D6:4 G5:8 | E6:6 D6:2 C6:8 | B5:4 D6:4 B5:4 G5:4`,
                comp: ARP,
                pad: 'hold',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：エレピと太鼓を抜き、ベルがゆっくり歌う。G7 で頭の C へ戻る
            C: {
                chords: 'C | Am7 | Fmaj7 | G | C | Am7 | Dm7 | G7',
                bell: `E5:8 G5:8 | C6:8 A5:8 | A5:8 C6:8 | B5:8 D6:8 | E6:8 G5:8 | E6:8 C6:8 | D6:8 F6:8 | D6:8 B5:8`,
                comp: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('game-2048', { songs: { dawn } });
})();
