/**
 * 数字の組消しの BGM：豆をつまむ指（ニ短調から始まる軽い足どり・4拍子）
 * 選んだわけ：小さな数字を1組ずつつまんでいく遊びなので、カリンバのぽつぽつした音にする。
 */
(function () {
    const { repeat } = Sound;
    const A = 'D5:4 F5:4 A5:4 F5:4 | G5:4 Bb5:4 D6:8 | E5:4 G5:4 C6:4 G5:4 | F5:4 A5:4 C6:8 | A5:4 F5:4 D5:4 F5:4 | Bb5:4 G5:4 D5:8 | C#5:4 E5:4 G5:4 A5:4 | D5:12 r:4';
    const B = 'A5:6 F5:2 C5:8 | G5:6 E5:2 C5:8 | F5:6 D5:2 Bb4:8 | A4:4 D5:4 F5:8 | C6:6 A5:2 F5:8 | E5:4 G5:4 C6:8 | D6:4 Bb5:4 F5:4 D5:4 | C#5:4 E5:4 A5:8';
    const CHORDS_A = 'Dm | Gm | C | F | Dm | Gm | A7 | Dm';
    const CHORDS_B = 'F | C | Bb | Dm | F | C | Bb | A';
    const ARP = '0:2 1 2 1 0 2 1 2';
    const BASS = 'R:4 r:2 5:2 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), rim: repeat('....x.......x...', 8, '|'), shaker: repeat('..x...x...x...x.', 8, '|') };
    Sound.register('number-pairs', {
        songs: {
            beanPinch: {
                title: '豆をつまむ指', tags: ['軽快', '考える'], genre: 'ポップ', melody: ['lead'], bpm: 100, gain: 0.11,
                reverb: { seconds: 1.3, tone: 0.5 }, humanize: { time: 0.005, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'kalimba', volume: 0.55, pan: -0.1, reverb: 0.22 },
                    comp: { instrument: 'guitar', mode: 'arp', from: 'A3', volume: 0.26, pan: 0.22, reverb: 0.18 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.65 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.45, rim: 0.2, shaker: 0.2 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Dm | Gm | C | A', comp: ARP, bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: ARP, bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: ARP, bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
