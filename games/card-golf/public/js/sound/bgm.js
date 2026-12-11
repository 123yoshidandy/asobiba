/**
 * カードゴルフ の BGM：フェアウェイの朝（ト長調の、のんびりしたシャッフル）
 * 選んだわけ：朝のゴルフ場を、ゆっくり歩いて打っていく感じ。ピアノの主題に、ギターふうのエレピの刻みと、やわらかいシャッフルのブラシ
 * A は主題、A' はベルが合いの手を入れて B へ。B は C（ハ長調）から始めて巡り、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `B4:4 D5:4 G5:4 F#5:2 E5:2 | E5:4 G5:4 B5:4 A5:2 G5:2 |
                   A4:4 C5:4 E5:4 D5:2 C5:2 | F#5:4 A5:4 D6:4 C6:2 A5:2 |
                   B5:4 G5:4 D5:4 G5:4 | D6:4 B5:4 G5:4 E5:4 |
                   C6:4 A5:4 F#5:4 A5:4 | G5:12 r:2 F#5:2`;
    // A' の終わり：G で止まらず、B の C へ上がる
    const THEME_TURN = `${THEME.slice(0, THEME.lastIndexOf('|'))}| G5:8 B5:4 C6:4`;
    const CHORDS_A = 'G | Em7 | Am7 | D7 | G | Bm7 Em7 | Am7 D7 | G';

    // A' のベル：主題が伸ばしているところに、短く答える
    const ANSWER = 'r:12 D6:2 G6:2 | r:12 B5:4 | r:12 E6:4 | r:12 C6:4 | r:16 | r:16 | r:16 | r:16';

    // エレピ：裏拍を軽く刻む。ベースは根音から3度・5度へ歩く
    const COMP = 'x.....x-..x.....';
    const BASS = 'R:4 5:4 3:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x..x.xx..x.xx.x.', 8, '|')
    };

    const fairway = {
        title: 'フェアウェイの朝',
        tags: ['のんびり', '明るい'],
        genre: 'シャッフル',
        melody: ['lead'],
        bpm: 98,
        swing: 0.2,
        swingUnit: 2,
        gain: 0.09,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.64, pan: -0.08, decay: 0.7, brightness: 0.8, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.55, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.4, snare: 0.35 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em7 | Am7 | D7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('x..x.xx..x.xx.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後で B の C へ上がる
            A2: {
                label: "A'",
                chords: 'G | Em7 | Am7 | D7 | G | Bm7 Em7 | Am7 D7 | G D7',
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：C から始めて巡り、D7 で休憩へ
            B: {
                chords: 'C | Cm | G | E7 | Am7 | D7 | G Em7 | Am7 D7',
                lead: `E5:4 G5:4 C6:4 B5:2 G5:2 | G5:4 Eb5:4 C5:4 G5:4 |
                       B5:4 D6:4 G6:4 F#6:2 D6:2 | E6:4 G#5:4 B5:4 D6:4 |
                       C6:4 A5:4 E5:4 G5:4 | F#5:4 A5:4 C6:4 A5:4 |
                       B5:4 G5:4 E5:4 G5:4 | A5:4 C6:4 F#5:2 A5:2 D5:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。D7 で頭の G へ戻る
            C: {
                chords: 'Gmaj7 | Em7 | Am7 | D7 | Gmaj7 | Em7 | Am7 | D7',
                vibes: `B5:6 G5:2 D5:8 | G5:6 E5:2 B4:8 | C6:6 A5:2 E5:8 | F#5:8 A5:4 r:4 |
                        D6:4 B5:4 G5:8 | B5:4 G5:4 E5:8 | A5:4 C6:4 E6:8 | D6:8 A5:4 F#5:2 A5:2`,
                keys: '....x-......x-..',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A3: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('card-golf', { songs: { fairway } });
})();
