/**
 * 少数派えらびの BGM：はみだし小路（ト長調の軽いスカ風）
 * 選んだわけ：裏をかくいたずら気分に合うように。口笛のような笛が歌い、裏拍のオルガンがはねる
 */
(function () {
    const { repeat } = Sound;

    const THEME = `B5:4 D6:4 B5:4 G5:4 | A5:6 B5:2 C6:8 | A5:4 F#5:4 D5:4 F#5:4 | G5:12 r:4 |
                   D6:4 B5:4 G5:4 B5:4 | C6:4 E6:4 C6:8 | B5:4 A5:4 C6:4 F#5:4 | G5:8 r:8`;
    const CHORDS = 'G | C | D7 | G | Em | C | D7 | G';
    const COMP = '..x...x...x...x.';
    const BASS = 'R:4 5:4 R:4 3:4';
    const BEAT = { kick: repeat('x.......x.......', 8, '|'), snare: repeat('....x.......x...', 8, '|'), hat: repeat('x.o.x.o.x.o.x.o.', 8, '|') };

    const main = {
        title: 'はみだし小路',
        tags: ['ゆかい', 'にぎやか'],
        genre: 'スカ',
        melody: ['lead'],
        bpm: 126,
        gain: 0.09,
        reverb: { seconds: 1.0, tone: 0.55 },
        humanize: { time: 0.005, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.6, pan: -0.1, reverb: 0.2 },
            organ: { instrument: 'organ', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, pan: 0.25, reverb: 0.15 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.85, levels: { kick: 0.45, snare: 0.35, hat: 0.3 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | G | D7 | D7', organ: COMP, bass: BASS, drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, organ: COMP, bass: BASS, drums: BEAT },
            B: {
                chords: 'C | G | Am7 | D7 | C | Bm7 | Am7 | D7',
                lead: `E5:8 G5:8 | D5:8 B5:8 | C6:4 A5:4 E5:8 | F#5:4 A5:4 D6:8 |
                       G5:8 E5:8 | F#5:8 B5:8 | C6:4 B5:4 A5:4 E5:4 | F#5:8 r:8`,
                organ: COMP,
                bass: BASS,
                drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('minority-pick', { songs: { main } });
})();
