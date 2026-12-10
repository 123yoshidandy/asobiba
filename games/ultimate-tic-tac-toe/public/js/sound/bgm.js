/**
 * 超三目並べの BGM：小盤をめぐる、軽やかで考えごとに向くマリンバ（ト長調で、少しはずむポップ）
 * 選んだわけ：次に打つ小盤を読み合う対局。マリンバの粒だった音が、盤の上を跳ねるように進み、ドラムは控えめにして考えを邪魔しない
 * マリンバが主題を歌い、はじく弦の分散和音とベースが脈を打つ。A' からストリングスが薄く敷く
 * B はハ長調（C）の側へ回って明るさを足し、休憩の C はマリンバとドラムを抜いて、フルートが長い音でひとり歌う。D7 でト長調の頭へ戻る
 */
(function () {
    // A の主題（前半7小節は A' でも同じ）。長い音は和音の音にする
    const THEME_HEAD = `G5:4 B5:4 D6:6 B5:2 | E6:4 D6:4 B5:4 G5:4 | E5:4 G5:4 C6:6 G5:2 | A5:4 F#5:4 D6:8 |
                        B5:4 D6:4 G6:6 D6:2 | E6:6 D6:2 B5:4 G5:4 | A5:4 C6:4 E6:4 C6:4`;
    const THEME = `${THEME_HEAD} | G5:8 F#5:4 A5:4`;
    // A' の終わり：D7 で止めて、B の C へ
    const THEME_TURN = `${THEME_HEAD} | A5:8 B5:4 D6:4`;
    const CHORDS_HEAD = 'G | Em7 | C | D | G | Em7 | Am7';
    const CHORDS_A = `${CHORDS_HEAD} | D7sus4:8 D7:8`;

    // B：C から回って気分を変える。D7sus4 → D7 で頭へ
    const CHORDS_B = 'C | G/B | Am7 | Em7 | C | G | Am7 | D7sus4:8 D7:8';
    const SONG_B = `E6:4 G6:4 E6:4 C6:4 | D6:4 B5:4 G5:4 B5:4 | C6:4 E6:4 A5:8 | G5:4 B5:4 E6:8 |
                    G6:4 E6:4 C6:4 E6:4 | D6:6 B5:2 G5:8 | A5:4 C6:4 E6:4 G6:4 | A5:8 F#5:4 D5:4`;

    // 休憩：フルートがひとりで歌う。D7 で頭の G へ戻る
    const CHORDS_C = 'G | Em7 | C | D | G | Em7 | Am7 | D7sus4:8 D7:8';
    const FLUTE_C = `B5:8 D6:8 | G5:8 B5:8 | E5:8 G5:8 | F#5:8 A5:8 |
                     B5:8 D6:8 | E6:8 G5:8 | C6:8 A5:8 | G5:8 F#5:8`;

    // 分散和音は軽くはずみ、ベースは2拍ずつ
    const ARP = '0:2 1 2 1 0:2 1 2 1';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

    const smallBoards = {
        title: '小盤をめぐる',
        tags: ['軽快', '考えごと'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 100,
        gain: 0.13,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.55, pan: -0.06, reverb: 0.25, delay: 0.12 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.4, pan: 0.18, breath: 0.06, vibrato: 10, reverb: 0.35, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.5, pan: 0.2, brightness: 0.5, reverb: 0.28 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.34, pan: -0.2, attack: 0.6, release: 0.9, brightness: 0.5, reverb: 0.45 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.6, sustain: 0.5, release: 0.1, volume: 0.4, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.7, snare: 0.45, hat: 0.4 } }
        },
        sections: {
            // イントロ：分散和音から、ベースが入る。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em7 | C | D7sus4:8 D7:8',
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
            // A'：ストリングスが薄く敷き、D7 で B へ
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
            // 休憩：マリンバを抜き、フルートがひとりで歌う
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

    Sound.register('ultimate-tic-tac-toe', { songs: { smallBoards } });
})();
