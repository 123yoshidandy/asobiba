/**
 * 玉を撃つパズルの BGM：あわのさんぽ（ヘ長調・ゆったり跳ねる木琴のワルツ）
 * 選んだわけ：じっくり狙う1人用のパズルなので、急かさない3拍子で、主旋律は丸い音のマリンバにする。太鼓は使わず、低音とピチカートで拍を示す
 * A は主題、B は下属調寄りで開き、A に戻る。ループの終わりは C7 で、頭の F へ戻る
 * 効果音は、共通の効果音だけを使う
 */
(function () {
    const CHORDS_A = 'F | Dm7 | Bb | C | F | Dm7 | Gm7 | C7';
    const THEME = `A5:4 C6:4 F5:4 | F5:4 A5:4 D6:4 | D6:4 Bb5:4 F5:4 | E5:4 G5:4 C6:4 |
                   C6:4 A5:4 F5:4 | A5:4 F5:4 D5:4 | Bb5:4 D6:4 G5:4 | G5:8 E5:4`;
    const CHORDS_B = 'Bb | C | Am7 | Dm7 | Gm7 | C | F | C7';
    const THEME_B = `D6:8 F5:4 | E6:8 G5:4 | C6:4 E6:4 A5:4 | F5:8 A5:4 |
                     Bb5:4 G5:4 D6:4 | C6:4 G5:4 E5:4 | F5:4 A5:4 C6:4 | Bb5:4 G5:4 E5:4`;
    const ARP = '0:4 1:4 2:4';
    const BASS = 'R:8 5:4';

    const songs = {
        calm: {
            title: 'あわのさんぽ',
            tags: ['のんびり', '明るい'],
            genre: 'ワルツ',
            melody: ['lead'],
            bpm: 108,
            stepsPerBar: 12,
            gain: 0.16,
            reverb: { seconds: 1.6, tone: 0.45 },
            delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
            humanize: { time: 0.005, velocity: 0.07 },
            parts: {
                lead: { instrument: 'marimba', volume: 0.6, pan: -0.05, reverb: 0.25, delay: 0.1 },
                comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.36, pan: 0.2, reverb: 0.22 },
                pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.26, pan: 0, reverb: 0.3 },
                bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 360, envelope: 0.4, decay: 0.3, sustain: 0.5, release: 0.12, volume: 0.5, gate: 0.85 }
            },
            sections: {
                intro: { label: 'イントロ', chords: 'F | Dm7 | Gm7 | C7', comp: ARP, bass: BASS },
                A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS },
                B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS }
            },
            intro: ['intro'],
            loop: ['A', 'B', 'A']
        }
    };

    Sound.register('bubble-shot', { songs, effects: {} });
})();
