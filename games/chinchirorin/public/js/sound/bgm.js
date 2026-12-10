/**
 * ちんちろりんの BGM：お椀のお囃子（イ短調のペンタトニックを軸にした、和風の勝負の音楽）
 * 選んだわけ：お椀にサイコロを振る、賭場の張りつめた空気と、祭りのにぎわいの両方を出したい。笛が主題を吹き、はじく弦が三味線のように跳ね、小太鼓が拍を刻む
 * 和音は Am・G・F・E7 を巡り、各区間の終わりを E7 にして、次の頭の Am へつなぐ
 * A' は鐘の合いの手を足し、B は明るいハ長調へ開いて伴奏をかき鳴らしに替え、C は鐘が歌ってドラムを減らす
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。長い音は、和音の構成音か 9th に置く
    const THEME = `E5:4 A5:2 C6:2 B5:4 A5:4 | G5:4 B5:2 D6:2 B5:4 G5:4 | A5:4 C6:2 A5:2 F5:4 A5:4 | B5:4 G#5:2 B5:2 E5:8 |
                   E5:4 A5:2 C6:2 E6:4 C6:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | C6:4 A5:2 F5:2 A5:4 C6:4 | B5:4 G#5:4 E5:8`;
    // A'：後ろの2小節を変えて、B へつなぐ
    const THEME_TURN = `E5:4 A5:2 C6:2 B5:4 A5:4 | G5:4 B5:2 D6:2 B5:4 G5:4 | A5:4 C6:2 A5:2 F5:4 A5:4 | B5:4 G#5:2 B5:2 E5:8 |
                        E5:4 A5:2 C6:2 E6:4 C6:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | A5:4 C6:4 F6:4 C6:4 | B5:8 G#5:4 B5:4`;
    const CHORDS_A = 'Am | G | F | E7 | Am | G | F | E7';

    // B：ハ長調へ開く。E7 で頭の A へ戻る
    const SONG_B = `G5:4 E5:2 G5:2 C6:8 | B5:4 G5:2 B5:2 D6:8 | C6:4 A5:2 C6:2 E6:8 | D6:4 B5:4 G#5:8 |
                    A5:4 C6:4 F6:4 C6:4 | E6:4 C6:4 G5:8 | D6:4 F6:4 A5:4 D6:4 | B5:4 G#5:4 B5:2 D6:2 E6:4`;
    const CHORDS_B = 'C | G | Am | E7 | F | C | Dm | E7';

    // C：鐘が長い音で歌う
    const SONG_C = `E5:8 A5:8 | A5:8 C6:8 | G5:8 E5:8 | G#5:8 B5:8 | E5:8 A5:8 | C6:8 A5:8 | A5:8 D6:8 | B5:16`;

    // 鐘の合いの手（A' で、主題が伸ばしている所に答える）
    const BELL = `r:16 | r:12 D6:2 B5:2 | r:16 | r:12 E6:4 | r:16 | r:12 B5:2 D6:2 | r:16 | r:12 G#5:2 B5:2`;

    const ARP = '0:2 1 2 1 2 1 2 1';
    const STRUM = 'x---x-x-x---x-x-';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = {
        kick: repeat('x.......x.x.....', 8, '|'),
        rim: repeat('....x.......x...', 8, '|'),
        shaker: repeat('o.x.o.x.o.x.o.x.', 8, '|')
    };
    const DRUMS_FILL = {
        kick: repeat('x.......x.x.....', 7, '|') + '|x.x.x.x.x.x.x.x.',
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.',
        shaker: repeat('o.x.o.x.o.x.o.x.', 8, '|')
    };

    const ohayashi = {
        title: 'お椀のお囃子',
        tags: ['和風', '緊張感'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 116,
        gain: 0.09,
        swing: 0.08,
        swingUnit: 2,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2400 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'flute', volume: 0.7, pan: -0.08, reverb: 0.25, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.15 },
            // 三味線のようにはじく弦の分散和音
            shamisen: { instrument: 'pluck', mode: 'arp', from: 'A3', brightness: 0.6, sustain: 0.995, release: 0.15, gate: 1.5, volume: 0.6, pan: 0.25, reverb: 0.22 },
            strum: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 4, strum: 0.014, brightness: 0.45, gate: 0.9, volume: 0.28, pan: 0.25, reverb: 0.22 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.3, cutoff: 1100, attack: 0.8, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.995, release: 0.12, volume: 1, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 7000, levels: { kick: 0.75, rim: 0.4, shaker: 0.3 } }
        },
        sections: {
            // イントロ：はじく弦とパッドと太鼓だけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | G | F | E7',
                shamisen: ARP,
                pad: 'hold',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, shamisen: ARP, pad: 'hold', bass: BASS, drums: DRUMS },
            // A'：鐘が答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME_TURN, bell: BELL, shamisen: ARP, pad: 'hold', bass: BASS, drums: DRUMS },
            // B：ハ長調へ開き、伴奏をかき鳴らしにする
            B: { chords: CHORDS_B, lead: SONG_B, strum: STRUM, pad: 'hold', bass: BASS, drums: { ...DRUMS, kick: repeat('x...x...x...x...', 8, '|') } },
            // C：鐘が歌い、ドラムを減らす。E7 で頭へ戻る
            C: {
                chords: 'Am | F | C | E7 | Am | F | Dm | E7',
                bell: SONG_C,
                shamisen: '0:4 1:4 2:4 1:4',
                pad: 'hold',
                bass: 'R:8 5:8',
                drums: { kick: repeat('x.......x.......', 8, '|') }
            },
            // 最後の A：太鼓のフィルで、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, bell: BELL, shamisen: ARP, pad: 'hold', bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('chinchirorin', { songs: { ohayashi } });
})();
