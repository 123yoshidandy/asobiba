/**
 * アルケルクの BGM：中世スペインの中庭で、日が傾くころに駒を進める。イ短調の、アンダルシア風の下りる和音（Am・G・F・E）の曲
 * 選んだわけ：アルケルクは中世スペインに伝わる古い盤ゲーム。はじく弦（ギター）の分散和音と、フルートの主題で、乾いた明るさと、ゆったりした哀愁を出す。取り合いの緊張の合間に、息をつける速さ
 * A はフルートが主題を歌い、ギターが揺れる。B はハ長調へ明るく開き、休憩の C はフルートがひとりで歌う。E で終わって、イ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `E5:4 A5:4 G5:2 F5:2 E5:4 | D5:4 G5:4 F5:2 E5:2 D5:4 | C5:4 F5:4 E5:2 D5:2 C5:4 | B4:4 E5:4 D5:2 C5:2 B4:4 |
                   A5:6 G5:2 E5:4 C5:4 | B5:6 A5:2 G5:4 D5:4 | A5:4 C6:4 A5:4 F5:4 | G#5:4 B5:4 E5:8`;
    const CHORDS_A = 'Am | G | F | E | Am | G | F | E';

    // B：ハ長調へ開く
    const CHORDS_B = 'C | G | Am | Em | F | C | Dm | E';
    const SONG_B = `E5:8 G5:8 | D5:8 B5:8 | C6:8 A5:8 | B5:8 G5:8 |
                    A5:8 C6:8 | G5:8 E5:8 | F5:8 D5:8 | E5:8 B4:8`;

    // 休憩：フルートがひとりで歌う
    const FLUTE_C = 'E5:16 | C5:8 A4:8 | B4:16 | E5:8 B4:8';
    const CHORDS_C = 'Am | F | G | E';

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:6 r:2 5:4 r:4';
    const DRUMS = { kick: 'x.....x.x.......', hat: '..x...x...x...x.' };

    const court = {
        title: '中庭の夕暮れ',
        tags: ['哀愁', '落ち着いた'],
        genre: 'スペイン風',
        melody: ['lead'],
        bpm: 92,
        gain: 0.11,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600, reverb: 0.3 },
        humanize: { time: 0.012, velocity: 0.1 },
        parts: {
            lead: { instrument: 'flute', volume: 0.5, pan: -0.05, breath: 0.12, vibrato: 5, reverb: 0.4, delay: 0.15 },
            picking: { instrument: 'guitar', mode: 'arp', from: 'A3', brightness: 0.55, volume: 0.5, pan: 0.25, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.26, pan: -0.2, attack: 0.7, release: 1.1, brightness: 0.4, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.8, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.4, levels: { kick: 0.7, hat: 0.3 } }
        },
        sections: {
            // イントロ：ギターの分散和音から、ベースが入る。E で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | G | F | E',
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
            // B：ハ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                picking: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......' }
            },
            // 休憩：フルートがひとりで歌い、ギターはゆっくり
            C: {
                chords: CHORDS_C,
                lead: FLUTE_C,
                picking: '0:4 1:4 2:4 1:4',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('alquerque', { songs: { court } });
})();
