/**
 * ことば十字の BGM：「ひらがなの昼下がり」（ヘ長調・ゆったり）
 * 考えるじゃまをしないように、マリンバが短く歌い、伴奏は静かな分散和音。B はビブラフォンが受け持つ
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'F | Dm | Bb | C | F | Am | Bb | C';
    const THEME = `A5:4 C6:4 F6:6 r:2 | F6:4 D6:4 A5:6 r:2 | D6:4 Bb5:4 F6:6 r:2 | E6:4 C6:4 G5:6 r:2 |
                   C6:4 A5:4 F5:6 r:2 | E6:4 C6:4 A5:6 r:2 | Bb5:4 D6:4 F6:4 D6:4 | E6:4 G6:4 C6:6 r:2`;
    const CHORDS_B = 'Bb | C | Am | Dm | Bb | C | F | F';
    const THEME_B = `D6:8 F6:8 | E6:8 G6:8 | C6:8 E6:8 | D6:8 A5:8 |
                     F6:8 D6:8 | G6:8 E6:8 | F6:4 C6:4 A5:8 | F6:8 r:8`;
    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('....o.......o...', 8, '|'), kick: repeat('x...............', 8, '|') };

    const songs = {
        main: {
            title: 'ひらがなの昼下がり',
            tags: ['落ち着いた'],
            genre: 'やさしいインスト',
            melody: ['lead', 'bell'],
            bpm: 88,
            gain: 0.1,
            reverb: { seconds: 1.8, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.15 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: 'marimba', volume: 0.55, pan: -0.1, reverb: 0.2, delay: 0.05 },
                bell: { instrument: 'vibes', volume: 0.34, pan: 0.2, reverb: 0.3, delay: 0.1 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.3, pan: 0.2, reverb: 0.15 },
                pad: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.18, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.62, gate: 0.8 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, levels: { hat: 0.3, kick: 0.4 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'F | C | Bb | C', comp: ARP, bass: BASS },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                B: { chords: CHORDS_B, bell: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT }
            },
            intro: ['intro'],
            loop: ['A', 'B']
        }
    };

    Sound.register('word-cross', { songs, effects: {} });
})();
