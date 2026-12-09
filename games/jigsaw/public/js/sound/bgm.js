/**
 * ジグソーパズルの BGM：ひだまりの午後（ヘ長調・ピアノとカリンバの穏やかな曲）
 * 選んだわけ：ピースを1枚ずつ見比べて、長い時間ゆっくり向き合うゲームなので、拍を主張しない、やわらかい音色の曲にした
 * A は主題、A' はフルートが合いの手を入れる。B は Dm から巡って、ストリングスが支える。休憩の C はピアノを抜いて、カリンバだけが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Fmaj7 | Dm7 | Bbmaj7 | C7 | Am7 | Dm7 | Gm7 | C7';
    // 主題（8小節）。長い音は和音の音に置く
    const THEME_HEAD = `A5:4 C6:4 F6:6 E6:2 | D6:4 C6:4 A5:8 | D6:4 F6:4 Bb5:8 | G6:6 E6:2 C6:8 |
                        E6:4 C6:4 A5:4 C6:4 | A5:4 D6:4 F6:8 | G6:4 F6:4 D6:4 Bb5:4`;
    const THEME = `${THEME_HEAD} | C6:8 G5:4 E5:4`;
    // A' の終わり：C から D・E へ上がって、頭の F へ
    const THEME_TURN = `${THEME_HEAD} | C6:8 D6:4 E6:4`;
    // A' の合いの手：ピアノが伸ばしている小節の後ろで、短く答える
    const ANSWER = `r:16 | r:8 A6:4 F6:4 | r:16 | r:8 E6:4 G6:4 | r:16 | r:8 A6:4 D6:4 | r:16 | r:16`;

    const COMP = 'x-------x---x---';
    const BASS = 'R:8 5:4 R:4';
    const BEAT = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('....o.......o...', 8, '|') };

    const afternoon = {
        title: 'ひだまりの午後',
        tags: ['落ち着いた', 'やさしい'],
        genre: 'ピアノ',
        melody: ['lead'],
        bpm: 88,
        gain: 0.105,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.682, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.72, pan: -0.06, reverb: 0.25, delay: 0.1 },
            flute: { instrument: 'flute', volume: 0.3, pan: 0.25, reverb: 0.35, delay: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.4, pan: 0.2, reverb: 0.22 },
            pad: { instrument: 'strings', mode: 'chords', center: 'B3', voices: 3, volume: 0.2, pan: -0.2, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.48, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, cutoff: 7000, levels: { hat: 0.4, kick: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Fmaj7 | Dm7 | Bbmaj7 | C7',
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
            // A'：フルートが合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                flute: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：Dm から巡り、ストリングスが薄く支える。C7 で休憩へ
            B: {
                chords: 'Dm7 | Gm7 | C7 | Fmaj7 | Bbmaj7 | Gm7 | Am7 | C7',
                lead: `F6:6 D6:2 A5:8 | Bb5:4 D6:4 G6:8 | E6:6 C6:2 G5:8 | A5:4 C6:4 E6:4 F6:4 |
                       D6:6 F6:2 D6:8 | Bb5:4 D6:4 F6:4 D6:4 | C6:6 E6:2 A5:8 | G5:4 Bb5:4 E6:8`,
                keys: 'x-----x-----x---',
                pad: 'x---------------',
                bass: BASS,
                drums: { ...BEAT, hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：ピアノと太鼓を抜き、フルートがゆっくり歌う。C7 で頭の Fmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                flute: `C6:8 A5:8 | D6:12 A5:4 | Bb5:8 D6:8 | G5:12 C6:4 | E6:8 C6:8 | D6:12 F6:4 | G6:8 D6:8 | E6:12 G5:4`,
                keys: 'x---------------',
                pad: 'x---------------',
                bass: 'R:12 5:4'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('jigsaw', { songs: { afternoon } });
})();
