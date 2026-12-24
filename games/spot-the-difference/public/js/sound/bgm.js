/**
 * 間違い探しの BGM：虫めがねの午後（ト長調・軽いスウィング風のピチカート）
 * 選んだわけ：絵をじっくり見比べる遊びなので、ゆったりめのテンポで、主役の音は短く間を空ける
 * A は主題、B は少し高く歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em7 | Am7 | D7 | G | Em7 | C | D7';
    const THEME = `B5:4 D6:4 r:4 G5:4 | G5:6 B5:2 E6:8 | C6:4 E6:4 r:4 A5:4 | A5:6 C6:2 F#6:8 |
                   D6:4 B5:4 r:4 D6:4 | E6:6 D6:2 B5:8 | E6:4 C6:4 G5:4 E6:4 | D6:12 r:4`;
    const CHORDS_B = 'C | Bm7 | Am7 | D7 | C | Bm7 | Em7 | Am7:8 D7:8';
    const THEME_B = `E6:4 G6:4 C6:8 | D6:4 F#6:4 B5:8 | C6:4 E6:4 G6:8 | F#6:4 A6:4 D6:8 |
                     G6:6 E6:2 C6:8 | F#6:6 D6:2 B5:8 | G6:4 E6:4 B5:4 D6:4 | C6:4 E6:4 F#6:4 D6:4`;
    const WALK = 'R:8 5:8';
    const PLUCK = '0:4 2:4 1:4 2:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        hat: repeat('....o.......o...', 8, '|')
    };

    const songs = {
        magnifier: {
            title: '虫めがねの午後',
            tags: ['落ち着いた', 'かわいい'],
            genre: 'スウィング',
            melody: ['lead'],
            bpm: 96,
            gain: 0.11,
            reverb: { seconds: 1.6, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
            humanize: { time: 0.006, velocity: 0.07 },
            parts: {
                lead: { instrument: 'vibes', volume: 0.55, pan: -0.1, reverb: 0.3, delay: 0.1 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.4, pan: 0.2, reverb: 0.2 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.8 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.3, kick: 0.4 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'G | Em7 | Am7 | D7', comp: PLUCK, bass: WALK },
                A: { chords: CHORDS_A, lead: THEME, comp: PLUCK, pad: 'hold', bass: WALK, drums: BEAT },
                B: { chords: CHORDS_B, lead: THEME_B, comp: PLUCK, pad: 'hold', bass: WALK, drums: BEAT }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A']
        }
    };

    Sound.register('spot-the-difference', { songs, effects: {} });
})();
