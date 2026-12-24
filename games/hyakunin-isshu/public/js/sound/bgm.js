/**
 * 百人一首かるたの BGM：畳の間（陽旋法ふうの、間の多いゆっくりした曲）
 * 選んだわけ：読みの字を目で追うのをじゃましないように。琴のようなはじく音が、少ない音で歌う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `A4:4 B4:4 D5:8 | E5:6 D5:2 B4:8 | D5:4 E5:4 A5:8 | B5:6 A5:2 E5:8 |
                   F#5:4 E5:4 D5:4 B4:4 | D5:8 E5:8 | B4:4 D5:4 B4:4 A4:4 | A4:12 r:4`;
    const ANSWER = `E5:8 A5:8 | B5:4 A5:4 F#5:8 | E5:4 D5:4 E5:4 A5:4 | E5:12 r:4 |
                    D5:8 B4:8 | E5:4 F#5:4 A5:8 | B5:4 A5:4 E5:4 D5:4 | E5:8 A4:4 r:4`;
    const CHORDS = 'Asus4 | Esus4 | Dadd9 | Esus4 | Bm7 | Dadd9 | Esus4 | Asus4';
    const BASS = 'R:8 5:8';
    const ARP = '0:4 1 2 1';

    const main = {
        title: '畳の間',
        tags: ['落ち着き', '和風'],
        genre: '和風',
        melody: ['lead'],
        bpm: 68,
        gain: 0.1,
        reverb: { seconds: 2.4, tone: 0.45 },
        humanize: { time: 0.01, velocity: 0.12 },
        parts: {
            lead: { instrument: 'pluck', volume: 0.9, pan: -0.1, reverb: 0.3 },
            koto: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.35, pan: 0.25, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { rim: 0.2 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Asus4 | Dadd9 | Bm7 | Esus4', koto: ARP, bass: BASS },
            A: { chords: CHORDS, lead: THEME, koto: ARP, bass: BASS },
            B: {
                chords: 'Asus4 | Bm7 | Dadd9 | Asus4 | Bm7 | Dadd9 | Esus4 | Asus4',
                lead: ANSWER,
                koto: ARP,
                bass: BASS,
                drums: { rim: repeat('........x.......', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    Sound.register('hyakunin-isshu', { songs: { main } });
})();
