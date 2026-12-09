/**
 * フリーセルの BGM：静かな書斎（ト長調・ゆっくりしたピアノ）
 * 選んだわけ：先の手を読みながら1人でじっくり考えるゲームなので、急がせず、考えの邪魔をしない穏やかな曲
 * A は主題、A' はベルが合いの手を入れて B へ。B は Cmaj7 から巡ってストリングスが支え、休憩の C はピアノを抜いてベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Gmaj7 | Bm7 | Cmaj7 | D7 | Em7 | Cmaj7 | Am7 | D7';
    // 主題（8小節）。長い音は和音の音か 9th に置く
    const THEME_HEAD = `B4:4 D5:4 F#5:6 E5:2 | D5:6 F#5:2 A5:8 | G5:4 E5:4 B4:6 C5:2 | A4:8 C5:4 D5:4 |
                        E5:4 G5:4 B5:6 A5:2 | G5:6 E5:2 D5:8 | C5:4 E5:4 G5:6 E5:2`;
    const THEME = `${THEME_HEAD} | F#5:6 E5:2 D5:4 A4:4`;
    // A' の終わり：F# から A へ上がって、B の Cmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | F#5:8 A5:8`;
    // A' の合いの手：ピアノが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:8 D6:4 B5:4 | r:16 | r:8 F#5:4 A5:4 | r:16 | r:8 B5:4 G5:4 | r:16 | r:16`;

    const COMP = 'x-------x---x---';
    const BASS = 'R:8 5:4 R:4';
    const BEAT = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('....o.......o...', 8, '|') };

    const study = {
        title: '静かな書斎',
        tags: ['落ち着いた', 'やさしい'],
        genre: 'ピアノ',
        melody: ['lead'],
        bpm: 84,
        gain: 0.105,
        reverb: { seconds: 2.2, tone: 0.45 },
        delay: { time: 0.714, feedback: 0.18, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.06, decay: 0.85, brightness: 0.75, reverb: 0.25, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.34, pan: 0.25, reverb: 0.35, delay: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.44, pan: 0.2, reverb: 0.22 },
            pad: { instrument: 'strings', mode: 'chords', center: 'B3', voices: 3, volume: 0.2, pan: -0.2, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.48, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, cutoff: 7000, levels: { hat: 0.4, kick: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Gmaj7 | Em7 | Am7 | D7',
                keys: COMP,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Cmaj7 から巡り、ストリングスが薄く支える。D7 で休憩へ
            B: {
                chords: 'Cmaj7 | D7 | Bm7 | Em7 | Cmaj7 | D7 | Gmaj7 | D7',
                lead: `E5:6 G5:2 B5:8 | A5:6 F#5:2 D5:8 | D5:4 F#5:4 B5:8 | G5:6 F#5:2 E5:8 |
                       E5:4 G5:4 B5:4 G5:4 | A5:8 F#5:4 E5:4 | D5:6 B4:2 F#5:8 | E5:4 F#5:4 A5:8`,
                keys: 'x-----x-----x---',
                pad: 'x---------------',
                bass: BASS,
                drums: { ...BEAT, hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：ピアノと太鼓を抜き、ベルがゆっくり歌う。D7 で頭の Gmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                bell: `B5:8 F#5:8 | A5:12 F#5:4 | G5:8 E5:8 | F#5:12 A5:4 | G5:8 B5:8 | E5:12 G5:4 | E5:8 C6:8 | A5:8 F#5:8`,
                keys: 'x---------------',
                pad: 'x---------------',
                bass: 'R:12 5:4'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('freecell', { songs: { study } });
})();
