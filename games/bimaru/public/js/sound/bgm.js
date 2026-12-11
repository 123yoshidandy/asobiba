/**
 * ビマルの BGM：凪の港（ト長調・4拍子・ゆったり）
 * 選んだわけ：海に隠れた船を、静かに見つけていくパズルなので、凪いだ港の朝の空気。マリンバの明るい主題に、ハープ（はじく弦）の分散和音と、ゆっくり伸びるストリングスを合わせた。ドラムは使わない
 * A' は終わりを変え、B はホ短調から歌い上げて、最後はニ7で頭のト長調に戻る。休憩の C は、マリンバを抜いて、ハープとストリングスとベルだけにする
 */
(function () {
    const A = 'B4:4 D5:4 G5:6 F#5:2 | E5:4 G5:4 B5:4 G5:4 | G5:4 E5:4 C5:4 E5:4 | D5:6 F#5:2 A5:4 F#5:4'
        + ' | G5:4 B5:4 D6:4 B5:4 | D6:6 B5:2 F#5:4 D5:4 | E5:4 G5:4 C6:4 G5:4 | A5:4 F#5:4 D5:4 F#5:4';
    const A2 = 'B4:4 D5:4 G5:6 F#5:2 | E5:4 G5:4 B5:4 G5:4 | G5:4 E5:4 C5:4 E5:4 | D5:6 F#5:2 A5:4 F#5:4'
        + ' | G5:4 B5:4 D6:4 B5:4 | D6:6 B5:2 F#5:4 D5:4 | E5:4 G5:4 C6:4 E5:4 | D5:12 r:4';
    const B = 'B5:6 G5:2 E5:4 G5:4 | G5:4 E5:4 C5:4 E5:4 | D5:4 G5:4 B5:6 A5:2 | A5:4 F#5:4 D5:8'
        + ' | B5:4 G5:4 B5:4 G5:4 | A5:4 E5:4 C5:4 E5:4 | D5:4 F#5:4 A5:4 C6:4 | A5:6 F#5:2 D5:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | Em | C | D | G | Bm | C | D';
    const CHORDS_A2 = 'G | Em | C | D | G | Bm | C | G';
    const CHORDS_B = 'Em | C | G | D | Em | Am | D7 | D7';

    const HARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:8 5:4 R:4';
    const BELL = '0:2 r:2 2 r:2 1 r:6';

    const harborBreeze = {
        title: '凪の港',
        tags: ['落ち着いた', '明るい'],
        genre: 'アコースティック',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 92,
        gain: 0.126,
        reverb: { seconds: 2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.64, pan: -0.1, reverb: 0.25, delay: 0.1 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'G3', brightness: 0.75, volume: 0.54, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.3, pan: 0.05, attack: 0.8, release: 1, reverb: 0.4 },
            bell: { instrument: 'bell', mode: 'arp', from: 'D5', volume: 0.3, pan: 0.3, reverb: 0.5, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.7, gate: 0.9 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', harp: HARP, strings: 'hold', bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, harp: HARP, strings: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: A2, harp: HARP, strings: 'hold', bass: BASS, bell: BELL },
            B: { label: 'B', chords: CHORDS_B, lead: B, harp: HARP, strings: 'hold', bass: BASS, bell: BELL },
            // 休憩：マリンバとベースを抜き、ハープとストリングスとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, harp: HARP, strings: 'hold', bell: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A2']
    };

    Sound.register('bimaru', { songs: { harborBreeze } });
})();
