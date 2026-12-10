/**
 * ハイ&ロー の BGM：ちょっと賭けてみる（ト長調の、軽く弾むスウィング）
 * 選んだわけ：ハイかローか、当たれば続けて、外れても次がある。気楽に張る手軽な遊びなので、重くせず、マリンバが跳ねる軽快なテンポにした
 * A はマリンバの主題、B は和音を変えて少し上へ、休憩の C はビブラフォンがゆっくり歌う。戻りの A はストリングスで支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。ト長調の和音の音を、跳ねるように上り下りして、D に着いたら G へ戻る
    const THEME = `G5:2 B5:2 D6:4 B5:2 G5:2 B5:4 | E5:2 G5:2 B5:4 G5:2 E5:2 G5:4 |
                   A5:2 C6:2 A5:4 E5:2 A5:2 C6:4 | F#5:2 A5:2 D6:4 A5:2 F#5:2 A5:4 |
                   D6:2 B5:2 G5:4 B5:2 D6:2 B5:4 | E5:2 G5:2 C6:4 G5:2 E5:2 G5:4 |
                   A5:4 F#5:4 D5:4 F#5:4 | G5:12 r:4`;
    const CHORDS_A = 'G | Em | Am | D | G | C | D | G';

    // 軽い拍：和音は 2・4 拍の裏に弾ませ、ベースは 1・3 拍
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), snare: repeat('....o.......o...', 8, '|') };

    const bet = {
        title: 'ちょっと賭けてみる',
        tags: ['軽快', '明るい'],
        genre: 'スウィング',
        melody: ['lead'],
        bpm: 108,
        swing: 0.12,
        gain: 0.09,
        reverb: { seconds: 1.1, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.85, pan: -0.05, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.3, pan: 0.3, reverb: 0.3, delay: 0.15 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.2, tremolo: 4, reverb: 0.3, delay: 0.15 },
            strings: { instrument: 'strings', mode: 'chords', center: 'E4', voices: 3, volume: 0.2, pan: -0.25, reverb: 0.35 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.5, pan: 0.25, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { kick: 0.5, hat: 0.35, snare: 0.4 } }
        },
        sections: {
            // イントロ：ベースと和音だけ。D（属和音）で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | G | C | D',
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
            // B：C・D へ進んで少し上へ。ベルが合いの手を入れる
            B: {
                chords: 'C | D | Bm | Em | C | D | G | D',
                lead: `G5:4 E5:2 G5:2 C6:4 G5:2 E5:2 | A5:4 F#5:2 A5:2 D6:4 A5:2 F#5:2 |
                       B5:4 D6:4 F#5:4 B5:4 | G5:4 B5:4 E5:4 G5:4 |
                       E5:2 G5:2 C6:4 B5:2 A5:2 G5:4 | D6:4 A5:4 F#5:4 A5:4 |
                       B5:4 D6:4 G5:4 B5:4 | A5:6 F#5:2 D5:8`,
                bell: 'r:16 | r:16 | r:16 | r:12 D6:2 G6:2 | r:16 | r:16 | r:16 | r:16',
                keys: COMP,
                bass: BASS,
                drums: { ...BEAT, snare: repeat('....o..o....o...', 8, '|') }
            },
            // 休憩：マリンバを抜き、ビブラフォンがゆっくり歌う。D から頭の G へ戻る
            C: {
                chords: 'Em | C | G | D | Em | C | D | D',
                vibes: `B4:8 G5:8 | G4:8 E5:8 | D5:8 B4:8 | A4:8 F#5:8 |
                        B4:8 E5:8 | C5:8 G5:8 | F#5:8 A5:8 | A5:12 r:4`,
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

    Sound.register('high-low', { songs: { bet } });
})();
