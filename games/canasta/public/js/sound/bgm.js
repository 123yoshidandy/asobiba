/**
 * カナスタの BGM：ウルグアイの午後（ハ長調・4拍子で、軽くはねるボサノバ）
 * 選んだわけ：カナスタは南米のウルグアイ生まれのトランプなので、午後のカフェで札を出し合うような、明るく軽いボサノバにした
 * A はピアノの主題、A' はビブラフォンが合いの手を入れる。B は F から巡って G で止まり、休憩の C はビブラフォンだけが歌い、太鼓を弱める
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。ii-V-I-vi の流れの上で、和音の構成音を歌う
    const THEME_HEAD = `F5:6 A5:2 D6:4 C6:4 | B5:6 G5:2 D5:4 F5:4 | E5:6 G5:2 E6:8 | A5:4 G5:4 E5:4 C5:4 |
                        D5:4 F5:4 A5:4 C6:4 | B5:6 D6:2 G5:8 | E6:4 D6:4 G5:4 E5:4`;
    const THEME = `${THEME_HEAD} | E6:6 C#6:2 A5:8`;
    // A' の終わり：A7 から、B の頭（F）へ向かう
    const THEME_TURN = `${THEME_HEAD} | E6:8 C#6:4 A5:4`;
    const CHORDS_A = 'Dm7 | G7 | Cmaj7 | Am7 | Dm7 | G7 | Cmaj7 | A7';

    // A' のビブラフォン：主題が伸ばしている所に、短く答える
    const VIBES_ANSWER = `r:16 | r:8 D6:4 B5:4 | r:16 | r:12 E5:4 |
                          r:16 | r:8 G6:4 D6:4 | r:16 | r:12 E6:4`;

    const COMP = 'x--x--x---x--x--';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = { kick: repeat('x.....x..x....x.', 8, '|'), hat: repeat('xoxoxoxoxoxoxoxo', 8, '|') };

    const canasta = {
        title: 'ウルグアイの午後',
        tags: ['軽快', 'おしゃれ'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 104,
        swing: 0.08,
        swingUnit: 2,
        gain: 0.084,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.14, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', brightness: 0.75, volume: 0.72, pan: -0.06, reverb: 0.22, delay: 0.08 },
            vibes: { instrument: 'vibes', volume: 0.8, pan: 0.25, tremolo: 4.5, reverb: 0.3, delay: 0.14 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.6, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.4, kick: 0.42, snare: 0.35 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm7 | G7 | Cmaj7 | G7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('xoxoxoxoxoxoxoxo', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ビブラフォンが答える
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: VIBES_ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：F から巡って、G で止まる
            B: {
                chords: 'Fmaj7 | Em7 | Dm7 | G7 | Am7 | Fmaj7 | G7 | G7',
                lead: `A5:4 C6:4 F5:4 C6:4 | G5:4 B5:4 E6:4 B5:4 | F5:4 A5:4 D6:4 A5:4 | B5:8 G5:4 D5:4 |
                       C6:4 E6:4 C6:4 A5:4 | A5:4 C6:4 A5:4 C6:4 | D6:8 B5:4 G5:4 | B5:8 r:8`,
                keys: 'x--x--x--x--x---',
                bass: BASS,
                drums: { kick: repeat('x.....x..x....x.', 8, '|'), hat: repeat('x.o.x.o.x.o.x.o.', 8, '|') }
            },
            // 休憩：ピアノを抜き、ビブラフォンがゆっくり歌う。G で頭へ戻る
            C: {
                chords: 'Am7 | Fmaj7 | Cmaj7 | G7 | Am7 | Fmaj7 | G7 | G7',
                vibes: `E6:16 | C6:8 A5:8 | G5:16 | D6:8 B5:8 |
                        C6:8 E6:8 | A5:8 C6:8 | D6:8 B5:8 | G5:8 B5:4 D6:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('canasta', { songs: { canasta } });
})();
