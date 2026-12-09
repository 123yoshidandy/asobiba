/**
 * ゴニンカンの BGM：卓上のささやき（イ短調・4拍子のゆっくりした曲）
 * 選んだわけ：だれが味方かわからない、探り合いの卓。ピアノの短調の主題を、マリンバの分散和音とやわらかいドラムが静かに支える
 * A は主題、B は F から G・A・E へ巡って少し開く。A と B をくり返す
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Am | Am | F | E | Am | Dm | E | Am';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const ARP = '0:2 1 2 1 3 1 2 1 0:2 1 2 1 3 1 2 1';

    const whisper = {
        title: '卓上のささやき',
        tags: ['落ち着いた', '緊張感'],
        genre: 'ミステリー',
        melody: ['lead'],
        bpm: 92,
        gain: 0.11,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 1.0, pan: -0.05, reverb: 0.25, delay: 0.08 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'A3', volume: 0.45, pan: 0.2, reverb: 0.2 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.3, pan: 0.15, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { hat: 0.4, kick: 0.5 } }
        },
        sections: {
            // A：イ短調の主題。E から A・C へ上がり、E の和音で張りつめて、A へ戻る
            A: {
                chords: CHORDS_A,
                lead: `E5:4 A5:4 C6:4 B5:4 | A5:8 E5:4 C5:4 | F5:4 A5:4 C6:4 A5:4 | G#5:8 B5:4 E5:4 |
                       E5:4 A5:4 C6:4 E6:4 | D6:8 C6:4 A5:4 | B5:4 G#5:4 E5:4 B5:4 | A5:12 r:4`,
                comp: ARP,
                keys: 'x-----x---x-----',
                bass: 'R:8 5:8',
                drums: DRUMS
            },
            // B：F・G・A・E と巡って、少し高く歌う
            B: {
                chords: 'F | G | Am | E | F | G | E | E',
                lead: `F5:4 A5:4 C6:8 | D6:4 B5:4 G5:8 | C6:4 E6:8 C6:4 | B5:8 G#5:4 B5:4 |
                       A5:4 C6:4 F6:4 E6:4 | D6:8 B5:4 G5:4 | E6:4 D6:4 B5:4 G#5:4 | B5:12 r:4`,
                comp: ARP,
                keys: 'x-----x---x-----',
                bass: 'R:8 5:8',
                drums: DRUMS
            }
        },
        loop: ['A', 'B']
    };

    Sound.register('gonin-kan', { songs: { whisper } });
})();
