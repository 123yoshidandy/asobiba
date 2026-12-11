/**
 * バグ・チャルの BGM：夕暮れのヒマラヤの尾根で、笛の音がゆっくり響く。はずむ4拍子のイ短調
 * 選んだわけ：トラとヤギの駆け引きを、素朴な木の音（マリンバ）と笛の落ち着いた歩みで表す。短い対局が続くので、急かさず、でも張りつめた空気を残す
 * マリンバが主題を歌い、はじく弦の分散和音とベースが歩く。B は平行調のハ長調へ開け、休憩の C は笛がひとりで歌う。E で イ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `A4:4 C5:2 E5:2 D5:4 C5:4 | B4:4 E5:2 G#5:2 E5:8 | A4:4 C5:2 E5:2 A5:4 G5:4 | B4:4 D5:4 G5:8 |
                   A4:4 C5:2 F5:2 E5:4 D5:4 | D5:4 F5:2 A5:2 G5:4 F5:4 | E5:4 G#5:4 B5:4 G#5:4 | A5:8 E5:4 C5:4`;
    const CHORDS_A = 'Am | E | Am | G | F | Dm | E | Am';

    // B：ハ長調の側へ回って、明るくなる
    const CHORDS_B = 'C | G | Am | F | C | G | F | E';
    const SONG_B = `E5:4 G5:2 E5:2 C5:4 E5:4 | D5:4 B4:2 D5:2 G5:8 | C5:4 E5:2 A5:2 G5:4 E5:4 | A4:4 C5:4 F5:8 |
                    E5:4 G5:2 E5:2 C6:4 G5:4 | B5:4 G5:4 D5:8 | C6:4 A5:4 F5:4 C5:4 | B4:8 G#4:4 B4:4`;

    // 休憩：笛がひとりで歌う
    const FLUTE_C = `A5:8 E5:8 | G#5:8 B5:8 | C6:8 A5:8 | B5:8 G5:8 |
                     A5:8 C6:8 | A5:8 F5:8 | E5:8 G#5:8 | A5:16`;

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:4 r:2 5:2 R:4 r:2 5:2';
    const DRUMS = { kick: 'x.......x.x.....', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.' };

    const himal = {
        title: '尾根をわたる笛',
        tags: ['落ち着いた', '緊張感'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 100,
        gain: 0.104,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.9, pan: -0.05, reverb: 0.25, delay: 0.12 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.3, pan: 0.15, breath: 0.07, vibrato: 8, reverb: 0.4, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.4, pan: 0.2, brightness: 0.5, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.28, pan: -0.2, attack: 0.5, release: 0.9, brightness: 0.45, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.8, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.22, levels: { kick: 0.7, snare: 0.3, hat: 0.3 } }
        },
        sections: {
            // イントロ：分散和音から、ベースが入る。E で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | Dm | Am | E',
                comp: ARP,
                strings: 'hold',
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // A'：ドラムを重ねて、もう一度主題を歌う
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x...x...x.x.....', snare: '........x.......x', hat: 'x.x.x.x.x.x.x.x.' }
            },
            // B：ヘ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......', hat: 'x...x...x...x...' }
            },
            // 休憩：マリンバを抜き、フルートがひとりで歌う
            C: {
                chords: CHORDS_A,
                flute: FLUTE_C,
                comp: '0:4 1 2 1',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('bagh-chal', { songs: { himal } });
})();
