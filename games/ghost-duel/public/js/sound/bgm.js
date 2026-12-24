/**
 * おばけ合戦の BGM：柳の下の知らん顔（ニ短調の、忍び足の曲）
 * 選んだわけ：相手の正体を探りながら、そろりと駒を進める読み合い。怖がらせず、少しとぼけた足取りで、考える間を残す
 * クラリネットが主題を歌い、ピチカートが裏拍を刻む。B はヘ長調の和音で少し明るくなり、休憩はオルゴールだけになる
 */
(function () {
    const CHORDS_A = 'Dm | Dm | Gm | A | Dm | Bb | Gm | A';
    const THEME = `D5:4 F5:4 A5:6 r:2 | F5:2 E5:2 D5:4 A4:8 | G5:4 Bb5:4 D6:6 r:2 | C#5:2 E5:2 A5:4 E5:8 |
                   D5:4 F5:4 A5:4 D6:4 | Bb5:6 F5:2 D5:8 | G5:4 D5:4 Bb4:4 D5:4 | C#5:4 E5:4 A4:8`;

    const CHORDS_B = 'F | C | Dm | A | F | C | Gm | A';
    const SONG_B = `A5:6 C6:2 F5:8 | G5:6 E5:2 C5:8 | F5:4 A5:4 D5:8 | E5:4 C#5:4 A4:8 |
                    C6:6 A5:2 F5:8 | E5:4 G5:4 C6:8 | Bb5:4 G5:4 D5:8 | E5:4 A5:4 C#6:8`;

    const PLUCK = '..x...x...x...x.';
    const BASS = 'R:4 r:4 5:4 r:2 3:2';
    const DRUMS = { rim: '....x.......x...', hat: '..x...x...x...x.' };
    const BOX = '0:4 2:4 1:4 3:4';

    const willow = {
        title: '柳の下の知らん顔',
        tags: ['神秘的', '落ち着いた'],
        genre: '忍び足',
        melody: ['lead'],
        bpm: 84,
        swing: 0.14,
        swingUnit: 1,
        gain: 0.1,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.25, tone: 2000, reverb: 0.25 },
        humanize: { time: 0.009, velocity: 0.1 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.55, pan: 0.05, reverb: 0.3, delay: 0.08 },
            pizz: { instrument: 'pluck', mode: 'chords', center: 'D4', voices: 3, brightness: 0.4, volume: 0.34, pan: -0.25, gate: 0.5, reverb: 0.25 },
            box: { instrument: 'musicBox', mode: 'arp', from: 'D5', volume: 0.24, pan: 0.3, reverb: 0.4, delay: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.99, release: 0.1, volume: 0.75, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, cutoff: 6000, levels: { rim: 0.35, hat: 0.22 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | Gm | A',
                pizz: PLUCK,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                pizz: PLUCK,
                bass: BASS,
                drums: DRUMS
            },
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                pizz: PLUCK,
                box: BOX,
                bass: BASS,
                drums: DRUMS
            },
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                pizz: PLUCK,
                box: BOX,
                bass: BASS,
                drums: DRUMS
            },
            C: {
                label: '休憩',
                chords: 'Dm | Bb | Gm | A | Dm | Bb | Gm | A',
                box: BOX,
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('ghost-duel', { songs: { willow } });
})();
