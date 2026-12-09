/**
 * ドローポーカーの BGM：夜のラウンジのスウィング（ハ長調の4拍子で、少し気だるく揺れる）
 * 選んだわけ：カードテーブルを囲む大人の夜に、エレピとビブラフォンの軽いジャズ
 * A はピアノの主題、A' はクラリネットが低く支え、B は Fmaj7 から巡る。休憩の C はビブラフォンが歌い、ブラシをこする
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の3度・5度・7度を拍の頭に置く
    const THEME_HEAD = `F5:4 A5:4 D6:4 C6:4 | B5:6 D6:2 B5:4 G5:4 | E6:8 C6:4 G5:4 | A5:6 C6:2 E6:4 C6:4 |
                        D6:4 F6:4 E6:4 D6:4 | D6:6 B5:2 G5:8 | G5:4 B5:4 C#6:4 E6:4`;
    const THEME = `${THEME_HEAD} | D6:4 A5:4 B5:4 G5:4`;
    // A' の終わり：上へ向かって、B の Fmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | F6:4 D6:4 A5:4 B5:4`;
    const CHORDS_A = 'Dm7 | G7 | Cmaj7 | Am7 | Dm7 | G7 | Em7 A7 | Dm7 G7';

    // A' のクラリネット：和音の音を、低く伸ばす
    const CLARINET = 'A5:16 | B5:16 | C6:16 | E5:16 | A5:16 | B5:16 | G5:8 C#6:8 | A5:8 B5:8';

    // エレピ：2拍目と4拍目の裏を軽く
    const COMP = '....x-....x-....';
    const BASS = 'R:4 5:4 R:4 3:4';
    const RIDE = repeat('x...x.x.x...x.x.', 8, '|');
    const BRUSH = { ride: RIDE, hat: repeat('....o.......o...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const lounge = {
        title: '夜のラウンジ',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 96,
        swing: 0.14,
        swingUnit: 2,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.45 },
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
            // イントロ：ベースとブラシから、エレピが入る。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm7 | G7 | Em7 | A7',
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
            // B：Fmaj7 から巡り、G7 で休憩へ
            B: {
                chords: 'Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | A7 | Dm7 | G7',
                lead: `A5:8 C6:4 E6:4 | G6:6 E6:2 D6:8 | F6:4 D6:4 A5:4 F5:4 | D6:6 B5:2 G5:8 |
                       E6:8 G6:4 E6:4 | C#6:6 E6:2 A5:8 | F6:4 A5:4 D6:4 F6:4 | D6:8 B5:4 G5:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, kick: repeat('x.....x.x.......', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンが歌う。ライドの代わりにブラシをこする。G7 で頭の Dm7 へ戻る
            C: {
                chords: CHORDS_A,
                vibes: 'A5:16 | B5:16 | G5:8 E5:8 | C6:16 | A5:16 | D6:16 | G5:8 C#6:8 | F5:8 D5:8',
                keys: '....x-..........',
                bass: 'R:8 5:8',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('draw-poker', { songs: { lounge } });
})();
