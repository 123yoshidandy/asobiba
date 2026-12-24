/**
 * 文字の計算の BGM：そろばん通り（ト長調・4拍子・ゆったり歩く速さ）
 * 選んだわけ：筆算を1つずつ解きほぐす遊びなので、考えるじゃまをしないマリンバの短い言葉にする。
 */
(function () {
    const { repeat } = Sound;

    const A = 'B4:4 D5:4 G5:6 D5:2 | G5:4 E5:4 B4:8 | E5:4 G5:4 C6:6 G5:2 | F#5:4 A5:4 D5:8 | D5:4 G5:4 B5:6 G5:2 | E5:4 C5:4 A4:8 | A5:4 F#5:4 D5:4 C5:4 | B4:4 D5:4 G5:8';
    const B = 'C5:6 E5:2 G5:8 | B4:6 D5:2 F#5:8 | A4:4 C5:4 E5:4 G5:4 | G5:4 E5:4 B4:8 | E5:6 G5:2 C6:8 | D5:6 F#5:2 B5:8 | C6:4 A5:4 E5:4 C5:4 | D5:4 F#5:4 A5:4 r:4';
    const CHORDS_A = 'G | Em7 | C | D | G | Am | D7 | G';
    const CHORDS_B = 'C | Bm7 | Am7 | Em7 | C | Bm7 | Am7 | D';
    const COMP = '0:2 1 2 1 0 1 2 1';
    const BASS = 'R:6 5:2 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), rim: repeat('....x.......x...', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    Sound.register('letter-sums', {
        songs: {
            abacusLane: {
                title: 'そろばん通り', tags: ['落ち着いた', '考える'], genre: 'ポップ', melody: ['lead'], bpm: 92, gain: 0.11,
                reverb: { seconds: 1.5, tone: 0.45 }, humanize: { time: 0.006, velocity: 0.06 },
                parts: {
                    lead: { instrument: 'marimba', volume: 0.55, pan: -0.1, reverb: 0.22 },
                    comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.24, pan: 0.2, reverb: 0.2 },
                    pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.22, attack: 0.8, release: 1.0, reverb: 0.4 },
                    bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.4, gate: 0.65 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, cutoff: 3200, levels: { kick: 0.45, rim: 0.25, hat: 0.25 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'G | Em7 | C | D', comp: COMP, bass: BASS },
                    A: { chords: CHORDS_A, lead: A, comp: COMP, bass: BASS, drums: DRUMS },
                    B: { chords: CHORDS_B, lead: B, comp: COMP, pad: 'hold', bass: BASS, drums: DRUMS }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
