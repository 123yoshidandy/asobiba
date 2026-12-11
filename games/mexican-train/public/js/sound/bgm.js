/**
 * メキシカン・トレインの BGM：陽気なマリアッチ列車（ト長調の4拍子で、ブラスが歌い、ギターが裏拍を刻む）
 * 選んだわけ：メキシコの名のとおり、線路を軽快に走るような明るい足取りで、列をつなげていく手を後押しする
 * A はブラスの主題（もう1本のブラスが3度下で寄り添う）、A' は鉄琴系のマリンバが合いの手で答える。
 * B はハ長調に開いて、ストリングスで厚くする。休憩の C はビブラフォンが長い音で歌い、ドラムはキックだけ
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の構成音を拍の頭に置く
    const THEME = `B5:4 D6:2 B5:2 G5:4 B5:4 | C6:4 E6:2 C6:2 G5:4 E5:4 | D6:4 C6:2 A5:2 F#5:4 A5:4 | G5:8 B5:4 D6:4 |
                   D6:4 B5:2 G5:2 B5:4 D6:4 | C6:4 E6:2 C6:2 A5:4 C6:4 | D6:4 A5:2 F#5:2 A5:4 C6:4 | F#5:4 A5:4 C6:4 A5:4`;
    // 3度下で寄り添う2本目
    const THIRDS = `G5:4 B5:2 G5:2 E5:4 G5:4 | A5:4 C6:2 A5:2 E5:4 C5:4 | B5:4 A5:2 F#5:2 D5:4 F#5:4 | E5:8 G5:4 B5:4 |
                    B5:4 G5:2 E5:2 G5:4 B5:4 | A5:4 C6:2 A5:2 F#5:4 A5:4 | B5:4 F#5:2 D5:2 F#5:4 A5:4 | D5:4 F#5:4 A5:4 F#5:4`;
    const CHORDS_A = 'G | C | D7 | G | G | Am7 | D7 | D7';

    // B：ハ長調に開く。最後の D7 で頭の A（ト長調）へ戻る
    const SONG_B = `C6:4 E6:2 D6:2 C6:4 G5:4 | B5:4 D6:4 B5:4 G5:4 | A5:4 C6:2 B5:2 A5:4 E5:4 | F#5:4 A5:4 C6:8 |
                    G5:4 B5:2 A5:2 G5:4 E5:4 | E5:4 G5:4 C6:4 E6:4 | A5:4 C6:4 E6:4 C6:4 | D6:4 C6:4 A5:4 F#5:4`;
    const CHORDS_B = 'C | G | Am | D7 | Em | C | Am7 | D7';

    // 休憩：長い音で歌う
    const SONG_C = `B5:8 D6:8 | B5:8 G5:8 | C6:8 E6:8 | C6:8 A5:8 | D6:8 B5:8 | G5:8 B5:8 | C6:8 E6:8 | D6:8 A5:8`;
    const CHORDS_C = 'G | Em | C | D7 | G | Em | Am7 | D7';

    // マリンバの合いの手：2・4・6・8小節目の終わりで、短く答える
    const ECHO = `r:16 | r:12 E6:2 C6:2 | r:16 | r:12 B5:2 D6:2 | r:16 | r:12 E6:2 C6:2 | r:16 | r:12 D6:2 F#6:2`;

    const COMP = '..x...x...x...x.';        // ギター：裏拍の刻み
    const BASS = 'R:4 5:4 R:4 5:4';         // 根音と5度を、1・3拍で
    const DRUMS = {
        kick: repeat('x...x...x...x...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'),
        rim: repeat('x..x..x...x.x...', 8, '|')
    };
    const DRUMS_FILL = {
        kick: repeat('x...x...x...x...', 7, '|') + '|x...x...x.x.x.x.',
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'),
        rim: repeat('x..x..x...x.x...', 7, '|') + '|x..x..x.x.x.x.x.'
    };

    const train = {
        title: 'マリアッチ列車',
        tags: ['明るい', '軽快'],
        genre: 'マリアッチ',
        melody: ['lead'],
        bpm: 118,
        gain: 0.166,
        swing: 0,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'brass', volume: 0.74, pan: -0.06, reverb: 0.25, delay: 0.06 },
            thirds: { instrument: 'brass', volume: 0.38, pan: 0.12, reverb: 0.25 },
            echo: { instrument: 'marimba', volume: 0.3, pan: 0.3, reverb: 0.22, delay: 0.14 },
            vibes: { instrument: 'vibes', volume: 0.5, pan: 0.15, tremolo: 4, reverb: 0.3, delay: 0.12 },
            comp: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: 0.22, strum: 0.012, reverb: 0.18 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.22, pan: -0.1, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.65 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { kick: 0.7, hat: 0.3, rim: 0.4 } }
        },
        sections: {
            // イントロ：ギターとベースの刻みに、ドラムが入る。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | C | D7 | D7',
                comp: COMP,
                bass: BASS,
                drums: { kick: repeat('x...x...x...x...', 4, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, thirds: THIRDS, comp: COMP, bass: BASS, drums: DRUMS },
            // A'：マリンバが答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, thirds: THIRDS, echo: ECHO, comp: COMP, bass: BASS, drums: DRUMS_FILL },
            // B：2本目のブラスを抜き、ストリングスの伸ばしで厚くする
            B: { chords: CHORDS_B, lead: SONG_B, comp: COMP, pad: 'hold', bass: BASS, drums: DRUMS },
            // 休憩：ビブラフォンが長い音で歌う。ドラムはキックだけ
            C: { chords: CHORDS_C, vibes: SONG_C, comp: '....x.......x...', pad: 'hold', bass: 'R:8 5:8', drums: { kick: repeat('x.......x.......', 8, '|') } },
            // 最後の A：マリンバを足して、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, thirds: THIRDS, echo: ECHO, comp: COMP, bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('mexican-train', { songs: { train } });
})();
