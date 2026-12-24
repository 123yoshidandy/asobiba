/**
 * 玉ころがしの BGM：木の坂道（変ロ長調・4拍子・ころがる8分音符）
 * 選んだわけ：玉がころころ転がる遊びなので、クラリネットの丸い音で、上がり下がりする旋律にする。
 */
(function () {
    const { repeat } = Sound;
    const A = 'Bb4:2 D5:2 F5:2 D5:2 Bb5:4 F5:4 | G5:2 Bb5:2 D6:2 Bb5:2 G5:8 | Eb5:2 G5:2 Bb5:2 G5:2 Eb6:4 Bb5:4 | A5:2 F5:2 C5:2 F5:2 A5:8 | D6:4 Bb5:4 F5:4 D5:4 | D5:2 G5:2 Bb5:2 D6:2 Bb5:8 | C6:4 G5:4 Eb5:4 C5:4 | F5:4 A5:4 C6:4 r:4';
    const B = 'G5:6 Eb5:2 Bb4:8 | F5:6 D5:2 Bb4:8 | G5:4 Bb5:4 Eb6:4 Bb5:4 | F5:12 r:4 | C5:4 Eb5:4 G5:4 C6:4 | A5:4 F5:4 C5:4 Eb5:4 | D5:4 F5:4 Bb5:4 D6:4 | C6:4 A5:4 F5:4 r:4';
    const CHORDS_A = 'Bb | Gm | Eb | F | Bb | Gm | Cm | F';
    const CHORDS_B = 'Eb | Bb | Eb | Bb | Cm | F7 | Bb | F';
    const COMP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), rim: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };
    Sound.register('tilt-maze', {
        songs: {
            woodSlope: {
                title: '木の坂道', tags: ['軽快', 'かわいい'], genre: 'ポップ', melody: ['lead'], bpm: 108, gain: 0.11,
                reverb: { seconds: 1.2, tone: 0.5 }, humanize: { time: 0.005, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'clarinet', volume: 0.45, pan: -0.08, reverb: 0.2 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'Bb3', volume: 0.24, pan: 0.22, reverb: 0.14 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.4, gate: 0.55 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.45, rim: 0.22, hat: 0.18 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Bb | Gm | Eb | F', comp: COMP, bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
