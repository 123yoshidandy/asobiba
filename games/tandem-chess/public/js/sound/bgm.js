/**
 * タンデムチェスの BGM：ふたつの盤のリレー（イ短調・少し急ぎ足）
 * 選んだわけ：2面の手が入れ替わりに進み、駒を手渡す遊びなので、クラリネットと木琴が同じ節を受け渡す形にした
 */
(function () {
    const { repeat } = Sound;

    // A（8小節）：Am | F | C | G | Am | Dm | E7 | Am。前半の小節をクラリネット、次の小節を木琴が受ける
    const CALL = `A4:2 C5:2 E5:4 D5:2 C5:2 B4:4 | r:16 | C5:2 E5:2 G5:4 E5:2 C5:2 D5:4 | r:16 |
                  E5:2 A5:2 C6:4 B5:2 A5:2 E5:4 | r:16 | B4:2 E5:2 G#5:4 B5:2 G#5:2 E5:4 | A5:12 r:4`;
    const ANSWER = `r:16 | F5:2 A5:2 C6:4 A5:2 F5:2 A5:4 | r:16 | D5:2 G5:2 B5:4 D6:2 B5:2 G5:4 |
                    r:16 | D5:2 F5:2 A5:4 D6:2 A5:2 F5:4 | r:16 | r:8 E5:2 C5:2 A4:4`;
    const CHORDS_A = 'Am | F | C | G | Am | Dm | E7 | Am';

    // B（8小節）：ふたりで長い音。E7 で頭へ戻る
    const BRIDGE = `F5:8 A5:8 | E5:8 G5:8 | D5:8 F5:8 | E5:12 C5:4 | F5:8 C6:8 | B5:8 G5:8 | A5:8 F5:8 | E5:8 G#5:4 r:4`;
    const CHORDS_B = 'F | C | Dm | Am | F | G | Dm | E7';

    const ARP = '0:2 1:2 2:2 1:2 0:2 1:2 2:2 1:2';
    const BASS = 'R:2 r:2 R:2 r:2 5:2 r:2 5:2 r:2';
    const DRUMS = { kick: repeat('x.......x.x.....', 8, '|'), rim: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const relay = {
        title: 'ふたつの盤のリレー',
        tags: ['緊張感', '軽快'],
        genre: 'ゲーム音楽',
        melody: ['lead', 'echo'],
        bpm: 112,
        gain: 0.11,
        reverb: { seconds: 1.4, tone: 0.5 },
        humanize: { time: 0.004, velocity: 0.06 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.55, pan: -0.3, reverb: 0.25 },
            echo: { instrument: 'xylophone', volume: 0.42, pan: 0.3, reverb: 0.28 },
            arp: { instrument: 'pluck', mode: 'arp', from: 'A3', brightness: 0.5, volume: 0.36, pan: 0.1, reverb: 0.2 },
            pad: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.22, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.7, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.55, rim: 0.3, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | F | Dm | E7', arp: ARP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: CALL, echo: ANSWER, arp: ARP, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, arp: ARP, pad: 'hold', bass: BASS, drums: DRUMS },
            C: { label: '間', chords: 'Am | F | Dm | E7', arp: ARP, pad: 'hold', bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B', 'A', 'C']
    };

    Sound.register('tandem-chess', { songs: { relay } });
})();
