/**
 * ネフタフルの BGM：北の海辺の砦で、王を守る者と攻める者が向き合う。ゆっくり歩く、イ短調のサガ（物語歌）
 * 選んだわけ：長くじっくり考える対局。急がず、でも張りつめた空気を、低く伸びるブラスとストリングスで作る
 * ブラスが主題を歌い、はじく弦の分散和音とベースが静かに刻む。B はハ長調の側へ回って開け、休憩の C はブラスを抜いて
 * フルートが高く歌う。E7 でイ短調の頭へ戻る
 */
(function () {
    // A の主題（8小節）。長い音は和音の音にする
    const THEME = `A4:8 C5:4 E5:4 | F5:6 E5:2 C5:8 | E5:4 G5:4 E5:4 C5:4 | D5:8 B4:4 D5:4 |
                   A4:8 C5:4 E5:4 | A5:6 G5:2 F5:4 C5:4 | B4:4 D5:4 G5:8 | E5:8 B4:4 G#4:4`;
    const CHORDS_A = 'Am | F | C | G | Am | F | G | E7';

    // B：ハ長調の側へ回って、明るくなる
    const CHORDS_B = 'C | G | Am | F | C | G | F | E7';
    const SONG_B = `G5:4 E5:4 C5:8 | B4:4 D5:4 G5:8 | A5:8 E5:4 C5:4 | A4:4 C5:4 F5:8 |
                    E5:4 G5:4 C6:8 | D6:6 B5:2 G5:8 | A5:4 C6:4 F5:8 | G#5:8 E5:4 B4:4`;

    // 休憩：フルートがひとりで歌う
    const FLUTE_C = `E5:8 A5:8 | C6:8 A5:8 | G5:8 E5:8 | D5:8 B4:8 |
                     E5:8 A5:8 | F5:8 C6:8 | D6:8 B5:8 | B5:8 G#5:8`;

    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:6 r:2 R:4 5:4';
    const DRUMS = { kick: 'x.......x.x.....', snare: '........x.......', hat: 'x...x...x...x...' };

    const saga = {
        title: '北の砦',
        tags: ['緊張感', '落ち着いた'],
        genre: 'ファンタジー',
        melody: ['lead'],
        bpm: 84,
        gain: 0.15,
        reverb: { seconds: 2.4, tone: 0.45 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.3 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'brass', volume: 0.8, pan: -0.05, reverb: 0.3, delay: 0.1 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.3, pan: 0.15, breath: 0.07, vibrato: 9, reverb: 0.4, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.42, pan: 0.2, brightness: 0.45, reverb: 0.3 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.32, pan: -0.2, attack: 0.6, release: 1, brightness: 0.45, reverb: 0.45 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.85, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.24, levels: { kick: 0.75, snare: 0.35, hat: 0.3 } }
        },
        sections: {
            // イントロ：ストリングスと分散和音から、ベースが入る。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am | F | Am | E7',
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
            // B：ハ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......', hat: 'x...x...x...x...' }
            },
            // 休憩：ブラスを抜き、フルートがひとりで歌う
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

    Sound.register('hnefatafl', { songs: { saga } });
})();
