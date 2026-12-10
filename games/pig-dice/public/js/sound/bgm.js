/**
 * ピッグの BGM：ぶたのおさんぽ（ポルカ風の軽い2拍子の跳ね・ト長調で、のんきに）
 * 選んだわけ：サイコロを振ってはにやにやする、気楽でちょっとおとぼけな卓の空気
 * マリンバが跳ねる主題を弾き、アコーディオンが裏拍（2・4拍）で和音を刻み、はじく低音が表拍を支える
 * B はハ長調の和音から開き、ストリングスの伸ばしで厚くする。休憩の C は低音とキックだけで、フルートがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）
    const THEME = `G5:2 B5:2 D6:4 B5:2 G5:2 B5:4 | E5:2 G5:2 B5:4 G5:2 E5:2 G5:4 | E5:2 G5:2 C6:4 G5:2 E5:2 C5:4 | D5:2 F#5:2 A5:4 F#5:2 D5:2 A4:4 |
                   G5:2 B5:2 D6:4 B5:2 G5:2 D5:4 | E5:2 G5:2 B5:4 A5:2 G5:2 E5:4 | C6:2 B5:2 A5:2 G5:2 F#5:2 A5:2 C6:4 | G5:8 B5:4 D6:4`;
    const CHORDS_A = 'G | Em | C | D7 | G | Em | Am7:8 D7:8 | G';

    // B：ハ長調の和音から開く。G7 で頭の A へ戻る
    const SONG_B = `G5:4 E5:2 G5:2 C6:8 | A5:4 E5:2 A5:2 C6:8 | A5:2 C6:2 F6:4 E6:2 C6:2 A5:4 | B5:2 D6:2 F6:4 D6:2 B5:2 G5:4 |
                    E6:4 C6:4 G5:4 E5:4 | E6:4 C6:4 A5:4 C6:4 | D6:4 A5:4 F#5:4 A5:4 | G5:4 B5:4 D6:4 r:4`;
    const CHORDS_B = 'C | Am | F | G7 | C | Am | D7 | G7';

    // 休憩：フルートが長い音で歌う。D7 で最後の A へ
    const SONG_C = `D6:8 B5:8 | B5:8 G5:8 | G5:8 E5:8 | A5:8 F#5:8 | D6:8 B5:8 | G5:8 B5:8 | C6:8 G5:8 | A5:8 D6:8`;
    const CHORDS_C = 'G | Em | C | D7 | G | Em | C | D7';

    // ベルの合いの手：D7 と最後の G の終わりで、短く答える
    const BELL = `r:16 | r:16 | r:16 | r:12 A5:2 D6:2 | r:16 | r:16 | r:16 | r:12 B5:2 G5:2`;

    // アコーディオンは裏拍（2・4拍）。低音は表拍（1・3拍）
    const KEYS = '....x.......x...';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: repeat('x.......x.......', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };
    const DRUMS_FILL = {
        kick: repeat('x.......x.......', 7, '|') + '|x.......x.x.....',
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'),
        rim: repeat('....x.......x...', 7, '|') + '|....x...x.x.x.x.'
    };
    const DRUMS_B = { kick: repeat('x...x...x...x...', 8, '|'), hat: repeat('x.x.x.x.x.x.x.x.', 8, '|'), rim: repeat('....x.......x...', 8, '|') };

    const stroll = {
        title: 'ぶたのおさんぽ',
        tags: ['明るい', '軽快'],
        genre: 'ポルカ',
        melody: ['lead'],
        bpm: 124,
        gain: 0.128,
        swing: 0.08,
        swingUnit: 2,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.08, decay: 0.6, reverb: 0.2, delay: 0.08 },
            keys: { instrument: 'accordion', mode: 'chords', center: 'E4', voices: 3, volume: 0.32, pan: 0.25, gate: 0.5, reverb: 0.15 },
            bell: { instrument: 'bell', volume: 0.35, pan: 0.3, reverb: 0.3, delay: 0.15 },
            pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0.1, reverb: 0.3 },
            flute: { instrument: 'flute', volume: 0.55, pan: -0.05, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.7, hat: 0.35, rim: 0.4 } }
        },
        sections: {
            // イントロ：和音とベースとブラシだけで、D7 から主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D7',
                keys: KEYS,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|'), kick: repeat('x.......x.......', 4, '|') }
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

    Sound.register('pig-dice', { songs: { stroll } });
})();
