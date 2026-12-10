/**
 * 落ちものブロックの BGM：ひとばんのつみき（ニ短調・静かな電子ポップ）
 * 選んだわけ：ブロックを積む間、長く聞く曲なので、主役のビブラフォンは音数を控えめにして、ゆったりした分散和音とやわらかい太鼓で支える。
 * レベルが上がるほど焦りが出るように、同じ旋律のテンポ違いを3つ登録し（calm → brisk → rush）、ui.js がレベルで切り替える
 * A は主題、B は明るい平行調（ヘ長調）へ。C は休憩で、ビブラフォンを抜いてベルだけが歌う。A2 は B のあとの主題に、ベルの合いの手を足す
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Dm7 | Bb | Gm7 | A7 | Dm7 | Bb | Gm7 | A7';
    const THEME = `A5:4 F5:2 A5:2 D6:4 C6:2 A5:2 | Bb5:4 A5:2 F5:2 D6:6 Bb5:2 | G5:4 Bb5:2 D6:2 F6:4 D6:2 Bb5:2 | C#6:4 E6:4 A5:4 r:2 G5:2 |
                   D6:4 F6:2 E6:2 D6:4 A5:4 | D6:4 C6:2 Bb5:2 A5:4 F5:4 | Bb5:2 D6:2 G6:4 F6:4 D6:4 | E6:4 C#6:4 A5:4 E5:2 A5:2`;
    const ANSWER = `r:16 | r:12 A6:2 F6:2 | r:16 | r:12 E6:2 C#6:2 | r:16 | r:12 D6:2 F6:2 | r:16 | r:12 E6:2 A6:2`;
    const CHORDS_B = 'F | C | Gm7 | A7 | Bb | F | Gm7 | A7sus4:8 A7:8';
    const THEME_B = `A5:4 C6:4 F6:8 | G5:4 E6:4 C6:8 | D6:4 Bb5:4 G5:8 | A5:2 C#6:2 E6:4 G6:8 |
                     D6:4 F6:4 D6:8 | C6:4 A5:4 F5:8 | Bb5:4 D6:4 G5:4 F5:4 | A5:8 C#6:4 E6:4`;
    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 5:2 R:4 5:4';

    // テンポ違いの同じ曲。full は太鼓を足す（rush）
    function make({ title, bpm, gain, full = false }) {
        const BEAT = {
            kick: repeat('x.......x.......', 8, '|'),
            snare: repeat('....x.......x...', 8, '|'),
            hat: repeat(full ? 'o.oxo.oxo.oxo.ox' : 'o.o.o.o.o.o.o.o.', 8, '|')
        };
        return {
            title,
            tags: ['落ち着いた', '軽快'],
            genre: 'ポップ・エレクトロ',
            melody: ['lead'],
            bpm,
            gain,
            reverb: { seconds: 1.6, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.2 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: 'vibes', volume: 0.55, pan: -0.1, reverb: 0.25, delay: 0.12 },
                bell: { instrument: 'bell', volume: 0.34, pan: 0.25, reverb: 0.3, delay: 0.15 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.45, pan: 0.2, reverb: 0.2 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0, reverb: 0.3 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { hat: 0.4, kick: 0.5, snare: 0.35 } }
            },
            sections: {
                intro: {
                    label: 'イントロ',
                    chords: 'Dm7 | Bb | Gm7 | A7',
                    comp: ARP,
                    bass: BASS,
                    drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') }
                },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                B: {
                    chords: CHORDS_B,
                    lead: THEME_B,
                    comp: ARP,
                    pad: 'hold',
                    bass: BASS,
                    drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
                },
                A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
                // 休憩：ビブラフォンと太鼓を抜き、ベルがゆっくり歌う
                C: {
                    chords: CHORDS_A,
                    bell: `A5:8 D6:8 | D6:12 A5:4 | Bb5:8 D6:8 | C#6:12 E5:4 | D6:8 F6:8 | F6:12 D6:4 | Bb5:8 G5:8 | E6:8 C#6:8`,
                    comp: '0:4 1:4 2:4 1:4',
                    pad: 'hold',
                    bass: 'R:12 5:4',
                    drums: { hat: repeat('....o.......o...', 8, '|') }
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A2', 'C']
        };
    }

    const songs = {
        calm: make({ title: 'ひとばんのつみき', bpm: 104, gain: 0.113 }),
        brisk: make({ title: 'ひとばんのつみき（急ぎ）', bpm: 124, gain: 0.113 }),
        rush: make({ title: 'ひとばんのつみき（全力）', bpm: 144, gain: 0.113, full: true })
    };

    // 遊びの中の効果音。よく鳴るものは小さく
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // ハードドロップ：床にどんと着く、低く短い音
        drop: [
            { instrument: soft, notes: 'tomLow:1@0.6', volume: db(-27) },
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'D3:1', unit: 0.05, volume: db(-31) }
        ],
        // 4 列まとめて消した：きらっと上がる 4 音
        quad: [
            { instrument: { instrument: 'vibes', decay: 0.7, ring: 0.1 }, notes: 'D5:1 A5:1 D6:1 F6:3', unit: 0.07, volume: db(-27), reverb: 0.2 },
            { instrument: { instrument: 'bell', decay: 0.8 }, notes: 'r:2 A6:3', unit: 0.07, volume: db(-38), reverb: 0.2 }
        ]
    };

    Sound.register('falling-blocks', { songs, effects });
})();
