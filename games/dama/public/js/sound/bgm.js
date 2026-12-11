/**
 * ダーマの BGM：夕暮れの市場の片すみで、駒を進める。ニ音を主音にした、東地中海風の旋法（ニ・変ホ・嬰ヘ・ト・イ・変ロ・ハ）の曲
 * 選んだわけ：ダーマはトルコに伝わる盤ゲーム。ニの和音と変ホの和音が半音で行き来する響きに、クラリネットの節回しと、はじく弦の分散和音を重ねて、東地中海の市場の空気を出す。駒を取り合う緊張の合間に、息をつける速さ
 * A はクラリネットが主題を歌い、ギターが揺れる。B はト短調・ハ短調へ寄って高く歌い、休憩の C はクラリネットがひとりで歌う。イ（属和音）で終わって、ニの頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `F#4:4 A4:4 D5:6 C5:2 | Bb4:4 G4:4 Bb4:4 Eb5:4 | F#4:4 A4:4 D5:4 E5:2 F#5:2 | G5:6 F#5:2 Eb5:4 D5:4 |
                   G4:4 Bb4:4 D5:4 Bb4:4 | A4:4 F#4:4 A4:8 | Bb4:4 G4:4 Eb4:4 G4:4 | E5:8 C#5:4 A4:4`;
    const CHORDS_A = 'D | Eb | D | Eb | Gm | D | Eb | A';

    // B：ト短調・ハ短調の側へ。高い所で歌う
    const CHORDS_B = 'Gm | D | Gm | D | Cm | Gm | Eb | A';
    const SONG_B = `D5:8 Bb4:4 G4:4 | F#5:8 D5:8 | G5:8 D5:8 | A5:6 F#5:2 D5:8 |
                    C5:4 Eb5:4 G5:8 | G5:8 D5:8 | Eb5:8 Bb4:8 | E5:8 C#5:4 A4:4`;

    // 休憩：クラリネットがひとりで歌う
    const CLARINET_C = 'Bb4:16 | G4:8 Bb4:8 | F#4:16 | E5:8 A4:8';
    const CHORDS_C = 'Gm | Eb | D | A';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:6 r:2 5:4 r:4';
    const DRUMS = { kick: 'x..x..x.x.....x.', hat: '..x...x...x...x.' };

    const bazaar = {
        title: '夕暮れの市場',
        tags: ['神秘的', '落ち着いた'],
        genre: '東地中海風',
        melody: ['lead'],
        bpm: 100,
        gain: 0.123,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.5, pan: -0.05, breath: 0.1, vibrato: 4, reverb: 0.4, delay: 0.15 },
            picking: { instrument: 'guitar', mode: 'arp', from: 'A3', brightness: 0.5, volume: 0.5, pan: 0.25, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.26, pan: -0.2, attack: 0.7, release: 1.1, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：ギターの分散和音から、ベースが入る。イ（属和音）で主題へ
            intro: {
                label: 'イントロ',
                chords: 'D | Eb | D | A',
                picking: ARP,
                strings: 'hold',
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                picking: ARP,
                strings: 'hold',
                bass: BASS
            },
            // A'：ドラムを重ねて、もう一度主題を歌う
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                picking: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ト短調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                picking: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：クラリネットがひとりで歌い、ギターはゆっくり
            C: {
                chords: CHORDS_C,
                lead: CLARINET_C,
                picking: '0:4 1:4 2:4 1:4',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('dama', { songs: { bazaar } });
})();
