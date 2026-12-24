/**
 * 道の塔まもりの BGM：「とりでの朝」（ニ短調寄りのドリア・行進ふう）
 * 選んだわけ：準備の間は考えるじゃまをしないように、笛（flute）がゆっくり歌い、太鼓は控える（plan）。
 * 波が来たら、同じ旋律を速くし、太鼓を足して緊張感を出す（battle）
 * A は主題、B は明るいヘ長調へ開く。C は休憩で、ベルがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Dm | C | Dm | Am | Bb | F | Gm7 | A7';
    const THEME = `D5:4 F5:2 A5:2 D6:6 A5:2 | G5:4 E5:2 G5:2 C6:8 | D5:4 F5:2 A5:2 D6:4 F6:4 | E6:6 C6:2 A5:8 |
                   D6:4 Bb5:2 D6:2 F6:6 D6:2 | C6:4 A5:2 C6:2 F5:8 | G5:2 Bb5:2 D6:4 F6:4 D6:4 | C#6:6 E6:2 A5:8`;
    const CHORDS_B = 'F | C | Dm | Bb | F | C | Bb | A7';
    const THEME_B = `A5:6 C6:2 F6:8 | G5:6 C6:2 E6:8 | F6:4 E6:4 D6:4 A5:4 | Bb5:6 D6:2 F6:8 |
                     C6:4 A5:4 C6:4 F6:4 | E6:4 C6:4 G5:4 C6:4 | D6:4 F6:4 D6:4 Bb5:4 | A5:8 C#6:4 E6:4`;
    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:4 R:4 5:4 R:4';

    function make({ title, bpm, battle = false }) {
        const BEAT = battle ? {
            kick: repeat('x...x...x...x...', 8, '|'),
            snare: repeat('....x.......x.xx', 8, '|'),
            hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
        } : {
            kick: repeat('x.......x.......', 8, '|'),
            hat: repeat('....o.......o...', 8, '|')
        };
        return {
            title,
            tags: battle ? ['緊張感', '軽快'] : ['落ち着いた'],
            genre: '行進曲ふう',
            melody: ['lead'],
            bpm,
            gain: 0.11,
            reverb: { seconds: 1.8, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.18, tone: 2400, reverb: 0.15 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: battle ? 'piano' : 'flute', volume: battle ? 0.7 : 0.55, pan: -0.1, reverb: 0.25, delay: 0.06 },
                bell: { instrument: 'bell', volume: 0.3, pan: 0.25, reverb: 0.3, delay: 0.12 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.36, pan: 0.2, reverb: 0.15 },
                pad: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.2, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.72, gate: 0.8 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { hat: 0.35, kick: 0.55, snare: 0.38 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'Dm | C | Bb | A7', comp: ARP, bass: BASS, drums: { kick: repeat('x.......x.......', 4, '|') } },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                C: {
                    chords: CHORDS_A,
                    bell: 'D6:8 A5:8 | E6:8 C6:8 | F6:12 D6:4 | E6:8 C6:8 | D6:8 F6:8 | C6:8 A5:8 | Bb5:8 D6:8 | E6:8 C#6:8',
                    comp: '0:4 1:4 2:4 1:4',
                    pad: 'hold',
                    bass: 'R:12 5:4',
                    drums: { hat: repeat('....o.......o...', 8, '|') }
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A', 'C']
        };
    }

    const songs = {
        plan: make({ title: 'とりでの朝', bpm: 92 }),
        battle: make({ title: 'とりでの朝（いくさ）', bpm: 124, battle: true })
    };

    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // まめ矢
        pew: [{ instrument: { instrument: 'marimba', decay: 0.2 }, notes: 'E6:1', unit: 0.03, volume: db(-38) }],
        // どかん筒
        boom: [{ instrument: soft, notes: 'tomLow:1', volume: db(-30) }],
        // こおり花
        frost: [{ instrument: { instrument: 'bell', decay: 0.4, ring: 0.1 }, notes: 'B5:1 E6:1', unit: 0.05, volume: db(-38), reverb: 0.2 }],
        // 遠見やぐら
        twang: [{ instrument: { instrument: 'pluck', decay: 0.4 }, notes: 'G4:1 D5:1', unit: 0.02, volume: db(-31) }],
        // 敵を倒した
        down: [{ instrument: { instrument: 'vibes', decay: 0.25, ring: 0.05 }, notes: 'A5:1 D6:1', unit: 0.04, volume: db(-36) }]
    };

    Sound.register('tower-road', { songs, effects });
})();
