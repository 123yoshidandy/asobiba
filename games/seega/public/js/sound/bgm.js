/**
 * セーガの BGM：砂漠の夕暮れ、石の卓に並べた駒。イ短調に、和声的短音階の嬰ト（E の和音の長3度）を混ぜた、ゆったりした曲
 * 選んだわけ：エジプトで数千年前から遊ばれてきたゲーム。小石や木片を砂の盤に並べ、はさんで取る静かな勝負なので、フルートが主題を歌い、カリンバの刻みと弦が砂の風のように支える
 * フルートが主題を歌い、カリンバとベースが拍を刻む。A' は弦が薄く敷き、B はハ長調・ト長調へ明るく開け、休憩の C はベルがひとりで歌う。最後の E でイ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする（Am = イ・ハ・ホ、F = ヘ・イ・ハ、E = ホ・嬰ト・ロ、Dm = ニ・ヘ・イ）
    const CHORDS_A = 'Am | Am | F | E | Am | Dm | E | Am';
    const THEME = `E5:4 A5:4 C6:6 B5:2 | A5:4 E5:4 C5:4 E5:4 | F5:4 A5:4 C6:4 A5:4 | B5:6 G#5:2 E5:4 G#5:4 |
                   C6:4 E6:4 C6:4 A5:4 | D6:4 A5:4 F5:4 A5:4 | G#5:4 B5:4 E6:4 B5:4 | A5:6 E5:2 A4:4 C5:4`;
    // A' の終わり：E の和音から B へ渡す
    const THEME_TURN = `E5:4 A5:4 C6:6 B5:2 | A5:4 E5:4 C5:4 E5:4 | F5:4 A5:4 C6:4 A5:4 | B5:6 G#5:2 E5:4 G#5:4 |
                        C6:4 E6:4 C6:4 A5:4 | D6:4 A5:4 F5:4 A5:4 | G#5:4 B5:4 E6:4 B5:4 | E6:6 B5:2 G#5:4 B5:4`;

    // B：ハ長調・ト長調へ回って明るく開ける
    const CHORDS_B = 'C | G | Am | E | F | C | Dm | E';
    const SONG_B = `E6:4 C6:4 G5:6 C6:2 | D6:4 B5:4 G5:6 B5:2 | C6:4 A5:4 E5:6 A5:2 | B5:4 G#5:4 E5:4 G#5:4 |
                    A5:4 C6:4 F6:4 C6:4 | E6:6 C6:2 G5:4 C6:4 | D6:4 F6:4 A5:4 D6:4 | B5:6 G#5:2 E5:4 B4:4`;

    // 休憩：ベルがひとりで歌う。弦は和音ごとに伸ばす
    const CHORDS_C = 'Am | Am | F | F | Dm | E | Am | E';
    const BELL_C = `E5:8 C5:8 | A5:8 E5:8 | C6:8 A5:8 | F5:8 C6:8 |
                    D6:8 A5:8 | G#5:8 B5:8 | C6:8 E5:8 | B5:6 G#5:2 E5:4 G#5:4`;

    // 和音の刻み（カリンバ）は、拍の間をあけて弾く。ベースは根音と5度
    const KEYS = 'x--x--x---x-x---';
    const BASS = 'R:4 5:2 R:2 R:4 5:4';
    const DRUMS = { kick: 'x.....x.x.......', hat: '..x...x...x...x.' };

    const dusk = {
        title: '砂漠の夕暮れ',
        tags: ['異国', 'ゆったり'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 92,
        gain: 0.078,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.65, feedback: 0.22, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.55, pan: 0.05, breath: 0.12, vibrato: 5, reverb: 0.4, delay: 0.15 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.45, delay: 0.2 },
            keys: { instrument: 'kalimba', mode: 'chords', center: 'A4', voices: 3, volume: 0.5, pan: -0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: 0.15, attack: 0.7, release: 1.0, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.994, release: 0.1, volume: 0.85, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.6, hat: 0.3 } }
        },
        sections: {
            // イントロ：カリンバの刻みから、ベースが入る。A（イ短調）で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | E | E',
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
            // B：ハ長調・ト長調へ回って明るく開ける。ハットを増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                keys: KEYS,
                strings: 'hold',
                bass: BASS,
                drums: { kick: DRUMS.kick, hat: 'x.x.x.x.x.x.x.x.' }
            },
            // 休憩：ベルがひとりで歌う。カリンバは小節に1つ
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

    Sound.register('seega', { songs: { dusk } });
})();
