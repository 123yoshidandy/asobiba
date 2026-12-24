/**
 * 奈落の石段の BGM：石段のしずく（イ短調・ゆっくりの神秘的な曲）
 * 選んだわけ：1手ずつ考えながら長く聞くので、拍を急がせず、ハープの分散和音の上でフルートが長い音を歌う。
 * 底の階（depth）は、同じ旋律を少し速くして太鼓を足す
 * A は主題、B は明るい和音へ少し開く。C は休憩で、ベルがまばらに鳴る
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Am | F | Dm | E7 | Am | C | Dm | E7';
    const THEME = `E5:8 A5:8 | C6:8 A5:8 | F5:8 A5:4 D6:4 | B5:12 G#5:4 |
                   A5:8 C6:8 | E6:8 G5:8 | D6:8 F5:8 | E5:12 r:4`;
    const CHORDS_B = 'F | G | Em | Am | F | G | E7 | E7';
    const THEME_B = `C6:12 A5:4 | D6:12 B5:4 | B5:8 G5:8 | C6:8 E5:8 |
                     A5:8 F5:8 | G5:8 B5:8 | G#5:8 B5:8 | E6:12 r:4`;
    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:8 5:8';

    function make({ title, bpm, drums }) {
        return {
            title,
            tags: ['神秘的'],
            genre: 'アンビエント',
            melody: ['lead'],
            bpm,
            gain: 0.12,
            reverb: { seconds: 2.6, tone: 0.45 },
            delay: { time: 1.5, feedback: 0.25, tone: 2200, reverb: 0.2 },
            humanize: { time: 0.006, velocity: 0.06 },
            parts: {
                lead: { instrument: 'flute', volume: 0.45, pan: -0.1, reverb: 0.35, delay: 0.1 },
                bell: { instrument: 'bell', volume: 0.26, pan: 0.25, reverb: 0.4, delay: 0.2 },
                harp: { instrument: 'pluck', mode: 'arp', from: 'A3', volume: 0.42, pan: 0.2, reverb: 0.3 },
                pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.24, pan: 0, reverb: 0.4 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.55, gate: 0.9 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.3, kick: 0.5 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'Am | F | Dm | E7', harp: ARP, pad: 'hold' },
                A: { chords: CHORDS_A, lead: THEME, harp: ARP, pad: 'hold', bass: BASS, ...drums },
                B: { chords: CHORDS_B, lead: THEME_B, harp: ARP, pad: 'hold', bass: BASS, ...drums },
                C: {
                    chords: CHORDS_A,
                    bell: 'A5:4 r:12 | C6:4 r:12 | D6:4 r:12 | E6:4 r:12 | E6:4 r:12 | G6:4 r:12 | F6:4 r:12 | B5:4 r:12',
                    harp: '0:4 1:4 2:4 1:4',
                    pad: 'hold'
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A', 'C']
        };
    }

    const songs = {
        cave: make({ title: '石段のしずく', bpm: 80, drums: {} }),
        depth: make({ title: '石段のしずく（底）', bpm: 96, drums: { drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('....o.......o...', 8, '|') } } })
    };

    Sound.register('deep-stairs', { songs, effects: {
        // 傷を受けた
        thud: [{ instrument: { instrument: 'drums', kit: 'soft' }, notes: 'tomLow:1', volume: 10 ** (-26 / 20) }]
    } });
})();
