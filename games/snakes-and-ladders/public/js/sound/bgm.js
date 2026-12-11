/**
 * ヘビとはしごの BGM：のぼって、すべって（ト長調・はずむ・のんびり明るい）
 * 選んだわけ：はしごをのぼる軽い音階と、ヘビですべり落ちる下がる音で、「上がって、落ちて、また進む」盤の上のはずみを出す。クラリネットが歌い、はじく弦が和音をころがす
 * A はクラリネットの主題（のぼる音階 → 少し下がる）、A' は木琴が下がる音で答える（ヘビ）。B は C の和音から開いて、ストリングスの伸ばしで厚くする。
 * 休憩の C は、クラリネットが長い音でゆっくり歌い、ドラムはキックだけ
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）：G | Em | C | D | G | Em | Am D | G
    const THEME = `G4:2 B4:2 D5:2 B4:2 G5:8 | E5:2 G5:2 B5:2 G5:2 E5:8 | C5:2 E5:2 G5:2 E5:2 C6:4 B5:2 A5:2 | A5:4 F#5:4 D5:8 |
                   B4:2 D5:2 G5:2 D5:2 B5:8 | G5:2 E5:2 B5:2 G5:2 E5:4 D5:2 B4:2 | C5:2 E5:2 A5:2 E5:2 F#5:2 D5:2 A5:4 | G5:12 r:4`;
    const CHORDS_A = 'G | Em | C | D | G | Em | Am:8 D:8 | G';

    // B：C の和音から開く。最後の B で頭の G へ戻る
    const SONG_B = `E5:4 G5:4 C6:4 G5:4 | D5:4 F#5:4 B5:4 F#5:4 | C5:4 E5:4 A5:4 E5:4 | D5:2 F#5:2 A5:2 D6:2 A5:8 |
                    E5:4 G5:4 C6:4 B5:4 | B5:4 F#5:2 D5:2 B4:8 | C5:2 E5:2 A5:4 F#5:2 A5:2 D6:4 | B5:12 r:4`;
    const CHORDS_B = 'C | Bm | Am | D | C | Bm | Am:8 D:8 | G';

    // 休憩：クラリネットが長い音で歌う。最後の D の上で F# から頭へ
    const SONG_C = `B4:8 D5:8 | E5:8 G5:8 | C5:8 E5:8 | D5:8 F#5:8 | B4:8 D5:8 | E5:8 G5:8 | A5:8 E5:8 | F#5:16`;
    const CHORDS_C = 'G | Em | C | D | G | Em | Am | D';

    // 木琴の合いの手（ヘビ）：D の小節の終わりと、最後の G の小節で、下がる音で短く答える
    const ECHO = `r:16 | r:16 | r:16 | r:8 D6:2 B5:2 A5:2 G5:2 | r:16 | r:16 | r:16 | r:8 G5:2 F#5:2 E5:2 D5:2`;

    const HARP = '0:2 1:2 2:2 1:2 0:2 1:2 2:2 1:2';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };
    const DRUMS_FILL = {
        kick: repeat('x.......x.......', 7, '|') + '|x.......x.x.....',
        hat: repeat('..x...x...x...x.', 8, '|'),
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.'
    };
    const DRUMS_B = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const meadow = {
        title: 'のぼって、すべって',
        tags: ['軽快', '明るい'],
        genre: 'ゲーム音楽',
        melody: ['lead'],
        bpm: 120,
        gain: 0.118,
        swing: 0.05,
        swingUnit: 2,
        reverb: { seconds: 1.7, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.62, pan: -0.05, reverb: 0.3, delay: 0.1 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'G3', brightness: 0.75, volume: 0.56, pan: 0.2, reverb: 0.25 },
            echo: { instrument: 'xylophone', volume: 0.4, pan: 0.3, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0.1, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.7, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.7, hat: 0.3, rim: 0.4 } }
        },
        sections: {
            // イントロ：はじく弦の和音とベースだけで、D から主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                harp: HARP,
                bass: BASS,
                drums: { kick: repeat('x.......x.......', 4, '|'), hat: repeat('..x...x...x...x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, harp: HARP, bass: BASS, drums: DRUMS },
            // A'：木琴が、下がる音で答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, harp: HARP, echo: ECHO, bass: BASS, drums: DRUMS_FILL },
            // B：ストリングスの伸ばしで厚くする
            B: { chords: CHORDS_B, lead: SONG_B, harp: HARP, pad: 'hold', bass: BASS, drums: DRUMS_B },
            // 休憩：クラリネットが長い音で歌う。ドラムはキックだけ
            C: { chords: CHORDS_C, lead: SONG_C, pad: 'hold', bass: 'R:8 5:8', drums: { kick: repeat('x.......x.......', 8, '|') } },
            // 最後の A：木琴を足して、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, harp: HARP, echo: ECHO, bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('snakes-and-ladders', { songs: { meadow } });
})();
