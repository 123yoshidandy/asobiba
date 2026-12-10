/**
 * ヘックスの BGM：道をつなぐ、静かで考えごとに向くエレピ（イ短調で、ゆったりしたローファイ寄りのポップ）
 * 選んだわけ：石を置いて、じっくり道を読む対局。急かさずに、少しだけ切ない響きで考えに寄り添う
 * エレピが主題を歌い、はじく弦の分散和音とベースが、ゆっくり脈を打つ。A' からストリングスが薄く敷く
 * B はヘ長調（Dm7）の側へ回って明るさを足し、休憩の C はエレピとドラムを抜いて、フルートが長い音でひとり歌う。E7 でイ短調の頭へ戻る
 */
(function () {
    // A の主題（前半7小節は A' でも同じ）。長い音は和音の音か 9th にする
    const THEME_HEAD = `E5:6 A5:2 C6:4 B5:4 | A5:6 C6:2 A5:4 F5:4 | G5:4 C6:4 E6:6 D6:2 | B5:6 G5:2 D5:8 |
                        E5:6 A5:2 C6:4 E6:4 | D6:6 C6:2 A5:4 C6:4 | D6:4 A5:4 F5:4 A5:4`;
    const THEME = `${THEME_HEAD} | G#5:6 B5:2 D6:4 B5:4`;
    // A' の終わり：E7 で止めて、B の Dm7 へ
    const THEME_TURN = `${THEME_HEAD} | G#5:8 B5:4 E5:4`;
    const CHORDS_HEAD = 'Am | F | C | G | Am | F | Dm7';
    const CHORDS_A = `${CHORDS_HEAD} | E7`;

    // B：Dm7 から回って気分を変える。E7sus4 → E7 で頭へ
    const CHORDS_B = 'Dm7 | G | Cmaj7 | Am7 | Dm7 | G | Am7 | E7sus4:8 E7:8';
    const SONG_B = `F5:4 A5:4 D6:4 A5:4 | G5:4 B5:4 D6:4 B5:4 | E6:6 D6:2 B5:8 | C6:4 E6:4 C6:4 A5:4 |
                    F5:4 A5:4 D6:4 F6:4 | E6:6 D6:2 B5:4 G5:4 | A5:8 C6:4 E6:4 | D6:8 B5:4 G#5:4`;

    // 休憩：フルートがひとりで歌う。E7 で頭の Am へ戻る
    const CHORDS_C = 'Am | F | C | G | Am | F | Dm7 | E7sus4:8 E7:8';
    const FLUTE_C = `E5:8 A5:8 | F5:8 A5:8 | G5:8 C6:8 | B5:8 D6:8 |
                     C6:8 E6:8 | D6:8 A5:8 | F5:8 D5:8 | G#4:8 B4:8`;

    // 分散和音はゆっくり脈を打ち、ベースは2拍ずつ
    const ARP = '0:2 1 2 1 0:2 1 2 1';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

    const crossing = {
        title: '道をつなぐ夜',
        tags: ['静か', '考えごと'],
        genre: 'ローファイ',
        melody: ['lead'],
        bpm: 86,
        gain: 0.13,
        reverb: { seconds: 2.2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.25, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'epiano', volume: 0.6, pan: -0.06, decay: 0.7, reverb: 0.25, delay: 0.12 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.4, pan: 0.18, breath: 0.06, vibrato: 10, reverb: 0.35, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.5, pan: 0.2, brightness: 0.5, reverb: 0.28 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.34, pan: -0.2, attack: 0.6, release: 0.9, brightness: 0.5, reverb: 0.45 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.6, sustain: 0.5, release: 0.1, volume: 0.4, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.7, snare: 0.45, hat: 0.4 } }
        },
        sections: {
            // イントロ：分散和音から、ベースが入る。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | C | E7sus4:8 E7:8',
                comp: ARP,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ストリングスが薄く敷き、E7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：分散和音をゆっくりにし、ドラムを半分にする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: '0:4 2 1 3',
                strings: 'hold',
                bass: 'R:16',
                drums: { kick: 'x...............', hat: '....x.......x...' }
            },
            // 休憩：エレピを抜き、フルートがひとりで歌う
            C: {
                chords: CHORDS_C,
                flute: FLUTE_C,
                comp: '0:4 1 2 1',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('hex', { songs: { crossing } });
})();
