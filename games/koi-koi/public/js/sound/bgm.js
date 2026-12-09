/**
 * こいこいの BGM：月夜のこいこい（イ短調のペンタトニックを軸にした、和のゲーム音楽）
 * 選んだわけ：花札の静かな2人の勝負に、月夜の落ち着いた曲。琴のようにはじく弦と、笛の合いの手で、和の雰囲気を出す
 * 和音は Am・F・G・Em で巡り、各区間の終わりを E7sus4 にして、次の頭へつなぐ
 * A' は笛の対旋律を足し、B は伴奏をかき鳴らしに替え、C は鐘が歌ってドラムを抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。長い音は、和音の構成音か 9th に置く
    const THEME = `E5:4 A5:4 C6:4 B5:2 A5:2 | A5:6 G5:2 F5:4 C5:4 | D5:4 G5:4 B5:6 A5:2 | G5:6 E5:2 B4:4 E5:4 |
                   C6:4 B5:2 A5:2 E5:4 A5:4 | F5:4 A5:4 C6:8 | B5:4 D6:4 G5:4 B5:4 | A5:12 r:4`;
    // A'：最後を E7sus4 にして B へつなぐ
    const THEME_TURN = `E5:4 A5:4 C6:4 B5:2 A5:2 | A5:6 G5:2 F5:4 C5:4 | D5:4 G5:4 B5:6 A5:2 | G5:6 E5:2 B4:4 E5:4 |
                        C6:4 B5:2 A5:2 E5:4 A5:4 | F5:4 A5:4 C6:8 | B5:4 D6:4 G5:4 B5:4 | B5:8 A5:4 E5:4`;
    const CHORDS_A = 'Am | F | G | Em | Am | F | G | Am';
    const CHORDS_TURN = 'Am | F | G | Em | Am | F | G | E7sus4';

    // 笛の合いの手（A' で、主題が伸ばしている所に足す）
    const FLUTE = 'r:16 | r:12 C6:4 | r:16 | r:12 B5:4 | r:16 | r:12 A5:4 | r:16 | r:16';

    const ARP = '0:2 1 2 1 2 1 2 1';
    const STRUM = 'x---x-x-x---x-x-';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o.x.o.x.o.x.o.x.', 8, '|')
    };

    const tsukiyo = {
        title: '月夜のこいこい',
        tags: ['落ち着いた', '神秘的'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 92,
        gain: 0.09,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.7, pan: -0.08, decay: 0.8, brightness: 0.8, reverb: 0.25, delay: 0.1 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.3, reverb: 0.35, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.15 },
            // 琴のようにはじく弦の分散和音
            koto: { instrument: 'pluck', mode: 'arp', from: 'C4', brightness: 0.5, sustain: 0.995, release: 0.15, gate: 1.5, volume: 0.6, pan: 0.25, reverb: 0.25 },
            strum: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 4, strum: 0.014, brightness: 0.4, gate: 0.9, volume: 0.28, pan: 0.25, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.32, cutoff: 1000, attack: 0.8, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.995, release: 0.12, volume: 1, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 7000, levels: { kick: 0.7, rim: 0.4, shaker: 0.35 } }
        },
        sections: {
            // イントロ：はじく弦とパッドだけ。E7sus4 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | G | E7sus4',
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
            // A'：笛が足され、最後は E7sus4 で B へ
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
                chords: 'F | G | Am | Em | F | G | Am | E7sus4',
                lead: `C6:8 A5:4 F5:4 | D6:6 B5:2 G5:4 D5:4 | C6:4 E5:4 A5:8 | B5:6 G5:2 E5:8 |
                        A5:4 C6:4 F5:4 A5:4 | B5:4 D6:4 B5:4 G5:4 | E5:4 A5:4 C6:8 | B5:8 A5:4 E5:4`,
                strum: STRUM,
                pad: 'hold',
                bass: BASS,
                drums: { ...DRUMS, kick: repeat('x...x...x...x...', 8, '|') }
            },
            // C：鐘が歌い、ドラムを抜く。E7sus4 で頭の Am へ戻る
            C: {
                chords: 'Am | F | G | Em | Am | F | G | E7sus4',
                bell: `E5:8 A5:8 | F5:8 A5:8 | D5:8 B5:8 | G5:8 E5:8 | E5:8 C6:8 | A5:8 F5:8 | D6:8 B5:8 | B5:16`,
                koto: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:8 5:8'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('koi-koi', { songs: { tsukiyo } });
})();
