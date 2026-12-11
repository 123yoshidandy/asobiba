/**
 * シックスティシックスの BGM：山小屋のポルカ（フォーク・ハ長調の4拍子で、アコーディオンが歌う）
 * 選んだわけ：ドイツやオーストリアの山あいで親しまれてきた2人用の札遊びに、素朴で軽やかなポルカ
 * 2拍目と4拍目にギターが刻み、ベースが1拍目と3拍目を弾む。A' はクラリネットが低く寄り添い、
 * B はト長調へ寄り道して和音を巡る。休憩の C はフルートがゆったり歌い、ギターだけが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：C | Am | F | G | C | Am | Dm | G7
    const THEME_HEAD = `E5:4 G5:4 C6:4 G5:4 | A5:4 E5:4 C6:4 A5:4 | F5:4 A5:4 C6:4 A5:4 | B5:4 D6:4 G5:4 B5:4 |
                        C6:4 E6:4 G6:4 E6:4 | E6:4 C6:4 A5:4 C6:4 | D6:4 F6:4 A5:4 D6:4`;
    const THEME = `${THEME_HEAD} | B5:4 D6:4 F6:4 D6:4`;
    // A' の終わり：G7 で伸ばして、B の F へ（高い G から下りる）
    const THEME_TURN = `${THEME_HEAD} | B5:4 D6:4 G6:8`;
    const CHORDS_A = 'C | Am | F | G | C | Am | Dm | G7';

    // A' のクラリネット：和音の3度か5度を、低く伸ばす
    const CLARINET = 'G4:16 | E4:16 | A4:16 | D5:16 | G4:16 | E4:16 | F4:16 | B4:16';

    const BASS = 'R:4 5:4 R:4 5:4';
    const GUITAR = '....x.......x...';
    const KICK = repeat('x.......x.......', 8, '|');
    const HAT = repeat('x.x.x.x.x.x.x.x.', 8, '|');
    const SNARE = repeat('....x.......x...', 8, '|');

    // フォーク：アコーディオンの主旋律に、ギターの刻みと弾むベース
    const alpine = {
        title: '山小屋のポルカ',
        tags: ['明るい', '軽快'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 120,
        swing: 0.05,
        swingUnit: 2,
        gain: 0.14,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'accordion', volume: 0.95, pan: -0.08, reverb: 0.2, delay: 0.08 },
            clarinet: { instrument: 'clarinet', volume: 0.4, pan: 0.3, attack: 0.08, release: 0.25, vibrato: 5, reverb: 0.3 },
            flute: { instrument: 'flute', volume: 0.4, pan: 0.1, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 4, volume: 0.42, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.45, volume: 0.75, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 6000, levels: { kick: 0.6, snare: 0.5, hat: 0.35 } }
        },
        sections: {
            // イントロ：ギターとベースから。G7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | F | C | G7',
                guitar: GUITAR,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT, snare: SNARE }
            },
            // A'：クラリネットが低く寄り添い、G で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                clarinet: CLARINET,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: KICK, hat: HAT, snare: SNARE }
            },
            // B：ト長調へ寄り道して和音を巡り、G7 で休憩へ
            B: {
                chords: 'F | C | Dm | G | Em | Am | D7 | G7',
                lead: `A5:4 C6:4 F6:4 C6:4 | G5:4 C6:4 E6:4 C6:4 | F5:4 A5:4 D6:4 A5:4 | G5:4 B5:4 D6:4 G6:4 |
                       E6:4 B5:4 G5:4 B5:4 | C6:4 E6:4 A6:4 E6:4 | F#6:4 D6:4 A5:4 C6:4 | D6:4 B5:4 G5:8`,
                guitar: GUITAR,
                bass: BASS,
                drums: { kick: repeat('x.......x...x...', 8, '|'), hat: HAT, snare: SNARE }
            },
            // 休憩：アコーディオンとドラムを抜き、フルートがゆったり歌う。G7 で頭の C へ戻る
            C: {
                chords: 'C | G | Am | Em | F | C | Dm | G7',
                flute: 'E6:8 G6:8 | D6:8 B5:8 | C6:8 E6:8 | B5:8 G5:8 | A5:8 C6:8 | G5:8 E6:8 | F6:8 A5:8 | B5:4 D6:4 G5:8',
                guitar: '....x.......x...',
                bass: 'R:8 5:8',
                drums: { hat: repeat('x...x...x...x...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('sixty-six', { songs: { alpine } });
})();
