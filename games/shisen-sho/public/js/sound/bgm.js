/**
 * 四川省の BGM：竹林の小道（ハ長調・マリンバの穏やかな曲）
 * 選んだわけ：牌を見比べて、つながる道すじを目でたどるゲームなので、澄んだ木の音で、拍をあまり主張しない曲にした
 * A は主題、A' はベルが合いの手を入れて B へ。B は Am7 から巡ってストリングスが支え、休憩の C はマリンバを抜いてベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Cmaj7 | Am7 | F | G7 | Em7 | Am7 | Dm7 | G7';
    // 主題（8小節）。長い音は和音の音に置く
    const THEME_HEAD = `E5:4 G5:4 C6:6 B5:2 | A5:4 G5:4 E5:8 | A5:4 C6:4 F5:8 | D6:6 B5:2 G5:8 |
                        B5:4 G5:4 E5:4 G5:4 | E5:4 A5:4 C6:8 | D6:4 C6:4 A5:4 F5:4`;
    const THEME = `${THEME_HEAD} | G5:8 D5:4 B4:4`;
    // A' の終わり：G から A・B へ上がって、頭の C へ
    const THEME_TURN = `${THEME_HEAD} | G5:8 A5:4 B5:4`;
    // A' の合いの手：マリンバが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:8 E6:4 C6:4 | r:16 | r:8 B5:4 D6:4 | r:16 | r:8 E6:4 A5:4 | r:16 | r:16`;

    const COMP = 'x-------x---x---';
    const BASS = 'R:8 5:4 R:4';
    const BEAT = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('....o.......o...', 8, '|') };

    const bamboo = {
        title: '竹林の小道',
        tags: ['落ち着いた', 'やさしい'],
        genre: 'マリンバ',
        melody: ['lead'],
        bpm: 92,
        gain: 0.105,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.652, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.06, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.32, pan: 0.25, reverb: 0.35, delay: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.42, pan: 0.2, reverb: 0.22 },
            pad: { instrument: 'strings', mode: 'chords', center: 'B3', voices: 3, volume: 0.2, pan: -0.2, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.48, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, cutoff: 7000, levels: { hat: 0.4, kick: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Cmaj7 | Am7 | F | G7',
                keys: COMP,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Am7 から巡り、ストリングスが薄く支える。G7 で休憩へ
            B: {
                chords: 'Am7 | Dm7 | G7 | Cmaj7 | F | Dm7 | Em7 | G7',
                lead: `C6:6 A5:2 E5:8 | F5:4 A5:4 D6:8 | B5:6 G5:2 D5:8 | E5:4 G5:4 B5:4 C6:4 |
                       A5:6 C6:2 A5:8 | F5:4 A5:4 C6:4 A5:4 | G5:6 B5:2 E5:8 | D5:4 F5:4 B5:8`,
                keys: 'x-----x-----x---',
                pad: 'x---------------',
                bass: BASS,
                drums: { ...BEAT, hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：マリンバと太鼓を抜き、ベルがゆっくり歌う。G7 で頭の Cmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                bell: `G5:8 E5:8 | A5:12 E5:4 | F5:8 A5:8 | D5:12 G5:4 | B5:8 G5:8 | A5:12 C6:4 | D6:8 A5:8 | B5:12 D5:4`,
                keys: 'x---------------',
                pad: 'x---------------',
                bass: 'R:12 5:4'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('shisen-sho', { songs: { bamboo } });
})();
