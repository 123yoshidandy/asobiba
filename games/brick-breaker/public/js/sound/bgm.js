/**
 * ブロック崩しの BGM：はずむひかり（ト長調・軽快なアーケードポップ）
 * 選んだわけ：ボールの動きを目で追い続ける 1 人用のアーケードなので、テンポは速め（112 から）で前へ進む拍にする。
 * ただし何分も聞くので、主旋律はチップ（細いパルス波）を控えめにして、ピチカートの分散和音とやわらかい太鼓で支える。
 * ステージが進むほど焦りが出るように、同じ旋律のテンポ違いを 3 つ登録し（calm → brisk → rush）、ui.js がステージで切り替える
 * A は主題、B はハ長調から始まって開く。A2 は主題に、ベルの合いの手を足す。C は休憩で、チップと太鼓を抜き、ベルだけがゆっくり歌う
 * ループの終わりは D7 で、頭の G へ戻る
 *
 * 効果音：遊びの中の音（打ち出す・壁・パドル・ブロックが壊れる・硬いブロックに当たる・壁のブロック・アイテム・ボールが分かれる・落とす・ステージクリア）は、
 * このゲームだけの音をここに書く（共通の効果音の表に当たる名前がない）。ブロックが壊れる音は、続けて当てるほど高くなるので、高さ違いを brick0〜brick7 で登録する。
 * ゲームオーバーとぜんぶクリアは共通の効果音（lose・win）、ライフのアイテムは共通の gain
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em7 | C | D | G | Em7 | Am7 | D7sus4:8 D7:8';
    const THEME = `D6:2 B5:2 G5:2 B5:2 D6:4 r:2 B5:2 | E6:2 D6:2 B5:2 G5:2 E5:4 G5:4 | C6:2 B5:2 G5:2 E5:2 G5:4 C6:4 | D6:2 E6:2 A5:2 F#5:2 A5:4 D6:4 |
                   B5:4 D6:4 E6:4 D6:2 B5:2 | G5:2 B5:2 E6:4 D6:2 B5:2 G5:4 | A5:4 C6:4 E6:4 C6:2 A5:2 | A5:4 G5:4 F#5:4 A5:2 D6:2`;
    // 合いの手のベル：主題が伸ばしている所に、短く答える
    const ANSWER = `r:16 | r:12 G6:2 E6:2 | r:16 | r:12 A5:2 D6:2 | r:16 | r:12 D6:2 B5:2 | r:16 | r:12 E6:2 D6:2`;
    const CHORDS_B = 'C | D | Bm7 | Em7 | C | D | G/B | Am7:8 D7:8';
    const THEME_B = `E6:4 G5:2 C6:2 E6:8 | D6:4 F#5:2 A5:2 D6:8 | B5:4 D6:4 A5:4 F#5:4 | G5:4 B5:4 E6:8 |
                     E6:4 D6:2 C6:2 G5:8 | A5:4 D6:4 C6:4 A5:4 | B5:4 D6:4 G5:4 B5:4 | E6:4 C6:4 F#5:4 A5:4`;
    const CHORDS_C = 'G | Em7 | C | D | G | Em7 | Am7 | D7';
    const BELL_C = `B5:8 D6:8 | E6:12 B5:4 | G5:8 C6:8 | A5:12 F#5:4 | D6:8 B5:8 | G5:8 B5:8 | C6:8 E6:8 | A5:12 D6:4`;
    const ARP = '0:2 1 2 1 3 1 2 1';
    const ARP_SLOW = '0:4 2 1 3';
    const BASS = 'R:4 r:2 R:2 5:2 r:2 R+:2 r:2';

    // テンポ違いの同じ曲。full は 16 分のハイハットを足す（rush）
    function make({ title, bpm, gain, full = false }) {
        const BEAT = {
            kick: repeat('x.......x.x.....', 8, '|'),
            snare: repeat('....x.......x...', 8, '|'),
            hat: repeat(full ? 'xoxoxoxoxoxoxoxo' : 'x.o.x.o.x.o.x.o.', 8, '|')
        };
        return {
            title,
            tags: ['軽快', '明るい'],
            genre: 'アーケード・ポップ',
            melody: ['lead'],
            bpm,
            gain,
            reverb: { seconds: 1.3, tone: 0.5 },
            delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: 'chip', wave: 'pulse', duty: 0.25, cutoff: 2800, vibrato: 4, volume: 0.36, pan: -0.05, reverb: 0.2, delay: 0.1 },
                bell: { instrument: 'bell', volume: 0.34, pan: 0.25, reverb: 0.3, delay: 0.15 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.42, pan: 0.2, reverb: 0.2 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0, reverb: 0.3 },
                bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 380, envelope: 0.5, decay: 0.3, sustain: 0.45, release: 0.1, volume: 0.55, gate: 0.85 },
                drums: { instrument: 'drums', kit: 'chip', mode: 'drums', volume: 0.7, levels: { hat: 0.45, kick: 0.55, snare: 0.4 } }
            },
            sections: {
                intro: {
                    label: 'イントロ',
                    chords: 'G | Em7 | C | D7',
                    comp: ARP,
                    bass: BASS,
                    drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') }
                },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') } },
                A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                // 休憩：チップと太鼓を抜き、ベルがゆっくり歌う
                C: {
                    chords: CHORDS_C,
                    bell: BELL_C,
                    comp: ARP_SLOW,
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
        calm: make({ title: 'はずむひかり', bpm: 112, gain: 0.137 }),
        brisk: make({ title: 'はずむひかり（急ぎ）', bpm: 130, gain: 0.137 }),
        rush: make({ title: 'はずむひかり（全力）', bpm: 150, gain: 0.137, full: true })
    };

    // 遊びの中の効果音。よく鳴るもの（壁・パドル・ブロック）は小さく
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // 打ち出す：ボールがパドルから飛び出す、短く上がる音
        launch: [
            { instrument: { instrument: 'marimba', decay: 0.5 }, notes: 'D5:1 G5:1 D6:2', unit: 0.04, volume: db(-29) }
        ],
        // 壁：軽く短い、乾いた木の音（ブロックより小さく）
        wall: [
            { instrument: { instrument: 'marimba', decay: 0.25 }, notes: 'A4:1', unit: 0.04, volume: db(-31) },
            { instrument: soft, notes: 'rim:1@0.9', volume: db(-26) }
        ],
        // パドル：低めのやわらかい音
        paddle: [
            { instrument: soft, notes: 'tomLow:1@0.5', volume: db(-29) },
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'G4:1', unit: 0.05, volume: db(-33) }
        ],
        // 硬いブロックに当たった（まだ壊れない）：短い金属っぽい音
        tough: [
            { instrument: { instrument: 'vibes', decay: 0.35, ring: 0.05 }, notes: 'D5:1', unit: 0.05, volume: db(-31) },
            { instrument: soft, notes: 'rim:1@0.4', volume: db(-33) }
        ],
        // 壁のブロック：こもった金属のはじく音
        clank: [
            { instrument: { instrument: 'bell', decay: 0.3 }, notes: 'F#4:1', unit: 0.05, volume: db(-35) },
            { instrument: soft, notes: 'tomMid:1@0.5', volume: db(-32) }
        ],
        // アイテムを取った：きらっと上がる
        item: [
            { instrument: { instrument: 'vibes', decay: 0.6, ring: 0.1 }, notes: 'G5:1 B5:1 D6:1 G6:3', unit: 0.06, volume: db(-28), reverb: 0.2 },
            { instrument: { instrument: 'bell', decay: 0.7 }, notes: 'r:2 D7:2', unit: 0.06, volume: db(-40), reverb: 0.2 }
        ],
        // ボールが 3 つに分かれる：ぽんぽんと広がる
        split: [
            { instrument: { instrument: 'xylophone', decay: 0.4 }, notes: 'D5:1 G5:1 B5:1 D6:2', unit: 0.045, volume: db(-29) }
        ],
        // ボールを落とした：2 つ下がる
        miss: [
            { instrument: { instrument: 'marimba', decay: 0.7 }, notes: 'D4:2 A3:2 G3:5', unit: 0.07, volume: db(-26) }
        ],
        // ステージクリア：短いファンファーレ
        stage: [
            { instrument: { instrument: 'vibes', decay: 0.9, ring: 0.15 }, notes: 'G5:2 B5:2 D6:2 G6:5', unit: 0.07, volume: db(-26), reverb: 0.25 },
            { instrument: { instrument: 'bell', decay: 0.9 }, notes: 'r:4 B6:4', unit: 0.07, volume: db(-38), reverb: 0.25 }
        ]
    };
    // ブロックが壊れる音：続けて当てるほど、ト長調のペンタトニックを 1 つずつ上がる（8 個目からは同じ高さ）。高い音ほど小さめに出る
    ['G5', 'A5', 'B5', 'D6', 'E6', 'G6', 'A6', 'B6'].forEach((note, index) => {
        effects[`brick${index}`] = [
            { instrument: { instrument: 'xylophone', decay: 0.4 }, notes: `${note}:1`, unit: 0.04, volume: db(-25 - index * 0.4) },
            { instrument: soft, notes: 'rim:1@0.25', volume: db(-38) }
        ];
    });

    Sound.register('brick-breaker', { songs, effects });
})();
