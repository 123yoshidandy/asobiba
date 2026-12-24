/**
 * かさね三目の BGM：入れ子の箱を順に開けていくような、ころんとしたハ長調の曲
 * 木琴ふうの音が主題を歌い、ベースと刻みが2拍ずつ支える。B はヘ長調の側へ寄り、G で頭へ戻る
 */
(function () {
    const CHORDS_A = 'C | Am | F | G | C | Em | F | G';
    const THEME = `E5:4 G5:4 C6:6 G5:2 | A5:4 E5:4 C5:4 E5:4 | F5:4 A5:4 C6:4 A5:4 | B5:6 G5:2 D5:4 G5:4 |
                   C6:4 G5:4 E5:4 G5:4 | B5:6 G5:2 E5:4 G5:4 | A5:4 F5:4 C5:4 F5:4 | D5:4 G5:4 B5:4 G5:4`;
    const CHORDS_B = 'F | G | Em | Am | F | G | C | G';
    const SONG_B = `C6:4 A5:4 F5:6 A5:2 | D6:4 B5:4 G5:6 B5:2 | B5:4 G5:4 E5:6 G5:2 | C6:4 A5:4 E5:4 A5:4 |
                    A5:4 C6:4 F5:4 A5:4 | B5:4 D6:4 G5:4 B5:4 | C6:6 G5:2 E5:4 G5:4 | D5:6 G5:2 B5:4 D5:4`;
    const KEYS = 'x---x---x---x-x-';
    const BASS = 'R:4 5:4 R:4 5:4';
    const DRUMS = { kick: 'x.......x.......', hat: '..x...x...x...x.' };

    const nest = {
        title: '入れ子のおもちゃ箱',
        tags: ['かわいい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 112,
        gain: 0.11,
        reverb: { seconds: 1.4, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.18, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: 0.05, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.4, pan: -0.2, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.26, pan: 0.15, attack: 0.6, release: 0.9, brightness: 0.45, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.994, release: 0.08, volume: 0.85, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, levels: { kick: 0.6, hat: 0.35 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'C | F | C | G', keys: KEYS, bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` } },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2']
    };

    Sound.register('stack-tic', { songs: { nest } });
})();
