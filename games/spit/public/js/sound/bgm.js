/**
 * スピット の BGM：クイック・ドロー（イ短調の、速い札さばき）
 * 選んだわけ：手が止まる間もなく札が飛ぶ速さを、軽く弾むマリンバと、8分で走るはじく弦の分散和音で出す。短調だが、重くしない
 * A は主題、A' はベルが合いの手を入れて B へ。B は Dm から始めて高く回り、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `E5:2 A5:2 C6:4 B5:2 A5:2 E5:4 | F5:2 A5:2 C6:4 A5:2 F5:2 C5:4 |
                   E5:2 G5:2 C6:4 B5:2 G5:2 E5:4 | D5:2 G5:2 B5:4 A5:2 G5:2 D5:4 |
                   E5:2 A5:2 C6:4 E6:2 D6:2 C6:4 | C6:2 A5:2 F5:4 A5:2 C6:2 A5:4 |
                   D5:2 F5:2 A5:4 G5:2 F5:2 D5:4 | E5:2 G#5:2 B5:4 D6:2 B5:2 G#5:2 B4:2`;
    // A' の終わり：E7 で止まらず、B の Dm（A5）へ上がる
    const THEME_TURN = `${THEME.slice(0, THEME.lastIndexOf('|'))}| E5:2 G#5:2 B5:4 D6:2 B5:2 G#5:2 A5:2`;
    const CHORDS_A = 'Am | F | C | G | Am | F | Dm | E7';

    // A' のベル：主題が伸ばしているところに、短く答える
    const ANSWER = 'r:12 E6:2 C6:2 | r:12 C6:4 | r:12 E6:4 | r:12 D6:4 | r:12 E6:2 D6:2 | r:12 C6:4 | r:12 F6:4 | r:16';

    // はじく弦の分散和音（8分で走る）と、ベース。ベースは根音から5度へ歩く
    const ARP = '0:2 1:2 2:2 1:2 3:2 1:2 2:2 1:2';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = {
        kick: repeat('x...x...x...x...', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const cardroom = {
        title: 'クイック・ドロー',
        tags: ['軽快', '緊張感'],
        genre: 'ライト・ロック',
        melody: ['lead'],
        bpm: 132,
        gain: 0.09,
        reverb: { seconds: 1.3, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.63, pan: -0.08, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.4, snare: 0.4 } }
        },
        sections: {
            // イントロ：分散和音とベースだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | Dm | E7',
                comp: ARP,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後で B の Dm へ上がる
            A2: {
                label: "A'",
                chords: 'Am | F | C | G | Am | F | Dm | E7',
                lead: THEME_TURN,
                bell: ANSWER,
                comp: ARP,
                bass: BASS,
                drums: BEAT
            },
            // B：Dm から始めて高く回り、E7 で休憩へ
            B: {
                chords: 'Dm | G | C | Am | Dm | E7 | Am F | E7',
                lead: `A5:4 D6:4 C6:2 A5:2 F5:4 | G5:2 B5:2 D6:4 B5:2 G5:2 D5:4 |
                       E5:2 G5:2 C6:4 E6:4 C6:4 | A5:2 C6:2 E6:4 C6:2 A5:2 E5:4 |
                       F5:2 A5:2 D6:4 C6:2 A5:2 F5:4 | G#5:2 B5:2 E6:4 D6:2 B5:2 G#5:4 |
                       A5:2 C6:2 E6:4 F5:2 A5:2 C6:4 | B5:4 G#5:4 E5:4 E5:2 B4:2`,
                comp: ARP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。分散和音は半分に。E7 で頭の Am へ戻る
            C: {
                chords: 'Am | F | C | G | Am | F | Dm | E7',
                vibes: `E5:8 A5:8 | C6:8 A5:8 | G5:8 E6:8 | D6:8 B5:8 |
                        A5:4 C6:4 E6:8 | F5:4 A5:4 C6:8 | D6:8 A5:4 F5:4 | B5:8 G#5:4 B5:4`,
                comp: '0:4 1:4 2:4 1:4',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A3: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                comp: ARP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('spit', { songs: { cardroom } });
})();
