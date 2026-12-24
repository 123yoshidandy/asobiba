/**
 * 影はどれの BGM：影絵の小部屋（ホ短調・4拍子・忍び足）
 * 選んだわけ：影を見比べて当てる遊びなので、ビブラフォンの少しなぞめいた旋律にする。
 */
(function () {
    const { repeat } = Sound;
    const A = 'E5:4 r:2 G5:2 B5:4 G5:4 | A5:4 r:2 C6:2 E6:8 | D5:4 r:2 F#5:2 A5:4 F#5:4 | G5:4 B5:4 D6:8 | C6:4 G5:4 E5:4 G5:4 | A5:4 E5:4 C5:8 | B4:4 D#5:4 F#5:4 A5:4 | E5:12 r:4';
    const B = 'B5:6 G5:2 D5:8 | A5:6 F#5:2 D5:8 | G5:4 E5:4 B4:4 E5:4 | F#5:4 B5:4 D6:8 | E6:6 C6:2 G5:8 | D6:6 B5:2 G5:8 | C6:4 A5:4 E5:4 A5:4 | B5:4 F#5:4 D#5:4 r:4';
    const CHORDS_A = 'Em | Am | D | G | C | Am | B7 | Em';
    const CHORDS_B = 'G | D | Em | Bm | C | G | Am | B';
    const COMP = '0:2 1 2 1 0 1 2 1';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = { rim: repeat('....x.......x...', 8, '|'), shaker: repeat('x.x.x.x.x.x.x.x.', 8, '|') };
    Sound.register('shadow-match', {
        songs: {
            shadowRoom: {
                title: '影絵の小部屋', tags: ['神秘的', '軽快'], genre: 'ジャズ', melody: ['lead'], bpm: 104, gain: 0.11,
                reverb: { seconds: 1.8, tone: 0.45 }, humanize: { time: 0.006, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'vibes', volume: 0.5, pan: -0.12, reverb: 0.3 },
                    comp: { instrument: 'piano', mode: 'arp', from: 'B3', volume: 0.2, pan: 0.2, reverb: 0.25 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.7 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { rim: 0.22, shaker: 0.16 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Em | Am | C | B7', comp: COMP, bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
