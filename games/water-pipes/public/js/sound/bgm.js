/**
 * 水道管つなぎの BGM：水の通り道（ト長調・4拍子・軽く弾むように）
 * 選んだわけ：管を回すたびに水が先へ伸びていく遊びなので、マリンバの水玉のような主題を、はねる低音と軽いドラムに乗せた
 * A（主題）・A'（終わりを変える）・B（長い音で開く）・C（休憩）。ループの最後は D7 で頭に戻る
 */
(function () {
    const HEAD = 'B4:2 D5:2 G5:4 D5:4 B5:4 | G5:4 E5:2 B4:2 E5:8 | C5:2 E5:2 G5:4 E5:4 C6:4 | A5:4 F#5:2 D5:2 A5:8'
        + ' | B5:4 G5:2 D5:2 B4:4 D5:4 | E5:2 G5:2 B5:4 G5:8';
    const A = HEAD + ' | E5:4 G5:4 C5:4 E5:4 | F#5:4 A5:4 D5:8';
    const A2 = HEAD + ' | G5:4 E5:4 C5:4 G5:4 | A5:4 F#5:4 D5:4 r:4';
    const B = 'G5:6 E5:2 C5:8 | A5:6 F#5:2 D5:8 | F#5:6 D5:2 B4:8 | G5:6 B5:2 E5:8 | E5:4 G5:4 C6:8 | D6:4 A5:4 F#5:8 | G5:4 B5:4 D6:8 | A5:4 F#5:4 D5:4 r:4';
    const REST = 'r:8 D5:8 | B4:16 | r:8 E5:8 | F#5:16 | r:8 B5:8 | G5:16 | r:8 C5:8 | A4:12 r:4';

    const CHORDS_A = 'G | Em | C | D | G | Em | C | D7';
    const CHORDS_B = 'C | D | Bm | Em | C | D | G | D7';
    const ARP = '0:2 2 1 2 0 2 1 2';
    const BASS = 'R:3 r R:2 r:2 5:3 r R:4';
    const DRUMS = { kick: 'x.....x.x.......', snare: '....o.......o...', hat: 'x.x.x.x.x.x.x.x.' };

    const pipeStream = {
        title: '水の通り道',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 110,
        swing: 0.08,
        swingUnit: 1,
        gain: 0.11,
        reverb: { seconds: 1.6, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.005, velocity: 0.06 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.64, pan: -0.08, reverb: 0.22, delay: 0.14 },
            arp: { instrument: 'epiano', mode: 'arp', from: 'B3', volume: 0.34, pan: 0.22, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'B3', voices: 3, volume: 0.28, pan: -0.15, attack: 0.5, release: 0.8, reverb: 0.4 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, volume: 0.5, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, cutoff: 6000, levels: { kick: 0.36, snare: 0.2, hat: 0.24 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D7', arp: ARP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A, lead: A2, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' },
            C: { label: 'C', chords: CHORDS_A, lead: REST, arp: '0:4 2:4 1:4 2:4', pad: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('water-pipes', { songs: { pipeStream } });
})();
