/**
 * タングラムの BGM：影絵あそび（ニ短調・3拍子・ゆったり）
 * 選んだわけ：板を回しながら影の形を考える遊びなので、カリンバの主題に、ハープ風の分散和音を3拍子で回した、静かで少しふしぎな曲にした
 * A のあと、終わりを変えた A'、ヘ長調寄りの明るい B、主旋律を減らした C、ヴィブラフォンで答える A。ループの最後は A7 で頭のニ短調に戻る
 */
(function () {
    const A = 'D5:4 F5:4 A5:4 | G5:8 E5:4 | F5:4 D5:4 A#4:4 | C5:8 r:4 | D5:4 F5:4 A5:4 | A#5:8 G5:4 | A5:4 G5:4 E5:4 | C#5:8 E5:4';
    const A2 = 'D5:4 F5:4 A5:4 | G5:8 E5:4 | F5:4 D5:4 A#4:4 | C5:8 r:4 | D5:4 F5:4 A5:4 | A#5:4 A5:4 G5:4 | E5:4 C#5:4 E5:4 | D5:12';
    const B = 'A5:6 F5:2 C5:4 | E5:6 G5:2 C6:4 | A5:8 F5:4 | E5:12 | D5:4 F5:4 A#5:4 | A5:8 C6:4 | A#5:4 G5:4 D5:4 | E5:8 C#5:4';
    const REST = 'r:4 D5:8 | r:4 C5:8 | r:4 A#4:8 | r:4 A4:8 | r:4 F5:8 | r:4 E5:8 | D5:12 | C#5:12';
    const ECHO = 'r:12 | r:8 G5:4 | r:12 | r:4 E5:4 G5:4 | r:12 | r:8 D5:4 | r:12 | r:12';

    const CHORDS_A = 'Dm | C | Bb | C | Dm | Gm | A7sus4 | A7';
    const CHORDS_A2 = 'Dm | C | Bb | C | Dm | Gm | A7 | Dm';
    const CHORDS_B = 'F | C | Dm | Am | Bb | F | Gm | A7';
    const CHORDS_C = 'Bb | F | Gm | Dm | Bb | C | A7sus4 | A7';

    const ARP = '0:2 1 2 3 2 1';
    const BASS = 'R:8 5:4';
    const DRUMS = { kick: 'x...........', hat: '....o...o...' };

    const shadowPlay = {
        title: '影絵あそび',
        tags: ['落ち着いた', '神秘的'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 12,
        bpm: 92,
        gain: 0.11,
        reverb: { seconds: 2.2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.7, pan: -0.05, reverb: 0.3, delay: 0.12 },
            bell: { instrument: 'vibes', volume: 0.3, pan: 0.3, reverb: 0.4, delay: 0.15 },
            arp: { instrument: 'pluck', brightness: 0.55, mode: 'arp', from: 'A3', volume: 0.6, pan: 0.2, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.28, pan: -0.15, attack: 0.7, release: 1, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.9, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 4500, levels: { kick: 0.3, hat: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | Bb | Gm | A7', arp: ARP, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, arp: ARP, bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, arp: ARP, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' },
            C: { label: 'C', chords: CHORDS_C, lead: REST, arp: '0:4 2 1', pad: 'hold', bass: 'R:12' },
            B2: { label: 'B（くり返し）', chords: CHORDS_B, lead: B, arp: ARP, bass: BASS, pad: 'hold' },
            A3: { label: 'A（ヴィブラフォン）', chords: CHORDS_A, lead: A, bell: ECHO, arp: ARP, bass: BASS, drums: DRUMS, pad: 'hold' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'B2', 'A3']
    };

    Sound.register('seven-plates', { songs: { shadowPlay } });
})();
