/**
 * パネルでポンの BGM：ぽんぽんパレード（ヘ長調の明るいポップス。パネルがはじける、弾む拍）
 * 選んだわけ：手を休めずに入れ替え続けるリアルタイムのパズルなので、テンポは速め（132）で前へ進む拍にする。
 * ただし盤面を読む邪魔をしないよう、16分で動くパートは置かず、8分の刻みでまとめる
 * ピアノの主題が跳ねて上り、マリンバの分散和音とシンセのベースが土台を作る。A' でベルが伸ばしに答える
 * B は変ロ長調の和音へ開いて歌い、2回目の B' はパッドとベルで厚くする。休憩の C はピアノとスネアを抜き、ベルがゆっくり歌う
 * ループの終わりは C7 で、頭の F へ戻る
 *
 * 効果音：遊びの中の音（入れ替え・消える・連鎖・同時消し・着地）は、このゲームだけの音をここに書く（共通の効果音の表に当たる名前がない）。
 * 消える順に音を高く、連鎖が続くほど音を高くするので、高さ違いを名前ごとに登録する（pop0〜pop12・chain2〜chain10）。
 * 勝ち負けは共通の効果音（win・lose。引き分けは notify）
 */
(function () {
    const { repeat } = Sound;

    // A の主題（前半7小節は A'・A'' でも同じ）。長い音は和音の音にする
    const THEME_HEAD = `C5:2 F5:2 A5:2 C6:2 A5:8 | G5:2 E5:2 C5:2 E5:2 G5:8 |
                        F5:2 A5:2 D6:4 C6:2 A5:2 F5:4 | G5:4 F5:2 D5:2 F5:8 |
                        C5:2 F5:2 A5:2 C6:2 D6:6 C6:2 | Bb5:4 A5:2 G5:2 D5:8 |
                        C5:2 F5:2 G5:2 Bb5:2 A5:2 G5:2 E5:4`;
    // A と A''：C7 で、頭（A・A'）の F へ。終わりに C5 を置いて、次の頭の C5 へつなぐ
    const THEME = `${THEME_HEAD} | F5:8 r:4 C5:4`;
    // A'：F7 で、B の Bb へ
    const THEME_TURN = `${THEME_HEAD} | F5:8 Eb5:4 D5:4`;
    const CHORDS_HEAD = 'F | C/E | Dm7 | Bb6 | F/A | Gm7 | C7sus4:8 C7:8';
    const CHORDS_A = `${CHORDS_HEAD} | F:8 C7:8`;
    const CHORDS_A2 = `${CHORDS_HEAD} | F:8 F7:8`;

    // A' のベル：主題が伸ばしている所に、短く答える
    const REPLY = `r:12 A5:2 C6:2 | r:12 C6:2 E6:2 | r:16 | r:12 Bb5:2 D6:2 |
                   r:16 | r:12 G5:2 Bb5:2 | r:16 | r:16`;

    // B：変ロ長調の和音へ開き、長めの音で歌う。C7 で次へ（B' の頭の Bb・休憩の頭の Dm7）
    const CHORDS_B = 'Bb | C | Am7 | Dm7 | Gm7 | C | F/A | Bb:8 C7:8';
    const SONG_B = `D6:6 C6:2 Bb5:4 F5:4 | G5:6 E5:2 C6:8 | C6:4 A5:4 E5:4 G5:4 | F5:8 r:4 D5:2 F5:2 |
                    Bb5:6 A5:2 G5:4 D5:4 | E5:6 D5:2 G5:8 | A5:4 C6:4 A5:4 F5:4 | G5:8 E5:4 G5:4`;
    // B' のベル：主題が伸ばす所に答える
    const REPLY_B = `r:16 | r:8 G5:4 E5:4 | r:16 | r:8 A5:4 D6:4 |
                     r:16 | r:8 C6:4 G5:4 | r:16 | r:8 Bb5:4 C6:4`;

    // 休憩：ベルがひとりでゆっくり歌う。C7 で最後の A'' へ
    const CHORDS_C = 'Dm7 | Bb | F | C | Dm7 | Bb | Gm7 | C7';
    const BELL_C = `A5:8 F5:8 | D6:8 F5:8 | C6:8 A5:8 | G5:8 E5:8 |
                    F5:8 A5:8 | D6:8 Bb5:8 | Bb5:8 G5:8 | E5:8 G5:8`;

    // マリンバは8分の分散和音、ベースは8分で弾む
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';
    const BASS = 'R:2 r:2 R:2 5:2 R:2 r:2 R+:2 5:2';
    const KICK = repeat('x.......x.x.....', 8, '|');
    const SNARE = repeat('....x.......x...', 8, '|');
    const HAT = repeat('x.o.x.o.x.o.x.o.', 8, '|');
    const DRUMS = { kick: KICK, hat: HAT };
    const DRUMS_FULL = { kick: KICK, snare: SNARE, hat: HAT };

    const popparade = {
        title: 'ぽんぽんパレード',
        tags: ['明るい', '軽快'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 132,
        swing: 0.04,
        swingUnit: 2,
        gain: 0.086,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.05, decay: 0.7, brightness: 0.75, reverb: 0.2, delay: 0.1 },
            // A'・B' で答え、休憩の C で歌うベル
            bell: { instrument: 'bell', volume: 0.36, pan: 0.25, reverb: 0.3, delay: 0.2 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'C4', volume: 0.33, pan: -0.25, reverb: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.42, pan: 0.2, warmth: 0.7, release: 0.4, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 4, volume: 0.3, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 380, envelope: 0.5, decay: 0.3, sustain: 0.45, release: 0.1, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 7500, levels: { kick: 0.5, snare: 0.35, hat: 0.28 } }
        },
        sections: {
            // イントロ：マリンバから、ベースとハイハット、キックが入る。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'F | Bb | Gm7 | C7',
                comp: ARP,
                bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` },
                drums: { hat: '................|' + repeat('x.o.x.o.x.o.x.o.', 3, '|'), kick: '................|................|' + repeat('x.......x.x.....', 2, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：スネアが入り、ベルが答える。F7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                bell: REPLY,
                comp: ARP,
                bass: BASS,
                drums: DRUMS_FULL
            },
            // B：変ロ長調の和音へ開き、エレピが2拍ずつ和音を置く
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                keys: 'x-------x-------',
                bass: BASS,
                drums: DRUMS_FULL
            },
            // B'：パッドを敷き、ベルが答える
            B2: {
                label: "B'",
                chords: CHORDS_B,
                lead: SONG_B,
                bell: REPLY_B,
                comp: ARP,
                keys: 'x-------x-------',
                pad: 'hold',
                bass: BASS,
                drums: DRUMS_FULL
            },
            // 休憩：ピアノとスネアを抜き、ベルがひとりで歌う。分散和音はゆっくり、パッドを薄く敷く
            C: {
                chords: CHORDS_C,
                bell: BELL_C,
                comp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:8 5:8',
                drums: { hat: HAT }
            },
            // 最後の A''：ベルが答え、C7 で頭の F へ戻る
            A3: {
                label: "A''",
                chords: CHORDS_A,
                lead: THEME,
                bell: REPLY,
                comp: ARP,
                bass: BASS,
                drums: DRUMS_FULL
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'B2', 'C', 'A3']
    };

    // 遊びの中の効果音。よく鳴る入れ替え・着地・消える音は小さく、同時消し・連鎖は少し大きく（共通の効果音の select・place・gain くらい）
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // 入れ替え：パネルが横に滑る、軽く短い木の音
        swap: [
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'C6:1', unit: 0.03, volume: db(-24) },
            { instrument: soft, notes: 'rim:1@0.3', volume: db(-32) }
        ],
        // 着地：パネルやお邪魔ブロックが落ちて止まる、低く柔らかい音
        land: [
            { instrument: soft, notes: 'tomLow:1@0.5', volume: db(-28) },
            { instrument: { instrument: 'marimba', decay: 0.5 }, notes: 'F3:1', unit: 0.05, volume: db(-32) }
        ],
        // 同時消し：4つ以上をまとめて消した。きらっと2音
        combo: [
            { instrument: { instrument: 'vibes', decay: 0.6, ring: 0.1 }, notes: 'A5:1 D6:3', unit: 0.06, volume: db(-28), reverb: 0.15 },
            { instrument: { instrument: 'bell', decay: 0.7 }, notes: 'r:1 F6:2', unit: 0.06, volume: db(-40), reverb: 0.15 }
        ]
    };
    // 消える音：かたまりの中で消える順に、ヘ長調の音階を1つずつ上がる（13番目からは同じ高さ）。高い音ほど短く小さく出るので、少しずつ足す
    const POP_NOTES = ['C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'Bb5', 'C6', 'D6', 'E6', 'F6', 'G6', 'A6'];
    POP_NOTES.forEach((note, index) => {
        effects[`pop${index}`] = [
            { instrument: { instrument: 'xylophone', decay: 0.4 }, notes: `${note}:1`, unit: 0.04, volume: db(-22 + index * 0.22) }
        ];
    });
    // 連鎖：上がる分散和音。連鎖が続くほど、全音ずつ高くなる（10連鎖からは同じ高さ）
    const CHAIN_ARPS = [
        ['C5', 'E5', 'G5', 'C6'], ['D5', 'F#5', 'A5', 'D6'], ['E5', 'G#5', 'B5', 'E6'], ['F#5', 'A#5', 'C#6', 'F#6'],
        ['G#5', 'C6', 'D#6', 'G#6'], ['A#5', 'D6', 'F6', 'A#6'], ['C6', 'E6', 'G6', 'C7'], ['D6', 'F#6', 'A6', 'D7'], ['E6', 'G#6', 'B6', 'E7']
    ];
    CHAIN_ARPS.forEach(([first, second, third, top], index) => {
        effects[`chain${index + 2}`] = [
            { instrument: 'marimba', notes: `${first}:1 ${second}:1 ${third}:2`, unit: 0.045, volume: db(-31) },
            { instrument: { instrument: 'bell', decay: 0.8 }, notes: `${top}:2`, at: 0.09, volume: db(-40), reverb: 0.15 }
        ];
    });

    Sound.register('panel-de-pon', { songs: { popparade }, effects });
})();
