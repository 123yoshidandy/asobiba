/**
 * 動物の積み上げの BGM：そろりそろり（ニ長調・忍び足のような木琴とピチカート）
 * 選んだわけ：崩れないように息をひそめて置く遊びなので、間の多い短い音で、ゆっくり進む。太鼓は軽いブラシだけにする
 * A は主題、B はト長調寄りで少し伸びやかにし、A に戻る。ループの終わりは A7 で、頭の D へ戻る
 * 効果音は、共通の効果音だけを使う
 */
(function () {
    const { repeat } = Sound;
    const CHORDS_A = 'D | Bm7 | G | A | D | Bm7 | Em7 | A7';
    const THEME = `F#5:2 r:2 A5:2 r:2 D6:4 r:4 | D6:2 r:2 B5:2 r:2 F#5:4 r:4 | G5:2 r:2 B5:2 r:2 D6:4 B5:4 | C#6:2 r:2 A5:2 r:2 E5:4 r:4 |
                   F#5:2 r:2 A5:2 r:2 D6:4 F#6:4 | D6:2 r:2 B5:2 r:2 A5:4 r:4 | G5:2 r:2 B5:2 r:2 E6:4 D6:4 | C#6:4 A5:4 E5:4 r:4`;
    const CHORDS_B = 'G | A | F#m7 | Bm7 | G | A | D | A7';
    const THEME_B = `B5:6 D6:2 G5:8 | C#6:6 E6:2 A5:8 | A5:4 C#6:4 E6:8 | D6:6 C#6:2 B5:8 |
                     B5:4 D6:4 G6:8 | E6:6 D6:2 C#6:8 | D6:4 A5:4 F#5:8 | E5:4 G5:4 C#6:4 r:4`;
    const ARP = 'r:2 0:2 r:2 1:2 r:2 2:2 r:2 1:2';
    const BASS = 'R:2 r:6 5:2 r:6';
    const BRUSH = { hat: repeat('....o.......o...', 8, '|') };

    const songs = {
        calm: {
            title: 'そろりそろり',
            tags: ['落ち着いた'],
            genre: 'コミカル',
            melody: ['lead'],
            bpm: 92,
            gain: 0.17,
            reverb: { seconds: 1.4, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.18, tone: 2200, reverb: 0.2 },
            humanize: { time: 0.005, velocity: 0.07 },
            parts: {
                lead: { instrument: 'xylophone', volume: 0.45, pan: -0.05, reverb: 0.22, delay: 0.1 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.38, pan: 0.2, reverb: 0.2 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: 0, reverb: 0.3 },
                bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 360, envelope: 0.4, decay: 0.3, sustain: 0.45, release: 0.1, volume: 0.55, gate: 0.85 },
                drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.55, levels: { hat: 0.4 } }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'D | Bm7 | Em7 | A7', comp: ARP, bass: BASS },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, bass: BASS, drums: BRUSH },
                B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: BRUSH }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A']
        }
    };

    Sound.register('animal-stack', { songs, effects: {} });
})();
