/**
 * くだもの箱の BGM：ひだまりの果樹園（ヘ長調・のんびりしたボサノバ風）
 * 選んだわけ：落とす場所をゆっくり考える遊びなので、テンポは遅めにして、主役のカリンバ風の音は間を空ける。長く聞いても疲れないようにする
 * A は主題、B は少し高く歌う。C は休憩で、ベルだけがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'F | Dm7 | Gm7 | C7 | F | Dm7 | Bb | C7';
    const THEME = `A5:6 C6:2 F6:4 r:4 | F6:6 D6:2 A5:4 r:4 | Bb5:4 D6:4 G6:4 D6:4 | E6:6 C6:2 G5:8 |
                   C6:6 A5:2 F5:4 A5:4 | D6:6 F6:2 A6:4 F6:4 | D6:4 F6:4 Bb5:4 D6:4 | C6:8 E6:4 G5:4`;
    const CHORDS_B = 'Bb | Am7 | Gm7 | C7 | Bb | Am7 | Dm7 | Gm7:8 C7:8';
    const THEME_B = `D6:4 F6:4 Bb6:8 | C6:4 E6:4 A6:8 | Bb5:4 D6:4 F6:8 | E6:4 G6:4 C6:8 |
                     F6:6 D6:2 Bb5:8 | E6:6 C6:2 A5:8 | F6:4 D6:4 A5:4 C6:4 | Bb5:4 D6:4 E6:4 C6:4`;
    const BOSSA = '0:3 1:3 2:2 1:3 2:3 3:2';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BEAT = {
        kick: repeat('x.....x.x.....x.', 8, '|'),
        snare: repeat('...x..x...x..x..', 8, '|'),
        hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };

    const songs = {
        orchard: {
            title: 'ひだまりの果樹園',
            tags: ['落ち着いた', 'かわいい'],
            genre: 'ボサノバ',
            melody: ['lead'],
            bpm: 92,
            gain: 0.115,
            reverb: { seconds: 1.8, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
            humanize: { time: 0.006, velocity: 0.07 },
            parts: {
                lead: { instrument: 'marimba', volume: 0.6, pan: -0.1, reverb: 0.3, delay: 0.1 },
                bell: { instrument: 'bell', volume: 0.3, pan: 0.25, reverb: 0.35, delay: 0.12 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.42, pan: 0.2, reverb: 0.2 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.72, gate: 0.85 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.65, levels: { hat: 0.35, kick: 0.45, snare: 0.25 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'F | Dm7 | Gm7 | C7', comp: BOSSA, bass: BASS, drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') } },
                A: { chords: CHORDS_A, lead: THEME, comp: BOSSA, pad: 'hold', bass: BASS, drums: BEAT },
                B: { chords: CHORDS_B, lead: THEME_B, comp: BOSSA, pad: 'hold', bass: BASS, drums: BEAT },
                C: {
                    chords: CHORDS_A,
                    bell: 'C6:12 A5:4 | D6:12 F6:4 | D6:8 Bb5:8 | C6:12 E6:4 | F6:12 C6:4 | A5:8 D6:8 | F6:8 D6:8 | E6:16',
                    comp: '0:4 1:4 2:4 1:4',
                    pad: 'hold',
                    bass: 'R:12 5:4',
                    drums: { hat: repeat('....o.......o...', 8, '|') }
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A', 'C']
        }
    };

    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // 果物を落とした
        drop: [
            { instrument: { instrument: 'marimba', decay: 0.3 }, notes: 'F4:1', unit: 0.05, volume: db(-30) }
        ],
        // くっついた（小さい果物）
        pop: [
            { instrument: { instrument: 'vibes', decay: 0.4, ring: 0.1 }, notes: 'C6:1 F6:2', unit: 0.06, volume: db(-29), reverb: 0.2 }
        ],
        // 大きい果物ができた
        big: [
            { instrument: soft, notes: 'tomLow:1@0.5', volume: db(-28) },
            { instrument: { instrument: 'vibes', decay: 0.7, ring: 0.1 }, notes: 'F5:1 A5:1 C6:1 F6:3', unit: 0.07, volume: db(-28), reverb: 0.25 }
        ]
    };

    Sound.register('fruit-merge', { songs, effects });
})();
