/**
 * バカラの BGM：サロンのワルツ（イ短調の3拍子で、品よく流れる）
 * 選んだわけ：欧州のカジノのサロンで、ゆったり賭けを待つ上品さ。ブンチャッチャのワルツで、静かな緊張感を出す
 * 3拍子なので stepsPerBar: 12（1小節は16分音符12個）
 * A はビブラフォンの主題、A' は終わりを C へ向ける。B は C 長調へ明るく開き、B' でクラリネットが重なる。休憩の C はピアノが歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の3度・5度・7度を拍の頭に置く
    const THEME = `E5:4 A5:4 C6:4 | D6:6 C6:2 A5:4 | B5:4 G#5:4 B5:4 | A5:12 |
                   F5:4 A5:4 D6:4 | D6:6 B5:2 G5:4 | E5:4 G5:4 C6:4 | B5:8 G#5:4`;
    // A' の終わり：Am へ戻らず、C 長調の B へ向かう
    const THEME_TURN = `E5:4 A5:4 C6:4 | D6:6 C6:2 A5:4 | B5:4 G#5:4 B5:4 | A5:12 |
                        F5:4 A5:4 D6:4 | D6:6 B5:2 G5:4 | E5:4 G5:4 C6:4 | D6:8 E6:4`;
    const CHORDS_A = 'Am | Dm | E7 | Am | Dm | G7 | C | E7';
    const CHORDS_A2 = 'Am | Dm | E7 | Am | Dm | G7 | C | G7';

    // B：C 長調の明るい流れ
    const B_THEME = `G5:4 C6:4 E6:4 | D6:8 B5:4 | C6:4 E6:4 C6:4 | A5:12 |
                     A5:4 D6:4 F6:4 | E6:8 D6:4 | C6:4 B5:4 G5:4 | D6:8 r:4`;
    const B_CHORDS = 'C | G7 | C | A7 | Dm | G7 | C | G7';

    // B' のクラリネット：主題の伸ばしている所に、低く寄り添う
    const CLARINET = 'E5:12 | D5:12 | E5:12 | C5:12 | D5:12 | B4:12 | G4:12 | G4:12';

    // ブンチャッチャ：2拍目と3拍目に和音
    const OOMPAH = '....x...x...';
    const BASS = 'R:4 r:8';
    const BRUSH = { kick: repeat('x...........', 8, '|'), hat: repeat('....o...o...', 8, '|') };

    const salon = {
        title: 'サロンのワルツ',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'クラシック',
        melody: ['lead'],
        bpm: 112,
        stepsPerBar: 12,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.09 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: -0.08, tremolo: 3.2, reverb: 0.28, delay: 0.1 },
            clarinet: { instrument: 'clarinet', volume: 0.42, pan: 0.3, attack: 0.08, release: 0.25, vibrato: 5.5, reverb: 0.3 },
            piano: { instrument: 'piano', volume: 0.55, pan: 0.15, decay: 0.8, brightness: 0.8, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.4, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.2, cutoff: 8000, levels: { kick: 0.45, hat: 0.5, swish: 0.6 } }
        },
        sections: {
            // イントロ：ベースと和音から。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | Dm | E7 | E7',
                keys: '............|............|' + OOMPAH + '|' + OOMPAH,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: OOMPAH,
                bass: BASS,
                drums: BRUSH
            },
            // A'：終わりを C へ向けて、B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                keys: OOMPAH,
                bass: BASS,
                drums: BRUSH
            },
            B: {
                chords: B_CHORDS,
                lead: B_THEME,
                keys: OOMPAH,
                bass: BASS,
                drums: { ...BRUSH, hat: repeat('....o...o.o.', 8, '|') }
            },
            // B'：クラリネットが重なる
            B2: {
                label: "B'",
                chords: B_CHORDS,
                lead: B_THEME,
                clarinet: CLARINET,
                keys: OOMPAH,
                bass: BASS,
                drums: { ...BRUSH, hat: repeat('....o...o.o.', 8, '|') }
            },
            // 休憩：ビブラフォンを抜き、ピアノが歌う。最後の G7 で頭の Am へ戻る
            C: {
                chords: 'Am | Dm | E7 | Am | F | Dm | E7 | E7',
                piano: 'C6:6 B5:2 A5:4 | A5:6 F5:2 D5:4 | B5:12 | C6:12 | C6:6 A5:2 F5:4 | F5:6 D5:2 A5:4 | G#5:8 B5:4 | B5:8 E5:4',
                keys: '............',
                bass: 'R:12',
                drums: { hat: repeat('....o...o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2', 'B2']
    };

    Sound.register('baccarat', { songs: { salon } });
})();
