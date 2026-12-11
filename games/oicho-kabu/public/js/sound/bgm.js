/**
 * おいちょかぶの BGM：宵の座敷（ニ短調の、ゆったりした和風。札をめくる前の静かな張りつめ）
 * 選んだわけ：座敷で札を伏せて、そっとめくる勝負。ゆっくりしたテンポで、マリンバが主題を歌い、はじく弦が間をつなぎ、笛が影のように重なる
 * 和音は Dm・Bb・A7・Gm を巡り、各区間の終わりを A7 にして、次の頭の Dm へつなぐ
 * A' は笛を足し、B は変ロ長調へ開いて明るくなり、C は笛だけが長い音で歌って、太鼓を減らす
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。長い音は、和音の構成音に置く
    const THEME_HEAD = `A4:2 D5:2 F5:4 E5:2 D5:2 A4:4 | D5:4 F5:2 A5:2 G5:4 F5:4 | F5:4 D5:2 F5:2 Bb4:4 D5:4 | C#5:4 E5:2 G5:2 E5:8 |
                        D5:4 A5:2 F5:2 A5:4 D6:4 | D6:4 Bb5:2 G5:2 Bb5:4 D5:4 | E5:4 G5:2 C#6:2 A5:4 E5:4`;
    const THEME = `${THEME_HEAD} | D5:8 A4:6 C#5:2`;
    // A'：終わりを上へ開いて、B へつなぐ
    const THEME_TURN = `${THEME_HEAD} | E5:8 G5:4 C#6:4`;
    const CHORDS_A = 'Dm | Dm | Bb | A7 | Dm | Gm | A7 | Dm';
    const CHORDS_A2 = 'Dm | Dm | Bb | A7 | Dm | Gm | A7 | A7';

    // A' の笛：和音の音を、低く長く重ねる
    const FLUTE = 'A4:16 | A4:16 | F4:16 | E4:16 | A4:16 | G4:16 | E4:16 | E4:16';

    // B：変ロ長調へ開く。A7 で頭へ戻る
    const SONG_B = `F5:4 Bb5:4 D6:4 Bb5:4 | C6:4 A5:2 F5:2 A5:4 C6:4 | D6:4 Bb5:2 G5:2 Bb5:8 | E5:4 G5:4 C#6:4 A5:4 |
                    D6:4 F6:4 D6:4 Bb5:4 | C6:4 A5:4 F5:8 | G5:4 Bb5:2 D6:2 G6:8 | E6:4 C#6:4 A5:4 E5:4`;
    const CHORDS_B = 'Bb | F | Gm | A7 | Bb | F/A | Gm | A7';

    // C：笛が長い音で歌う
    const SONG_C = 'A5:16 | F5:16 | D5:16 | E5:8 C#5:8 | A5:16 | F5:8 D5:8 | D5:16 | E5:8 G5:8';

    const ARP = '0:2 1 2 1 2 1 2 1';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = {
        kick: repeat('x.......x.x.....', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o...o...o...o...', 8, '|')
    };
    const DRUMS_FILL = {
        kick: repeat('x.......x.x.....', 7, '|') + '|x.x...x.x.x.x.x.',
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.',
        shaker: repeat('o...o...o...o...', 8, '|')
    };

    const zashiki = {
        title: '宵の座敷',
        tags: ['和風', '落ち着いた'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 88,
        gain: 0.1,
        swing: 0.05,
        swingUnit: 2,
        reverb: { seconds: 1.7, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.75, pan: -0.08, reverb: 0.25, delay: 0.1 },
            flute: { instrument: 'flute', volume: 0.42, pan: 0.3, attack: 0.1, release: 0.3, vibrato: 5, reverb: 0.35 },
            // 琴のようにはじく弦の分散和音
            koto: { instrument: 'pluck', mode: 'arp', from: 'D3', brightness: 0.6, sustain: 0.995, release: 0.15, gate: 1.5, volume: 0.55, pan: 0.25, reverb: 0.22 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, cutoff: 1100, attack: 0.9, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.995, release: 0.12, volume: 1, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, cutoff: 7000, levels: { kick: 0.75, rim: 0.35, shaker: 0.25 } }
        },
        sections: {
            // イントロ：はじく弦とパッドと太鼓だけ。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | Gm | A7',
                koto: ARP,
                pad: 'hold',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, koto: ARP, pad: 'hold', bass: BASS, drums: DRUMS },
            // A'：笛が重なる
            A2: { label: "A'", chords: CHORDS_A2, lead: THEME_TURN, flute: FLUTE, koto: ARP, pad: 'hold', bass: BASS, drums: DRUMS },
            // B：変ロ長調へ開く
            B: { chords: CHORDS_B, lead: SONG_B, koto: ARP, pad: 'hold', bass: BASS, drums: { ...DRUMS, kick: repeat('x...x...x...x...', 8, '|') } },
            // C：笛が歌い、太鼓を減らす。A7 で頭へ戻る
            C: {
                chords: 'Dm | Bb | Gm | A7 | Dm | Bb | Gm | A7',
                flute: SONG_C,
                koto: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:8 5:8',
                drums: { kick: repeat('x.......x.......', 8, '|') }
            },
            // 最後の A：太鼓のフィルで、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, flute: FLUTE, koto: ARP, pad: 'hold', bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('oicho-kabu', { songs: { zashiki } });
})();
