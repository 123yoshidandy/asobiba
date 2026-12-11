/**
 * はさみ将棋の BGM：畳の間で、静かに駒を打ち合う。ゆっくり歩く、ニ短調の和風の曲
 * 選んだわけ：一手ごとにじっくり考える対局。急がせず、琴のようなはじく弦の分散和音と、尺八のようなフルートの息づかいで、静かな緊張を保つ
 * フルートが主題を歌い、はじく弦とベースが静かに刻む。B はヘ長調・ハ長調の側へ回って明るくなり、休憩の C はフルートがひとりで歌う。A7 でニ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `A4:6 D5:2 F5:8 | D5:4 F5:4 Bb5:8 | Bb4:8 D5:4 G5:4 | E5:6 C#5:2 A4:8 |
                   F5:8 A5:4 F5:4 | C6:6 A5:2 F5:8 | D5:4 G5:4 Bb5:8 | A5:6 G5:2 E5:4 C#5:4`;
    const CHORDS_A = 'Dm | Bb | Gm | A7 | Dm | F | Gm | A7';

    // B：ヘ長調・ハ長調の側へ回って、明るくなる
    const CHORDS_B = 'Bb | C | Dm | A7 | Bb | Gm | A | A7';
    const SONG_B = `D5:4 F5:4 Bb5:8 | E5:4 G5:4 C6:8 | A5:8 F5:4 D5:4 | C#5:8 E5:4 G5:4 |
                    F5:6 D5:2 Bb4:8 | G5:4 Bb5:4 D6:8 | C#6:6 A5:2 E5:8 | E5:4 G5:4 A5:8`;

    // 休憩：フルートがひとりで歌う
    const FLUTE_C = 'A5:16 | G5:8 D5:8 | F5:16 | E5:8 C#5:8';
    const CHORDS_C = 'Dm | Gm | Dm | A7';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 r:2 5:4 r:2';
    const DRUMS = { kick: 'x.......x.......', hat: '....x.......x...' };

    const koto = {
        title: '畳の間',
        tags: ['落ち着いた', '神秘的'],
        genre: '和風',
        melody: ['lead'],
        bpm: 76,
        gain: 0.11,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: -0.05, breath: 0.1, vibrato: 8, reverb: 0.4, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.6, pan: 0.2, brightness: 0.55, reverb: 0.35 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.2, attack: 0.7, release: 1.1, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：はじく弦とストリングスから、ベースが入る。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Gm | Dm | A7',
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

    Sound.register('hasami-shogi', { songs: { koto } });
})();
