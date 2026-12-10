/**
 * キングスコーナーの BGM：王様の角のポルカ（ハ長調の4拍子で、はじく弦が弾む）
 * 選んだわけ：4つの角に王様を迎える札遊びなので、宮廷の行進のような明るく端正な小品にした
 * はじく弦の主旋律に、弦楽器が和音を伸ばし、ベースが1拍目と3拍目を弾む。A' は低いはじく弦とドラムが加わり、
 * B は少し高い所で和音を巡る。休憩の C はフルートがゆったり歌い、弦だけが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：C | G | Am | F | C | G | F | G7
    const THEME_HEAD = `E5:4 G5:4 C6:6 B5:2 | D6:4 B5:4 G5:8 | A5:4 C6:4 E6:6 D6:2 | C6:4 A5:4 F5:8 |
                        G5:4 E5:4 G5:4 C6:4 | B5:6 A5:2 G5:4 D5:4 | A5:4 C6:4 F6:4 E6:2 D6:2`;
    const THEME = `${THEME_HEAD} | D6:4 B5:4 G5:8`;
    // A' の終わり：G5 を細かく動かして、B の A へ
    const THEME_TURN = `${THEME_HEAD} | D6:4 B5:4 G5:4 B5:4`;
    const CHORDS_A = 'C | G | Am | F | C | G | F | G7';

    // A' のはじく弦（低め）：和音の3度か5度を、ゆったり重ねる
    const SECOND = 'G4:16 | D5:16 | E5:16 | C5:16 | G4:16 | D5:16 | C5:16 | B4:16';

    const BASS = 'R:4 r:4 5:4 r:4';
    const KICK = repeat('x.......x.......', 8, '|');
    const HAT = repeat('x.x.x.x.x.x.x.x.', 8, '|');

    const corner = {
        title: '王様の角のポルカ',
        tags: ['明るい', 'おしゃれ'],
        genre: 'クラシック',
        melody: ['lead'],
        bpm: 112,
        gain: 0.2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.09 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.75, volume: 0.95, pan: -0.08, reverb: 0.25, delay: 0.08 },
            second: { instrument: 'pluck', brightness: 0.55, volume: 0.5, pan: 0.3, reverb: 0.3 },
            flute: { instrument: 'flute', volume: 0.26, pan: 0.1, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.15, attack: 0.5, release: 0.6, brightness: 0.6, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.4, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, cutoff: 6000, levels: { kick: 0.55, hat: 0.35 } }
        },
        sections: {
            // イントロ：弦とベースから。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G7',
                strings: 'hold',
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                bass: BASS
            },
            // A'：低いはじく弦が寄り添い、ドラムが入って、B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                second: SECOND,
                strings: 'hold',
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // B：少し高い所で和音を巡り、G7 で休憩へ
            B: {
                chords: 'Am | Em | F | C | Dm | Am | F | G7',
                lead: `C6:4 E6:4 A5:4 E6:4 | B5:4 E6:4 G5:4 B5:4 | A5:4 C6:4 F5:4 A5:4 | G5:4 C6:4 E6:8 |
                       D6:4 F6:4 A5:4 D6:4 | C6:4 A5:4 E5:4 A5:4 | A5:4 C6:4 F6:8 | D6:4 B5:4 G5:4 D5:4`,
                strings: 'hold',
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // 休憩：はじく弦とドラムを抜き、フルートがゆったり歌う。G7 で頭の C へ戻る
            C: {
                chords: 'C | Am | F | G | C | Am | F | G7',
                flute: 'E6:8 C6:8 | C6:8 A5:8 | A5:8 F5:8 | B5:8 D6:8 | E6:8 G5:8 | A5:8 C6:8 | F5:8 A5:8 | D6:8 B5:8',
                strings: 'hold',
                bass: 'R:8 5:8'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('kings-corner', { songs: { corner } });
})();
