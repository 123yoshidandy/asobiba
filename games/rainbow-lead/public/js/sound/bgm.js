/**
 * にじの首位とりの BGM：にじの勝ち抜き（ト長調の軽い8ビート）
 * 選んだわけ：一手ごとに決まりがひっくり返る短い勝負。跳ねるように明るく、すぐ次の回へ行ける曲にする
 */
(function () {
    const { repeat } = Sound;

    const THEME = `B5:4 D6:4 G5:8 | B5:4 G5:4 E5:8 | C6:4 E6:4 G5:8 | A5:4 F#5:4 D5:8 |
                   G5:4 B5:4 D6:8 | E6:4 B5:4 G5:8 | F#5:4 A5:4 C6:4 A5:4 | G5:12 r:4`;
    const CHORDS = 'G | Em | C | D | G | Em | D7 | G';
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 R:4 5:4 5:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....o.......o...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const main = {
        title: 'にじの勝ち抜き',
        tags: ['にぎやか', '軽やか'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 126,
        gain: 0.09,
        reverb: { seconds: 1.1, tone: 0.55 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.75, pan: 0.05, reverb: 0.2 },
            brass: { instrument: 'brass', mode: 'chords', center: 'D4', voices: 3, volume: 0.14, pan: -0.25, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { kick: 0.4, snare: 0.3, hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', brass: COMP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, brass: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | D | Bm | Em | C | Am | D | D7',
                lead: `E6:8 C6:8 | D6:8 A5:8 | B5:4 F#5:4 D6:8 | B5:8 G5:8 |
                       C6:4 G5:4 E5:8 | A5:8 C6:8 | D6:4 A5:4 F#5:4 A5:4 | C6:8 r:8`,
                brass: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('rainbow-lead', { songs: { main } });
})();
