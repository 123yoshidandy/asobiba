/**
 * ダウトの BGM：うたがいの目（イ短調の、軽く忍び足のワルツ風でない4拍子）
 * 選んだわけ：うそを見やぶる駆け引きなので、短調で、はじくマリンバと裏打ちのエレピで、しのび足の感じにした。重くしない
 * A は主題、A' はベルが合いの手を入れる。B は平行調（ハ長調）に明るくなり、休憩の C はビブラフォンがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `E5:2 A5:2 C6:2 A5:2 E5:4 r:4 | E5:2 A5:2 C6:2 E6:2 C6:4 r:4 |
                   C5:2 F5:2 A5:2 F5:2 C6:4 r:4 | C5:2 F5:2 A5:2 C6:2 A5:4 r:4 |
                   D5:2 F5:2 A5:2 F5:2 D6:4 C6:2 A5:2 | B4:2 E5:2 G#5:2 B5:2 E6:4 r:4 |
                   A5:4 C6:2 E6:2 A5:4 C6:2 B5:2 | G#5:4 E5:4 B4:4 E5:4`;
    const CHORDS_A = 'Am | Am | F | F | Dm | E7 | Am | E7';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 E6:2 C6:2 | r:12 A5:2 E5:2 | r:12 C6:2 A5:2 | r:12 F5:2 A5:2 |
                    r:16 | r:12 B5:2 G#5:2 | r:16 | r:8 E5:2 B4:2 r:4`;

    // エレピ：裏拍を軽く刻む。ベースは表で根音と5度
    const COMP = '..x-..x-..x-..x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const doubt = {
        title: 'うたがいの目',
        tags: ['短調', '駆け引き'],
        genre: 'ミステリー風',
        melody: ['lead'],
        bpm: 104,
        swing: 0.06,
        swingUnit: 1,
        gain: 0.1,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.08, reverb: 0.2, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.55, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.55, hat: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | Dm | E7',
                keys: COMP,
                bass: BASS,
                drums: { hat: repeat('..x...x...x...x.', 4, '|') }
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
                chords: 'C | G | Am | Em | F | C | Dm | E7',
                lead: `G5:4 E6:4 D6:2 C6:2 G5:4 | B5:4 D6:4 G5:4 r:4 | C6:4 A5:4 E5:4 A5:2 C6:2 | B5:4 G5:4 E5:4 r:4 |
                       A5:4 C6:4 F5:4 A5:4 | G5:2 C6:2 E6:4 D6:2 C6:2 G5:4 | F5:4 A5:4 D6:4 A5:4 | G#5:4 B5:4 E6:4 B5:2 G#5:2`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。裏打ちは半分に
            C: {
                chords: 'Am | F | C | E7',
                vibes: 'E5:8 C5:8 | F5:8 A4:8 | G5:8 E5:8 | B4:12 r:4',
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

    Sound.register('doubt', { songs: { doubt } });
})();
