/**
 * コナネの BGM：浜辺で、波の音を聞きながら石を打つ。ゆったり揺れる、ハ長調の南国の曲
 * 選んだわけ：ハワイの古い盤ゲーム。ウクレレのようなはじく弦の分散和音と、風のようなフルートで、のんびりした明るさを出す。駒を飛ばす短い応酬の合間に、息をつける空気
 * フルートが主題を歌い、はじく弦とベースが静かに揺れる。B はヘ長調・ト長調へ回って開け、休憩の C はフルートがひとりで歌う。G7 でハ長調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `E5:6 G5:2 C6:8 | A5:4 C6:4 E5:8 | F5:6 A5:2 C6:8 | B5:4 D6:4 G5:8 |
                   G5:4 E5:4 C5:8 | C5:6 E5:2 A5:8 | D5:4 F5:4 A5:8 | B4:4 D5:4 G5:8`;
    const CHORDS_A = 'C | Am | F | G7 | C | Am | Dm | G7';

    // B：ヘ長調・ト長調へ回って、開ける
    const CHORDS_B = 'F | G | Em | Am | F | G | C | G7';
    const SONG_B = `A5:8 C6:8 | B5:8 D6:8 | G5:8 B5:8 | E5:4 A5:4 C6:8 |
                    A5:8 F5:8 | D5:8 G5:8 | E5:8 C5:8 | B4:8 D5:8`;

    // 休憩：フルートがひとりで歌う
    const FLUTE_C = 'E5:16 | D5:8 B4:8 | C5:16 | B4:8 D5:8';
    const CHORDS_C = 'C | G | C | G7';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 r:2 5:4 r:2';
    const DRUMS = { kick: 'x.......x.......', hat: '....x.......x...' };

    const lagoon = {
        title: '浜辺の石',
        tags: ['のんびり', '明るい'],
        genre: '南国',
        melody: ['lead'],
        bpm: 84,
        gain: 0.11,
        reverb: { seconds: 2.0, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: -0.05, breath: 0.12, vibrato: 6, reverb: 0.4, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.6, pan: 0.2, brightness: 0.6, reverb: 0.35 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.2, attack: 0.7, release: 1.1, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：はじく弦とストリングスから、ベースが入る。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G7',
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
            // B：ヘ長調・ト長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：フルートがひとりで歌い、はじく弦はゆっくり
            C: {
                chords: CHORDS_C,
                lead: FLUTE_C,
                comp: '0:4 1:4 2:4 1:4',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('konane', { songs: { lagoon } });
})();
