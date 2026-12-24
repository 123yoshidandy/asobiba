/**
 * もぐらたたきの BGM：はたけの追いかけっこ（ハ長調・はねる木琴）
 * 選んだわけ：次々に出る相手を追う遊びなので、短く跳ねる音で調子を取る
 */
(function () {
    const { repeat } = Sound;
    const A = 'C | F | G | C | Am | F | G | C';
    const THEME = `C5:2 r:2 E5:2 r:2 G5:4 E5:4 | F5:2 r:2 A5:2 r:2 C6:4 A5:4 | G5:2 r:2 B5:2 r:2 D6:4 B5:4 | C6:4 G5:4 E5:8 |
                   A5:2 r:2 C6:2 r:2 E6:4 C6:4 | A5:4 F5:4 A5:4 C6:4 | B5:4 G5:4 D5:4 G5:4 | C5:12 r:4`;
    const B = 'F | C | F | C | Dm | G | C | G';
    const THEME_B = `A5:6 F5:2 C6:8 | G5:6 E5:2 C6:8 | F5:4 A5:4 C6:4 A5:4 | G5:12 r:4 |
                     D5:4 F5:4 A5:4 D6:4 | B5:4 D6:4 G5:8 | E5:4 G5:4 C6:4 E6:4 | D6:4 B5:4 G5:4 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:4 5:4 R:4 5:4';
    const ARP = '0 1 2 1 0 1 2 1';
    Sound.register('whack-mole', {
        songs: {
            burrow: {
                title: 'はたけの追いかけっこ', tags: ['にぎやか', '軽快'], genre: 'ポップ', melody: ['lead'], bpm: 128, gain: 0.115,
                reverb: { seconds: 1, tone: 0.5 }, humanize: { time: 0.004, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'xylophone', volume: 0.45, pan: -0.1, reverb: 0.2 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.26, pan: 0.22, reverb: 0.12 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.65 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.3, kick: 0.5, snare: 0.25 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'C | F | C | G', comp: ARP, bass: BASS },
                    A: { chords: A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: ARP, bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
