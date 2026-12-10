/**
 * ライアーズダイスの BGM：嘘つきたちの酒場（ハ短調のスウィング・ジャズ。ゆったりして、少し怪しい）
 * 選んだわけ：カップを伏せて、はったりと探り合いを楽しむゲームなので、薄暗い酒場のジャズ
 * ピアノが短調の主題を、間を置いてつぶやくように歌い、エレピが裏拍で和音を刻む。ベースは4分で歩き、ブラシのドラムが揺れる
 * A' はビブラフォンが主題の合間に答える。B は変ホ長調へ明るく開く。休憩の C はピアノとドラムを抜き、ビブラフォンがひとりで歌う
 * どの区間も G7 で終わり、頭の Cm7 へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。最後は G7 の上で、ハ短調の主音へ向かう導音（B）で止まる
    const THEME = `G5:2 r:2 Eb5:2 G5:2 Bb5:6 r:2 | Ab5:4 G5:2 F5:2 C5:8 | F5:4 Ab5:4 C6:6 r:2 | B5:4 D6:4 G5:8 |
                   Eb5:2 G5:2 C6:4 Bb5:4 G5:4 | Ab5:4 C6:4 Ab5:8 | F5:4 Ab5:4 D5:4 F5:4 | D5:4 F5:4 B4:8`;
    // A' は、後半の終わりを変えて B の Fm7 へつなぐ
    const THEME_TURN = `G5:2 r:2 Eb5:2 G5:2 Bb5:6 r:2 | Ab5:4 G5:2 F5:2 C5:8 | F5:4 Ab5:4 C6:6 r:2 | B5:4 D6:4 G5:8 |
                        Eb5:2 G5:2 C6:4 Bb5:4 G5:4 | Ab5:4 C6:4 Ab5:8 | F5:4 Ab5:4 D5:4 F5:4 | D5:4 F5:4 G5:8`;
    const CHORDS_A = 'Cm7 | Fm7 | Dm7b5 | G7 | Cm7 | Ab | Dm7b5 | G7';

    // A' のビブラフォン：主題が伸ばしている所で、短く答える
    const VIBES_A = `r:16 | r:8 C6:2 Eb6:2 G5:4 | r:16 | r:12 D6:2 F6:2 |
                     r:16 | r:8 Eb6:2 C6:2 Ab5:4 | r:16 | r:16`;

    // B：変ホ長調へ開く。G7 で頭の Cm7 へ戻る
    const CHORDS_B = 'Fm7 | Bb7 | Ebmaj7 | Abmaj7 | Dm7b5 | G7 | Cm7 | G7';
    const SONG_B = `C6:4 Ab5:4 F5:8 | D6:4 F5:4 Ab5:8 | G5:6 Bb5:2 D6:8 | C6:4 Eb5:4 G5:8 |
                    F5:4 Ab5:4 C6:8 | B5:6 D6:2 G5:8 | Eb5:4 G5:4 Bb5:8 | D6:4 B5:4 G5:4 D5:4`;

    // 休憩：ビブラフォンがひとりで歌う
    const CHORDS_C = 'Cm7 | Fm7 | Ebmaj7 | Abmaj7 | Dm7b5 | G7 | Cm7 | G7';
    const VIBES_C = `G5:8 Bb5:8 | Ab5:8 C6:8 | Bb5:8 G5:8 | C6:8 Eb5:8 |
                     F5:8 Ab5:8 | B5:8 D6:8 | C6:12 r:4 | r:8 D6:4 B5:4`;

    // エレピ：裏拍で和音を刻む（チャールストン）
    const COMP = 'x-------..x-....';
    const COMP_SOFT = 'x---------------';
    // ベース：4分で歩く。最後の小節だけ、頭の Cm7 へ半音で近づく
    const WALK = 'R:4 3:4 5:4 3:4';
    const WALK_END = 'R:4 5:4 3:4 5-:4';
    // ドラム：ブラシのスウィング。キックは軽く、スネアは2拍と4拍
    const DRUMS = {
        hat: repeat('x...x.xxx...x.xx', 8, '|'),
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|')
    };
    const DRUMS_LIGHT = { hat: repeat('x...x.xxx...x.xx', 8, '|'), swish: repeat('....x.......x...', 8, '|') };

    // 酒場のジャズ：ピアノ・エレピ・ウッドベース・ブラシ
    const sakaba = {
        title: '嘘つきたちの酒場',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 100,
        swing: 0.14,
        swingUnit: 2,
        gain: 0.125,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.12 },
        parts: {
            lead: { instrument: 'piano', volume: 0.55, pan: -0.1, decay: 0.8, brightness: 0.7, reverb: 0.3, delay: 0.1 },
            vibes: { instrument: 'vibes', volume: 0.45, pan: 0.25, reverb: 0.4, delay: 0.2 },
            comp: { instrument: 'epiano', mode: 'chords', center: 'C4', voices: 3, volume: 0.4, pan: 0.15, gate: 0.5, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, volume: 0.75 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.05, cutoff: 7000, levels: { hat: 0.55, kick: 0.45, snare: 0.5, swish: 0.6 } }
        },
        sections: {
            // イントロ：ベースとブラシだけで4小節。最後は G7 で主題の Cm7 へ
            intro: {
                label: 'イントロ',
                chords: 'Cm7 | Fm7 | Dm7b5 | G7',
                comp: '................|................|x-------..x-....|x-------..x-....',
                bass: `${WALK} | ${WALK} | ${WALK} | ${WALK_END}`,
                drums: { hat: repeat('x...x.xxx...x.xx', 4, '|'), kick: repeat('x.......x.......', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: COMP,
                bass: `${WALK} | ${WALK} | ${WALK} | ${WALK_END}`,
                drums: DRUMS
            },
            // A'：ビブラフォンが主題の合間に答える。最後は Fm7 へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                vibes: VIBES_A,
                comp: COMP,
                bass: `${WALK} | ${WALK} | ${WALK} | ${WALK_END}`,
                drums: DRUMS
            },
            // B：変ホ長調へ開き、エレピは伸ばし、ベースは2拍で踏む。G7 で休憩へ
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: COMP_SOFT,
                bass: 'R:8 5:8',
                drums: DRUMS_LIGHT
            },
            // 休憩：ピアノとドラムを抜き、ビブラフォンがひとりで歌う
            C: {
                chords: CHORDS_C,
                vibes: VIBES_C,
                comp: COMP_SOFT,
                bass: 'R:8 5:8',
                drums: { swish: repeat('....x.......x...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('liars-dice', { songs: { sakaba } });
})();
