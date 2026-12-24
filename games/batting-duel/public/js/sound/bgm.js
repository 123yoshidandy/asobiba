/**
 * 打席の勝負の BGM：ベンチから一歩
 * 選んだわけ：球場の応援を思わせる手拍子と、跳ねるオルガンで、1球ごとの間を明るくする
 */
(function () {
    const { repeat } = Sound;
    const A = 'G | G | C | G | Em | C | D | G';
    const THEME = `G5:4 B5:2 D6:2 B5:4 G5:4 | D5:4 G5:4 B5:8 | C6:4 G5:4 E5:4 G5:4 | B5:8 D5:8 |
                   E5:4 G5:4 B5:4 G5:4 | C6:4 E5:4 G5:8 | A5:4 F#5:4 D5:4 A5:4 | G5:12 r:4`;
    const B = 'C | D | G | Em | C | D | G | G';
    const THEME_B = `E5:8 G5:4 C6:4 | F#5:8 A5:4 D6:4 | B5:6 G5:2 D5:8 | E5:6 G5:2 B5:8 |
                     C6:4 G5:4 E5:8 | D6:4 A5:4 F#5:8 | G5:4 B5:4 D6:8 | G5:12 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), clap: repeat('....o.......o.o.', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };
    const BASS = 'R:4 R:4 5:4 3:4';
    Sound.register('batting-duel', {
        songs: {
            dugout: {
                title: 'ベンチから一歩', tags: ['明るい', '軽快'], genre: 'マーチ', melody: ['lead'], bpm: 116, gain: 0.11,
                reverb: { seconds: 1.2, tone: 0.55 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'organ', volume: 0.36, pan: -0.08, reverb: 0.2 },
                    comp: { instrument: 'epiano', mode: 'arp', from: 'G3', volume: 0.2, pan: 0.2, reverb: 0.2 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.4, gate: 0.6 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { hat: 0.28, kick: 0.45, clap: 0.4 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'G | C | D | G', comp: '0 1 2 1 0 1 2 1', bass: BASS },
                    A: { chords: A, lead: THEME, comp: '0 1 2 1 0 1 2 1', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: '0 2 1 2 0 2 1 2', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
