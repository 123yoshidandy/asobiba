/**
 * 闘獣棋の BGM：密林の駆け引き。軽やかに跳ねる、イ短調の曲
 * 選んだわけ：動物たちが川と罠のあいだを探り合う対局。木琴（マリンバ）の弾む主題と、カリンバの分散和音で、少しとぼけた密林の空気を出す
 * マリンバが主題を歌い、カリンバとベースが刻む。B はヘ長調・ハ長調の側へ回って明るくなり、休憩の C は伴奏が減ってマリンバがひとりで歌う。E7 でイ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `E5:4 A5:2 G5:2 E5:4 C5:4 | A5:4 F5:4 C5:4 A4:4 | G5:4 E5:2 G5:2 C6:8 | B5:4 G5:4 D5:4 G5:4 |
                   E5:4 A5:2 G5:2 E5:4 C5:2 E5:2 | D5:4 F5:4 A5:4 F5:4 | C6:4 A5:4 F5:4 A5:4 | B5:4 G#5:4 E5:4 B4:4`;
    const CHORDS_A = 'Am | F | C | G | Am | Dm | F | E7';

    // B：ヘ長調・ハ長調の側へ回って、明るくなる
    const CHORDS_B = 'F | G | Em | Am | F | G | C | E7';
    const SONG_B = `A5:8 F5:4 C5:4 | B5:8 G5:4 D5:4 | G5:4 B5:4 E6:8 | C6:4 A5:4 E5:8 |
                    F5:4 A5:4 C6:8 | D6:4 B5:4 G5:8 | E5:4 G5:4 C6:8 | B5:6 G#5:2 E5:8`;

    // 休憩：マリンバがひとりで歌う
    const SOLO_C = 'E5:8 C5:8 | A5:16 | G5:8 E5:8 | G#5:8 B5:8';
    const CHORDS_C = 'Am | F | C | E7';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:6 r:2 5:4 r:2 R:2';
    const DRUMS = { kick: 'x.......x..x....', hat: '..x...x...x...x.' };

    const jungle = {
        title: '密林の駆け引き',
        tags: ['軽快', '神秘的'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 96,
        gain: 0.08,
        reverb: { seconds: 1.8, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.25 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.9, pan: -0.05, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'kalimba', mode: 'arp', from: 'C4', volume: 0.36, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.33, pan: -0.2, attack: 0.7, release: 1.1, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 1.0, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：カリンバとパッドから、ベースが入る。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | Am | E7',
                comp: ARP,
                strings: 'hold',
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                strings: 'hold',
                bass: BASS
            },
            // A'：ドラムを重ねて、もう一度主題を歌う
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ヘ長調・ハ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：マリンバがひとりで歌い、カリンバはゆっくり
            C: {
                chords: CHORDS_C,
                lead: SOLO_C,
                comp: '0:4 1:4 2:4 1:4',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('dou-shou-qi', { songs: { jungle } });
})();
