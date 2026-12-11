/**
 * ピケの BGM：夜会のガヴォット（ト長調の4拍子で、ピアノが軽やかに歌う）
 * 選んだわけ：フランスで長く遊ばれてきた古典のトランプ遊びに、宮廷の舞曲ガヴォットのような、きりっとして品のある足取り
 * A はピアノが主題を歌い、A' はフルートが高い所で寄り添う。B は和音を巡って、C でピアノとドラムを休ませ、フルートがゆったり歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節、4拍子）：G | D | Em7 | C | G/B | Am7 | D7 | G
    const THEME_HEAD = `D6:4 B5:2 G5:2 B5:4 D6:4 | A5:4 F#5:2 D5:2 F#5:4 A5:4 | G5:4 B5:2 E6:2 D6:4 B5:4 | E6:4 C6:2 G5:2 E5:4 G5:4 |
                        D6:4 B5:4 G5:4 B5:4 | A5:4 C6:2 E6:2 C6:4 A5:4 | F#5:4 A5:4 C6:4 A5:4`;
    const THEME = `${THEME_HEAD} | G5:4 B5:4 D6:8`;
    // A' の終わり：D7 の和音をのぼって、B の C へ
    const THEME_TURN = `${THEME_HEAD} | A5:4 F#5:4 D6:4 C6:4`;
    const CHORDS_A = 'G | D | Em7 | C | G/B | Am7 | D7 | G';

    const BASS = 'R:4 r:2 5:2 R:4 r:2 5:2';
    const GUITAR = 'x..x..x.x..x..x.';
    const KICK = repeat('x...x...x...x...', 8, '|');
    const HAT = repeat('..x...x...x...x.', 8, '|');

    const gavotte = {
        title: '夜会のガヴォット',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ガヴォット',
        melody: ['lead'],
        bpm: 104,
        stepsPerBar: 16,
        gain: 0.071,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.85, pan: -0.06, reverb: 0.25, delay: 0.08 },
            flute: { instrument: 'flute', volume: 0.4, pan: 0.2, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: 0.1, reverb: 0.3 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, volume: 0.6, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.45, volume: 1, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, cutoff: 6000, levels: { kick: 0.55, hat: 0.3 } }
        },
        sections: {
            // イントロ：ギターとベースから。D7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | C | Em | D7',
                guitar: GUITAR,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // A'：フルートが和音の高い音で寄り添い、D7 で B へ
            A2: {
                label: "A'",
                chords: 'G | D | Em7 | C | G/B | Am7 | D7 | D7',
                lead: THEME_TURN,
                flute: 'B5:16 | F#6:16 | G6:16 | E6:16 | D6:16 | C6:16 | A5:16 | F#5:8 A5:8',
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            // B：和音を巡り、D7 で C へ
            B: {
                chords: 'C | G/B | Am7 | Em7 | Am7 | D7 | G | D7',
                lead: `E6:4 D6:2 C6:2 G5:4 E5:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | C6:4 E6:2 C6:2 A5:4 C6:4 | B5:4 G5:2 E5:2 G5:4 B5:4 |
                       A5:4 C6:4 E6:4 C6:4 | D6:4 C6:2 A5:2 F#5:4 A5:4 | B5:4 D6:4 G5:4 B5:4 | A5:4 F#5:4 A5:4 C6:4`,
                strings: 'hold',
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 8, '|'), hat: HAT }
            },
            // 休憩：ピアノとドラムを抜き、フルートがゆったり歌う。D7 で頭の G へ戻る
            C: {
                chords: 'G | Em7 | C | D7 | G | Em7 | Am7 | D7',
                flute: 'B5:8 D6:8 | B5:8 G5:8 | E5:8 G5:8 | F#5:8 A5:8 | D6:8 B5:8 | G5:8 B5:8 | C6:8 E6:8 | D6:12 C6:4',
                strings: 'hold',
                guitar: 'x...x...x...x...',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'A2']
    };

    Sound.register('piquet', { songs: { gavotte } });
})();
