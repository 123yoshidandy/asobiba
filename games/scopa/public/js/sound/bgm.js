/**
 * スコパの BGM：広場のタランテラ（ハ長調・8分の6拍子で、軽く跳ねる）
 * 選んだわけ：イタリアの広場や食堂の卓で遊ぶトランプなので、南イタリアの舞曲タランテラの軽いはずみを、マンドリンのようなはじく弦で
 * 1小節は12ステップ（付点4分音符×2）。A は主題、A' はアコーディオンが和音の音を伸ばして支える。
 * B は F から巡って C に落ち着き、休憩の C は弦を抜いて、ビブラフォンがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。「タタタ・ターン」の8分の6拍子のはずみ。拍の頭は和音の構成音に置く
    const THEME_HEAD = `E5:2 G5:2 E5:2 C6:4 G5:2 | A5:2 C6:2 A5:2 F5:4 A5:2 | G5:2 E5:2 G5:2 C6:6 | B5:2 D6:2 B5:2 G5:6 |
                        E5:2 G5:2 E5:2 C6:4 E6:2 | E6:2 C6:2 A5:2 C6:4 A5:2 | F5:2 A5:2 D6:2 B5:2 D6:2 G5:2`;
    const THEME = `${THEME_HEAD} | E6:6 C6:6`;
    // A' の終わり：G で伸ばして、B の F へ
    const THEME_TURN = `${THEME_HEAD} | D6:6 B5:6`;
    const CHORDS_A = 'C | F | C | G | C | Am | Dm:6 G:6 | C';
    const CHORDS_A2 = 'C | F | C | G | C | Am | Dm:6 G:6 | G';

    // A' のアコーディオン：和音の音を、低く伸ばして支える
    const ACCORDION = 'G4:12 | A4:12 | G4:12 | B4:12 | G4:12 | A4:12 | F4:6 B4:6 | G4:12';

    const COMP = 'x.o.o.x.o.o.';
    const BASS = 'R:6 5:6';
    const TOM = repeat('x.....o.....', 8, '|');
    const SHAKER = repeat('x.o.o.x.o.o.', 8, '|');

    const tarantella = {
        title: '広場のタランテラ',
        tags: ['明るい', '軽快'],
        genre: 'ワールド',
        meter: '6/8',
        melody: ['lead'],
        bpm: 126,
        stepsPerBar: 12,
        gain: 0.142,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 1.5, feedback: 0.16, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.8, volume: 1.05, pan: -0.08, reverb: 0.22, delay: 0.1 },
            accordion: { instrument: 'accordion', volume: 0.32, pan: 0.3, reverb: 0.25, delay: 0.1 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.15, tremolo: 4, reverb: 0.3, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.6, volume: 0.42, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.994, release: 0.1, volume: 0.6, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 7000, levels: { tomLow: 0.5, tomMid: 0.4, shaker: 0.35 } }
        },
        sections: {
            // イントロ：ギターとベースと太鼓だけ。G で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | F | C | G',
                guitar: COMP,
                bass: BASS,
                drums: { tomLow: repeat('x.....o.....', 4, '|'), shaker: repeat('x.o.o.x.o.o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: COMP,
                bass: BASS,
                drums: { tomLow: TOM, shaker: SHAKER }
            },
            // A'：アコーディオンが支え、G で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                accordion: ACCORDION,
                guitar: COMP,
                bass: BASS,
                drums: { tomLow: TOM, shaker: SHAKER }
            },
            // B：F から巡って、C に落ち着き、G で A へ戻る
            B: {
                chords: 'F | G | Em | Am | F | G | C | G',
                lead: `C6:4 A5:2 F5:4 A5:2 | D6:4 B5:2 G5:4 B5:2 | E6:4 B5:2 G5:4 B5:2 | C6:4 A5:2 E5:4 A5:2 |
                       A5:4 C6:2 F6:4 C6:2 | B5:4 D6:2 G6:4 D6:2 | E6:4 G5:2 C6:6 | D6:4 B5:2 G5:6`,
                guitar: COMP,
                bass: BASS,
                drums: { tomLow: TOM, shaker: SHAKER }
            },
            // 休憩：弦を抜き、ビブラフォンがゆっくり歌う。太鼓も抜く。G で頭の C へ戻る
            C: {
                chords: 'Am | F | C | G | Am | F | G | G',
                vibes: 'E5:12 | C5:12 | G5:12 | D5:6 B4:6 | E5:12 | A4:6 C5:6 | D5:6 B4:6 | B4:12',
                guitar: 'x-----------',
                bass: 'R:12',
                drums: { shaker: repeat('x.....x.....', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'A2']
    };

    Sound.register('scopa', { songs: { tarantella } });
})();
