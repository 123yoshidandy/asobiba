/**
 * コードネーム：デュエットの BGM：灯りの下の相談（ニ短調寄りのハ長調・ゆっくりしたエレピ）
 * 選んだわけ：言葉を考え込む遊びなので、音数を少なくして落ち着いた曲にする
 */
(function () {
    const { repeat } = Sound;
    const A = 'Dm7 | G7 | Cmaj7 | Am7 | Dm7 | G7 | Cmaj7 | Cmaj7';
    const THEME = `F5:6 A5:2 D5:8 | G5:6 B5:2 D5:8 | E5:4 G5:4 C6:8 | A5:6 G5:2 E5:8 |
                   F5:4 A5:4 C6:4 A5:4 | B5:6 G5:2 F5:8 | E5:4 G5:4 B5:4 G5:4 | C5:12 r:4`;
    const B = 'Fmaj7 | Em7 | Dm7 | G7 | Fmaj7 | Em7 | Dm7 | G7';
    const THEME_B = `A5:8 C6:4 A5:4 | G5:8 B5:4 G5:4 | F5:8 A5:4 F5:4 | D5:8 G5:8 |
                     C6:6 A5:2 E5:8 | B5:6 G5:2 D5:8 | A5:4 F5:4 D5:4 F5:4 | G5:12 r:4`;
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('....o.......o...', 8, '|') };
    const BASS = 'R:8 5:8';
    const PAD = '0:16';
    Sound.register('word-partners', {
        songs: {
            lantern: {
                title: '灯りの下の相談', tags: ['落ち着き', 'あたたかい'], genre: 'ジャズ', melody: ['lead'], bpm: 82, gain: 0.11,
                reverb: { seconds: 1.6, tone: 0.45 }, humanize: { time: 0.006, velocity: 0.05 },
                parts: {
                    lead: { instrument: 'epiano', volume: 0.42, pan: -0.1, reverb: 0.28 },
                    comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.18, pan: 0.2, reverb: 0.22 },
                    bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.85 },
                    drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { hat: 0.2, kick: 0.35 } }
                },
                sections: {
                    intro: { label: 'イントロ', chords: 'Dm7 | G7 | Cmaj7 | G7', comp: '0 1 2 3', bass: BASS },
                    A: { chords: A, lead: THEME, comp: '0 1 2 3', bass: BASS, drums: BEAT },
                    B: { chords: B, lead: THEME_B, comp: '0 1 2 3', bass: BASS, drums: BEAT }
                },
                intro: ['intro'],
                loop: ['A', 'A', 'B', 'A']
            }
        }
    });
})();
