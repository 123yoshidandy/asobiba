/**
 * ファークルの BGM：酒場のダイス（ラグタイム風の軽い跳ね・ハ長調で、陽気に）
 * 選んだわけ：サイコロを振って一か八かを楽しむ、酒場の卓の陽気なにぎわい
 * ピアノが跳ねる主題を弾き、エレピが2・4拍に和音を刻み、はじく低音とブラシ風のドラムが支える
 * B はヘ長調の和音から開き、ストリングスの伸ばしで厚くする。休憩の C は低音とキックだけで、ピアノがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）
    const THEME = `E5:2 G5:2 C6:4 B5:2 G5:2 E5:4 | C#5:2 E5:2 A5:4 G5:2 E5:2 C#5:4 | D5:2 F5:2 A5:4 G5:2 F5:2 D5:4 | B4:2 D5:2 G5:4 F5:2 D5:2 B4:4 |
                   E5:2 G5:2 C6:4 D6:2 C6:2 G5:4 | E5:2 A5:2 C#6:4 A5:2 G5:2 E5:4 | F5:2 A5:2 D6:4 D6:2 B5:2 G5:4 | C6:12 r:4`;
    const CHORDS_A = 'C | A7 | Dm7 | G7 | C | A7 | Dm7:8 G7:8 | C';

    // B：ヘ長調の和音から開く。G7 で頭の A へ戻る
    const SONG_B = `A5:2 C6:2 F6:4 E6:2 C6:2 A5:4 | G#5:2 C6:2 F6:4 D#6:2 C6:2 G#5:4 | G5:2 C6:2 E6:4 D6:2 C6:2 G5:4 | E5:2 A5:2 C#6:4 A5:2 G5:2 E5:4 |
                    F5:2 A5:2 D6:4 C6:2 A5:2 F5:4 | G5:2 B5:2 D6:4 F6:2 D6:2 B5:4 | E6:6 D6:2 C6:4 G5:4 | D6:4 B5:4 G5:4 r:4`;
    const CHORDS_B = 'F | Fm | C | A7 | Dm7 | G7 | C | G7';

    // 休憩：ピアノが長い音で歌う。G7 で最後の A へ
    const SONG_C = `E5:8 G5:8 | A5:8 C#6:8 | A5:8 F5:8 | D5:8 B4:8 | E5:8 G5:8 | C#6:8 A5:8 | F5:8 D5:8 | B4:8 D5:8`;

    // ベルの合いの手：G7 と最後の C の終わりで、短く答える
    const BELL = `r:16 | r:16 | r:16 | r:12 D6:2 G6:2 | r:16 | r:16 | r:16 | r:12 E6:2 C6:2`;

    const KEYS = '....x.......x...';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };
    const DRUMS_FILL = {
        kick: repeat('x.......x.......', 7, '|') + '|x.......x.x.....',
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'),
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.'
    };
    const DRUMS_B = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const tavern = {
        title: '酒場のダイス',
        tags: ['陽気', '軽快'],
        genre: 'ジャズ・ラグタイム',
        melody: ['lead'],
        bpm: 128,
        gain: 0.1,
        swing: 0.12,
        swingUnit: 2,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.08, decay: 0.7, brightness: 0.85, reverb: 0.2, delay: 0.08 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.4, pan: 0.25, gate: 0.6, reverb: 0.15 },
            bell: { instrument: 'bell', volume: 0.35, pan: 0.3, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0.1, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.7, hat: 0.35, rim: 0.4 } }
        },
        sections: {
            // イントロ：和音とベースとブラシだけで、G7 から主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | A7 | Dm7 | G7',
                keys: KEYS,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|'), kick: repeat('x.......x.......', 4, '|') }
            },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: DRUMS },
            // A'：ベルが答える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: BELL, keys: KEYS, bass: BASS, drums: DRUMS_FILL },
            // B：ストリングスの伸ばしで厚くする
            B: { chords: CHORDS_B, lead: SONG_B, keys: KEYS, pad: 'hold', bass: BASS, drums: DRUMS_B },
            // 休憩：ピアノが長い音で歌う。ドラムはキックだけ
            C: {
                chords: 'C | A7 | Dm7 | G7 | C | A7 | Dm7 | G7',
                lead: SONG_C,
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

    Sound.register('farkle', { songs: { tavern } });
})();
