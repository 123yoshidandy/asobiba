/**
 * ダラの BGM：砂漠の夜の市場（イ調のフリジアン・ドミナント風。笛と撥弦が歌う、ゆったりした中東・北アフリカ風のフォーク）
 * 選んだわけ：北アフリカで遊ばれてきた盤なので、砂の上に穴を掘って小石で遊ぶ昼下がりのような、乾いて落ち着いた曲
 * 笛が主題を歌い、撥弦が和音を転がし、小さな太鼓（ドゥンとテク）が拍を打つ。A' は弦が薄く敷き、B で ニ短調へ開く
 * 休憩の C は、太鼓と笛を抜き、ベルがひとりで歌う。最後は A で頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題。長い音は和音の音にする（A = イ・嬰ハ・ホ、Bb = 変ロ・ニ・ヘ、Gm = ト・変ロ・ニ）
    const CHORDS_A = 'A | Bb | A | Gm | A | Bb | Gm | A';
    const THEME = `A4:4 C#5:4 E5:6 D5:2 | F5:6 E5:2 D5:4 Bb4:4 | C#5:4 E5:4 A5:6 G5:2 | Bb5:4 A5:2 G5:2 D5:4 G5:4 |
                   A5:4 E5:4 C#5:4 E5:4 | D5:4 F5:4 Bb5:4 A5:2 F5:2 | G5:6 F5:2 D5:4 Bb4:4 | E5:4 A5:4 C#6:4 A5:4`;
    // A' の終わり：Bb へ向かう音を置いて B へ渡す
    const THEME_TURN = `A4:4 C#5:4 E5:6 D5:2 | F5:6 E5:2 D5:4 Bb4:4 | C#5:4 E5:4 A5:6 G5:2 | Bb5:4 A5:2 G5:2 D5:4 G5:4 |
                        A5:4 E5:4 C#5:4 E5:4 | D5:4 F5:4 Bb5:4 A5:2 F5:2 | G5:6 F5:2 D5:4 Bb4:4 | E5:6 C#5:2 A4:4 E5:4`;

    // B：ニ短調へ開く。A で頭へ戻る
    const CHORDS_B = 'Dm | Gm | Bb | A | Dm | Gm | Bb | A';
    const SONG_B = `D5:4 F5:4 A5:6 F5:2 | G5:4 Bb5:4 D6:6 Bb5:2 | F5:4 Bb5:4 D6:4 Bb5:4 | E5:6 C#5:2 A4:4 E5:4 |
                    A5:4 F5:4 D5:4 F5:4 | Bb5:6 A5:2 G5:4 D5:4 | D5:4 F5:4 Bb5:4 F5:4 | E5:4 A5:4 G5:2 E5:2 C#5:4`;

    // 休憩：ベルがひとりで歌う。太鼓と笛を抜く
    const CHORDS_C = 'A | A | Bb | Bb | Gm | Gm | A | A';
    const BELL_C = `A5:8 E5:8 | C#6:8 A5:8 | D6:8 Bb5:8 | F5:8 D5:8 |
                    G5:8 D5:8 | Bb5:8 G5:8 | E5:6 A5:2 C#6:4 A5:4 | A5:12 r:4`;

    // つま弾きは、和音の音を8分で転がす。ギターは、控えめにかき鳴らす
    const STRUM = 'x-------x---x---';
    const ARP = '0:2 1:2 2:2 1:2 3:2 1:2 2:2 1:2';
    const BASS = 'R:6 r:2 5:4 R:4';
    // 小さな太鼓：ドゥン（キック）とテク（リム）。8分の8のリズム（ドゥン・テク・・テク・ドゥン・・テク・）
    const DRUMS = { kick: 'x.......x.......', rim: '..x...x.....x...' };

    const market = {
        title: '砂漠の夜の市場',
        tags: ['神秘的'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 88,
        gain: 0.104,
        reverb: { seconds: 2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.55, pan: 0.05, breath: 0.06, vibrato: 9, reverb: 0.35, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.2 },
            oud: { instrument: 'pluck', mode: 'arp', from: 'A3', brightness: 0.6, volume: 0.5, pan: -0.28, reverb: 0.3, delay: 0.1 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, strum: 0.02, brightness: 0.5, gate: 0.5, volume: 0.4, pan: 0.25, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.4, pan: -0.15, attack: 0.5, release: 0.8, brightness: 0.55, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.994, release: 0.08, volume: 0.9, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 8000, levels: { rim: 0.45, kick: 0.6 } }
        },
        sections: {
            // イントロ：つま弾きから、ベースが入る。A で主題へ
            intro: {
                label: 'イントロ',
                chords: 'A | Bb | Gm | A',
                oud: ARP,
                guitar: STRUM,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                oud: ARP,
                guitar: STRUM,
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が薄く敷く。終わりで B へ向かう
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                oud: ARP,
                guitar: STRUM,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ニ短調へ開く。ドゥンを増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                oud: ARP,
                guitar: STRUM,
                strings: 'hold',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), rim: DRUMS.rim }
            },
            // 休憩：ベルがひとりで歌う。ギターは小節に1つ
            C: {
                label: '休憩',
                chords: CHORDS_C,
                bell: BELL_C,
                oud: ARP,
                guitar: 'x---------------',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('dara', { songs: { market } });
})();
