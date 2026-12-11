/**
 * スラカルタの BGM：盤の隅のループをめぐる。ホ短調のミニマルな曲
 * 選んだわけ：輪の上を滑る駒を、止まらずに回り続ける分散和音（マリンバ）に見立てる。ピアノが主題をゆっくり歌い、
 * 控えめなパッドとベースで静かな緊張を保つ。B はト長調の側へ回って明るくなり、休憩の C はピアノがひとりで歌う。B の和音（属和音）でホ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `B4:6 E5:2 G5:8 | E5:8 C5:4 E5:4 | D5:6 B4:2 G4:8 | A4:8 F#4:4 A4:4 |
                   B4:4 E5:4 G5:4 F#5:2 E5:2 | E5:6 D5:2 C5:8 | A4:4 C5:4 E5:8 | D#5:6 F#5:2 B4:8`;
    const CHORDS_A = 'Em | C | G | D | Em | C | Am | B';

    // B：ト長調の側へ回って、明るくなる
    const CHORDS_B = 'G | D | Em | Bm | C | G | Am | B';
    const SONG_B = `B4:4 D5:4 G5:8 | F#5:6 D5:2 A4:8 | G5:4 E5:4 B4:8 | F#5:8 D5:4 B4:4 |
                    E5:6 G5:2 E5:8 | D5:4 B4:4 G4:8 | C5:4 E5:4 A5:8 | F#5:6 D#5:2 B4:8`;

    // 休憩：ピアノがひとりで歌う
    const LEAD_C = 'B4:16 | A4:8 E4:8 | G4:16 | F#4:8 D#4:8';
    const CHORDS_C = 'Em | C | G | B';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 r:2 5:4 r:2';
    const DRUMS = { kick: 'x.......x.......', hat: '....x.......x...' };

    const loops = {
        title: 'ループをめぐる',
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
                chords: 'Em | C | Am | B',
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

    Sound.register('surakarta', { songs: { loops } });
})();
