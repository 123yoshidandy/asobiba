/**
 * れんさ玉の BGM：ころころ三段とび（ト長調・はねる電子ポップ）
 * 選んだわけ：玉を積みながら連鎖を組み立てる間に聞くので、主役のマリンバは短く跳ねる音形を繰り返し、伸ばす音は和音の音にする。
 * じゃま玉が迫る・積み上がると、同じ旋律の速いほう（rush）に切り替える
 * A は主題、B は下属調寄りで少し開く。C は休憩で、ベルがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em | C | D | G | Em | Am7 | D7';
    const THEME = `B5:2 D6:2 G6:2 r:2 D6:2 B5:2 G5:4 | B5:2 E6:2 G6:2 r:2 E6:2 B5:2 G5:4 | C6:2 E6:2 G6:2 r:2 E6:2 G6:2 C6:4 | D6:2 F#6:2 A6:4 F#6:2 D6:2 A5:4 |
                   B5:2 D6:2 G6:2 r:2 B6:4 G6:4 | G6:2 E6:2 B5:4 E6:2 G6:2 E6:4 | C6:2 E6:2 A5:4 C6:2 E6:2 G6:4 | F#6:4 D6:4 C6:4 A5:4`;
    const CHORDS_B = 'C | D | Bm7 | Em | C | D | Am7 | D7';
    const THEME_B = `E6:6 G6:2 C6:8 | F#6:6 A6:2 D6:8 | D6:4 F#6:4 A6:4 F#6:4 | G6:6 E6:2 B5:8 |
                     E6:4 G6:4 E6:4 C6:4 | F#6:4 A6:4 F#6:4 D6:4 | E6:4 C6:4 A5:4 C6:4 | D6:8 F#6:4 A6:4`;
    const ARP = '0 2 1 2 0 2 1 2';
    const BASS = 'R:4 R:2 5:2 R:4 5:4';

    function make({ title, bpm, gain, full = false }) {
        const BEAT = {
            kick: repeat('x.....x.x.......', 8, '|'),
            snare: repeat('....x.......x...', 8, '|'),
            hat: repeat(full ? 'o.oxo.oxo.oxo.ox' : 'o.o.o.o.o.o.o.o.', 8, '|')
        };
        return {
            title,
            tags: ['明るい', '軽快'],
            genre: 'ポップ・エレクトロ',
            melody: ['lead'],
            bpm,
            gain,
            reverb: { seconds: 1.3, tone: 0.5 },
            delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.15 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: 'marimba', volume: 0.62, pan: -0.1, reverb: 0.2, delay: 0.08 },
                bell: { instrument: 'bell', volume: 0.32, pan: 0.25, reverb: 0.3, delay: 0.12 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.4, pan: 0.2, reverb: 0.15 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.8 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { hat: 0.4, kick: 0.55, snare: 0.38 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'G | Em | C | D7', comp: ARP, bass: BASS, drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') } },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                C: {
                    chords: CHORDS_A,
                    bell: 'B5:8 D6:8 | E6:12 B5:4 | C6:8 E6:8 | D6:12 A5:4 | G6:8 D6:8 | E6:12 G6:4 | A6:8 E6:8 | F#6:8 D6:8',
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
        calm: make({ title: 'ころころ三段とび', bpm: 112, gain: 0.11 }),
        rush: make({ title: 'ころころ三段とび（全力）', bpm: 140, gain: 0.11, full: true })
    };

    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // 一気に落とした：低く短く着く
        drop: [
            { instrument: soft, notes: 'tomLow:1@0.6', volume: db(-27) },
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'G3:1', unit: 0.05, volume: db(-31) }
        ],
        // 玉が消えた（連鎖が進むほど、呼ぶ側で rate を上げる）
        pop: [
            { instrument: { instrument: 'vibes', decay: 0.5, ring: 0.1 }, notes: 'G5:1 B5:1 D6:2', unit: 0.06, volume: db(-28), reverb: 0.2 }
        ],
        // じゃま玉が降った
        thud: [
            { instrument: soft, notes: 'tomLow:1 tomLow:1@0.7', unit: 0.08, volume: db(-26) }
        ]
    };

    Sound.register('chain-drop', { songs, effects });
})();
