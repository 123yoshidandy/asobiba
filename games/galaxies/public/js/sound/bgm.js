/**
 * ギャラクシーの BGM：星屑の夜（ニ長調・ゆったりした4拍子で、電子ピアノの旋律が星のまたたきのような鈴の音と歌う）
 * 選んだわけ：夜空の星をひとつずつ領域に収めていく静かなパズルなので、広がりのあるメジャー7th の響きと、ハープの分散和音で、ゆっくり漂う感じにした
 * 主題は電子ピアノ。B は和音の流れを変え（ト長調・嬰ヘ短調へ）、鈴が同じ旋律の上で光る。休憩の C は電子ピアノを抜いて、弦とパッドに鈴だけをそっと散らす
 * 最後の A は軽いドラムを足す。ループの終わりは A7（V7）で頭のニ長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const THEME = 'F#5:4 A5:4 D6:4 C#6:4 | B5:6 A5:2 F#5:4 D5:4 | G5:4 B5:4 D6:8 | C#6:4 E6:4 C#6:4 A5:4'
        + ' | F#5:4 A5:4 D6:4 E6:4 | D6:6 B5:2 A5:4 F#5:4 | G5:4 B5:4 E6:4 D6:4 | C#6:4 B5:4 A5:8';
    const THEME_END = 'F#5:4 A5:4 D6:4 C#6:4 | B5:6 A5:2 F#5:4 D5:4 | G5:4 B5:4 D6:8 | C#6:4 E6:4 C#6:4 A5:4'
        + ' | F#5:4 A5:4 D6:4 E6:4 | D6:6 B5:2 A5:4 F#5:4 | G5:4 B5:4 E6:4 D6:4 | A5:12 r:4';
    const BRIDGE = 'G5:4 B5:4 D6:4 F#6:4 | E6:6 C#6:2 A5:8 | C#6:4 A5:4 F#5:4 A5:4 | D6:8 B5:8'
        + ' | B5:4 D6:4 F#6:8 | E6:4 C#6:4 E6:8 | B5:8 A5:4 F#5:4 | C#6:4 B5:4 A5:4 E5:4';
    const BELL = 'r:16 | r:16 | r:16 | F#6:8 r:8 | r:16 | r:16 | F#6:8 D6:8 | r:16';
    const REST = 'r:8 A5:8 | F#5:16 | r:8 B5:8 | C#6:16 | r:8 A5:8 | E5:16 | r:8 D6:8 | C#6:8 r:8';
    const SPARK = 'r:4 A6:2 r:10 | r:16 | r:8 D6:2 r:6 | r:16 | r:4 F#6:2 r:10 | r:16 | r:8 E6:2 r:6 | r:16';

    const CHORDS_A = 'Dmaj7 | Bm7 | Gmaj7 | A | Dmaj7 | Bm7 | Em7 | A7';
    const CHORDS_A2 = 'Dmaj7 | Bm7 | Gmaj7 | A | Dmaj7 | Bm7 | Em7 | A';
    const CHORDS_B = 'Gmaj7 | A | F#m7 | Bm7 | Gmaj7 | A | Bm7 | A7';
    const CHORDS_C = 'Dmaj7 | Gmaj7 | Bm7 | A | Dmaj7 | Gmaj7 | Em7 | A7';

    const ARP = '0:2 1 2 3 2 1 2 1';
    const BASS = 'R:6 r:2 5:4 R:4';
    const SOFT = {
        kick: repeat('x.......x.......', 8, '|'),
        hat: repeat('..o...o...o...o.', 8, '|')
    };

    const hoshizora = {
        title: '星屑の夜',
        tags: ['神秘的', '落ち着いた'],
        genre: 'アンビエント',
        melody: ['lead'],
        bpm: 92,
        gain: 0.15,
        reverb: { seconds: 2.6, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.25, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'epiano', volume: 0.72, pan: -0.1, reverb: 0.3, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.22, pan: 0.3, reverb: 0.5, delay: 0.2 },
            arp: { instrument: 'pluck', brightness: 0.75, mode: 'arp', from: 'D4', volume: 0.45, pan: 0.2, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.27, pan: -0.2, attack: 0.7, release: 1.0, reverb: 0.45 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 3, volume: 0.26, pan: 0.1, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.25, volume: 0.55, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 3200, levels: { kick: 0.45, hat: 0.35 } }
        },
        sections: {
            // イントロ：分散和音・パッド・ベースだけで4小節。A で主題へ
            intro: { label: 'イントロ', chords: 'Dmaj7 | Gmaj7 | Bm7 | A', arp: ARP, pad: 'hold', bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, arp: ARP, pad: 'hold', bass: BASS },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, bell: BELL, arp: ARP, pad: 'hold', bass: BASS },
            A2: { label: "A'", chords: CHORDS_A2, lead: THEME_END, bell: SPARK, arp: ARP, pad: 'hold', bass: BASS },
            // 休憩：電子ピアノ・分散和音・ベースを抜き、弦とパッドをゆっくり。旋律は鈴が1小節おきにそっと
            C: { label: 'C', chords: CHORDS_C, bell: REST, strings: 'hold', pad: 'hold' },
            // 最後の A：軽いドラムを足す。A7 でループの頭へ
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, bell: SPARK, arp: ARP, pad: 'hold', bass: BASS, drums: SOFT }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'A3']
    };

    Sound.register('galaxies', { songs: { hoshizora } });
})();
