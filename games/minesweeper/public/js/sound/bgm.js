/**
 * マインスイーパーの BGM：静かな盤面（イ短調・軽い電子ポップ）
 * 選んだわけ：数字を読んで、1マスずつ慎重に進めるゲームなので、急がせない。マリンバの主題に、はじく伴奏と薄いパッドだけを添え、太鼓はほとんど出さない
 * A は主題、A' はベルが合いの手を入れて B へ。B はニ短調から明るく開け、休憩の C はマリンバを抜いてベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Am7 | Fmaj7 | Dm7 | E7 | Am7 | Fmaj7 | Dm7 | E7';
    // 主題（8小節）。長い音は和音の音か 9th に置く
    const THEME_HEAD = `E5:4 A5:2 G5:2 E5:4 C5:4 | A5:4 G5:2 F5:2 E5:4 C5:4 | D5:4 F5:4 A5:6 G5:2 | B5:4 G#5:4 E5:4 D5:2 B4:2 |
                        E5:4 A5:2 G5:2 C6:4 B5:2 A5:2 | A5:4 C6:4 A5:4 G5:4 | D5:4 F5:4 A5:4 C6:4`;
    const THEME = `${THEME_HEAD} | B5:6 G#5:2 E5:8`;
    // A' の終わり：B の頭の Dm7 へつなぐ
    const THEME_TURN = `${THEME_HEAD} | B5:4 G#5:4 E5:4 D5:4`;
    // A' の合いの手：マリンバが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:16 | r:12 C6:2 D6:2 | r:16 | r:16 | r:12 E6:2 C6:2 | r:16 | r:12 B5:2 G#5:2`;

    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 5:2 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const floor = {
        title: '静かな盤面',
        tags: ['落ち着いた', '神秘的'],
        genre: 'ポップ・エレクトロ',
        melody: ['lead'],
        bpm: 104,
        gain: 0.125,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.1, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.36, pan: 0.25, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: 0, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { hat: 0.45, kick: 0.5 } }
        },
        sections: {
            // イントロ：はじく伴奏とベースだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | Fmaj7 | Dm7 | E7',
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
            // B：ニ短調から開けて、C7 で休憩へ
            B: {
                chords: 'Dm7 | G7 | Cmaj7 | Fmaj7 | Dm7 | G7 | Cmaj7 | E7',
                lead: `F5:4 A5:4 D6:8 | D6:4 B5:4 G5:8 | C6:4 E6:4 G5:8 | A5:4 C6:4 A5:8 |
                       F5:4 A5:4 D6:4 B5:4 | D6:4 G5:4 B5:8 | C6:6 E5:2 G5:8 | B5:4 G#5:4 E5:8`,
                comp: ARP,
                pad: 'hold',
                bass: BASS,
                drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
            },
            // 休憩：マリンバと太鼓を抜き、ベルがゆっくり歌う。E7 で頭の Am7 へ戻る
            C: {
                chords: CHORDS_A,
                bell: `E5:8 A5:8 | C6:12 A5:4 | A5:8 F5:8 | B5:12 G#5:4 | A5:8 C6:8 | A5:12 C6:4 | D5:8 A5:8 | B5:8 G#5:8`,
                comp: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:12 5:4',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('minesweeper', { songs: { floor } });
})();
