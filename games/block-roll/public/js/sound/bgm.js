/**
 * ころがし角柱の BGM：角を数える（ト長調の、ゆっくりしたカリンバ）
 * 選んだわけ：手順を先まで考えるあいだ、拍が急かさないように
 */
(function () {
    const { repeat } = Sound;

    const THEME = `G5:8 B5:4 D6:4 | E5:8 G5:8 | C6:8 G5:4 E5:4 | F#5:8 A5:8 |
                   B5:4 D6:4 G5:8 | B5:8 E5:8 | A5:4 F#5:4 D5:8 | G5:12 r:4`;
    const CHORDS = 'G | Em | C | D | G | Em | D | G';
    const ARP = '0:4 2 1 2';
    const BASS = 'R:8 5:8';
    const BEAT = { hat: repeat('x.......x.......', 8, '|') };

    const main = {
        title: '角を数える',
        tags: ['静か', '考えごと'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 84,
        gain: 0.1,
        reverb: { seconds: 1.8, tone: 0.5 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.8, pan: -0.1, reverb: 0.25 },
            comp: { instrument: 'epiano', mode: 'arp', from: 'C4', volume: 0.25, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { hat: 0.12 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', comp: ARP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | G | Am | Em | C | G | Am | D',
                lead: `E5:8 G5:8 | D6:8 B5:8 | C6:8 A5:8 | B5:12 r:4 |
                       G5:8 C6:8 | B5:8 G5:8 | E5:8 A5:8 | F#5:8 A5:4 r:4`,
                comp: ARP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'A', 'B']
    };

    Sound.register('block-roll', { songs: { main } });
})();
