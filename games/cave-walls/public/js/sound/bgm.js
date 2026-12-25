/**
 * どうくつ見通しの BGM：しずくの灯り（ホ短調・ゆっくり）
 * 選んだわけ：ひんやりした洞窟を灯りで照らして進むように、間をあけた鉄琴の音を、長い響きで鳴らす
 */
(function () {
    const A = 'E5:4 r:4 B5:8 | G5:4 r:4 E5:8 | A5:4 r:4 E5:8 | F#5:4 r:4 D#5:8 | E5:4 G5:4 B5:8 | C6:4 r:4 G5:8 | A5:4 G5:4 E5:8 | F#5:12 r:4';
    const B = 'G5:8 B5:8 | A5:8 F#5:8 | E5:8 G5:8 | F#5:16 | G5:8 E5:8 | A5:8 C6:8 | B5:8 F#5:8 | E5:12 r:4';

    const CHORDS_A = 'Em | C | Am | B7 | Em | C | Am | B7';
    const CHORDS_B = 'G | D | Em | Bm | C | Am | B7 | Em';

    const ARP = '0:4 1 2 1';
    const BASS = 'R:8 5:8';
    const DRUMS = { hat: '....x.......x...' };

    const drippingLantern = {
        title: 'しずくの灯り',
        tags: ['静か', '神秘的'],
        genre: 'アンビエント',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 72,
        gain: 0.12,
        reverb: { seconds: 3.0, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.24, tone: 2000, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.5, pan: -0.05, reverb: 0.4, delay: 0.2 },
            arp: { instrument: 'pluck', brightness: 0.3, mode: 'arp', from: 'E3', volume: 0.3, pan: 0.2, reverb: 0.4 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.32, pan: 0.05, attack: 0.9, release: 1.4, reverb: 0.5 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.62, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 4000, levels: { hat: 0.14 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Em | C | Am | B7', arp: ARP, pad: 'hold' },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS, pad: 'hold' },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, pad: 'hold', drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('cave-walls', { songs: { drippingLantern } });
})();
