/**
 * ドミノの BGM：カフェのボサノバ（ハ長調の4拍子で、軽く弾む）
 * 選んだわけ：牌を1枚ずつ置いていく、静かで頭を使うゲームに、ナイロンギター風のエレピと、ささやくブラシ
 * A はピアノの主題、A' はクラリネットが低く支え、B は Fmaj7 から巡る。休憩の C はビブラフォンが歌い、ブラシをこする
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の構成音を拍の頭に置く
    const THEME_HEAD = `E5:4 G5:4 B5:6 G5:2 | E5:4 C#5:4 A4:8 | F5:4 A5:4 D6:6 C6:2 | B5:8 G5:4 D5:4 |
                        G5:4 B5:4 E6:6 D6:2 | C#6:4 A5:4 E5:8 | F5:6 A5:2 D5:8`;
    const THEME = `${THEME_HEAD} | D5:4 F5:4 G5:4 B5:4`;
    // A' の終わり：上へ向かって、B の Fmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | G5:8 B5:4 D6:4`;
    const CHORDS_A = 'Cmaj7 | A7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7';

    // A' のクラリネット：和音の音を、低く伸ばす
    const CLARINET = 'G5:16 | E5:16 | A5:16 | D5:16 | B5:16 | E5:16 | F5:16 | D5:16';

    // エレピ：ボサノバのリズム（3-2 のクラーベ）
    const COMP = 'x..x..x...x.x...';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BRUSH = {
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'),
        kick: repeat('x.....x.x.....x.', 8, '|'),
        snare: repeat('..o...o...o...o.', 8, '|')
    };

    const clack = {
        title: 'カフェのボサノバ',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 108,
        swing: 0,
        gain: 0.115,
        reverb: { seconds: 1.6, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.007, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.56, pan: -0.08, decay: 0.8, brightness: 0.8, reverb: 0.2, delay: 0.08 },
            clarinet: { instrument: 'clarinet', volume: 0.42, pan: 0.3, attack: 0.08, release: 0.25, vibrato: 6, reverb: 0.3 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.4, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.4, cutoff: 8000, levels: { hat: 0.5, kick: 0.45, swish: 0.6, snare: 0.35 } }
        },
        sections: {
            // イントロ：ベースとブラシから、エレピが入る。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Cmaj7 | A7 | Dm7 | G7',
                keys: '................|................|' + COMP,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|'), kick: repeat('x.....x.x.....x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BRUSH
            },
            // A'：クラリネットが低く支え、上へ向かって B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                clarinet: CLARINET,
                keys: COMP,
                bass: BASS,
                drums: BRUSH
            },
            // B：Fmaj7 から巡り、G7 で休憩へ
            B: {
                chords: 'Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | A7 | Dm7 | G7',
                lead: `A5:4 C6:4 E6:6 C6:2 | B5:4 G5:4 E5:8 | A5:4 F5:4 D5:4 F5:4 | G5:4 B5:4 D6:8 |
                       C6:6 B5:2 G5:4 E5:4 | E5:4 A5:4 C#6:8 | D6:4 C6:4 A5:4 F5:4 | G5:8 B5:4 D6:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, kick: repeat('x.....x.x.......', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンが歌う。ブラシをこする。G7 で頭の Cmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                vibes: 'G5:16 | E5:16 | A5:8 F5:8 | B5:16 | G5:16 | C#6:8 A5:8 | F5:16 | D5:8 G5:8',
                keys: '....x-..........',
                bass: 'R:8 5:8',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('dominoes', { songs: { clack } });
})();
