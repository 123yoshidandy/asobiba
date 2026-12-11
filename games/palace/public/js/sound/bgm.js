/**
 * パレスの BGM：回廊のメヌエット（イ短調の、ゆったりした行進）
 * 選んだわけ：宮殿の長い回廊を、手札を抱えて歩くような、気品があって少し企みのある感じに、ハープの主題とフルートの合いの手
 * A は主題、A' はベルが合いの手を入れて B へ。B は F から始めて巡り、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `E5:4 A5:4 C6:4 B5:2 A5:2 | A5:4 F5:4 C6:4 A5:4 |
                   G5:4 E5:4 C5:4 E5:2 G5:2 | B5:4 D6:4 B5:4 G5:4 |
                   A5:4 C6:4 E6:4 D6:2 C6:2 | D6:4 A5:4 F5:4 A5:4 |
                   B5:4 G5:4 D5:4 G5:2 B5:2 | E5:4 G#5:4 B5:4 E6:4`;
    // A' の終わり：B の F へ向かって、E7 から上へ
    const THEME_TURN = `${THEME.slice(0, THEME.lastIndexOf('|'))}| E5:4 G#5:4 B5:4 D6:4`;
    const CHORDS_A = 'Am | F | C | G | Am | Dm | G | E7';

    // A' のベル：主題が伸ばしているところに、短く答える
    const ANSWER = 'r:12 E6:2 C6:2 | r:12 C6:4 | r:12 G5:4 | r:12 D6:4 | r:12 E6:4 | r:12 F6:4 | r:12 D6:4 | r:16';

    // エレピ：2拍目と4拍目の裏を軽く刻む。ベースは根音から5度へ歩く
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....o.......o...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const minuet = {
        title: '回廊のメヌエット',
        tags: ['神秘的', '落ち着いた'],
        genre: 'バロック',
        melody: ['lead'],
        bpm: 104,
        gain: 0.145,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.75, volume: 1.15, pan: -0.08, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.22, pan: 0.3, reverb: 0.3, delay: 0.15 },
            flute: { instrument: 'flute', volume: 0.36, pan: 0.2, attack: 0.06, release: 0.2, vibrato: 5, reverb: 0.3 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.42, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.5, hat: 0.4, snare: 0.35 } }
        },
        sections: {
            // イントロ：ベースと刻みだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | G | E7',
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
            // A'：ベルが合いの手を入れる。最後で B の F へ上がる
            A2: {
                label: "A'",
                chords: 'Am | F | C | G | Am | Dm | G | E7',
                lead: THEME_TURN,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：F から始めて巡り、E7 で休憩へ。フルートが主題と並んで歌う
            B: {
                chords: 'F | G | Em | Am | Dm | G | C | E7',
                lead: `C6:4 A5:4 F5:4 A5:4 | D6:4 B5:4 G5:4 B5:4 |
                       E6:4 B5:4 G5:4 B5:4 | C6:4 E6:4 A5:4 E5:4 |
                       F6:4 D6:4 A5:4 D6:4 | D6:4 B5:4 G5:4 D5:4 |
                       E5:4 G5:4 C6:4 E6:4 | D6:4 B5:4 G#5:4 E5:4`,
                flute: `r:16 | r:16 | G4:8 B4:8 | E5:8 C5:8 | A4:8 D5:8 | B4:8 D5:8 | G4:8 E4:8 | G#4:8 B4:8`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：ハープを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に。E7 で頭の A へ戻る
            C: {
                chords: 'Am | Em | F | E7 | Am | Em | F | E7',
                vibes: `E5:8 A5:8 | G5:8 B5:8 | A5:8 C6:8 | G#5:8 B5:8 |
                        C6:8 A5:8 | B5:8 G5:8 | C6:8 A5:8 | B5:6 G#5:2 E5:8`,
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

    Sound.register('palace', { songs: { minuet } });
})();
