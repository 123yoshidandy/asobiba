/**
 * スリーカードポーカーの BGM：ポーカーフェイス（イ短調の4拍子で、低い声で静かに勝負する）
 * 選んだわけ：3枚を見て、プレイかフォールドかを決める一瞬の静けさに合わせる。夜のカジノの、抑えたジャズ・バラード
 * A はピアノの主題、A' はクラリネットが低く支え、B は F・G・C で明るく開いて E7 で戻る。休憩の C はピアノだけがつぶやく
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の3度・5度・7度を拍の頭に置く
    const THEME_HEAD = `E5:4 A5:4 G5:2 E5:2 C5:4 | D5:4 F5:4 A5:6 G5:2 | G#5:6 B5:2 D6:4 B5:4 | C6:6 A5:2 E5:8 |
                        F5:4 A5:4 C6:4 A5:2 F5:2 | A5:4 F5:4 D5:4 F5:4`;
    const THEME = `${THEME_HEAD} | E5:4 G#5:4 B5:4 D6:4 | C6:6 B5:2 A5:8`;
    // A' の終わり：上へ向かって、B の F へ
    const THEME_TURN = `${THEME_HEAD} | E5:4 G#5:4 B5:4 D6:4 | C6:8 A5:4 C6:4`;
    const CHORDS_A = 'Am7 | Dm7 | E7 | Am7 | Fmaj7 | Dm7 | E7 | Am7';

    // A' のクラリネット：和音の音を、低く伸ばす
    const CLARINET = 'E4:16 | F4:16 | G#4:16 | E4:16 | C4:16 | D4:16 | B3:16 | C4:16';

    // エレピ：2拍目と4拍目の裏を軽く
    const COMP = '....x-....x-....';
    const BASS = 'R:6 5:2 R:4 3:4';
    const RIDE = repeat('x...x.x.x...x.x.', 8, '|');
    const BRUSH = { ride: RIDE, hat: repeat('....o.......o...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const noir = {
        title: 'ポーカーフェイス',
        tags: ['落ち着いた', '緊張感'],
        genre: 'ジャズ・バラード',
        melody: ['lead'],
        bpm: 96,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.11,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.007, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.05, decay: 0.8, brightness: 0.75, reverb: 0.25, delay: 0.1 },
            clarinet: { instrument: 'clarinet', volume: 0.42, pan: 0.3, attack: 0.08, release: 0.25, vibrato: 6, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 4, volume: 0.3, pan: -0.2, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.4, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.4, cutoff: 8000, levels: { ride: 0.6, hat: 0.5, kick: 0.45, swish: 0.6, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースとブラシから、エレピが入る。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | Dm7 | Dm7 | E7',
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
                chords: 'Am7 | Dm7 | E7 | Am7 | Fmaj7 | Dm7 | E7 | Fmaj7',
                lead: THEME_TURN,
                clarinet: CLARINET,
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, snare: repeat('................', 7, '|') + '|........o...x.x.' }
            },
            // B：F・G・C と明るく開き、E7 で A へ戻る
            B: {
                chords: 'Fmaj7 | G7 | Cmaj7 | Am7 | Dm7 | G7 | Cmaj7 | E7',
                lead: `A5:6 C6:2 E6:4 C6:4 | D6:6 B5:2 G5:4 B5:4 | E6:8 C6:4 G5:4 | A5:4 C6:4 E6:8 |
                       F6:6 D6:2 A5:4 F5:4 | G5:4 B5:4 D6:4 F6:4 | E6:12 D6:4 | B5:4 G#5:4 E5:8`,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: { ...BRUSH, kick: repeat('x.....x.x.......', 8, '|') }
            },
            // 休憩：ピアノだけがつぶやく。ライドの代わりにブラシをこする。E7 で頭の Am7 へ戻る
            C: {
                chords: 'Am7 | Dm7 | E7 | Am7 | Fmaj7 | Dm7 | E7 | E7',
                lead: 'E5:16 | F5:16 | G#5:8 B5:8 | A5:16 | C5:16 | D5:8 F5:8 | B4:8 G#4:8 | E5:16',
                keys: '....x-..........',
                bass: 'R:8 5:8',
                drums: { swish: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('three-card-poker', { songs: { noir } });
})();
