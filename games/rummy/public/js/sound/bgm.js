/**
 * ラミーの BGM：昼下がりの卓（ト長調・4拍子で、軽やかに弾む）
 * 選んだわけ：数人で卓を囲み、札を出したり足したりして手札を減らしていく明るいゲームなので、ピアノの主題とマリンバの分散和音で、陽の入る居間のような軽さにした
 * A は主題、A' はベルが答える。B は C から D へ巡って落ち着く。休憩の C はベルだけが歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の構成音の上で、軽く歌う
    const THEME_HEAD = `B4:4 D5:4 G5:4 D5:4 | E5:6 B4:2 G5:4 E5:4 | G5:4 E5:4 C5:4 E5:4 | D5:6 A4:2 F#5:8 |
                        B4:4 D5:4 G5:4 B5:4 | D5:6 F#5:2 B5:8 | C6:4 G5:4 E5:4 G5:4`;
    const THEME = `${THEME_HEAD} | A5:4 F#5:4 D5:4 A4:4`;
    // A' の終わり：F# から A へ伸ばして、B の C へ
    const THEME_TURN = `${THEME_HEAD} | F#5:8 A5:8`;
    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D';

    // A' のベル：主題が伸ばしている所に、短く答える
    const BELL_ANSWER = `r:16 | r:8 B5:4 G5:4 | r:16 | r:8 A5:4 D5:4 |
                         r:16 | r:8 D6:4 B5:4 | r:16 | r:12 A5:4`;

    const COMP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const rummy = {
        title: '昼下がりの卓',
        tags: ['明るい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 108,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.14,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', brightness: 0.7, volume: 0.72, pan: -0.08, reverb: 0.22, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.7, pan: 0.25, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'D4', volume: 0.55, pan: 0.18, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.45, kick: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：マリンバとベースだけ。D で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                comp: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ベルが答え、A で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: BELL_ANSWER,
                comp: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：C から D へ巡って、D で落ち着く
            B: {
                chords: 'C | G/B | Am | D | Em | C | D | D',
                lead: `E5:4 G5:4 C6:4 G5:4 | D5:4 G5:4 B5:4 G5:4 | E5:4 A5:4 C6:4 A5:4 | F#5:8 D5:4 A4:4 |
                       G5:4 B5:4 G5:4 E5:4 | E5:4 C5:4 E5:4 G5:4 | A5:8 F#5:4 D5:4 | D5:8 r:8`,
                comp: '0:2 2 1 2 3 2 1 2',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：ピアノを抜き、ベルがゆっくり歌う。太鼓も抜く。F# から頭の G へ戻る
            C: {
                chords: 'Em | C | G | D | Em | C | D | D',
                bell: `B5:8 G5:8 | E5:8 G5:8 | D5:8 B4:8 | F#5:8 A5:8 |
                       G5:8 E5:8 | C5:8 E5:8 | F#5:8 D5:8 | A4:8 D5:4 F#5:4`,
                comp: '0:4 2 1 2',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('rummy', { songs: { rummy } });
})();
