/**
 * ゴフスピール の BGM：伏せた札の読み合い（イ短調の、静かに張りつめた軽いビート）
 * 選んだわけ：同時に伏せて出す、腹の探り合いのゲーム。派手に盛り上げず、ビブラフォンの冷えた音と細かいハットで、考える間の緊張を出した
 * A はビブラフォンの主題、B は和音を変えて少し上へ、休憩の C はマリンバがゆっくり歌う。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。イ短調の和音の音を、探るように上り下りして、E に着いたらイへ戻る
    const THEME = `A4:2 C5:2 E5:4 C5:2 A4:2 C5:4 | A4:2 C5:2 F5:4 C5:2 A4:2 C5:4 |
                   G4:2 C5:2 E5:4 C5:2 G4:2 E5:4 | G4:2 B4:2 D5:4 B4:2 G4:2 B4:4 |
                   A4:2 C5:2 E5:4 A5:2 E5:2 C5:4 | F5:2 E5:2 D5:4 C5:2 D5:2 C5:4 |
                   E5:4 G#5:4 B5:4 G#5:4 | A5:12 r:4`;
    const CHORDS_A = 'Am | F | C | G | Am | F | E | Am';

    // 軽い拍：和音は 2・4 拍の裏に弾ませ、ベースは 1・3 拍
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const bluff = {
        title: '伏せた札の読み合い',
        tags: ['静か', '緊張'],
        genre: 'ミニマル',
        melody: ['lead'],
        bpm: 96,
        swing: 0,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.004, velocity: 0.07 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.8, pan: -0.05, tremolo: 3, reverb: 0.3, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            marimba: { instrument: 'marimba', volume: 0.85, pan: 0.15, reverb: 0.25, delay: 0.1 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.4 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.45, hat: 0.3, snare: 0.35 } }
        },
        sections: {
            // イントロ：ベースと和音だけ。E（属和音）で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | Am | F | E',
                keys: COMP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：F・G へ進んで少し上へ。ベルが合いの手を入れる
            B: {
                chords: 'F | G | Am | E | F | G | E | E',
                lead: `C6:2 A5:2 F5:4 A5:2 C6:2 A5:4 | D6:2 B5:2 G5:4 B5:2 D6:2 B5:4 |
                       C6:2 E6:2 A5:4 E6:2 C6:2 A5:4 | B5:4 G#5:4 E5:4 G#5:4 |
                       A5:2 C6:2 F6:4 C6:2 A5:2 C6:4 | B5:2 D6:2 G6:4 D6:2 B5:2 D6:4 |
                       E6:4 D6:2 B5:2 G#5:4 B5:4 | E5:12 r:4`,
                bell: 'r:16 | r:16 | r:16 | r:12 B5:2 E6:2 | r:16 | r:16 | r:16 | r:16',
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o..o....o...', 8, '|') }
            },
            // 休憩：ビブラフォンを抜き、マリンバがゆっくり歌う。E から頭のイへ戻る
            C: {
                chords: 'Am | Dm | F | E | Am | Dm | E | E',
                marimba: `A4:8 E5:8 | D5:8 A4:8 | C5:8 F5:8 | B4:8 G#4:8 |
                         A4:8 C5:8 | D5:8 F5:8 | E5:8 G#5:8 | B5:12 r:4`,
                keys: '..x...x...x...x.',
                bass: 'R:8 5:8',
                drums: { hat: repeat('....o.......o...', 8, '|') }
            },
            // 戻りの A：ストリングスが和音を伸ばして支える
            A2: {
                label: 'A（戻り）',
                chords: CHORDS_A,
                lead: THEME,
                strings: 'hold',
                keys: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('goofspiel', { songs: { bluff } });
})();
