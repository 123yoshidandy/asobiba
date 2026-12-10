/**
 * ゴーストップの BGM：花闘の夜（二短調のペンタトニックを軸にした、弦と笛の曲）
 * 選んだわけ：韓国の花札の、静かだが張りのある2人の勝負に、はじく弦（伽倻琴のイメージ）と笛を合わせる。
 *   拍の取り方は、杖鼓（チャンゴ）の「ドン・ドン・ドン・ドン」と3+3+2に割る刻みで、4拍子の中に揺れを出す
 * 和音は Dm・B♭・C・Am・Gm で巡り、各区間の終わりを A7sus4 にして、次の頭へつなぐ
 * A' は笛の対旋律を足し、B は伴奏をかき鳴らしに替え、C は鐘が歌ってドラムを抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。長い音は、和音の構成音か 9th に置く
    const THEME = `D5:4 F5:4 A5:6 G5:2 | F5:4 D5:4 F5:8 | E5:4 G5:4 C6:6 A5:2 | A5:4 E5:4 C6:4 A5:4 |
                   D6:4 C6:4 A5:4 F5:4 | D6:6 C6:2 F5:8 | G5:4 E5:4 G5:4 C6:4 | A5:12 r:4`;
    // A'：最後を A7sus4 にして B へつなぐ
    const THEME_TURN = `D5:4 F5:4 A5:6 G5:2 | F5:4 D5:4 F5:8 | E5:4 G5:4 C6:6 A5:2 | A5:4 E5:4 C6:4 A5:4 |
                        D6:4 C6:4 A5:4 F5:4 | D6:6 C6:2 F5:8 | G5:4 E5:4 G5:4 C6:4 | A5:8 E5:4 D5:4`;
    const CHORDS_A = 'Dm | Bb | C | Am | Dm | Bb | C | Dm';
    const CHORDS_TURN = 'Dm | Bb | C | Am | Dm | Bb | C | A7sus4';

    // 笛の合いの手（A' で、主題が伸ばしている所に足す）
    const FLUTE = 'r:16 | r:12 D6:4 | r:16 | r:12 E6:4 | r:16 | r:12 A5:4 | r:16 | r:16';

    const ARP = '0:2 1 2 1 2 1 2 1';
    const STRUM = 'x---x-x-x---x-x-';
    const BASS = 'R:6 5:2 R:4 5:4';
    // 杖鼓の刻み（3+3+2）
    const DRUMS = {
        kick: repeat('x..x..x.x..x..x.', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o.x.o.x.o.x.o.x.', 8, '|')
    };

    const hwatu = {
        title: '花闘の夜',
        tags: ['落ち着いた', '緊張感'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 96,
        gain: 0.09,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.7, pan: -0.08, decay: 0.8, brightness: 0.8, reverb: 0.25, delay: 0.1 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.3, reverb: 0.35, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.15 },
            // 伽倻琴のようにはじく弦の分散和音
            koto: { instrument: 'pluck', mode: 'arp', from: 'D4', brightness: 0.55, sustain: 0.995, release: 0.15, gate: 1.5, volume: 0.6, pan: 0.25, reverb: 0.25 },
            strum: { instrument: 'guitar', mode: 'chords', center: 'F4', voices: 4, strum: 0.014, brightness: 0.4, gate: 0.9, volume: 0.28, pan: 0.25, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.32, cutoff: 1000, attack: 0.8, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.995, release: 0.12, volume: 1, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 7000, levels: { kick: 0.7, rim: 0.4, shaker: 0.35 } }
        },
        sections: {
            // イントロ：はじく弦とパッドだけ。A7sus4 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | C | A7sus4',
                koto: ARP,
                pad: 'hold',
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                koto: ARP,
                pad: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // A'：笛が足され、最後は A7sus4 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_TURN,
                lead: THEME_TURN,
                flute: FLUTE,
                koto: ARP,
                pad: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：伴奏をかき鳴らしにして、和音を巡る
            B: {
                chords: 'Gm | Dm | Bb | C | Gm | Dm | Bb | A7sus4',
                lead: `G5:4 Bb5:4 D6:8 | A5:4 F5:4 D5:8 | F5:4 Bb5:4 D6:6 C6:2 | E6:8 C6:4 G5:4 |
                        D6:4 Bb5:4 G5:4 Bb5:4 | A5:6 F5:2 A5:4 D6:4 | D6:4 F6:4 D6:4 Bb5:4 | A5:8 E5:4 D5:4`,
                strum: STRUM,
                pad: 'hold',
                bass: BASS,
                drums: { ...DRUMS, kick: repeat('x...x...x...x...', 8, '|') }
            },
            // C：鐘が歌い、ドラムを抜く。A7sus4 で頭の Dm へ戻る
            C: {
                chords: 'Dm | Bb | C | Am | Dm | Bb | C | A7sus4',
                bell: `D5:8 A5:8 | Bb5:8 F5:8 | C6:8 G5:8 | A5:8 E5:8 | D5:8 F5:8 | D6:8 Bb5:8 | C6:8 E6:8 | A5:16`,
                koto: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:8 5:8'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('go-stop', { songs: { hwatu } });
})();
