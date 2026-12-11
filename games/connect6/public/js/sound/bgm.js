// コネクト6の BGM：夜市の灯。台湾の夜市のにぎわいを遠くに聞きながら、盤に向かう。イ短調（Am）の軽やかな曲
// 選んだわけ：台湾で生まれたゲーム。マリンバの木の音と、はじく弦の分散和音で、屋台の灯がゆれる夜の空気を出す。2個ずつ置く、ひと呼吸おいた読み合いに合う、ゆるい跳ね（スウィング）
// マリンバが主題を歌い、はじく弦・エレピ・ベースが静かに支える。B はハ長調へ回って開け、休憩の C は主旋律がひとりで歌う。E7 でイ短調の頭へ戻る
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `E5:4 A5:4 G5:2 E5:2 C5:4 | A5:4 C6:4 A5:4 F5:4 | G5:4 E5:4 G5:4 C6:4 | D6:4 B5:4 G5:4 D5:4 |
                   C6:4 A5:2 E5:2 A5:8 | A5:2 G5:2 F5:4 C5:4 A4:4 | D5:4 F5:4 A5:4 F5:4 | B5:4 G#5:4 E5:4 B4:4`;
    const CHORDS_A = 'Am | F | C | G | Am | F | Dm | E7';

    // B：ハ長調へ回って、開ける
    const CHORDS_B = 'C | G | Am | Em | F | C | Dm | G7';
    const SONG_B = `E5:4 G5:4 C6:4 G5:4 | B5:4 D6:4 B5:4 G5:4 | A5:4 C6:4 A5:4 E5:4 | G5:4 B5:4 G5:4 E5:4 |
                    A5:4 F5:4 C6:4 A5:4 | G5:4 E5:4 C5:4 E5:4 | F5:4 A5:4 D6:4 A5:4 | B5:8 D6:4 G5:4`;

    // 休憩：主旋律がひとりで歌う
    const LEAD_C = 'E5:16 | C5:8 A4:8 | G5:16 | B4:8 G#4:8';
    const CHORDS_C = 'Am | F | C | E7';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 r:2 5:4 r:2';
    const DRUMS = { kick: 'x.......x.x.....', hat: 'x.x.x.x.x.x.x.x.' };

    const nightmarket = {
        title: '夜市の灯',
        tags: ['軽快', '落ち着いた'],
        genre: '夜市',
        melody: ['lead'],
        bpm: 92,
        gain: 0.11,
        swing: 0.1,
        swingUnit: 2,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2800, reverb: 0.3 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.05, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.5, pan: 0.2, brightness: 0.6, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.2, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：はじく弦とエレピから、ベースが入る。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | C | E7',
                comp: ARP,
                keys: 'hold',
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                keys: 'hold',
                bass: BASS
            },
            // A'：ドラムを重ねて、もう一度主題を歌う
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                keys: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ハ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                keys: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：主旋律がひとりで歌い、はじく弦はゆっくり
            C: {
                chords: CHORDS_C,
                lead: LEAD_C,
                comp: '0:4 1:4 2:4 1:4',
                keys: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('connect6', { songs: { nightmarket } });
})();
