/**
 * ドゥラークの BGM：ふぶきの酒場（ニ短調の、軽く弾む民謡風の4拍子）
 * 選んだわけ：ロシアのトランプなので、アコーディオンと、裏拍のギター風の刻み（エレピ）で、冬の酒場の感じにした。勝負の緊張はあるが、重くしない
 * A は主題、A' はベルが合いの手を入れる。B は平行調（ヘ長調）に明るくなり、休憩の C はフルートがゆっくり歌う
 * 戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。伸ばす音は和音の音に置く
    const THEME = `D5:2 F5:2 A5:4 G5:2 F5:2 E5:2 D5:2 | E5:2 G5:2 A5:4 C#6:2 A5:2 G5:2 E5:2 |
                   D5:2 F5:2 A5:4 D6:4 C6:2 A5:2 | C#6:4 A5:4 E5:4 r:4 |
                   Bb5:2 G5:2 D5:4 Bb5:2 G5:2 D5:2 G5:2 | A5:2 F5:2 D5:4 F5:2 A5:2 D6:4 |
                   C#6:2 E6:2 A5:4 G5:2 E5:2 C#5:4 | D5:8 A4:4 r:4`;
    const CHORDS_A = 'Dm | A7 | Dm | A7 | Gm | Dm | A7 | Dm';

    // A' のベル：主題が休むところに、短く答える
    const ANSWER = `r:12 A5:2 F5:2 | r:12 E5:2 C#5:2 | r:12 F5:2 D5:2 | r:8 E6:2 C#6:2 A5:2 E5:2 |
                    r:12 G5:2 D5:2 | r:12 A5:2 F5:2 | r:12 E5:2 G5:2 | r:8 A4:2 D5:2 F5:2 A5:2`;

    // エレピ：裏拍を軽く刻む。ベースは表で根音と5度
    const COMP = '..x-..x-..x-..x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|') };

    const durak = {
        title: 'ふぶきの酒場',
        tags: ['軽快', '緊張感'],
        genre: '民謡風',
        melody: ['lead'],
        bpm: 118,
        swing: 0.04,
        swingUnit: 1,
        gain: 0.117,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'accordion', volume: 1.3, pan: -0.08, reverb: 0.2, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.22, pan: 0.3, reverb: 0.3, delay: 0.15 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.15, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.32, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { kick: 0.55, hat: 0.5, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと裏打ちだけ。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | Gm | A7',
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
            // B：ヘ長調に明るくなり、A7 で休憩へ
            B: {
                chords: 'F | C | Dm | A7 | Bb | F | Gm | A7',
                lead: `A5:4 C6:4 F6:4 C6:4 | G5:4 C6:4 E6:4 C6:4 | A5:4 D6:4 F6:4 D6:4 | E6:4 C#6:4 A5:4 E5:4 |
                       D6:4 Bb5:4 F5:4 Bb5:4 | C6:4 A5:4 F5:4 A5:4 | Bb5:4 G5:4 D5:4 G5:4 | C#6:2 E6:2 A5:4 G5:2 E5:2 C#5:4`,
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o.......o...', 8, '|') }
            },
            // 休憩：アコーディオンを抜き、フルートがゆっくり歌う。裏打ちは半分に
            C: {
                chords: 'Dm | Bb | Gm | A7',
                flute: 'F5:8 D5:8 | D5:8 F5:8 | D5:8 Bb4:8 | E5:12 r:4',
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

    Sound.register('durak', { songs: { durak } });
})();
