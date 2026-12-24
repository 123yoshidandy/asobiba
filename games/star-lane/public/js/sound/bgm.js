/**
 * ほしみちの BGM：ほしくず急行（ホ短調・速い電子ポップ）
 * 選んだわけ：避けながら聞くので、一定の速い拍で背中を押し、主旋律はチップ音で輪郭をはっきりさせる。
 * 親玉（boss）は、同じ主題をさらに速くして太鼓を細かくする
 * A は主題、B はト長調へ開く。C は一息で、ドラムを抜いてベルが歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Em | C | D | B7 | Em | G | Am | B7';
    const THEME = `E5:2 G5:2 B5:4 E6:4 B5:4 | C6:4 G5:2 E5:2 G5:8 | D5:2 F#5:2 A5:4 D6:4 A5:4 | B5:6 F#5:2 D#6:8 |
                   E6:4 B5:2 G5:2 E5:8 | G5:2 B5:2 D6:4 G6:4 D6:4 | C6:4 A5:4 E5:4 A5:4 | B5:12 r:4`;
    const CHORDS_B = 'G | D | Em | C | G | D | B7 | B7';
    const THEME_B = `D6:8 B5:4 G5:4 | A5:8 F#5:4 D6:4 | E6:8 B5:8 | C6:8 G5:4 E6:4 |
                     D6:4 G6:4 D6:4 B5:4 | F#6:4 D6:4 A5:8 | B5:4 D#6:4 F#6:4 D#6:4 | B5:12 r:4`;
    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:2 R+:2 R:2 R+:2 R:2 R+:2 5:2 R+:2';

    function make({ title, bpm, full = false }) {
        const BEAT = {
            kick: repeat(full ? 'x...x...x.x.x...' : 'x...x...x...x...', 8, '|'),
            snare: repeat('....x.......x...', 8, '|'),
            hat: repeat(full ? 'o.oxo.oxo.oxo.ox' : '..o...o...o...o.', 8, '|')
        };
        return {
            title,
            tags: ['緊張感', '軽快'],
            genre: 'ポップ・エレクトロ',
            melody: ['lead'],
            bpm,
            gain: 0.11,
            reverb: { seconds: 1.2, tone: 0.55 },
            delay: { time: 0.75, feedback: 0.22, tone: 2600, reverb: 0.15 },
            humanize: { time: 0.003, velocity: 0.05 },
            parts: {
                lead: { instrument: 'chip', duty: 0.5, volume: 0.36, pan: -0.08, reverb: 0.2, delay: 0.1 },
                bell: { instrument: 'bell', volume: 0.3, pan: 0.25, reverb: 0.35, delay: 0.15 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'B3', volume: 0.34, pan: 0.22, reverb: 0.15 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.66, gate: 0.7 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, levels: { hat: 0.35, kick: 0.55, snare: 0.36 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'Em | C | D | B7', comp: ARP, bass: BASS, drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') } },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                C: {
                    chords: CHORDS_A,
                    bell: 'B5:8 E6:8 | E6:8 G5:8 | A5:8 D6:8 | F#6:8 B5:8 | G6:8 E6:8 | D6:8 B5:8 | C6:8 E6:8 | D#6:8 F#6:8',
                    comp: '0:4 1:4 2:4 1:4',
                    pad: 'hold',
                    bass: 'R:12 5:4'
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A', 'C', 'A', 'B']
        };
    }

    const songs = {
        flight: make({ title: 'ほしくず急行', bpm: 138 }),
        boss: make({ title: 'ほしくず急行（親玉）', bpm: 156, full: true })
    };

    Sound.register('star-lane', { songs });
})();
