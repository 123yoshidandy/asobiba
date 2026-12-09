/**
 * 神経衰弱の BGM：カードテーブルの午後（ハ長調のゆったりしたボサノバ風）
 * 選んだわけ：場所を思い出しながら静かに考える遊びなので、急がせない軽い曲にした
 * マリンバの主題に、エレピの刻みと柔らかいドラム。A' はベルが合いの手を入れ、B は Fmaj7 から下りてくる
 * 休憩の C はマリンバを抜き、ベルが長く歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。maj7 の和音では根音を避け、3度・5度・7度に置く
    const THEME_HEAD = `E5:4 G5:4 B5:4 G5:4 | A5:6 G5:2 E5:8 | F5:4 A5:4 C6:4 A5:4 | B5:6 A5:2 G5:8 |
                        G5:4 B5:4 D6:4 B5:4 | C6:6 B5:2 A5:8 | F5:4 A5:4 D6:4 C6:4`;
    const THEME = `${THEME_HEAD} | B5:8 D5:4 G5:4`;
    // A' の終わり：G で伸ばして、B の Fmaj7 へ
    const THEME_TURN = `${THEME_HEAD} | B5:6 A5:2 G5:8`;
    const CHORDS_A = 'Cmaj7 | Am7 | Dm7 | G7 | Em7 | Am7 | Dm7 | G7';

    // A' のベル：主題が伸ばしている所に、短く答える
    const BELL = `r:16 | r:8 C6:4 E6:4 | r:16 | r:8 D6:4 F6:4 |
                  r:16 | r:8 E6:4 G6:4 | r:16 | r:8 D6:4 B5:4`;

    // エレピ：ボサノバの刻み
    const COMP = 'x--x--x---x--x--';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = {
        kick: repeat('x.....x.x.....x.', 8, '|'),
        rim: repeat('..x..x....x..x..', 8, '|'),
        hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    const cardtable = {
        title: 'カードテーブルの午後',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 104,
        gain: 0.115,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.72, pan: -0.1, reverb: 0.22, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.32, pan: 0.3, reverb: 0.3, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.36, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.85, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { hat: 0.45, kick: 0.6, rim: 0.5 } }
        },
        sections: {
            // イントロ：エレピとベースから。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Cmaj7 | Am7 | Dm7 | G7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ベルが合いの手を入れ、G で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: BELL,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // B：Fmaj7 から順に下り、G7 で休憩へ
            B: {
                chords: 'Fmaj7 | Em7 | Dm7 | Cmaj7 | Fmaj7 | Em7 | Dm7 | G7',
                lead: `A5:8 C6:4 A5:4 | G5:8 B5:4 G5:4 | F5:8 A5:4 F5:4 | E5:12 G5:4 |
                       A5:4 C6:4 E6:4 C6:4 | B5:4 D6:4 B5:4 G5:4 | A5:4 F5:4 D5:4 F5:4 | G5:8 B5:4 D6:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, kick: repeat('x.......x.....x.', 8, '|') }
            },
            // 休憩：マリンバを抜き、ベルが長く歌う。ドラムはハイハットだけ。G7 で頭の Cmaj7 へ戻る
            C: {
                chords: 'Cmaj7 | Am7 | Fmaj7 | G7 | Cmaj7 | Am7 | Dm7 | G7',
                bell: `G5:16 | E5:16 | A5:16 | G5:16 | E5:8 G5:8 | C6:16 | A5:16 | G5:8 B5:4 D6:4`,
                keys: 'x-----x---x-----',
                bass: 'R:8 5:8',
                drums: { hat: repeat('o...o...o...o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('concentration', { songs: { cardtable } });
})();
