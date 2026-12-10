/**
 * ナインメンズモリスの BGM：古い酒場の木の卓（ニ短調（ドリア）のフォーク・バラード）
 * 選んだわけ：中世から遊ばれてきた盤を、暖炉のそばの木の卓で囲むような、素朴で落ち着いた曲
 * フルートが歌い、ギターが和音を刻み、ハープ風のつま弾きが転がる。A' は弦が薄く敷き、B で ヘ長調へ開いて明るくなる
 * 休憩の C は、ドラムとフルートを抜き、ベルがひとりで歌う。最後は A7 で頭の Dm へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（前半7小節は A' でも同じ）。長い音は和音の音にする
    const THEME_HEAD = `A4:4 D5:4 F5:4 E5:2 D5:2 | E5:4 G5:4 E5:4 D5:2 C5:2 | F5:6 E5:2 D5:4 A4:4 | B4:4 D5:4 G5:4 F5:2 E5:2 |
                        A5:6 G5:2 F5:4 D5:4 | G5:4 E5:4 C5:4 E5:4 | D5:4 F5:4 Bb5:4 A5:2 G5:2`;
    const THEME = `${THEME_HEAD} | E5:4 A5:4 G5:4 E5:4`;
    // A' の終わり：C# を足して B の ヘ長調へ渡す
    const THEME_TURN = `${THEME_HEAD} | E5:4 A5:4 G5:4 C#6:4`;
    const CHORDS_HEAD = 'Dm | C | Dm | G | Dm | C | Bb';
    const CHORDS_A = `${CHORDS_HEAD} | A7`;

    // B：ヘ長調へ開く。Am で影を作り、A7 で頭の Dm へ戻る
    const CHORDS_B = 'F | C | Dm | Am | Bb | F | Gm | A7';
    const SONG_B = `C6:8 A5:4 F5:4 | G5:8 E5:4 G5:4 | A5:6 D6:2 C6:4 A5:4 | E5:4 A5:4 C6:4 B5:2 A5:2 |
                    D6:6 C6:2 Bb5:4 F5:4 | A5:4 C6:4 A5:4 F5:4 | G5:6 Bb5:2 D6:4 Bb5:4 | E5:4 A5:4 G5:4 E5:4`;

    // 休憩：ベルがひとりで歌う。ドラムとフルートを抜く
    const CHORDS_C = 'Dm | Dm | C | C | Bb | Bb | A7 | A7';
    const BELL_C = `A5:8 F5:8 | D6:8 A5:8 | G5:8 E5:8 | C6:8 G5:8 |
                    D6:8 Bb5:8 | F5:8 D5:8 | E5:6 A5:2 G5:4 E5:4 | A5:12 r:4`;

    // ギターは、4拍の中でかき鳴らす（強弱を付ける）。ハープ風のつま弾きは、和音の音を8分で転がす
    const STRUM = 'x---x-x-x---x-x-';
    const ARP = '0:2 1:2 2:2 1:2 3:2 1:2 2:2 1:2';
    const BASS = 'R:6 r:2 5:4 R:4';
    const DRUMS = { kick: 'x.......x...x...', rim: '....x.......x...' };

    const tavern = {
        title: '古い酒場の木の卓',
        tags: ['落ち着いた'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 92,
        gain: 0.104,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.55, pan: 0.05, breath: 0.05, vibrato: 8, reverb: 0.3, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.2 },
            harp: { instrument: 'pluck', mode: 'arp', from: 'D4', brightness: 0.6, volume: 0.5, pan: -0.28, reverb: 0.3, delay: 0.1 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, strum: 0.015, brightness: 0.55, gate: 0.5, volume: 0.45, pan: 0.25, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.4, pan: -0.15, attack: 0.5, release: 0.8, brightness: 0.55, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.994, release: 0.08, volume: 0.9, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 8000, levels: { rim: 0.4, kick: 0.6 } }
        },
        sections: {
            // イントロ：ギターとつま弾きから、ベースが入る。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | C | Bb | A7',
                harp: ARP,
                guitar: STRUM,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                harp: ARP,
                guitar: STRUM,
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が薄く敷く。終わりで B へ開く
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                harp: ARP,
                guitar: STRUM,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ヘ長調へ開く。ドラムのキックを増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                harp: ARP,
                guitar: STRUM,
                strings: 'hold',
                bass: BASS,
                drums: { kick: repeat('x...x...x...x...', 8, '|'), rim: DRUMS.rim }
            },
            // 休憩：ベルがひとりで歌う。ギターは小節に1つ。A7 で頭の Dm へ戻る
            C: {
                label: '休憩',
                chords: CHORDS_C,
                bell: BELL_C,
                harp: ARP,
                guitar: 'x---------------',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('nine-mens-morris', { songs: { tavern } });
})();
