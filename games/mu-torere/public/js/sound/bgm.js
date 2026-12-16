/**
 * ムトレレの BGM：夜明けの浜辺（ト長調の、ゆったりしたペンタトニックの曲）
 * 選んだわけ：ニュージーランドの海辺の村で、長く遊ばれてきた小さな盤。輪の上を駒がゆっくり巡る様子に合わせて、
 * 打ち寄せる波のようなカリンバのつま弾きと、柔らかいパッドの和音で、静かに考える時間を作る
 * フルートが主題を歌い、カリンバが和音の音を転がす。A' は弦が薄く敷き、B はハ長調へ開く。休憩の C はベルがひとりで歌う
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする（G = ソ・シ・レ、Em = ミ・ソ・シ、C = ド・ミ・ソ、D = レ・嬰ヘ・ラ、Bm = シ・レ・嬰ヘ）
    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D';
    const THEME_HEAD = `B4:4 D5:4 G5:6 D5:2 | E5:4 B4:4 G5:4 E5:4 | E5:4 G5:4 C6:6 G5:2 | A5:4 F#5:4 D5:4 F#5:4 |
                        D5:4 G5:4 B5:6 G5:2 | B5:4 F#5:4 D5:4 F#5:4 | E5:4 G5:4 E5:4 C5:4`;
    const THEME = `${THEME_HEAD} | A5:6 F#5:2 D5:4 A4:4`;
    // A' の終わり：D の上で F# へ上がって B へ渡す
    const THEME_TURN = `${THEME_HEAD} | A5:6 F#5:2 D5:4 F#5:4`;

    // B：ハ長調へ開く
    const CHORDS_B = 'C | G | Am | Em | C | D | Bm | D';
    const SONG_B = `G5:4 E5:4 C5:6 E5:2 | D5:4 G5:4 B5:6 G5:2 | A5:4 E5:4 C6:6 A5:2 | B5:4 G5:4 E5:4 G5:4 |
                    E5:4 G5:4 C6:4 G5:4 | F#5:4 A5:4 D6:6 A5:2 | D6:4 B5:4 F#5:4 B5:4 | A5:6 F#5:2 D5:4 F#5:4`;

    // 休憩：ベルがひとりで歌う。長い音は和音の音にする
    const CHORDS_C = 'G | G | C | C | Em | Em | D | D';
    const BELL_C = `D6:8 B5:8 | G5:8 B5:8 | E6:8 C6:8 | G5:8 E5:8 |
                    G5:8 B5:8 | E6:8 B5:8 | A5:8 F#5:8 | D5:6 A5:2 F#5:4 A4:4`;

    // カリンバは和音の音を8分で転がす。パッドは和音を伸ばす。ベースは根音と5度
    const ARP = '0:2 1:2 2:2 1:2 3:2 1:2 2:2 1:2';
    const BASS = 'R:8 5:4 R:4';
    const DRUMS = { kick: 'x.......x.......', rim: '....x.......x...' };

    const dawn = {
        title: '夜明けの浜辺',
        tags: ['静か', '穏やか'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 84,
        gain: 0.083,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.25, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: 0.05, breath: 0.07, vibrato: 7, reverb: 0.35, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.45, delay: 0.2 },
            kal: { instrument: 'kalimba', mode: 'arp', from: 'D4', volume: 0.5, pan: -0.28, reverb: 0.35, delay: 0.15 },
            pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.36, pan: 0.2, attack: 0.7, release: 1.0, reverb: 0.45 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.26, pan: -0.15, attack: 0.6, release: 0.9, brightness: 0.45, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.994, release: 0.1, volume: 0.8, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 7000, levels: { rim: 0.4, kick: 0.55 } }
        },
        sections: {
            // イントロ：パッドとカリンバから、ベースが入る。D で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                kal: ARP,
                pad: 'hold',
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                kal: ARP,
                pad: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が薄く敷く。終わりで B へ向かう
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                kal: ARP,
                pad: 'hold',
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ハ長調へ開く。キックを増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                kal: ARP,
                pad: 'hold',
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x...x...x...x...', rim: DRUMS.rim }
            },
            // 休憩：ベルがひとりで歌う。ドラムとフルートを抜く
            C: {
                label: '休憩',
                chords: CHORDS_C,
                bell: BELL_C,
                kal: ARP,
                pad: 'hold',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('mu-torere', { songs: { dawn } });
})();
