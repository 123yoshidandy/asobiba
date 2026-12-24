/**
 * 陣取りラインの BGM：測量日和（ハ長調・4拍子・きびきびした8分音符）
 * 選んだわけ：少しずつ土地を広げる遊びなので、歯切れのよい木琴で、前へ進む感じの旋律にする。
 */
(function () {
    const { repeat } = Sound;
    const A = 'C5:2 E5:2 G5:2 E5:2 C6:4 G5:4 | A5:2 C6:2 E6:2 C6:2 A5:8 | F5:2 A5:2 C6:2 A5:2 F6:4 C6:4 | B5:2 G5:2 D5:2 G5:2 B5:8 | E6:4 C6:4 G5:4 E5:4 | E5:2 A5:2 C6:2 E6:2 C6:8 | D6:4 A5:4 F5:4 D5:4 | G5:4 B5:4 D6:4 r:4';
    const B = 'A5:6 F5:2 C5:8 | G5:6 E5:2 C5:8 | A5:4 C6:4 F6:4 C6:4 | G5:12 r:4 | D5:4 F5:4 A5:4 D6:4 | B5:4 G5:4 D5:4 F5:4 | E5:4 G5:4 C6:4 E6:4 | D6:4 B5:4 G5:4 r:4';
    const CHORDS_A = 'C | Am | F | G | C | Am | Dm | G';
    const CHORDS_B = 'F | C | F | C | Dm | G7 | C | G';
    const COMP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:4 r:4 5:4 r:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), rim: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };
    Sound.register('line-claim', {
        songs: {
            surveyor: {
                title: '測量日和', tags: ['軽快', 'かわいい'], genre: 'ポップ', melody: ['lead'], bpm: 120, gain: 0.11,
                reverb: { seconds: 1.0, tone: 0.55 }, humanize: { time: 0.004, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.5, pan: -0.08, reverb: 0.18 },
                    comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.22, pan: 0.22, reverb: 0.12 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.4, gate: 0.55 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.45, rim: 0.22, hat: 0.18 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'C | Am | F | G', comp: COMP, bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
