/**
 * 闘地主の BGM：茶館の昼下がり（ニ長調・4拍子で、五音の節が弾む）
 * 選んだわけ：街角の茶館で、湯気の向こうでカードを打つ人たちを思わせる、軽やかな五音音階の曲
 * A は琴のようにはじく弦が主題を歌い、A' は鈴が答える。B は G から巡って D に落ち着く。
 * 休憩の C はフルートだけがゆったり歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：D | Bm | G | A | D | Bm | Em | A
    const THEME_HEAD = `F#5:4 A5:4 B5:4 A5:4 | D6:4 B5:4 F#5:8 | G5:4 B5:4 D6:4 B5:4 | A5:8 E5:8 |
                        F#5:4 A5:4 D6:4 A5:4 | B5:4 D6:4 B5:4 F#5:4 | E6:4 D6:4 B5:4 G5:4`;
    const THEME = `${THEME_HEAD} | A5:8 E5:8`;
    // A' の終わり：E6 で伸ばして、B の G へ
    const THEME_TURN = `${THEME_HEAD} | A5:4 C#6:4 E6:8`;
    const CHORDS_A = 'D | Bm | G | A | D | Bm | Em | A';

    // A' の鈴：主題が伸ばしている所に、短く答える
    const BELL = `r:16 | r:8 D6:4 F#6:4 | r:16 | r:8 C#6:4 E6:4 |
                  r:16 | r:8 F#6:4 D6:4 | r:16 | r:12 E6:4`;

    const COMP = 'x-----x---x-----';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const chakai = {
        title: '茶館の昼下がり',
        tags: ['明るい', '落ち着いた'],
        genre: '中華風',
        melody: ['lead'],
        bpm: 100,
        swing: 0.08,
        swingUnit: 2,
        gain: 0.14,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.8, volume: 0.9, pan: -0.08, reverb: 0.22, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            flute: { instrument: 'flute', volume: 0.3, pan: 0.1, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'F#4', voices: 3, volume: 0.4, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.5, kick: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：エレピとベースだけ。A（属和音）から主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | Bm | G | A',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：鈴が答え、E で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: BELL,
                keys: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：G から巡って、D に落ち着く
            B: {
                chords: 'G | A | F#m | Bm | Em | A | D | D',
                lead: `D6:6 B5:2 G5:8 | E6:6 C#6:2 A5:8 | C#6:4 A5:4 F#5:4 A5:4 | B5:8 F#5:8 |
                       G5:4 B5:4 E6:4 B5:4 | C#6:4 E6:4 C#6:4 A5:4 | D6:8 A5:4 F#5:4 | F#5:8 r:8`,
                keys: 'x-------x---x---',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：弦を抜き、フルートがゆっくり歌う。太鼓も抜く。A で頭の D へ戻る
            C: {
                chords: 'Bm | G | D | A | Bm | G | A | A',
                flute: `F#5:16 | D5:8 B4:8 | A5:16 | E5:8 C#5:8 |
                        D5:8 B4:8 | G5:8 D5:8 | E5:16 | A5:8 C#6:4 E6:4`,
                keys: 'x---------------',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('dou-dizhu', { songs: { chakai } });
})();
