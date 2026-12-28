/**
 * ロイヤル・ゲーム・オブ・ウルの BGM：川辺の遺跡（ニ短調・4拍子で、ゆったり歩く）
 * 選んだわけ：大河のほとりの古い都で、石の盤を囲んで賽を振る静かな時間を思わせる曲
 * A は弦が主題を弾き、B は笛が伸びやかに歌う
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F5:4 A5:8 | G5:4 E5:4 C5:8 | D5:2 E5:2 F5:4 A5:4 D6:4 | C6:4 A5:4 E5:8 |
                   A#5:6 A5:2 G5:8 | A5:4 F5:4 D5:8 | E5:4 G5:4 C6:4 G5:4 | A5:8 D5:8`;
    const SONG = `A5:8 C6:4 F5:4 | G5:8 E5:4 C5:4 | D5:4 G5:4 A#5:8 | A5:12 F5:4 |
                  C6:8 A5:4 F5:4 | E5:4 G5:4 C6:8 | C6:4 A5:4 E5:4 C5:4 | E5:12 r:4`;

    const COMP = 'x-------x-----x-';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.....x.x.......', 8, '|'), hat: repeat('..o...o...o.o.o.', 8, '|') };

    const ruins = {
        title: '川辺の遺跡',
        tags: ['落ち着いた'],
        genre: '中東風',
        melody: ['lead', 'flute'],
        bpm: 92,
        gain: 0.14,
        reverb: { seconds: 2, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'pluck', brightness: 0.6, volume: 0.9, pan: -0.1, reverb: 0.25, delay: 0.12 },
            flute: { instrument: 'flute', volume: 0.45, pan: 0.15, attack: 0.06, release: 0.3, vibrato: 5, reverb: 0.35, delay: 0.15 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'F4', voices: 3, volume: 0.35, pan: 0.2, reverb: 0.3 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 280, envelope: 0.6, decay: 0.5, sustain: 0.5, release: 0.1, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.4, kick: 0.5 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | C | Dm | Am', keys: COMP, bass: BASS, drums: { hat: repeat('..o...o...o.o.o.', 4, '|') } },
            A: { chords: 'Dm | C | Dm | Am | Gm | Dm | C | Dm', lead: THEME, keys: COMP, bass: BASS, drums: DRUMS },
            B: { chords: 'F | C | Gm | Dm | F | C | Am | Am', flute: SONG, keys: 'x---------------', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B']
    };

    Sound.register('royal-ur', { songs: { ruins } });
})();
