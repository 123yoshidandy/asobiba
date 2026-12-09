/**
 * ピンボールの BGM：はずむアーケード（ト長調・明るい電子ポップ）
 * 選んだわけ：ボールを目で追って、フリッパーを素早く押すゲームなので、はずむ拍の軽快な曲にした。ただし何度も聞くので、
 * 主役のマリンバは音数を控えめにして、はじく伴奏とベルの合いの手で彩る。太鼓は軽く、ベースは少なめ
 * A は主題、A' はベルが合いの手を入れて B へ。B はハ長調から開け、休憩の C はマリンバを抜いてベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em7 | Cmaj7 | D | G | Em7 | Am7 | D7';
    // 主題（8小節）。長い音は和音の音か 9th に置く
    const THEME_HEAD = `B5:2 D6:2 B5:2 G5:2 A5:4 B5:4 | G5:2 B5:2 E6:4 D6:2 B5:2 G5:4 | E6:2 D6:2 C6:2 B5:2 C6:4 E6:4 | D6:4 C6:2 B5:2 A5:4 F#5:4 |
                        B5:2 D6:2 G6:4 F#6:2 D6:2 B5:4 | G5:2 B5:2 E6:4 G6:4 E6:4 | A5:4 C6:4 E6:4 D6:2 C6:2`;
    const THEME = `${THEME_HEAD} | A5:6 F#5:2 D6:8`;
    // A' の終わり：B の頭の Cmaj7 へつなぐ
    const THEME_TURN = `${THEME_HEAD} | B5:4 A5:4 F#5:4 A5:4`;
    // A' の合いの手：マリンバが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:12 B6:2 G6:2 | r:16 | r:12 A6:2 F#6:2 | r:16 | r:12 B6:2 G6:2 | r:16 | r:12 A6:2 D6:2`;

    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    const arcade = {
        title: 'はずむアーケード',
        tags: ['軽快', '明るい'],
        genre: 'ポップ・エレクトロ',
        melody: ['lead'],
        bpm: 124,
        gain: 0.113,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.1, reverb: 0.2, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.36, pan: 0.25, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { hat: 0.4, kick: 0.5, snare: 0.35 } }
        },
        sections: {
            // イントロ：はじく伴奏とベースだけ。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em7 | Cmaj7 | D7',
                comp: ARP,
                bass: BASS,
                drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') }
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
            // B：ハ長調から開けて、D7 で休憩へ
            B: {
                chords: 'Cmaj7 | D | Bm7 | Em7 | Cmaj7 | D | G | D7',
                lead: `E6:4 G6:4 E6:8 | F#6:4 D6:4 A5:8 | D6:4 F#6:4 B5:8 | G5:4 B5:4 E6:8 |
                       E6:4 G6:4 C6:4 E6:4 | D6:4 F#6:4 A5:8 | B5:6 D6:2 G6:8 | A5:4 F#5:4 D6:8`,
                comp: ARP,
                pad: 'hold',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：マリンバと太鼓を抜き、ベルがゆっくり歌う。D7 で頭の G へ戻る
            C: {
                chords: CHORDS_A,
                bell: `B5:8 D6:8 | E6:12 B5:4 | C6:8 E6:8 | D6:12 F#5:4 | B5:8 G6:8 | E6:12 G5:4 | A5:8 E6:8 | D6:8 F#5:8`,
                comp: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('pinball', { songs: { arcade } });
})();
