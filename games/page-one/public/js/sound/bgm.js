/**
 * ページワンの BGM：めくるたびに（軽快なポップ・ヘ長調の4拍子）
 * 選んだわけ：4枚の手札を出し合う、気軽でテンポのよいカードゲームに、マリンバとピチカートの弾む曲
 * A' ではベルが合いの手を入れ、B は少し高い所で歌い、弦が支える。休憩の C はビブラフォンだけがまばらに歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：F | Dm7 | Bb | C | F | Dm7 | Gm7 | C7
    const THEME = `A5:4 C6:4 A5:4 F5:4 | D5:4 F5:4 A5:4 D6:4 | D6:4 C6:4 Bb5:4 F5:4 | G5:4 E5:4 G5:4 C6:4 |
                   A5:4 C6:4 F6:8 | D6:4 C6:4 A5:4 F5:4 | G5:4 Bb5:4 D6:4 Bb5:4 | C6:8 G5:4 E5:4`;
    const CHORDS_A = 'F | Dm7 | Bb | C | F | Dm7 | Gm7 | C7';

    const BASS = 'R:4 5:4 R:4 5:4';
    const KICK = repeat('x.......x.......', 8, '|');
    const HAT = repeat('x.x.x.x.x.x.x.x.', 8, '|');
    const SNARE = repeat('....x.......x...', 8, '|');

    // 弾むポップ：マリンバの主旋律に、ピチカートの分散和音と、軽いドラム
    const pop = {
        title: 'めくるたびに',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 100,
        swing: 0.08,
        swingUnit: 2,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.8, pan: -0.08, reverb: 0.2, delay: 0.1 },
            vibes: { instrument: 'vibes', volume: 0.6, pan: 0.15, tremolo: 4, reverb: 0.3, delay: 0.15 },
            bell: { instrument: 'bell', volume: 0.42, pan: 0.3, decay: 1.6, reverb: 0.35, delay: 0.2 },
            keys: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.55, pan: 0.2, brightness: 0.7, reverb: 0.2, delay: 0.1 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: -0.15, attack: 0.5, release: 0.8, brightness: 0.6, reverb: 0.4 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 6000, levels: { kick: 0.6, snare: 0.5, hat: 0.4 } }
        },
        sections: {
            // イントロ：ピチカートとベースから。C7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'F | Dm7 | Gm7 | C7',
                keys: '0:2 1 2 1 3 1 2 1',
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: '0:2 1 2 1 3 1 2 1',
                bass: BASS,
                drums: { kick: KICK, hat: HAT, snare: SNARE }
            },
            // A'：ベルが、和音の音で合いの手を入れる
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                bell: 'r:16 | r:16 | r:16 | r:12 E6:4 | r:16 | r:16 | r:16 | r:12 C6:4',
                keys: '0:2 1 2 1 3 1 2 1',
                bass: BASS,
                drums: { kick: KICK, hat: HAT, snare: SNARE }
            },
            // B：少し高い所で歌い、弦が支える。C7 で休憩へ
            B: {
                chords: 'Bb | C | Am7 | Dm7 | Gm7 | C7 | F | C7',
                lead: `F5:4 Bb5:4 D6:8 | E6:4 D6:4 C6:8 | A5:4 C6:4 E6:4 C6:4 | D6:4 A5:4 F5:4 A5:4 |
                       Bb5:4 D6:4 G6:4 F6:4 | E6:4 G5:4 Bb5:4 E5:4 | A5:4 C6:4 A5:4 F5:4 | G5:8 E5:4 G5:4`,
                strings: 'hold',
                keys: '0:2 1 2 1 3 1 2 1',
                bass: BASS,
                drums: { kick: repeat('x.......x...x...', 8, '|'), hat: HAT, snare: SNARE }
            },
            // 休憩：マリンバとドラムを抜き、ビブラフォンがゆったり歌う。C7 で頭の F へ戻る
            C: {
                chords: 'F | Dm7 | Gm7 | C7 | F | Bb | C | C7',
                vibes: `A5:8 C6:8 | D6:8 A5:8 | Bb5:8 D6:8 | E5:8 G5:8 | A5:8 F5:8 | D6:8 Bb5:8 | C6:8 E6:8 | G5:4 Bb5:4 E5:8`,
                keys: '0:4 2 1 3',
                bass: 'R:8 5:8',
                drums: { hat: repeat('x...x...x...x...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('page-one', { songs: { pop } });
})();
