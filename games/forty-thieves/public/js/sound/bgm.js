/**
 * フォーティーシーブズの BGM：月夜の忍び足（ニ短調・ちいさな悪だくみのラウンジ）
 * 選んだわけ：四十人の盗賊の名にちなんで、足音をしのばせるようなマリンバの主題。難しくて何度も考え直すゲームなので、急かさず、少しとぼけた明るさを残した
 * A は主題、A' はビブラフォンが合いの手を入れて B へ。B は Gm7 から巡り、休憩の C はマリンバを抜いてビブラフォンだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Dm7 | Bbmaj7 | Gm7 | A7 | Dm7 | Bbmaj7 | Gm7 | A7';
    // 主題（8小節）。長い音は和音の構成音に置く
    const THEME_HEAD = `A4:4 D5:4 F5:6 E5:2 | D5:4 F5:4 A5:8 | G5:6 F5:2 D5:4 Bb4:4 | A4:8 C#5:4 E5:4 |
                        F5:4 A5:4 D6:8 | D6:6 C6:2 A5:4 F5:4 | G5:4 Bb5:4 D6:4 Bb5:4`;
    const THEME = `${THEME_HEAD} | E5:6 C#5:2 A4:8`;
    // A' の終わり：A7 から D へ上がって、B の Gm7 へ
    const THEME_TURN = `${THEME_HEAD} | E5:6 G5:2 A5:8`;
    // A' の合いの手：マリンバが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:16 | r:16 | r:8 E6:4 C#6:4 | r:16 | r:8 D6:4 F5:4 | r:16 | r:8 E6:4 C#6:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const web = {
        title: '月夜の忍び足',
        tags: ['落ち着いた', '神秘的'],
        genre: 'ラウンジ',
        melody: ['lead'],
        bpm: 100,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.108,
        reverb: { seconds: 2.1, tone: 0.42 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.007, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.62, pan: -0.08, decay: 0.8, brightness: 0.8, reverb: 0.24, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.5, pan: 0.22, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.48, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.3, cutoff: 8000, levels: { hat: 0.5, kick: 0.45, snare: 0.35, swish: 0.6 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm7 | Bbmaj7 | Gm7 | A7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ビブラフォンが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Gm7 から巡り、A7 で休憩へ
            B: {
                chords: 'Gm7 | C7 | Fmaj7 | Bbmaj7 | Gm7 | A7 | Dm7 | A7',
                lead: `D5:8 Bb4:4 G4:4 | G5:6 E5:2 C5:8 | A5:4 C6:4 A5:8 | D6:6 C6:2 F5:8 |
                       Bb5:4 G5:4 D5:4 G5:4 | C#6:8 A5:4 E5:4 | F5:6 D5:2 A5:8 | E5:4 G5:4 C#5:8`,
                keys: 'x-----x-----x---',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：マリンバと太鼓を抜き、ビブラフォンがゆっくり歌う。A7 で頭の Dm7 へ戻る
            C: {
                chords: CHORDS_A,
                vibes: `A5:8 F5:8 | D5:12 F5:4 | Bb5:8 G5:8 | E5:12 C#5:4 | F5:8 D6:8 | D6:12 F5:4 | G5:8 D5:8 | E5:8 C#5:8`,
                keys: 'x---------------',
                bass: 'R:12 5:4',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('forty-thieves', { songs: { web } });
})();
