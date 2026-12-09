/**
 * 七並べの BGM：縁側のスウィング（ヘ長調の4拍子で、ゆったり揺れる）
 * 選んだわけ：家族で卓を囲むトランプに、ブラシとエレピの軽いスウィング
 * A はピアノの主題、A' はクラリネットが低く支え、B は Bbmaj7 から巡る。休憩の C はビブラフォンが歌い、ブラシをこする
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の3度・5度・7度を拍の頭に置く
    const THEME_HEAD = `A5:4 C6:4 A5:4 F5:4 | F5:6 A5:2 D5:8 | Bb5:4 D6:4 Bb5:4 G5:4 | E5:6 G5:2 Bb5:8 |
                        C6:4 A5:4 G5:4 E5:4 | F5:6 A5:2 D6:8 | Bb5:4 A5:2 G5:2 F5:4 D5:4`;
    const THEME = `${THEME_HEAD} | E5:8 G5:4 C5:4`;
    // A' の終わり：上へ向かって、B の Bbmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | G5:8 Bb5:4 C6:4`;
    const CHORDS_A = 'Fmaj7 | Dm7 | Gm7 | C7 | Am7 | Dm7 | Gm7 | C7';

    // A' のクラリネット：和音の音を、低く伸ばす
    const CLARINET = 'C5:16 | C5:16 | D5:16 | E5:16 | E5:16 | C5:16 | D5:16 | E5:16';

    // エレピ：2拍目と4拍目の裏を軽く
    const COMP = '....x-....x-....';
    const BASS = 'R:4 5:4 R:4 3:4';
    const RIDE = repeat('x...x.x.x...x.x.', 8, '|');
    const BRUSH = { ride: RIDE, hat: repeat('....o.......o...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const parlor = {
        title: '縁側のスウィング',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ジャズ・ブルース',
        melody: ['lead'],
        bpm: 100,
        swing: 0.12,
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
            // イントロ：ベースとブラシから、エレピが入る。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Fmaj7 | Dm7 | Gm7 | C7',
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
            // B：Bbmaj7 から巡り、C7 で休憩へ
            B: {
                chords: 'Bbmaj7 | C7 | Am7 | Dm7 | Gm7 | C7 | Fmaj7 | C7',
                lead: `D6:8 Bb5:4 F5:4 | E5:4 G5:4 Bb5:4 C6:4 | C6:8 A5:4 E5:4 | F5:4 A5:4 D6:8 |
                       D6:4 Bb5:4 G5:4 Bb5:4 | G5:4 E5:4 C5:4 E5:4 | A5:12 C6:4 | Bb5:4 G5:4 E5:8`,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, kick: repeat('x.....x.x.......', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンが歌う。ライドの代わりにブラシをこする。C7 で頭の Fmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                vibes: 'A5:16 | F5:16 | G5:8 Bb5:8 | G5:16 | E5:16 | F5:8 A5:8 | D5:16 | E5:8 G5:8',
                keys: '....x-..........',
                bass: 'R:8 5:8',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('sevens', { songs: { parlor } });
})();
