/**
 * シャンチーの BGM：河をはさんで向き合う、静かな五音音階の曲（ニ長調の五音音階を土台に、箏のようなはじく弦と笛）
 * 選んだわけ：盤の上で将を囲い込む、先を読む静かな勝負。急がず、でも張りつめない。箏に似たはじく弦が分散和音で流れ、笛が主題を歌う
 * A は笛が歌い、A' は弦が薄く敷く。B はロ短調の側へ陰って緊張し、休憩の C は笛だけが長い音で歌う。A7 でニ長調の頭へ戻る
 */
(function () {
    // A の主題：長い音は和音の構成音（9度は短く）にする
    const THEME = `A5:4 F#5:4 D5:4 F#5:4 | B5:6 A5:2 F#5:8 | D5:4 G5:4 B5:6 A5:2 | E5:4 A5:8 B5:4 |
                   D6:8 A5:4 F#5:4 | G5:4 B5:4 D6:4 B5:4 | A5:6 B5:2 A5:4 E5:4 | C#6:8 A5:8`;
    const THEME_TURN = `A5:4 F#5:4 D5:4 F#5:4 | B5:6 A5:2 F#5:8 | D5:4 G5:4 B5:6 A5:2 | E5:4 A5:8 B5:4 |
                        D6:8 A5:4 F#5:4 | G5:4 B5:4 D6:4 B5:4 | A5:4 C#6:4 E5:4 A5:4 | C#6:12 E5:4`;
    const CHORDS_A = 'D | Bm | G | A | D | G | A | A7';

    // B：ロ短調の側へ陰る
    const CHORDS_B = 'Bm | G | D | F#m | Bm | G | A | A7';
    const SONG_B = `D6:4 B5:4 F#5:8 | B5:4 D6:4 G5:8 | A5:6 F#5:2 D5:8 | A5:4 C#6:4 F#5:8 |
                    D6:8 B5:4 F#5:4 | B5:4 G5:4 D5:8 | E5:4 A5:4 C#6:4 A5:4 | C#6:8 E5:8`;

    // 休憩：笛がひとりで歌う
    const CHORDS_C = 'D | Bm | G | A | D | Bm | G | A7';
    const FLUTE_C = `A5:8 F#5:8 | D6:8 B5:8 | B5:8 G5:8 | E5:8 A5:8 |
                     F#5:8 A5:8 | B5:8 F#5:8 | D5:8 B5:8 | C#6:8 E5:8`;

    // はじく弦は分散和音で流れ、ベースは拍の頭をそっと刻む
    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:6 r:2 5:4 R:4';
    const DRUMS = { kick: 'x.......x.......', snare: '........x.......' };

    const river = {
        title: '河をはさんで',
        tags: ['落ち着いた', '神秘的'],
        genre: '五音音階',
        melody: ['lead'],
        bpm: 84,
        gain: 0.13,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.42, pan: 0.1, breath: 0.07, vibrato: 12, reverb: 0.35, delay: 0.18 },
            zheng: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.5, pan: -0.2, brightness: 0.75, reverb: 0.3, delay: 0.1 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: 0.15, attack: 0.6, release: 1, brightness: 0.45, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.3, levels: { kick: 0.7, snare: 0.35 } }
        },
        sections: {
            // イントロ：はじく弦だけが流れ、A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | Bm | G | A7',
                zheng: ARP,
                bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                zheng: ARP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が薄く敷き、A7 の手前で少し盛り上がる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                zheng: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：陰って、ドラムを減らす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                zheng: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：はじく弦をゆっくりにし、笛が長い音で歌う
            C: {
                chords: CHORDS_C,
                lead: FLUTE_C,
                zheng: '0:4 1:4 2:4 1:4',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('xiangqi', { songs: { river } });
})();
