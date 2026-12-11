/**
 * ニムの BGM：石庭の夕暮れ（ゆったりした4拍子・イ短調で、静かに考える）
 * 選んだわけ：石を数えて、次の一手を静かに読む卓の空気。急かさない、少しだけ和風の音階
 * ピアノが主題をゆっくり歌い、エレピが和音をそっと置き、はじく低音が根音を支える
 * B はハ長調の和音から開き、ストリングスの伸ばしで厚くする。休憩の C は低音だけで、フルートが長い音で歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）
    const THEME = `E5:4 A5:4 C6:4 B5:2 A5:2 | A5:4 C6:4 F5:4 A5:4 | G5:4 E5:4 G5:4 C6:4 | B5:4 D6:4 G5:4 B5:2 A5:2 |
                   C6:4 E6:4 D6:2 C6:2 A5:4 | C6:4 A5:4 F5:4 A5:4 | D6:4 A5:4 F5:4 D5:4 | E5:4 G#5:4 B5:4 E6:4`;
    const CHORDS_A = 'Am | F | C | G | Am | F | Dm7 | E7';

    // B：ハ長調の和音から開く。E7 で頭の A へ戻る
    const SONG_B = `E6:4 D6:2 C6:2 G5:8 | D6:4 B5:2 G5:2 B5:8 | C6:4 A5:4 E5:4 A5:4 | A5:4 C6:4 A5:4 F5:4 |
                    G5:4 C6:4 E6:8 | D6:4 B5:4 G5:4 D5:4 | C6:4 A5:4 F5:8 | B5:4 G#5:4 E5:4 r:4`;
    const CHORDS_B = 'C | G | Am | F | C | G | F | E7';

    // 休憩：フルートが長い音で歌う。E7 で最後の A へ
    const SONG_C = `E6:8 C6:8 | C6:8 A5:8 | G5:8 E5:8 | B5:8 D6:8 | A5:8 C6:8 | A5:8 F5:8 | D6:8 A5:8 | G#5:8 B5:8`;
    const CHORDS_C = 'Am | F | C | G | Am | F | Dm7 | E7';

    // ベルの合いの手：E7 と最後の Am の終わりで、短く答える
    const BELL = `r:16 | r:16 | r:16 | r:12 B5:2 D6:2 | r:16 | r:16 | r:16 | r:12 E6:2 B5:2`;

    // エレピは1拍目と3拍目に和音をそっと置く。低音は根音と5度
    const KEYS = 'x.......x.......';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };
    const DRUMS_FILL = {
        kick: repeat('x.......x.......', 7, '|') + '|x.......x.x.....',
        hat: repeat('..x...x...x...x.', 8, '|'),
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.'
    };
    const DRUMS_B = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('..x...x...x...x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const garden = {
        title: '石庭の夕暮れ',
        tags: ['静か', '考える'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 84,
        gain: 0.13,
        swing: 0,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.7, pan: -0.08, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.2, gate: 0.9, reverb: 0.2 },
            bell: { instrument: 'bell', volume: 0.32, pan: 0.3, reverb: 0.35, delay: 0.18 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: 0.1, reverb: 0.35 },
            flute: { instrument: 'flute', volume: 0.55, pan: -0.05, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.45, levels: { kick: 0.6, hat: 0.3, rim: 0.35 } }
        },
        sections: {
            // イントロ：和音とベースだけで、E7 から主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | C | E7',
                keys: KEYS,
                bass: BASS,
                drums: { hat: repeat('..x...x...x...x.', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: DRUMS },
            // A'：ベルが答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: BELL, keys: KEYS, bass: BASS, drums: DRUMS_FILL },
            // B：ストリングスの伸ばしで厚くする
            B: { chords: CHORDS_B, lead: SONG_B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS_B },
            // 休憩：フルートが長い音で歌う。ドラムはキックだけ
            C: {
                chords: CHORDS_C,
                flute: SONG_C,
                pad: 'hold',
                bass: 'R:8 5:8',
                drums: { kick: repeat('x.......x.......', 8, '|') }
            },
            // 最後の A：ベルを足して、頭へ戻る
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, bell: BELL, keys: KEYS, bass: BASS, drums: DRUMS_FILL }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('nim', { songs: { garden } });
})();
