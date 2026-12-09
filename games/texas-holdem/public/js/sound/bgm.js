/**
 * テキサスホールデムの BGM：ひと勝負（イ短調の、ゆったりスウィングする4拍子）
 * 選んだわけ：カード台の静かな緊張感を、ビブラフォンとエレピの落ち着いたジャズ風で。考える時間が長いゲームなので、重くしない
 * A は主題、A' はベルが合いの手を入れる。B は平行調（ハ長調）に明るくなり、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `E5:4 G5:2 A5:2 C6:4 A5:2 G5:2 | F5:4 A5:4 D6:4 C6:2 A5:2 |
                   B5:6 D6:2 G5:4 B5:4 | E6:8 B5:4 G5:4 |
                   A5:4 C6:4 F6:4 E6:2 C6:2 | D6:4 F6:4 B5:4 A5:4 |
                   G#5:4 B5:4 E6:4 D6:2 B5:2 | A5:8 E5:4 r:4`;
    const CHORDS_A = 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Bm7b5 | E7 | Am7';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 E6:2 C6:2 | r:12 A5:2 F5:2 | r:12 D6:2 B5:2 | r:12 G5:2 E5:2 |
                    r:12 C6:2 A5:2 | r:12 B5:2 D6:2 | r:16 | r:8 E5:2 B4:2 r:4`;

    // エレピ：裏拍を軽く刻む。ベースは表で根音と5度
    const COMP = '..x-..x-..x-..x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.o.x.o.x.o.x.o.', 8, '|') };

    const holdem = {
        title: 'ひと勝負',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ラウンジジャズ風',
        melody: ['lead'],
        bpm: 96,
        swing: 0.1,
        swingUnit: 2,
        gain: 0.09,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.8, pan: -0.08, tremolo: 4, reverb: 0.3, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.55, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | Fmaj7 | Dm7 | E7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：ベルが合いの手を入れる。最後にスネアで B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                bell: ANSWER,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：ハ長調に明るくなり、E7 で休憩へ
            B: {
                chords: 'Cmaj7 | A7 | Dm7 | G7 | Em7 | A7 | Dm7 | E7',
                lead: `G5:4 E6:4 D6:2 C6:2 B5:4 | C#6:4 E6:4 A5:4 G5:4 | F5:4 A5:4 D6:4 A5:2 F5:2 | G5:4 B5:4 F6:4 D6:4 |
                       G5:4 B5:4 E6:4 D6:4 | E6:4 C#6:4 A5:4 G5:4 | D6:4 F6:4 A5:4 C6:4 | G#5:4 B5:4 E6:4 B5:2 G#5:2`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に
            C: {
                chords: 'Am7 | Fmaj7 | G | E7',
                lead: 'E5:8 C5:8 | F5:8 A4:8 | G5:8 D5:8 | B4:12 r:4',
                keys: '....x-......x-..',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 4, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A3: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3', 'A2']
    };

    Sound.register('texas-holdem', { songs: { holdem } });
})();
