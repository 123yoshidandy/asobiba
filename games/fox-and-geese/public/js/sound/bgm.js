/**
 * きつねとがちょうの BGM：月夜の草原で、きつねとがちょうがこっそり追いかけっこをする。はずむ4拍子のニ短調
 * 選んだわけ：飛び越える・追いつめるの駆け引きを、はじく弦と木琴の軽い足取りで表す。短い対局が続くので、急かさず、でも少し悪戯っぽく
 * マリンバが主題を歌い、はじく弦の分散和音とベースが跳ねる。B は平行調のヘ長調へ開け、休憩の C はフルートがひとりで歌う。A7 でニ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `D5:4 F5:2 A5:2 G5:4 F5:4 | E5:4 G5:2 Bb5:2 A5:8 | F5:4 A5:2 C6:2 Bb5:4 A5:4 | G5:4 E5:4 C#5:8 |
                   D5:4 F5:2 A5:2 G5:4 F5:4 | E5:4 G5:4 A5:4 C6:4 | Bb5:4 A5:4 G5:4 F5:4 | E5:8 C#5:4 E5:4`;
    const CHORDS_A = 'Dm | Dm | Bb | A7 | Dm | Gm | Bb | A7';

    // B：ヘ長調の側へ回って、明るくなる
    const CHORDS_B = 'F | C | Dm | Bb | F | C | Bb | A7';
    const SONG_B = `A5:4 C6:2 A5:2 F5:4 A5:4 | G5:4 E5:2 G5:2 C6:8 | A5:4 F5:2 A5:2 D6:4 C6:4 | Bb5:4 D6:4 F6:8 |
                    A5:4 C6:2 A5:2 F5:4 A5:4 | G5:4 C6:4 E6:8 | D6:4 Bb5:4 F5:4 D5:4 | E5:8 C#5:4 E5:4`;

    // 休憩：フルートがひとりで歌う
    const FLUTE_C = `F5:8 A5:8 | A5:8 F5:8 | D5:8 F5:8 | E5:8 C#5:8 |
                     F5:8 A5:8 | G5:8 D5:8 | F5:8 D5:8 | E5:8 C#5:8`;

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:4 r:2 5:2 R:4 r:2 5:2';
    const DRUMS = { kick: 'x.......x.x.....', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.' };

    const hunt = {
        title: '月夜の追いかけっこ',
        tags: ['軽快', '緊張感'],
        genre: 'フォーク',
        melody: ['lead'],
        bpm: 112,
        gain: 0.15,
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
            // イントロ：分散和音から、ベースが入る。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Gm | Dm | A7',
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

    Sound.register('fox-and-geese', { songs: { hunt } });
})();
