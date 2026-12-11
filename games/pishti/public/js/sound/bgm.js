/**
 * ピシュティの BGM：イスタンブールの茶店（二短調・4拍子。A7 の上で、嬰ハと変ロが寄り添う東地中海の旋法）
 * 選んだわけ：トルコの茶店で、年配の人たちが札をぱちんと打ちつけて遊ぶ光景。クラリネットが歌う主題に、はじく弦（ウードのつもり）の分散和音を合わせた
 * A は主題、A' はアコーディオンが和音を伸ばして支え、B は変ロから巡って嬰ハの和音へ、休憩の C はクラリネットを1小節ごとに伸ばして弦とパッドだけにし、
 * 最後の A は軽いドラムを足す。ループの終わりは A7（V7）で、頭の二短調へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。拍の頭と長い音は和音の構成音に置く。変ロの嬰ハへの動き（増2度）は、1つ分の経過音だけ
    const THEME_HEAD = `A5:4 F5:2 A5:2 D6:4 C6:2 A5:2 | F5:4 A5:2 D6:2 F6:4 E6:1 D6:1 C6:2 | G5:4 Bb5:2 D6:2 G6:4 F6:2 D6:2 | A5:4 D6:4 F6:4 A5:2 D6:2 |
                        E6:4 C#6:2 E6:2 A6:4 G6:2 E6:2 | C#6:4 E6:2 G6:2 E6:4 Bb5:1 C#6:1 A5:2 | D6:4 A5:2 F5:2 A5:4 D6:4`;
    const THEME = `${THEME_HEAD} | E6:4 C#6:4 A5:4 C#6:2 E6:2`;
    // A' の終わり：主題の頭へ戻る音で止める
    const THEME_END = `${THEME_HEAD} | E6:4 C#6:4 A5:8`;
    const BRIDGE = `D6:4 F6:2 D6:2 Bb5:4 D6:4 | E6:4 G6:2 E6:2 C6:4 E6:4 | A5:4 C6:2 F6:2 A6:4 F6:2 C6:2 | D6:4 A5:2 F5:2 D6:8 |
                    F6:4 D6:2 Bb5:2 D6:4 F6:4 | G6:4 D6:2 Bb5:2 G5:4 D6:4 | E6:4 G6:4 C#6:4 E6:2 A6:2 | A6:8 E6:4 C#6:4`;
    const REST = 'D6:8 A5:8 | G5:8 Bb5:8 | F5:8 A5:8 | E5:8 C#6:8 | D6:8 F6:8 | Bb5:8 D6:8 | C#6:8 E6:8 | E6:8 C#6:8';

    const CHORDS_A = 'Dm | Dm | Gm | Dm | A7 | A7 | Dm | A7';
    const CHORDS_B = 'Bb | C | F | Dm | Bb | Gm | A7 | A7';
    const CHORDS_C = 'Dm | Gm | Dm | A7 | Dm | Gm | A7 | A7';

    // A' のアコーディオン：和音の3度を、低く伸ばす
    const ACCORDION = 'F4:16 | F4:16 | Bb3:16 | F4:16 | C#4:16 | C#4:16 | F4:16 | C#4:16';

    const ARP = '0:2 2 1 2 3 2 1 2';
    const BASS = 'R:4 r:4 5:4 R:2 5:2';
    const BEAT = {
        kick: repeat('x.....x...x.....', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const cafe = {
        title: 'イスタンブールの茶店',
        tags: ['神秘的', '落ち着いた'],
        genre: '中東',
        melody: ['lead'],
        bpm: 112,
        gain: 0.1,
        reverb: { seconds: 1.5, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.08 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.62, pan: -0.05, reverb: 0.3, delay: 0.1 },
            oud: { instrument: 'pluck', mode: 'arp', from: 'D3', brightness: 0.55, volume: 0.72, pan: 0.25, reverb: 0.2 },
            accordion: { instrument: 'accordion', volume: 0.65, pan: 0.3, reverb: 0.25, delay: 0.1 },
            strings: { instrument: 'strings', mode: 'chords', center: 'A3', voices: 3, volume: 0.5, pan: -0.2, attack: 0.5, release: 0.8, reverb: 0.4 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.5, pan: 0.1, reverb: 0.35 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.9, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, cutoff: 3600, levels: { kick: 0.5, snare: 0.3, hat: 0.3 } }
        },
        sections: {
            // イントロ：はじく弦とベースと軽いハットだけで4小節。A7 で主題へ
            intro: { label: 'イントロ', chords: 'Dm | Gm | A7 | A7', oud: ARP, bass: BASS, drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') } },
            A: { label: 'A', chords: CHORDS_A, lead: THEME, oud: ARP, pad: 'hold', bass: BASS, drums: BEAT },
            // A'：アコーディオンが支える
            A2: { label: "A'", chords: CHORDS_A, lead: THEME_END, oud: ARP, accordion: ACCORDION, bass: BASS, drums: BEAT },
            B: { label: 'B', chords: CHORDS_B, lead: BRIDGE, oud: ARP, strings: 'hold', bass: BASS, drums: { ...BEAT, snare: repeat('................', 8, '|') } },
            // 休憩：はじく弦とベースを抜き、クラリネットをゆっくり。弦とパッドだけ
            C: { label: 'C', chords: CHORDS_C, lead: REST, strings: 'hold', pad: 'hold', drums: { hat: repeat('x...x...x...x...', 8, '|') } },
            // 最後の A：ドラムを足す。A7 でループの頭へ
            A3: { label: 'A', chords: CHORDS_A, lead: THEME, oud: ARP, pad: 'hold', bass: BASS, drums: BEAT }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('pishti', { songs: { cafe } });
})();
