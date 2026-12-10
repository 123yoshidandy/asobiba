/**
 * ウィストの BGM：クラブのガヴォット（バロック風・ト長調の4拍子で、はじく弦が歌う）
 * 選んだわけ：十八世紀の英国の社交クラブで愛された札遊びに、チェンバロ風の端正な舞曲
 * はじく弦の主旋律に、弦楽器が和音を伸ばし、ベースが1拍目と3拍目を弾む。A' は小さなドラムが加わり、
 * B は少し高い所で和音を巡る。休憩の C はフルートがゆったり歌い、弦だけが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：G | D | Em | C | G | Am7 | D7 | G
    const THEME_HEAD = `G5:4 B5:4 D6:4 B5:4 | A5:4 F#5:4 A5:4 D6:4 | G5:4 B5:4 E6:4 B5:4 | C6:4 G5:4 E5:4 G5:4 |
                        B5:4 D6:4 B5:4 G5:4 | A5:4 C6:4 E6:4 C6:4 | D6:4 C6:4 A5:4 F#5:4`;
    const THEME = `${THEME_HEAD} | G5:12 r:4`;
    // A' の終わり：D6 で伸ばして、B の C へ
    const THEME_TURN = `${THEME_HEAD} | G5:4 B5:4 D6:8`;
    const CHORDS_A = 'G | D | Em | C | G | Am7 | D7 | G';

    // A' のはじく弦（低め）：和音の3度か5度を、ゆったり重ねる
    const SECOND = 'D5:16 | A4:16 | G4:16 | E5:16 | D5:16 | E5:16 | A4:16 | D5:16';

    const BASS = 'R:4 r:4 5:4 r:4';
    const KICK = repeat('x.......x.......', 8, '|');
    const HAT = repeat('x.x.x.x.x.x.x.x.', 8, '|');

    // ガヴォット：はじく弦の主旋律に、弦楽器と小さなドラム
    const gavotte = {
        title: 'クラブのガヴォット',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'クラシック',
        melody: ['lead'],
        bpm: 104,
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
            // イントロ：弦とベースから。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D7',
                strings: 'hold',
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                bass: BASS
            },
            // A'：はじく弦の低いパートが寄り添い、ドラムが入って、B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                second: SECOND,
                strings: 'hold',
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // B：少し高い所で和音を巡り、D7 で休憩へ
            B: {
                chords: 'C | G | Am7 | D7 | Em | Bm | C | D7',
                lead: `E6:4 C6:4 G5:4 C6:4 | D6:4 B5:4 G5:4 B5:4 | C6:4 E6:4 A5:4 C6:4 | A5:4 F#5:4 D5:4 F#5:4 |
                       E6:4 B5:4 G5:4 B5:4 | F#5:4 B5:4 D6:4 B5:4 | E5:4 G5:4 C6:4 E6:4 | D6:8 A5:4 F#5:4`,
                strings: 'hold',
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // 休憩：はじく弦とドラムを抜き、フルートがゆったり歌う。D7 で頭の G へ戻る
            C: {
                chords: 'G | D | Em | C | G | D | C | D7',
                flute: 'D6:8 B5:8 | A5:8 F#5:8 | G5:8 B5:8 | E6:8 G5:8 | B5:8 D6:8 | A5:8 D6:8 | C6:8 E6:8 | A5:4 C6:4 D6:8',
                strings: 'hold',
                bass: 'R:8 5:8'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('whist', { songs: { gavotte } });
})();
