/**
 * ラインズ・オブ・アクションの BGM：盤の上の線をたどりながら、静かに考える。イ短調のミニマルな曲
 * 選んだわけ：駒を1つにつなぐ、落ち着いて先を読むゲーム。マリンバの分散和音を細い線に見立て、ピアノが主題をゆっくり歌い、
 * 控えめなパッドとベースで静かな緊張を保つ。B はハ長調の側へ回って明るくなり、休憩の C はピアノがひとりで歌う。E の和音（属和音）でイ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `E5:6 A5:2 C6:8 | A5:8 F5:4 A5:4 | G5:6 E5:2 C5:8 | D5:8 B4:4 D5:4 |
                   E5:4 A5:4 C6:4 B5:2 A5:2 | A5:6 G5:2 F5:8 | D5:4 F5:4 A5:8 | G#5:6 B5:2 E5:8`;
    const CHORDS_A = 'Am | F | C | G | Am | F | Dm | E';

    // B：ハ長調の側へ回って、明るくなる
    const CHORDS_B = 'C | G | Am | Em | F | C | Dm | E';
    const SONG_B = `E5:4 G5:4 C6:8 | B5:6 G5:2 D5:8 | C6:4 A5:4 E5:8 | B5:8 G5:4 E5:4 |
                    A5:6 C6:2 A5:8 | G5:4 E5:4 C5:8 | F5:4 A5:4 D6:8 | B5:6 G#5:2 E5:8`;

    // 休憩：ピアノがひとりで歌う
    const LEAD_C = 'E5:16 | D5:8 A4:8 | C5:16 | B4:8 G#4:8';
    const CHORDS_C = 'Am | F | C | E';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 r:2 5:4 r:2';
    const DRUMS = { kick: 'x.......x.......', hat: '....x.......x...' };

    const lines = {
        title: '線をたどる',
        tags: ['落ち着いた', '緊張感'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 88,
        gain: 0.095,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.55, pan: -0.05, reverb: 0.35, delay: 0.15 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'C4', volume: 0.32, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.4, pan: -0.2, attack: 0.7, release: 1.1, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 1.1, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：分散和音とストリングスから、ベースが入る。E で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | Dm | E',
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
            // B：ハ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：ピアノがひとりで歌い、分散和音はゆっくり
            C: {
                chords: CHORDS_C,
                lead: LEAD_C,
                comp: '0:4 1:4 2:4 1:4',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('lines-of-action', { songs: { lines } });
})();
