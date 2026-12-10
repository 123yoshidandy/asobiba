/**
 * マンカラの BGM：種まきの昼下がり（イ短調とハ長調を行き来して、ゆったり揺れる）
 * 選んだわけ：木の台に、乾いた種をひとつずつ蒔いていく静かな時間。マリンバとカリンバの、木と金属の丸い音
 * A はマリンバが歌い、はじく弦が和音を分けて鳴らす。A' はパッドが薄く敷き、終わりを変えて B へ渡す。
 * B は F・G とハ長調の明るい方へ開く。休憩の C はマリンバを抜き、カリンバがぽつりぽつりと答える
 * ループの終わりは E7sus4 → E7 で、頭の Am7 へ戻る
 */
(function () {
    // A の主題（前半7小節は A' でも同じ）。長い音は和音の音か、9th などの響く音にする
    const THEME_HEAD = `A5:4 C6:2 B5:2 E5:4 A5:4 | C6:4 A5:2 G5:2 F5:4 A5:4 | E5:4 G5:4 C6:6 B5:2 | D6:4 B5:4 G5:8 |
                        A5:4 C6:2 B5:2 E6:4 C6:4 | A5:4 F5:4 C6:4 A5:4 | D6:4 C6:2 A5:2 F5:4 A5:4`;
    const THEME = `${THEME_HEAD} | B5:4 E5:4 G#5:4 B5:4`;
    const THEME_TURN = `${THEME_HEAD} | E6:4 D6:4 B5:4 G#5:4`;
    const CHORDS_A = 'Am7 | F | C | G | Am7 | F | Dm7 | E7sus4:8 E7:8';

    // B：F・G とハ長調の明るい方へ開き、Dm7・E7 で頭へ戻る
    const CHORDS_B = 'F | G | Em7 | Am7 | F | G | C | Dm7:8 E7:8';
    const SONG_B = `A5:6 C6:2 F5:4 E5:4 | D6:6 B5:2 G5:8 | E5:4 D6:4 B5:4 G5:4 | C6:4 E5:4 A5:8 |
                    A5:4 C6:4 F5:4 C6:4 | B5:4 D6:4 B5:4 G5:4 | E5:4 G5:4 C6:8 | F5:4 A5:4 G#5:4 B5:4`;
    const KALIMBA_B = 'r:8 C6:8 | r:8 B5:8 | r:8 G5:8 | r:8 E5:8 | r:8 C6:8 | r:8 B5:8 | r:8 G5:8 | r:16';

    // 休憩：マリンバを抜き、カリンバが拍の裏で答える
    const KALIMBA_C = `r:4 E5:4 r:4 A5:4 | r:4 C6:4 r:4 A5:4 | r:4 G5:4 r:4 E5:4 | r:4 D6:4 r:4 B5:4 |
                       r:4 C6:4 r:4 E6:4 | r:4 F5:4 r:4 A5:4 | r:4 D5:4 r:4 F5:4 | B5:8 G#5:8`;

    const ARP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:8 5:8';

    const seedtime = {
        title: '種まきの昼下がり',
        tags: ['落ち着いた', '明るい'],
        genre: 'ワールド・ポップ',
        melody: ['lead'],
        bpm: 96,
        swing: 0.08,
        swingUnit: 2,
        gain: 0.13,
        reverb: { seconds: 2.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.28 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.62, pan: -0.08, reverb: 0.25, delay: 0.1 },
            kalimba: { instrument: 'kalimba', volume: 0.5, pan: 0.22, reverb: 0.35, delay: 0.22 },
            // はじく弦の分散和音
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.55, pan: 0.18, brightness: 0.6, reverb: 0.3 },
            pad: { instrument: 'pad', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, cutoff: 1000, attack: 1, release: 1.6, pan: -0.15, reverb: 0.45 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 280, envelope: 0.4, decay: 0.8, sustain: 0.6, release: 0.4, volume: 0.32, gate: 0.9 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.3, levels: { hat: 0.5, snare: 0.5 } }
        },
        sections: {
            // イントロ：パッドと分散和音から、ベースが入る。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | F | Dm7 | E7sus4:8 E7:8',
                pad: 'hold',
                comp: ARP,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: { kick: 'x.......x.......', hat: '....x.......x...' }
            },
            // A'：パッドを足して、終わりを変える
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                comp: ARP,
                pad: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......', hat: '..x...x...x...x.', snare: '................' }
            },
            // B：ハ長調の方へ開く。カリンバが小節の後ろで答える
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                kalimba: KALIMBA_B,
                comp: '0:4 2 1 3',
                pad: 'hold',
                bass: 'R:16',
                drums: { kick: 'x...............', hat: '........x.......', snare: '........x.......' }
            },
            // 休憩：マリンバとドラムを抜き、カリンバとパッドだけ
            C: {
                chords: CHORDS_A,
                kalimba: KALIMBA_C,
                pad: 'hold',
                comp: '0:4 1 2 1',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('mancala', { songs: { seedtime } });
})();
