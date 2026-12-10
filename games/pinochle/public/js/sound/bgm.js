/**
 * ピノクルの BGM：「クラブハウスの夜」（ゆったりした4拍子のジャズ風・ヘ長調）
 * 選んだわけ：酒場やクラブで札を切る夜の空気。ピアノの歌う旋律に、エレピの和音とウッドベースが寄り添い、
 * A' で小さなドラムが入り、B は少し高い所で歩き、休憩の C はフルートがゆったり歌って弦だけが支える
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：F | Dm7 | Gm7 | C7 | F | Dm7 | Gm7 | C7
    const THEME = `A5:4 C6:4 A5:4 F5:4 | D6:4 C6:4 A5:4 F5:4 | G5:4 Bb5:4 D6:4 Bb5:4 | E5:4 G5:4 Bb5:4 G5:4 |
                   A5:4 C6:4 F6:8 | D6:4 C6:4 A5:8 | Bb5:4 D6:4 G6:4 D6:4 | C6:8 E6:4 G5:4`;
    const CHORDS_A = 'F | Dm7 | Gm7 | C7 | F | Dm7 | Gm7 | C7';

    // A' の低いパート：3度か5度で寄り添う
    const SECOND = 'C5:16 | A4:16 | Bb4:16 | G4:16 | C5:16 | A4:16 | D5:16 | G4:16';

    const BASS = 'R:4 r:4 5:4 r:4';
    const KICK = repeat('x.......x.......', 8, '|');
    const HAT = repeat('..x...x...x...x.', 8, '|');

    const nightClub = {
        title: 'クラブハウスの夜',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ジャズ',
        melody: ['lead'],
        bpm: 92,
        gain: 0.2,
        reverb: { seconds: 1.8, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.14, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.95, pan: -0.08, reverb: 0.25, delay: 0.06 },
            second: { instrument: 'piano', volume: 0.45, pan: 0.3, reverb: 0.3 },
            flute: { instrument: 'flute', volume: 0.26, pan: 0.1, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.32, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0.15, attack: 0.6, release: 0.7, brightness: 0.55, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.4, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, cutoff: 6000, levels: { kick: 0.5, hat: 0.3 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'F | Dm7 | Gm7 | C7',
                keys: 'hold',
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: 'hold',
                bass: BASS
            },
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                second: SECOND,
                keys: 'hold',
                strings: 'hold',
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            B: {
                chords: 'Bb | Gm7 | C7 | F | Bb | Dm7 | Gm7 | C7',
                lead: `D6:4 F6:4 D6:4 Bb5:4 | G5:4 Bb5:4 D6:8 | E6:4 D6:4 C6:4 Bb5:4 | A5:8 C6:4 F5:4 |
                       D6:4 F6:4 Bb5:8 | A5:4 D6:4 F6:4 D6:4 | Bb5:4 D6:4 G6:4 F6:4 | E6:8 D6:4 C6:4`,
                keys: 'hold',
                bass: BASS,
                drums: { kick: KICK, hat: HAT }
            },
            C: {
                chords: 'F | Dm7 | Gm7 | C7 | F | Dm7 | Gm7 | C7',
                flute: 'C6:8 A5:8 | D6:8 A5:8 | Bb5:8 D6:8 | G5:8 E5:8 | A5:8 C6:8 | F6:8 D6:8 | D6:8 Bb5:8 | C6:4 E6:4 G5:8',
                strings: 'hold',
                bass: 'R:8 5:8'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('pinochle', { songs: { nightClub } });
})();
