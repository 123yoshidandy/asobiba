/**
 * BGM：向かい合う二列（ホ短調の、刻みのある落ち着いた曲）
 * 選んだわけ：手札を読んで1手を選ぶ時間が長いので、低音は一定に刻み、旋律は息の長い短い句にする
 */
(function () {
    const { repeat } = Sound;

    const CHORDS = 'Em | C | D | Em | Em | C | Am | B7';
    const BASS = 'R:4 R:2 5:2 R:4 5:4';
    const COMP = '0:2 1 2 1 0 1 2 1';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.o.x.o.x.o.x.o.', 8, '|') };

    const main = {
        title: '向かい合う二列',
        tags: ['緊張感', '落ち着いた'],
        genre: 'シンセ',
        melody: ['lead'],
        bpm: 116,
        gain: 0.085,
        reverb: { seconds: 1.6, tone: 0.5 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'softLead', volume: 0.45, pan: -0.1, reverb: 0.25 },
            bell: { instrument: 'vibes', volume: 0.4, pan: 0.2, reverb: 0.3 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'E4', volume: 0.3, pan: 0.2, reverb: 0.15 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.5, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { kick: 0.45, snare: 0.35, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | C | Am | B7', comp: COMP, bass: BASS },
            A: {
                chords: CHORDS,
                lead: `E5:6 G5:2 B5:8 | C6:6 B5:2 G5:8 | F#5:4 A5:4 D6:6 A5:2 | B5:12 r:4 |
                       G5:6 F#5:2 E5:8 | E5:4 G5:4 C6:8 | A5:4 C6:4 E6:4 C6:4 | B5:12 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            },
            B: {
                chords: 'C | D | Bm | Em | C | D | B7 | B7',
                bell: `G5:8 E5:8 | A5:8 F#5:8 | D5:4 F#5:4 B5:8 | G5:12 r:4 |
                       E5:4 G5:4 C6:8 | F#5:4 A5:4 D6:8 | B5:8 D#6:8 | F#6:12 r:4`,
                comp: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('union-arena', { songs: { main } });
})();
