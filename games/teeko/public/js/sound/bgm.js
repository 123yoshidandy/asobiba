/**
 * ティーコの BGM：夕方のカフェのテーブルで、4つの駒を並べる。軽く弾む、ニ長調のおしゃれな曲
 * 選んだわけ：アメリカで生まれた、たった8個の駒のゲーム。盤は小さく、考えるのは一直線か正方形のことだけなので、頭を軽く回せるマリンバと、エレピの刻みで、さらりと弾ませる
 * マリンバが主題を歌い、エレピとベースが4分の拍を刻む。A' は弦が薄く敷き、B はト長調・イ調へ回って開け、休憩の C はベルがひとりで歌う。イ調（A）でニ長調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする（D = ニ・嬰ヘ・イ、Bm = ロ・ニ・嬰ヘ、G = ト・ロ・ニ、A = イ・嬰ハ・ホ、F#m = 嬰ヘ・イ・嬰ハ）
    const CHORDS_A = 'D | Bm | G | A | D | F#m | G | A';
    const THEME = `F#5:4 A5:4 D6:6 A5:2 | B5:4 F#5:4 D5:4 F#5:4 | G5:4 B5:4 D6:4 B5:4 | C#6:6 A5:2 E5:4 A5:4 |
                   D6:4 A5:4 F#5:4 A5:4 | A5:6 F#5:2 C#6:4 A5:4 | B5:4 G5:4 D5:4 G5:4 | E5:4 A5:4 C#6:4 A5:4`;
    // A' の終わり：D の頭へ向かう音を置いて B へ渡す
    const THEME_TURN = `F#5:4 A5:4 D6:6 A5:2 | B5:4 F#5:4 D5:4 F#5:4 | G5:4 B5:4 D6:4 B5:4 | C#6:6 A5:2 E5:4 A5:4 |
                        D6:4 A5:4 F#5:4 A5:4 | A5:6 F#5:2 C#6:4 A5:4 | B5:4 G5:4 D5:4 G5:4 | E5:6 C#5:2 A4:4 E5:4`;

    // B：ト長調・イ調へ回って開ける
    const CHORDS_B = 'G | A | F#m | Bm | G | A | D | A';
    const SONG_B = `D6:4 B5:4 G5:6 B5:2 | E6:4 C#6:4 A5:6 C#6:2 | C#6:4 A5:4 F#5:6 A5:2 | D6:4 B5:4 F#5:4 B5:4 |
                    B5:4 D6:4 G5:4 B5:4 | C#6:4 E6:4 A5:4 C#6:4 | D6:6 A5:2 F#5:4 A5:4 | E5:6 A5:2 C#6:4 E5:4`;

    // 休憩：ベルがひとりで歌う。弦は和音ごとに伸ばす
    const CHORDS_C = 'D | D | G | G | Bm | Bm | A | A';
    const BELL_C = `A5:8 F#5:8 | D6:8 A5:8 | B5:8 G5:8 | D6:8 B5:8 |
                    F#5:8 B5:8 | B5:8 D6:8 | C#6:8 E5:8 | A5:6 E5:2 C#5:4 E5:4`;

    // 和音の刻み（エレピ）は、裏を軽く弾ませる。ベースは根音と5度
    const KEYS = 'x-----x---x---x-';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = { kick: 'x.....x...x.....', hat: '..x...x...x...x.' };

    const cafe = {
        title: '夕方のカフェ',
        tags: ['おしゃれ', '軽快'],
        genre: 'ラウンジ',
        melody: ['lead'],
        bpm: 108,
        gain: 0.11,
        swing: 0.08,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: 0.05, reverb: 0.3, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.2 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.42, pan: -0.2, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: 0.15, attack: 0.6, release: 0.9, brightness: 0.45, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.994, release: 0.08, volume: 0.85, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { kick: 0.6, hat: 0.35 } }
        },
        sections: {
            // イントロ：エレピの刻みから、ベースが入る。A（イ調）で主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | G | Bm | A',
                keys: KEYS,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: KEYS,
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が薄く敷く。終わりで B へ向かう
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                keys: KEYS,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ト長調・イ調へ回って開ける。ハットを増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                keys: KEYS,
                strings: 'hold',
                bass: BASS,
                drums: { kick: DRUMS.kick, hat: 'x.x.x.x.x.x.x.x.' }
            },
            // 休憩：ベルがひとりで歌う。エレピは小節に1つ
            C: {
                label: '休憩',
                chords: CHORDS_C,
                bell: BELL_C,
                keys: 'x---------------',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('teeko', { songs: { cafe } });
})();
