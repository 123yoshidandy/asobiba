/**
 * スペードの BGM：真夜中のボサ（イ短調の、静かに弾むボサノバ風の4拍子）
 * 選んだわけ：組で息を合わせる、落ち着いた駆け引きのゲームなので、ビブラフォンと軽いギター風の刻み（エレピ）で、夜のラウンジの感じにした
 * A は主題、A' はベルが合いの手を入れる。B はヘ長調から巡り、休憩の C はフルートがゆっくり歌う
 * 戻りの A はストリングスで支える。ループの最後は E7 で、頭の Am7 へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `E5:4 G5:2 A5:2 C6:8 | A5:4 F5:4 D5:4 F5:4 | B5:4 D6:4 B5:4 G5:4 | E5:8 G5:4 C6:4 |
                   A5:4 C6:4 E6:4 C6:4 | D6:4 B5:4 F5:4 A5:4 | G#5:4 B5:4 D6:4 B5:4 | A5:8 E5:4 r:4`;
    const CHORDS_A = 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Bm7b5 | E7 | Am7';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 E6:2 C6:2 | r:12 A5:2 F5:2 | r:12 D6:2 B5:2 | r:12 G5:2 E5:2 |
                    r:12 C6:2 A5:2 | r:12 F5:2 D5:2 | r:12 B5:2 G#5:2 | r:8 A5:2 C6:2 E6:4`;

    // エレピ：ボサノバの刻み。ベースは根音と5度
    const COMP = 'x--.x-..x--.x-..';
    const BASS = 'R:6 5:2 5:6 R:2';
    const BEAT = { kick: repeat('x.....x.x.....x.', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const spades = {
        title: '真夜中のボサ',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ジャズ・ブルース',
        melody: ['lead'],
        bpm: 112,
        swing: 0,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2300, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.8, pan: -0.08, tremolo: 3, reverb: 0.25, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.2, pan: 0.3, reverb: 0.3, delay: 0.15 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.15, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.32, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { kick: 0.5, hat: 0.45, snare: 0.35 } }
        },
        sections: {
            // イントロ：ベースと軽いハットだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | Dm7 | Bm7b5 | E7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後にスネアで B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：ヘ長調から巡り、E7 で休憩へ
            B: {
                chords: 'Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | Am7 | Dm7 | E7',
                lead: `C6:4 A5:4 F5:4 A5:4 | B5:4 G5:4 E5:4 G5:4 | A5:4 D6:4 F6:4 D6:4 | D6:4 B5:4 G5:4 B5:4 |
                       E6:4 C6:4 G5:4 E5:4 | C6:4 E6:4 A5:4 E5:4 | F5:4 A5:4 D6:4 A5:4 | G#5:4 B5:4 E6:8`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：ビブラフォンを抜き、フルートがゆっくり歌う。刻みは半分に
            C: {
                chords: 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Bm7b5 | E7 | E7',
                flute: 'E5:16 | D5:8 F5:8 | D5:8 G5:8 | E5:12 r:4 | C5:8 A5:8 | D5:8 F5:8 | E5:8 G#5:8 | B5:12 r:4',
                keys: 'x-......x-......',
                bass: 'R:8 5:8',
                drums: { hat: repeat('x...x...x...x...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える。最後の E7 で頭へ戻る
            A3: {
                label: 'A（戻り）',
                chords: 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Bm7b5 | E7 | E7',
                lead: `E5:4 G5:2 A5:2 C6:8 | A5:4 F5:4 D5:4 F5:4 | B5:4 D6:4 B5:4 G5:4 | E5:8 G5:4 E6:4 |
                       A5:4 C6:4 E6:4 C6:4 | D6:4 B5:4 F5:4 A5:4 | G#5:4 B5:4 D6:4 B5:4 | G#5:8 B5:4 D6:4`,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('spades', { songs: { spades } });
})();
