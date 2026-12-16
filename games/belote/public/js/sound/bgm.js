/**
 * ベロットの BGM：セーヌ川のスウィング（イ短調の4拍子で、クラリネットが歌う）
 * 選んだわけ：フランスで長く親しまれてきた札遊びに、パリのカフェで流れるような、マヌーシュ・スウィングの軽い揺れ
 * ギターが1拍ごとに和音を刻み、ベースが4分音符で歩く。A' はフルートが低く寄り添い、
 * B は明るいハ長調へ移って和音を巡る。休憩の C はフルートがゆったり歌い、ギターだけが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：Am | Dm | E7 | Am | Am | Dm | E7 | Am
    const THEME_HEAD = `E5:4 A5:4 C6:4 B5:2 A5:2 | D6:4 C6:2 D6:2 F6:4 D6:4 | E6:4 D6:4 B5:4 G#5:4 | A5:8 r:4 E5:4 |
                        E5:4 A5:4 C6:4 E6:4 | F6:4 E6:2 D6:2 A5:4 D6:4 | G#5:4 B5:4 D6:4 B5:4`;
    const THEME = `${THEME_HEAD} | A5:12 r:4`;
    // A' の終わり：Am から B の C へ向かって上がる
    const THEME_TURN = `${THEME_HEAD} | A5:4 C6:4 E6:8`;
    const CHORDS_A = 'Am | Dm | E7 | Am | Am | Dm | E7 | Am';

    // A' のフルート：和音の3度か5度を、低く伸ばす
    const FLUTE = 'C5:16 | A4:16 | G#4:16 | E5:16 | C5:16 | A4:16 | B4:16 | C5:16';

    const BASS = 'R:4 5:4 3:4 5:4';
    const GUITAR = 'x...o...x...o...';
    const KICK = repeat('x.......x.......', 8, '|');
    const HAT = repeat('..x...x...x...x.', 8, '|');
    const SNARE = repeat('....o.......o...', 8, '|');

    // マヌーシュ・スウィング：クラリネットの主旋律に、ギターの刻みと歩くベース
    const seine = {
        title: 'セーヌ川のスウィング',
        tags: ['おしゃれ', '軽快'],
        genre: 'スウィング',
        melody: ['lead'],
        bpm: 128,
        swing: 0.12,
        swingUnit: 2,
        gain: 0.09,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.7, pan: -0.06, attack: 0.04, release: 0.2, vibrato: 4, reverb: 0.25, delay: 0.08 },
            flute: { instrument: 'flute', volume: 0.42, pan: 0.25, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, volume: 0.85, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.45, volume: 1, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, cutoff: 6000, levels: { kick: 0.55, snare: 0.4, hat: 0.35 } }
        },
        sections: {
            // イントロ：ギターとベースから。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | Dm | Am | E7',
                guitar: GUITAR,
                bass: BASS,
                drums: { hat: repeat('..x...x...x...x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT, snare: SNARE }
            },
            // A'：フルートが低く寄り添い、E で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                flute: FLUTE,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT, snare: SNARE }
            },
            // B：ハ長調へ移り、和音を巡って E7 で A へ戻る
            B: {
                chords: 'C | G7 | C | A7 | Dm | G7 | C | E7',
                lead: `G5:4 C6:4 E6:4 C6:4 | D6:4 B5:4 G5:4 B5:4 | E6:4 G6:4 E6:4 C6:4 | C#6:4 E6:4 A6:4 E6:4 |
                       D6:4 F6:4 A5:4 D6:4 | B5:4 D6:4 F6:4 D6:4 | E6:4 C6:4 G5:4 C6:4 | B5:4 G#5:4 E5:4 B5:4`,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: repeat('x...x...x.......', 8, '|'), hat: HAT, snare: SNARE }
            },
            // 休憩：クラリネットとドラムを抜き、フルートがゆったり歌う。E7 で頭の Am へ戻る
            C: {
                chords: 'Am | F | C | G | Am | Dm | E7 | E7',
                flute: 'E6:8 C6:8 | A5:8 C6:8 | E6:8 G6:4 E6:4 | D6:8 B5:8 | C6:8 E6:8 | D6:8 A5:8 | G#5:8 B5:8 | B5:4 D6:4 B5:4 G#5:4',
                guitar: '....o.......o...',
                bass: 'R:8 5:8',
                drums: { hat: repeat('x...x...x...x...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('belote', { songs: { seine } });
})();
