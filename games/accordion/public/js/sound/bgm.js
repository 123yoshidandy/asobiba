/**
 * アコーディオンの BGM：蛇腹のワルツ（ト長調の3拍子で、街角のミュゼット風）
 * 選んだわけ：1人で札を並べて考えるゲームなので、急がせない、ゆったりしたワルツ。ゲームの名前と同じ楽器の音を、主旋律にした
 * 3拍子なので stepsPerBar: 12（1小節は16分音符12個）
 * A はアコーディオンの主題、A' は終わりを C へ向ける。B は C 長調から巡り、休憩の C はビブラフォンだけが歌う
 */
(function () {
    const { repeat } = Sound;

    // 主題（8小節）。拍の頭には和音の音を置く
    const THEME_HEAD = `B4:4 D5:4 G5:4 | E5:6 D5:2 B4:4 | C5:4 E5:4 G5:4 | F#5:6 E5:2 D5:4 |
                        B4:4 D5:4 G5:4 | G5:6 F#5:2 E5:4 | C5:4 E5:4 A5:4`;
    const THEME = `${THEME_HEAD} | F#5:4 A5:4 D6:4`;
    // A' の終わり：D から下りて、B の C へ向かう
    const THEME_TURN = `${THEME_HEAD} | F#5:4 D5:4 A4:4`;
    const CHORDS_A = 'G | Em | C | D7 | G | Em | Am7 | D7';

    // B：C 長調側から、B7 を経て D7 へ
    const B_THEME = `E5:6 G5:2 C6:4 | B5:6 G5:2 D5:4 | A5:4 E5:4 C5:4 | D5:4 F#5:4 A5:4 |
                     G5:6 E5:2 B4:4 | D#5:4 F#5:4 B5:4 | C6:4 A5:4 E5:4 | D5:6 C5:2 A4:4`;
    const B_CHORDS = 'C | G/B | Am7 | D7 | Em | B7 | Am7 | D7';

    // A' の合いの手：主題が伸ばしている小節に、ビブラフォンが短く答える
    const ANSWER = 'r:12 | r:8 G5:2 B5:2 | r:12 | r:8 A5:2 C6:2 | r:12 | r:8 B5:2 D6:2 | r:12 | r:12';

    // ブンチャッチャ：1拍目にベース、2拍目と3拍目に和音
    const OOMPAH = '....x...x...';
    const BASS = 'R:4 5:4 5:4';
    const BRUSH = { kick: repeat('x...........', 8, '|'), hat: repeat('....o...o...', 8, '|') };

    const bellows = {
        title: '蛇腹のワルツ',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'クラシック',
        melody: ['lead'],
        bpm: 120,
        stepsPerBar: 12,
        gain: 0.115,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.09 },
        parts: {
            lead: { instrument: 'accordion', volume: 0.55, pan: -0.06, attack: 0.04, release: 0.2, vibrato: 4.5, reverb: 0.25, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.5, pan: 0.22, tremolo: 4, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 4, volume: 0.42, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.2, cutoff: 8000, levels: { kick: 0.45, hat: 0.5, swish: 0.6 } }
        },
        sections: {
            // イントロ：ベースと和音から。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D7',
                keys: OOMPAH,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: OOMPAH,
                bass: BASS,
                drums: BRUSH
            },
            // A'：ビブラフォンが合いの手を入れ、終わりを C へ向ける
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: ANSWER,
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
            // 休憩：アコーディオンと太鼓を抜き、ビブラフォンがゆっくり歌う。D7 で頭の G へ戻る
            C: {
                chords: CHORDS_A,
                vibes: 'D5:12 | E5:8 B4:4 | G5:12 | F#5:8 A5:4 | G5:8 D5:4 | B5:12 | C6:8 A5:4 | A5:6 F#5:6',
                keys: '............|....x.......|............|....x.......|............|....x.......|............|....x.......',
                bass: 'R:12',
                drums: { hat: repeat('............', 7, '|') + '|....o.......' }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'A2', 'B']
    };

    Sound.register('accordion', { songs: { bellows } });
})();
