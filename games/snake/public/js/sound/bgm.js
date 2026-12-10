/**
 * スネークの BGM：くさはらのさんぽ（ト長調・はずむ軽いポップ）
 * 選んだわけ：ヘビが草原をするすると進むので、マリンバの短い音と、はじく弦の分散和音で、ころころと軽く転がる曲にした。ずっと聞く曲なので、音数は控えめ。
 * ヘビが速くなるほど焦りが出るように、同じ旋律のテンポ違いを3つ登録し（calm → brisk → rush）、ui.js が進む間隔で切り替える
 * A は主題、B は和音の流れを変えた中間部。C は休憩で、マリンバを抜いてベルだけが歌う。A2 は B のあとの主題に、ベルの合いの手を足す
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'G | Em7 | C | D7 | G | Em7 | Am7 | D7';
    const THEME = `B5:2 D6:2 B5:4 G5:4 A5:2 B5:2 | G5:4 E5:4 G5:2 B5:2 A5:4 | E6:4 D6:2 C6:2 E6:4 G5:4 | D6:4 C6:2 A5:2 F#5:4 A5:4 |
                   B5:2 D6:2 B5:4 G5:4 A5:2 B5:2 | E6:4 D6:2 B5:2 G5:4 B5:4 | C6:4 B5:2 A5:2 E5:4 A5:4 | A5:4 F#5:4 D6:4 r:2 A5:2`;
    const ANSWER = `r:16 | r:12 G5:2 B5:2 | r:16 | r:12 D6:2 C6:2 | r:16 | r:12 E6:2 D6:2 | r:16 | r:16`;
    const CHORDS_B = 'C | G | Am7 | D7 | Em7 | Bm7 | Am7 | D7sus4:8 D7:8';
    const THEME_B = `G5:4 C6:4 E6:8 | D6:4 B5:4 G5:8 | A5:4 C6:4 E6:4 C6:4 | D6:4 A5:4 F#5:8 |
                     G5:4 B5:4 E6:8 | D6:4 B5:4 F#5:8 | C6:4 E6:4 D6:4 C6:4 | A5:8 D6:4 C6:4`;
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
            tags: ['明るい', '軽快'],
            genre: 'ポップ',
            melody: ['lead'],
            bpm,
            gain,
            swing: 0.08,
            swingUnit: 2,
            reverb: { seconds: 1.4, tone: 0.5 },
            delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.2 },
            humanize: { time: 0.004, velocity: 0.06 },
            parts: {
                lead: { instrument: 'marimba', volume: 0.7, pan: -0.1, reverb: 0.2, delay: 0.1 },
                bell: { instrument: 'bell', volume: 0.34, pan: 0.25, reverb: 0.3, delay: 0.15 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.45, pan: 0.2, reverb: 0.2 },
                bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.75, gate: 0.85 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { hat: 0.4, kick: 0.5, snare: 0.35 } }
            },
            sections: {
                intro: {
                    label: 'イントロ',
                    chords: 'G | Em7 | C | D7',
                    comp: ARP,
                    bass: BASS,
                    drums: { hat: repeat('o.o.o.o.o.o.o.o.', 4, '|') }
                },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, bass: BASS, drums: BEAT },
                B: {
                    chords: CHORDS_B,
                    lead: THEME_B,
                    comp: ARP,
                    bass: BASS,
                    drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') }
                },
                A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, comp: ARP, bass: BASS, drums: BEAT },
                // 休憩：マリンバと太鼓を抜き、ベルがゆっくり歌う
                C: {
                    chords: CHORDS_A,
                    bell: `B5:8 G5:8 | E5:12 G5:4 | E6:8 C6:8 | D6:12 A5:4 | B5:8 D6:8 | B5:12 G5:4 | A5:8 C6:8 | D6:16`,
                    comp: '0:4 1:4 2:4 1:4',
                    bass: 'R:12 5:4',
                    drums: { hat: repeat('....o.......o...', 8, '|') }
                }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A2', 'C']
        };
    }

    const songs = {
        calm: make({ title: 'くさはらのさんぽ', bpm: 104, gain: 0.117 }),
        brisk: make({ title: 'くさはらのさんぽ（急ぎ）', bpm: 124, gain: 0.110 }),
        rush: make({ title: 'くさはらのさんぽ（全力）', bpm: 144, gain: 0.104, full: true })
    };

    // 遊びの中の効果音。よく鳴るものは小さく
    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // ふつうのエサ：ぱくっと軽い木の音（2 音）
        chomp: [
            { instrument: { instrument: 'marimba', decay: 0.35 }, notes: 'E5:1 B5:1', unit: 0.045, volume: db(-29) }
        ],
        // 金のエサ：きらっと上がる 4 音
        sparkle: [
            { instrument: { instrument: 'vibes', decay: 0.7, ring: 0.1 }, notes: 'G5:1 B5:1 D6:1 G6:3', unit: 0.06, volume: db(-27), reverb: 0.2 },
            { instrument: { instrument: 'bell', decay: 0.8 }, notes: 'r:2 D6:3', unit: 0.06, volume: db(-38), reverb: 0.2 }
        ],
        // 短くなる実：しゅっと下がる 3 音
        shrink: [
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'D6:1 A5:1 E5:2', unit: 0.06, volume: db(-28) }
        ],
        // ぶつかった：低くどんと
        crash: [
            { instrument: soft, notes: 'tomLow:1@0.8 r:1 tomLow:2@0.6', volume: db(-24) },
            { instrument: { instrument: 'marimba', decay: 0.4 }, notes: 'D3:2', unit: 0.06, volume: db(-30) }
        ]
    };

    Sound.register('snake', { songs, effects });
})();
