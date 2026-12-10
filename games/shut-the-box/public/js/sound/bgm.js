/**
 * シャット・ザ・ボックスの BGM：酒場のポルカ（ハ長調で、跳ねるように）
 * 選んだわけ：船乗りが酒場で遊んだ木の箱のゲームに、足を鳴らすポルカ
 * ベースが1・3拍、和音が2・4拍で「ズン・チャ」と刻み、マリンバが主題を歌う
 * B は二短調の和音から開き、アコーディオンの伸ばしで厚くする。休憩の C はドラムを抜いて、ピアノが長い音で歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（前半7小節は A' でも同じ）
    const THEME_HEAD = `E5:2 G5:2 C6:4 B5:2 A5:2 G5:4 | A5:4 E5:4 C5:4 E5:4 | F5:2 A5:2 C6:4 A5:4 F5:4 | G5:6 D5:2 B4:4 D5:4 |
                        E5:2 G5:2 C6:4 D6:2 E6:2 D6:4 | C6:4 A5:4 E5:4 A5:4 | F5:4 A5:4 G5:4 F5:4`;
    const THEME = `${THEME_HEAD} | G5:6 F5:2 D5:8`;
    const CHORDS_A = 'C | Am | F | G | C | Am | F | G';

    // 対旋律：主題が伸ばしている所に、ベルが答える
    const BELL_A = 'r:16 | r:8 E6:2 C6:2 A5:4 | r:16 | r:8 B5:2 D6:2 G6:4 | r:16 | r:8 E6:2 C6:2 A5:4 | r:16 | r:8 D6:2 B5:2 G5:4';

    const CHORDS_B = 'Dm | G | C | Am | Dm | G | C | G';
    const SONG_B = `F5:4 A5:4 D6:4 A5:4 | G5:4 B5:4 D6:4 B5:4 | E5:4 G5:4 C6:8 | C6:4 B5:4 A5:8 |
                    D6:4 F6:4 E6:4 D6:4 | B5:4 D6:4 B5:8 | C6:6 B5:2 G5:4 E5:4 | D5:4 G5:4 B5:4 D6:2 B5:2`;

    // 休憩：ピアノが長い音で歌う
    const CHORDS_C = 'Am | F | C | G | Am | F | G | G';
    const PIANO_C = `E5:8 A5:8 | C6:8 A5:8 | G5:8 E5:8 | D5:8 B4:8 |
                     E5:8 A5:8 | F5:8 C6:8 | B5:8 D6:8 | G5:12 r:4`;

    // ポルカの刻み：和音は2・4拍
    const CHORD_HIT = '....x.......x...';
    const BASS = 'R:4 5:4 R:4 5:4';

    const KICK = 'x.......x.......';
    const SNARE = '....x.......x...';
    const HAT = 'x.x.x.x.x.x.x.x.';
    const DRUMS = { kick: repeat(KICK, 8, '|'), snare: repeat(SNARE, 8, '|'), hat: repeat(HAT, 8, '|') };
    // 最後の小節でスネアを細かく打って、次の区間へ
    const DRUMS_FILL = {
        kick: repeat(KICK, 7, '|') + '|x.......x.......',
        snare: repeat(SNARE, 7, '|') + '|....x...x.x.x.x.',
        hat: repeat(HAT, 7, '|') + '|x.x.x.x.........'
    };

    const tavern = {
        title: '酒場のポルカ',
        tags: ['軽快', '明るい'],
        genre: 'フォーク・ポルカ',
        melody: ['lead'],
        bpm: 120,
        gain: 0.125,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.08, decay: 0.6, reverb: 0.15, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.35, pan: 0.3, reverb: 0.3, delay: 0.2 },
            // 休憩で歌うピアノ
            solo: { instrument: 'piano', volume: 0.7, pan: -0.05, decay: 0.8, brightness: 0.8, reverb: 0.25, delay: 0.15 },
            // 2・4拍の和音
            comp: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, strum: 0.005, brightness: 0.55, gate: 0.45, volume: 0.5, pan: 0.25, reverb: 0.15 },
            // 伸ばすアコーディオン：B と休憩で
            hold: { instrument: 'accordion', mode: 'chords', center: 'D4', voices: 3, vibrato: 4, volume: 0.35, pan: -0.2, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, cutoff: 500, decay: 0.2, sustain: 0.3, release: 0.05, volume: 1.6, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, cutoff: 7000, levels: { kick: 0.8, snare: 0.5, hat: 0.35, rim: 0.5 } }
        },
        sections: {
            // イントロ：和音とベースだけ。G で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G',
                comp: CHORD_HIT,
                bass: BASS,
                drums: { kick: repeat(KICK, 4, '|'), hat: repeat(HAT, 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: CHORD_HIT,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ベルが答える
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                bell: BELL_A,
                comp: CHORD_HIT,
                bass: BASS,
                drums: DRUMS_FILL
            },
            // B：アコーディオンの伸ばしで厚くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: CHORD_HIT,
                hold: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // 休憩：ドラムを抜いて、ピアノが長い音で歌う
            C: {
                chords: CHORDS_C,
                solo: PIANO_C,
                hold: 'hold',
                bass: 'R:8 5:8',
                drums: {
                    kick: repeat('x...............', 8, '|'),
                    hat: repeat('x...x...x...x...', 8, '|')
                }
            },
            // 最後の A：ベルの合いの手つき。ループの頭へ戻る
            A3: {
                label: 'A',
                chords: CHORDS_A,
                lead: THEME,
                bell: BELL_A,
                comp: CHORD_HIT,
                bass: BASS,
                drums: DRUMS_FILL
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('shut-the-box', { songs: { tavern } });
})();
