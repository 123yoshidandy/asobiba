/**
 * スパイト・アンド・マリス の BGM：いたずらごころ（イ短調の、ひそやかなスウィング）
 * 選んだわけ：相手の邪魔をするのが面白いゲームなので、含み笑いのようなマリンバの主題と、跳ねる裏拍で、こっそり企む感じに
 * A は主題、A' はベルが合いの手を入れて B へ。B は C から始めて明るくなり、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `A4:2 C5:2 E5:4 A5:2 G5:2 E5:4 | C5:2 E5:2 A5:4 G5:2 E5:2 C5:4 |
                   D5:2 F5:2 A5:4 F5:2 D5:2 A4:4 | F5:2 A5:2 D6:4 C6:2 A5:2 F5:4 |
                   E5:2 G#5:2 B5:4 D6:2 B5:2 G#5:4 | B5:2 D6:2 E6:4 D6:2 B5:2 G#5:4 |
                   A5:2 G5:2 E5:4 C5:2 E5:2 A4:4 | E5:2 G#5:2 B5:4 r:2 B4:2 E5:4`;
    // A' の終わり：E7 で止まらず、B の C へ上がる
    const THEME_TURN = `${THEME.slice(0, THEME.lastIndexOf('|'))}| E5:2 G#5:2 B5:4 B5:2 D6:2 E5:2 G5:2`;
    const CHORDS_A = 'Am | Am | Dm7 | Dm7 | E7 | E7 | Am | E7';

    // A' のベル：主題が伸ばしているところに、短く答える
    const ANSWER = 'r:12 C6:2 E6:2 | r:12 A5:4 | r:12 F6:4 | r:12 D6:4 | r:16 | r:16 | r:16 | r:16';

    // エレピ：裏拍を軽く刻む。ベースは根音から3度・5度へ歩く
    const COMP = 'x.....x-..x.....';
    const BASS = 'R:4 3:4 5:4 3:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const mischief = {
        title: 'いたずらごころ',
        tags: ['おしゃれ', '緊張感'],
        genre: 'スウィング',
        melody: ['lead'],
        bpm: 116,
        swing: 0.16,
        swingUnit: 2,
        gain: 0.096,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.08, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.32, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.55, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | Dm7 | E7 | E7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後で B の C へ上がる
            A2: {
                label: "A'",
                chords: 'Am | Am | Dm7 | Dm7 | E7 | E7 | Am | E7',
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：C から始めて明るくなり、E7 で休憩へ
            B: {
                chords: 'C | G | F | C | Dm7 | Am | Dm7 | E7',
                lead: `E5:4 G5:4 C6:4 G5:2 E5:2 | D5:4 G5:4 B5:4 G5:2 D5:2 |
                       C5:4 F5:4 A5:4 F5:2 C5:2 | E5:2 G5:2 C6:8 G5:2 E5:2 |
                       F5:4 A5:4 D6:4 A5:2 F5:2 | E5:4 A5:4 C6:4 A5:2 E5:2 |
                       D5:2 F5:2 A5:4 D6:4 F6:2 D6:2 | E6:4 D6:2 B5:2 G#5:4 E5:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。E7 で頭の Am へ戻る
            C: {
                chords: 'Am | F | Dm7 | E7 | Am | F | Dm7 | E7',
                vibes: `A5:8 C6:4 E6:4 | C6:8 A5:4 F5:4 | D6:8 A5:4 F5:4 | B5:8 G#5:8 |
                        E6:8 C6:4 A5:4 | A5:8 C6:8 | F5:4 A5:4 D6:8 | B5:6 G#5:2 E5:8`,
                keys: '....x-......x-..',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A3: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('spite-and-malice', { songs: { mischief } });
})();
