/**
 * BGM：足場がなくなっていく、少し張りつめたイ短調の曲。カリンバが短く刻み、B は明るいハ長調へ抜けてすぐ戻る
 */
(function () {
    const CHORDS_A = 'Am | F | G | Em | Am | F | Dm | E';
    const THEME = `A5:2 r:2 E5:2 r:2 A5:4 C6:4 | A5:4 F5:4 C6:8 | B5:2 r:2 G5:2 r:2 D6:8 | G5:4 B5:4 E5:8 |
                   C6:4 A5:4 E5:4 A5:4 | F5:4 A5:4 C6:8 | D6:4 A5:4 F5:8 | E5:4 G#5:4 B5:8`;
    const CHORDS_B = 'C | G | Am | Em | F | C | Dm | E';
    const SONG_B = `E5:4 G5:4 C6:8 | D6:4 B5:4 G5:8 | C6:8 A5:4 E5:4 | B5:8 G5:8 |
                    A5:4 C6:4 F5:8 | G5:4 E5:4 C6:8 | F5:4 A5:4 D6:8 | B5:4 G#5:4 E5:8`;
    const KEYS = 'x--x--x-x--x--x-';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: 'x.....x.x.......', hat: '..x...x...x...x.' };

    const ledge = {
        title: '足もとの綱わたり',
        tags: ['緊張','軽快'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 112,
        gain: 0.11,
        reverb: { seconds: 1.8, tone: 0.5 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.5, pan: 0.1, reverb: 0.3 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: -0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.24, pan: 0.15, attack: 0.8, release: 1.1, brightness: 0.4, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.996, release: 0.2, volume: 0.72, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.35, levels: { hat: 0.25 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: CHORDS_A.split(' | ').slice(0, 4).join(' | '), keys: KEYS, strings: 'hold' },
            A: { chords: CHORDS_A, lead: THEME, keys: KEYS, bass: BASS },
            B: { chords: CHORDS_B, lead: SONG_B, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, keys: KEYS, strings: 'hold', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2']
    };

    Sound.register('floor-drop', { songs: { ledge } });
})();
