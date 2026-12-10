/**
 * ルーレットの BGM：モンテカルロのボサノバ（ハ長調の4拍子で、軽く回るように進む）
 * 選んだわけ：円盤がゆっくり回る、南欧のカジノの昼下がり。ブラシのライドと、ギターの刻みの揺れが、玉の回る気分に合う
 * A はフルートの主題、A' は終わりを少し変え、B は Fmaj7 から下がって回る。B' ではマリンバが分散和音で重なる。休憩の C はピアノが歌う
 * 効果音：円盤が回る音（spin）と、玉が縁に当たる音（clack）を、このゲームだけ足している（ほかは共通の効果音）
 */
(function () {
    const { repeat } = Sound;
    const db = (value) => 10 ** (value / 20);

    // A の主題（8小節）。和音の3度・5度・7度を、拍の頭に置く
    const THEME = `E5:6 G5:2 E5:4 D5:4 | C5:6 E5:2 A5:8 | A5:4 F5:4 D5:4 F5:4 | B5:6 D6:2 G5:8 |
                   G5:4 B5:4 E6:6 D6:2 | C#6:4 A5:4 E5:4 G5:4 | F5:6 A5:2 C6:8 | B5:4 D6:4 F6:4 D6:4`;
    // A' の終わり：Fmaj7 の A へ向かって、そっと降りる
    const THEME_TURN = `E5:6 G5:2 E5:4 D5:4 | C5:6 E5:2 A5:8 | A5:4 F5:4 D5:4 F5:4 | B5:6 D6:2 G5:8 |
                        G5:4 B5:4 E6:6 D6:2 | C#6:4 A5:4 E5:4 G5:4 | F5:6 A5:2 C6:8 | B5:6 G5:2 F5:8`;
    const CHORDS_A = 'Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7';

    const B_THEME = `A5:8 C6:4 A5:4 | G5:6 B5:2 E6:8 | F6:6 D6:2 A5:4 F5:4 | D6:4 B5:4 G5:4 B5:4 |
                     E6:8 C6:4 G5:4 | C#6:6 E6:2 A5:8 | D6:4 A5:4 F5:4 A5:4 | B5:8 D6:4 G5:4`;
    const B_CHORDS = 'Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | A7 | Dm7 | G7';
    // B' のマリンバ：和音の音を、8分音符でゆっくり上り下り（0〜3 は和音の構成音の何番目か）
    const ARP = '0:2 1:2 2:2 1:2 3:2 1:2 2:2 1:2';

    // ボサノバの刻み：1拍目の頭、2拍目の裏、3拍目の裏…と跳ねる
    const STRUM = 'x..x..x...x..x..';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BRUSH = { ride: repeat('x.x.x.x.x.x.x.x.', 8, '|'), hat: repeat('....o.......o...', 8, '|'), kick: repeat('x.......x.......', 8, '|') };

    const bossa = {
        title: 'モンテカルロのボサノバ',
        tags: ['おしゃれ', '軽快'],
        genre: 'ラテン',
        melody: ['lead'],
        bpm: 126,
        gain: 0.099,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.007, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.55, pan: -0.08, vibrato: 4.5, reverb: 0.3, delay: 0.1 },
            marimba: { instrument: 'marimba', mode: 'arp', from: 'C4', volume: 0.38, pan: 0.28, decay: 0.6, reverb: 0.2 },
            piano: { instrument: 'piano', volume: 0.55, pan: 0.15, decay: 0.8, brightness: 0.8, reverb: 0.25, delay: 0.1 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, volume: 0.42, pan: 0.22, reverb: 0.18 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.3, cutoff: 8000, levels: { ride: 0.5, hat: 0.5, kick: 0.45, swish: 0.6 } }
        },
        sections: {
            // イントロ：ギターの刻みとベース。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Cmaj7 | Am7 | Dm7 | G7',
                guitar: STRUM,
                bass: BASS,
                drums: { ride: repeat('x.x.x.x.x.x.x.x.', 4, '|'), kick: repeat('x.......x.......', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, guitar: STRUM, bass: BASS, drums: BRUSH },
            // A'：終わりを B の Fmaj7 へ向ける
            A2: { label: "A'", chords: CHORDS_A, lead: THEME_TURN, guitar: STRUM, bass: BASS, drums: BRUSH },
            B: {
                chords: B_CHORDS,
                lead: B_THEME,
                guitar: STRUM,
                bass: BASS,
                drums: { ...BRUSH, hat: repeat('....o...o.o.....', 8, '|') }
            },
            // B'：マリンバの分散和音が重なる
            B2: {
                label: "B'",
                chords: B_CHORDS,
                lead: B_THEME,
                marimba: ARP,
                guitar: STRUM,
                bass: BASS,
                drums: { ...BRUSH, hat: repeat('....o...o.o.....', 8, '|') }
            },
            // 休憩：フルートを抜き、ピアノが歌う。最後の G7 で頭の Cmaj7 へ戻る
            C: {
                chords: 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Em7 | Dm7 | G7',
                piano: 'E5:8 C6:8 | A5:8 F5:8 | D5:8 B5:8 | G5:8 E5:8 | C6:8 A5:8 | B5:8 G5:8 | F5:8 D5:8 | B5:8 F5:4 D5:4',
                guitar: '....x-..........',
                bass: 'R:8 5:8',
                drums: { ride: repeat('x...x...x...x...', 8, '|'), hat: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2', 'B2']
    };

    // 効果音：このゲームだけの音。円盤が回る音（低くこすれる）と、玉が縁に当たる音（硬くて小さい）
    const soft = { instrument: 'drums', kit: 'soft' };
    const brush = { instrument: 'drums', kit: 'brush' };
    const effects = {
        spin: [
            { instrument: brush, notes: 'swish:1@0.4 swish:1@0.6 swish:1@0.8 swish:1@0.9 swish:1@0.8 swish:1@0.7 swish:1@0.5', unit: 0.16, volume: db(-9), cutoff: 2200 },
            { instrument: { instrument: 'marimba', decay: 0.8 }, notes: 'A3:2 E4:2 A4:6', unit: 0.1, volume: db(-34) }
        ],
        clack: [
            { instrument: { instrument: 'xylophone', decay: 0.25 }, notes: 'E6:1', unit: 0.03, volume: db(-19) },
            { instrument: soft, notes: 'rim:1@0.5', volume: db(-18) }
        ]
    };

    Sound.register('roulette', { songs: { bossa }, effects });
})();
