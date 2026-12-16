/**
 * アチの BGM：黄金海岸の夕暮れ（ニ長調の、軽快な西アフリカ風の曲）
 * 選んだわけ：ガーナの町の広場で、夕方に石や木の駒で遊ばれてきた小さな盤。ハイライフのように、跳ねるギターの刻みと、
 * 丸いマリンバの旋律で、軽い足取りの短い勝負を包む。拍の頭を外して刻むギター（3+3+2 の割り）と、弾むベースが推進力
 * マリンバが主題を歌い、カリンバが和音の音を転がす。A' は弦が薄く敷き、B はト長調から始まって明るく開く。休憩の C はベルがひとりで歌う
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする（D = レ・嬰ヘ・ラ、Bm = シ・レ・嬰ヘ、G = ソ・シ・レ、A = ラ・嬰ド・ミ）
    const CHORDS_A = 'D | Bm | G | A | D | Bm | G | A';
    const THEME_HEAD = `F#5:2 A5:2 D6:4 A5:2 F#5:2 D5:4 | D6:3 B5:3 F#5:2 B5:4 D6:4 | B5:2 D6:2 G5:4 B5:2 G5:2 D5:4 | E5:2 A5:2 C#6:4 A5:2 E5:2 A5:4 |
                        F#5:2 A5:2 D6:4 A5:2 F#5:2 A5:4 | D6:3 B5:3 F#5:2 D5:4 B5:4 | B5:2 G5:2 D5:4 G5:2 B5:2 D6:4`;
    const THEME = `${THEME_HEAD} | C#6:2 A5:2 E5:4 A5:6 E5:2`;
    // A' の終わり：A の上で、ループの頭の D へ向かう
    const THEME_TURN = `${THEME_HEAD} | C#6:2 A5:2 E5:4 A5:4 E5:4`;

    // B：ト長調から始めて、明るく開く
    const CHORDS_B = 'G | D | Em | A | G | D | Em | A';
    const SONG_B = `D6:3 B5:3 G5:2 B5:4 D6:4 | A5:2 F#5:2 D5:4 F#5:2 A5:2 D6:4 | B5:2 G5:2 E5:4 G5:2 B5:2 G5:4 | C#6:3 A5:3 E5:2 A5:4 C#6:4 |
                    B5:2 D6:2 B5:4 G5:2 B5:2 D6:4 | F#5:3 A5:3 D6:2 A5:4 F#5:4 | G5:2 B5:2 G5:4 E5:2 G5:2 B5:4 | E5:2 A5:2 C#6:4 A5:4 E5:4`;

    // 休憩：ベルがひとりで歌う。長い音は和音の音にする
    const CHORDS_C = 'Bm | G | D | A | Bm | G | D | A';
    const BELL_C = `B5:8 D6:8 | G5:8 B5:8 | A5:8 F#5:8 | E5:8 C#6:8 |
                    D6:8 B5:8 | B5:8 G5:8 | F#5:8 A5:8 | A5:6 E5:2 C#6:4 E5:4`;

    // ギターは和音を 3+3+2 の割りで刻む。カリンバは和音の音を8分で転がす。ベースは根音と5度を弾ませる
    const STRUM = 'x..x..x.x..x..x.';
    const ARP = '0:2 1:2 2:2 1:2 3:2 1:2 2:2 1:2';
    const BASS = 'R:3 5:3 R:2 r:1 5:2 R:3 r:2';
    const DRUMS = { kick: 'x.......x..x....', rim: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

    const dusk = {
        title: '黄金海岸の夕暮れ',
        tags: ['軽快', '明るい'],
        genre: 'ハイライフ',
        melody: ['lead'],
        bpm: 104,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: 0.05, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.2 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, strum: 0.012, volume: 0.5, pan: -0.3, reverb: 0.2 },
            kal: { instrument: 'kalimba', mode: 'arp', from: 'D4', volume: 0.26, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: -0.15, attack: 0.5, release: 0.8, brightness: 0.45, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.99, release: 0.1, volume: 0.8, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 7000, levels: { rim: 0.45, kick: 0.55, hat: 0.3 } }
        },
        sections: {
            // イントロ：ギターとカリンバから、ベースが入る。A の和音で主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | Bm | G | A',
                guitar: STRUM,
                kal: ARP,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: STRUM,
                bass: BASS,
                drums: DRUMS
            },
            // A'：カリンバと弦を足す。終わりで B へ向かう
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                guitar: STRUM,
                kal: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ト長調から始める。キックを増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                guitar: STRUM,
                kal: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x...x...x..xx...', rim: DRUMS.rim, hat: DRUMS.hat }
            },
            // 休憩：ベルがひとりで歌う。ドラムとマリンバを抜く
            C: {
                label: '休憩',
                chords: CHORDS_C,
                bell: BELL_C,
                kal: ARP,
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('achi', { songs: { dusk } });
})();
