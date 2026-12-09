/**
 * 7カードスタッドの BGM：夜更けのカードテーブル（ト長調の4拍子で、少し速めに跳ねるスウィング）
 * 選んだわけ：伏せ札を読み合う駆け引きに、静かに張りつめた軽いジャズ（ii-V-I を巡る）
 * A はピアノの主題、A' はクラリネットが低く支え、B は Cmaj7 から巡る。休憩の C はビブラフォンが歌い、ブラシをこする
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の3度・5度・7度を拍の頭に置く
    const THEME_HEAD = `B5:4 D6:4 G6:6 F#6:2 | E6:6 D6:2 B5:4 G5:4 | C6:4 E6:4 A5:4 C6:4 | A5:6 F#5:2 D6:8 |
                        G5:4 B5:4 D6:4 F#6:4 | E6:6 G6:2 E6:4 C6:4 | C6:4 A5:4 E5:4 G5:4`;
    const THEME = `${THEME_HEAD} | F#5:4 A5:4 C6:4 D6:4`;
    // A' の終わり：上へ向かって、B の Cmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | A5:4 C6:4 F#6:4 D6:4`;
    const CHORDS_A = 'Gmaj7 | Em7 | Am7 | D7 | Gmaj7 | Cmaj7 | Am7 | D7';

    // A' のクラリネット：和音の音を、低く伸ばす
    const CLARINET = 'D5:16 | G5:16 | C5:16 | A5:16 | D5:16 | G5:16 | E5:16 | C5:16';

    // エレピ：2拍目と4拍目の裏を軽く
    const COMP = '....x-....x-....';
    const BASS = 'R:4 5:4 R:4 3:4';
    const RIDE = repeat('x...x.x.x...x.x.', 8, '|');
    const BRUSH = { ride: RIDE, hat: repeat('....o.......o...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const table = {
        title: '夜更けのカードテーブル',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 108,
        swing: 0.16,
        swingUnit: 2,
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
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.4, cutoff: 8000, levels: { ride: 0.6, hat: 0.5, kick: 0.45, swish: 0.6, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースとブラシから、エレピが入る。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | D7 | Am7 | D7',
                keys: '................|................|' + COMP,
                bass: BASS,
                drums: { ride: repeat('x...x.x.x...x.x.', 4, '|'), hat: repeat('....o.......o...', 4, '|') }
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
                drums: { ...BRUSH, snare: repeat('................', 7, '|') + '|........o...x.x.' }
            },
            // B：Cmaj7 から巡り、D7 で休憩へ
            B: {
                chords: 'Cmaj7 | Bm7 E7 | Am7 | D7 | Bm7 | E7 | Am7 | D7',
                lead: `E6:8 G6:4 E6:4 | D6:4 F#6:4 B5:4 D6:4 | C6:8 A5:4 E5:4 | F#5:6 A5:2 D6:8 |
                       F#6:4 D6:4 B5:4 D6:4 | E6:6 D6:2 B5:8 | A5:4 C6:4 E6:4 G6:4 | F#6:6 D6:2 A5:4 C6:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, kick: repeat('x.....x.x.......', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンが歌う。ライドの代わりにブラシをこする。D7 で頭の Gmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                vibes: 'B5:16 | G5:16 | E5:8 C6:8 | A5:16 | D6:16 | G5:8 E6:8 | C6:16 | F#5:8 D6:8',
                keys: '....x-..........',
                bass: 'R:8 5:8',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('seven-card-stud', { songs: { table } });
})();
