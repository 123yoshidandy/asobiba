/**
 * ぐるり陣地の BGM：ひろがる牧場（ニ長調・4拍子で、少しずつ土地を広げていく）
 * 選んだわけ：外へ出て、ぐるっと回って帰る遊びなので、主題が高い方へ出かけては主音へ戻る曲にした。
 * A が主題、B はロ短調へ回る緊張の所、C は主題を休んで刻みだけにする
 */
(function () {
    const { repeat } = Sound;

    const HEAD = 'D5:4 F#5:4 A5:6 F#5:2 | B5:4 A5:4 G5:8 | G5:4 F#5:2 E5:2 D5:4 B4:4 | C#5:4 E5:4 A5:8 | D5:4 F#5:4 A5:4 D6:4 | B5:6 A5:2 G5:4 B5:4 | A5:4 G5:4 E5:4 C#5:4';
    const A = `${HEAD} | D5:12 r:4`;
    const B = 'F#5:8 D5:4 B4:4 | E5:8 C#5:4 A4:4 | D5:4 G5:4 B5:8 | A5:8 F#5:8 | F#5:4 B5:4 D6:8 | C#6:4 A5:4 E5:8 | G5:4 B5:4 D6:4 B5:4 | A5:8 C#5:4 E5:4';
    const CHORDS_A = 'D | G | Em | A | D | G | A | D';
    const CHORDS_B = 'Bm | A | G | D | Bm | A | G | A';
    const BASS = 'R:4 r:2 R:2 5:4 r:2 R:2';
    const COMP = '0 2 1 2 0 2 1 2';
    const DRUMS = { kick: repeat('x.......x.x.....', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|') };

    const ranch = {
        title: 'ひろがる牧場',
        tags: ['明るい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 116,
        gain: 0.12,
        reverb: { seconds: 1.1, tone: 0.5 },
        humanize: { time: 0.004, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.9, pan: -0.1, reverb: 0.18 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.2, pan: 0.24, reverb: 0.14 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.14, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.36, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { kick: 0.45, snare: 0.25, hat: 0.18 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'D | G | Em | A', comp: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: A, comp: COMP, bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: B, comp: COMP, pad: 'hold', bass: BASS, drums: DRUMS },
            C: { chords: CHORDS_A, comp: COMP, pad: 'hold', bass: BASS }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B', 'A', 'C']
    };

    Sound.register('loop-land', { songs: { ranch } });
})();
