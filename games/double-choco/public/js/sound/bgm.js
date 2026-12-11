/**
 * ダブルチョコの BGM：とろけるチョコ（ト長調・明るい8分音符の主題を、カリンバ（オルゴール）が弾ませる）
 * 選んだわけ：白と灰色、甘いチョコを分け合うような、軽やかで小さな遊びなので、ト長調の跳ねる主題を、オルゴールに近いカリンバで歌わせた
 * 主題にはじくアルペジオとパッド、はずむベースを合わせる。B はホ短調から始めて陰りを見せ、フルートが同じ旋律に寄り添い、
 * 休憩の C はカリンバを1小節おきにそっとして弦とパッドだけにし、最後の A は軽いドラムを足す。ループの終わりは D7（V7）で頭のト長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'G5:4 B5:4 D6:4 B5:4 | C6:4 A5:4 E5:8 | D5:4 F#5:4 A5:4 F#5:4 | G5:8 B5:4 r:4'
        + ' | E5:4 G5:4 C6:4 E6:4 | D6:6 B5:2 G5:8 | A5:4 C6:4 B5:4 A5:4 | D6:8 A5:4 F#5:4';
    const THEME_END = 'G5:4 B5:4 D6:4 B5:4 | C6:4 A5:4 E5:8 | D5:4 F#5:4 A5:4 F#5:4 | G5:8 B5:4 r:4'
        + ' | E5:4 G5:4 C6:4 E6:4 | D6:6 B5:2 G5:8 | A5:4 C6:4 B5:4 A5:4 | G5:12 r:4';
    const BRIDGE = 'E5:4 G5:4 B5:8 | C6:4 B5:4 A5:8 | G5:4 B5:4 D6:4 B5:4 | A5:8 F#5:4 A5:4'
        + ' | E5:4 G5:4 B5:8 | C6:4 E6:4 D6:8 | B5:4 G5:4 D6:4 B5:4 | A5:6 F#5:2 D5:8';
    const FLUTE = 'r:16 | r:16 | D6:8 B5:8 | r:16 | r:16 | r:16 | G5:8 B5:8 | r:16';
    const REST = 'r:8 D6:8 | B5:16 | r:8 A5:8 | A5:8 F#5:8 | r:8 E5:8 | G5:16 | r:8 F#5:8 | A5:8 r:8';

    const CHORDS_A = 'G | Am7 | D7 | G | C | G | Am7 | D7';
    const CHORDS_A2 = 'G | Am7 | D7 | G | C | G | Am7 | G';
    const CHORDS_B = 'Em7 | C | G | D7 | Em7 | C | G | D7';
    const CHORDS_C = 'G | Em7 | C | D7 | G | Em7 | C | D7';

    const ARP = '0:2 2 1 2 3 2 1 2';
    const BASS = 'R:4 r:4 5:4 R:4';
    const DRUMS = {
        kick: repeat('x...x...x...x...', 8, '|'),
        hat: repeat('..x...x...x...x.', 8, '|')
    };

    const choco = {
        title: 'とろけるチョコ',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 108,
        gain: 0.07,
        reverb: { seconds: 1.4, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.18, tone: 2600, reverb: 0.2 },
        humanize: { time: 0.005, velocity: 0.06 },
        parts: {
            lead: { instrument: 'kalimba', volume: 1.25, pan: -0.05, reverb: 0.3, delay: 0.12 },
            flute: { instrument: 'flute', volume: 0.24, pan: 0.2, reverb: 0.4 },
            arp: { instrument: 'pluck', mode: 'arp', from: 'G3', brightness: 0.5, volume: 0.3, pan: 0.25, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'G4', voices: 3, volume: 0.25, pan: -0.2, attack: 0.5, release: 0.8, reverb: 0.4 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.24, pan: 0.1, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.62, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 3600, levels: { kick: 0.5, hat: 0.3 } }
        },
        sections: {
            // イントロ：分散和音とベースだけで4小節。A で主題へ
            intro: { label: 'イントロ', chords: 'G | Am7 | D7 | G', arp: ARP, pad: 'hold', bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, arp: ARP, pad: 'hold', bass: BASS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, flute: FLUTE, arp: ARP, strings: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: THEME_END, arp: ARP, pad: 'hold', bass: BASS },
            // 休憩：分散和音とベースを抜き、弦とパッドをゆっくり。旋律はカリンバが1小節おきにそっと
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold' },
            // 最後の A：ドラムを足す。D7 でループの頭へ
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, arp: ARP, pad: 'hold', bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'A3']
    };

    Sound.register('double-choco', { songs: { choco } });
})();
