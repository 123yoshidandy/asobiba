/**
 * ブラックジャックの BGM：ラウンジのスウィング（ハ長調の4拍子で、少し大人びて揺れる）
 * 選んだわけ：カジノのラウンジの、ビブラフォンとウッドベースの小粋なジャズ。チップを賭ける落ち着いた緊張感に合わせる
 * A はビブラフォンの主題、A' はクラリネットが低く支え、B は Eb7 から半音で巡る。休憩の C はピアノが歌い、ブラシをこする
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の3度・5度・7度を拍の頭に置く
    const THEME_HEAD = `E5:4 G5:4 E5:4 C5:4 | D5:6 F5:2 A5:8 | G5:4 B5:4 G5:4 D5:4 | C5:6 E5:2 G5:8 |
                        A5:4 E5:4 D5:4 C5:4 | G5:6 B5:2 D6:8 | D6:4 B5:2 A5:2 G5:4 E5:4`;
    const THEME = `${THEME_HEAD} | D5:8 G5:8`;
    // A' の終わり：上へ向かって、B の Eb7 へ
    const THEME_TURN = `${THEME_HEAD} | E5:8 G5:4 Bb5:4`;
    const CHORDS_A = 'Cmaj7 | Dm7 | G7 | Cmaj7 | Am7 | Dm7 | G7 | Cmaj7';
    const CHORDS_A2 = 'Cmaj7 | Dm7 | G7 | Cmaj7 | Am7 | Dm7 | G7 | C7';

    // A' のクラリネット：和音の音を、低く伸ばす
    const CLARINET = 'G4:16 | A4:16 | B4:16 | G4:16 | E4:16 | F4:16 | D4:16 | E4:16';

    // エレピ：2拍目と4拍目の裏を軽く
    const COMP = '....x-....x-....';
    const BASS = 'R:4 5:4 R:4 3:4';
    const RIDE = repeat('x...x.x.x...x.x.', 8, '|');
    const BRUSH = { ride: RIDE, hat: repeat('....o.......o...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const lounge = {
        title: 'ラウンジのスウィング',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ジャズ・ブルース',
        melody: ['lead'],
        bpm: 108,
        swing: 0.14,
        swingUnit: 2,
        gain: 0.115,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.007, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.08, tremolo: 3.5, reverb: 0.25, delay: 0.1 },
            clarinet: { instrument: 'clarinet', volume: 0.42, pan: 0.3, attack: 0.08, release: 0.25, vibrato: 6, reverb: 0.3 },
            piano: { instrument: 'piano', volume: 0.55, pan: 0.15, decay: 0.8, brightness: 0.8, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.4, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.4, cutoff: 8000, levels: { ride: 0.6, hat: 0.5, kick: 0.45, swish: 0.6, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースとブラシから、エレピが入る。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Cmaj7 | Dm7 | Dm7 | G7',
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
            // A'：クラリネットが低く支え、B へ向かう
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                clarinet: CLARINET,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, snare: repeat('................', 7, '|') + '|........o...x.x.' }
            },
            // B：F・Ab・Dm と巡り、G7 で休憩へ
            B: {
                chords: 'Fmaj7 | Bb7 | Em7 | A7 | Dm7 | G7 | Cmaj7 | G7',
                lead: `A5:8 F5:4 C5:4 | D5:4 F5:4 Ab5:4 Bb5:4 | B5:8 G5:4 E5:4 | E5:4 G5:4 C6:8 |
                       D6:4 A5:4 F5:4 A5:4 | F5:4 D5:4 B4:4 D5:4 | G5:12 B5:4 | A5:4 F5:4 D5:8`,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, kick: repeat('x.....x.x.......', 8, '|') }
            },
            // 休憩：ビブラフォンを抜き、ピアノが歌う。ライドの代わりにブラシをこする。G7 で頭の Cmaj7 へ戻る
            C: {
                chords: CHORDS_A,
                piano: 'G5:16 | A5:16 | B5:8 D6:8 | C6:16 | E5:16 | F5:8 A5:8 | D5:16 | E5:8 G5:8',
                keys: '....x-..........',
                bass: 'R:8 5:8',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('blackjack', { songs: { lounge } });
})();
