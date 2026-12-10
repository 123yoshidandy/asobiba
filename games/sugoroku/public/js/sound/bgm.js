/**
 * 双六の BGM：旅のみち（五音音階の素朴な主題・ハ長調で、のんびり歩く）
 * 選んだわけ：宿場町を1マスずつ歩いていく、のどかな旅。笛が歌い、はじく弦（琴のような音）が和音をころがす
 * A は笛の主題、A' はマリンバの合いの手が答える。B はヘ長調から開いて、ストリングスの伸ばしで厚くする。
 * 休憩の C は、笛が長い音でゆっくり歌い、ドラムはキックだけ
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：ド・レ・ミ・ソ・ラの五音を中心に
    const THEME = `E5:4 G5:2 A5:2 G5:4 E5:4 | A5:4 C6:2 A5:2 G5:4 E5:4 | C6:4 A5:2 G5:2 A5:4 C6:4 | D6:4 B5:2 A5:2 G5:8 |
                   E5:2 G5:2 C6:4 D6:2 C6:2 A5:4 | A5:4 G5:2 E5:2 G5:4 A5:4 | C6:2 A5:2 C6:4 D6:2 B5:2 G5:4 | C6:12 r:4`;
    const CHORDS_A = 'C | Am | F | G | C | Am | F:8 G:8 | C';

    // B：ヘ長調の和音から開く。最後の G で頭の A へ戻る
    const SONG_B = `A5:4 C6:4 F6:4 E6:4 | E6:4 C6:2 A5:2 C6:8 | D6:4 F6:4 A5:4 D6:4 | B5:4 D6:4 G6:4 D6:4 |
                    C6:2 A5:2 F5:4 A5:4 C6:4 | A5:4 E6:4 C6:4 A5:4 | F6:4 D6:4 B5:4 D6:4 | E6:12 r:4`;
    const CHORDS_B = 'F | Am | Dm | G | F | Am | Dm:8 G:8 | C';

    // 休憩：笛が長い音で歌う。最後の G の上で B5 から頭へ
    const SONG_C = `E5:8 G5:8 | C6:8 A5:8 | A5:8 C6:8 | B5:8 D6:8 | G5:8 E5:8 | A5:8 C6:8 | A5:8 F5:8 | D6:8 B5:8`;
    const CHORDS_C = 'C | Am | F | G | C | Am | F | G';

    // マリンバの合いの手：G の終わりと、最後の C で短く答える
    const ECHO = `r:16 | r:16 | r:16 | r:12 D6:2 G6:2 | r:16 | r:16 | r:16 | r:12 E6:2 C6:2`;

    const HARP = '0:2 1:2 2:2 1:2 0:2 1:2 2:2 1:2';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };
    const DRUMS_FILL = {
        kick: repeat('x.......x.......', 7, '|') + '|x.......x.x.....',
        hat: repeat('..x...x...x...x.', 8, '|'),
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.'
    };
    const DRUMS_B = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const roadside = {
        title: '旅のみち',
        tags: ['のどか', '軽快'],
        genre: '和風・ポップ',
        melody: ['lead'],
        bpm: 112,
        gain: 0.095,
        swing: 0.04,
        swingUnit: 2,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'flute', volume: 0.62, pan: -0.05, reverb: 0.3, delay: 0.1 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'C4', brightness: 0.75, volume: 0.56, pan: 0.2, reverb: 0.25 },
            echo: { instrument: 'marimba', volume: 0.38, pan: 0.3, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0.1, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.7, hat: 0.3, rim: 0.4 } }
        },
        sections: {
            // イントロ：はじく弦の和音とベースだけで、G から主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G',
                harp: HARP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|'), hat: repeat('..x...x...x...x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, harp: HARP, bass: BASS, drums: DRUMS },
            // A'：マリンバが答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, harp: HARP, echo: ECHO, bass: BASS, drums: DRUMS_FILL },
            // B：ストリングスの伸ばしで厚くする
            B: { chords: CHORDS_B, lead: SONG_B, harp: HARP, pad: 'hold', bass: BASS, drums: DRUMS_B },
            // 休憩：笛が長い音で歌う。ドラムはキックだけ
            C: { chords: CHORDS_C, lead: SONG_C, pad: 'hold', bass: 'R:8 5:8', drums: { kick: repeat('x.......x.......', 8, '|') } },
            // 最後の A：マリンバを足して、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, harp: HARP, echo: ECHO, bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('sugoroku', { songs: { roadside } });
})();
