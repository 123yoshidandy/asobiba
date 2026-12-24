/**
 * 爆破迷路の BGM：導火線ステップ（ト短調・4拍子・はねる低音）
 * 選んだわけ：爆発までの数秒で逃げ道を探す遊びなので、追いかけっこのように小刻みに進む旋律にした。
 */
(function () {
    const { repeat } = Sound;
    const A = 'G5:2 Bb5:2 D6:2 Bb5:2 G5:4 D5:4 | Eb5:2 G5:2 Bb5:2 G5:2 Eb5:8 | C5:2 Eb5:2 G5:2 Eb5:2 C6:4 G5:4 | F#5:2 A5:2 D6:2 A5:2 F#5:8 | D6:4 Bb5:4 G5:4 D5:4 | G5:2 Bb5:2 Eb6:2 Bb5:2 G5:8 | A5:4 F#5:4 D5:4 A5:4 | G5:12 r:4';
    const B = 'D5:4 F5:4 Bb5:8 | C5:4 F5:4 A5:8 | Bb4:4 D5:4 G5:4 Bb5:4 | A5:12 r:4 | Eb5:4 G5:4 Bb5:8 | D5:4 F5:4 Bb5:8 | C5:4 Eb5:4 G5:4 C6:4 | A5:4 F#5:4 D5:4 r:4';
    const CHORDS_A = 'Gm | Eb | Cm | D | Gm | Eb | D | Gm';
    const CHORDS_B = 'Bb | F | Gm | D | Eb | Bb | Cm | D';
    const BASS = 'R:2 r:2 5:2 r:2 R:2 r:2 5:2 r:2';
    const COMP = '0 1 2 1 0 1 2 1';
    const DRUMS = { kick: repeat('x.....x.x.......', 8, '|'), rim: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.xx', 8, '|') };
    Sound.register('blast-maze', {
        songs: {
            fuse: {
                title: '導火線ステップ', tags: ['軽快', '緊張感'], genre: 'ポップ', melody: ['lead'], bpm: 132, gain: 0.11,
                reverb: { seconds: 0.9, tone: 0.5 }, humanize: { time: 0.003, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'chip', volume: 0.45, pan: -0.08, reverb: 0.15 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.2, pan: 0.22, reverb: 0.12 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.4, gate: 0.55 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.45, rim: 0.22, hat: 0.16 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Gm | Eb | Cm | D', comp: COMP, bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
