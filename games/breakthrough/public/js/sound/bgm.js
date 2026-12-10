/**
 * ブレイクスルーの BGM：駒を進める、小気味よいマリンバ（ニ短調で、足取りのそろった軽いポップ）
 * 選んだわけ：1手ずつ前へ詰めていく対局。駆け足にならず、でも止まらない、一定の歩みを作る
 * マリンバが主題を歌い、はじく弦の分散和音とベースが歩みを刻む。B はヘ長調の側へ回って開け、休憩の C はマリンバを抜いて
 * ストリングスの上でフルートが長い音で歌う。A7 でニ短調の頭へ戻る
 */
(function () {
    // A の主題：前半7小節は A' でも同じ。長い音は和音の音にする
    const THEME_HEAD = `D5:4 F5:4 A5:4 F5:4 | D5:4 F5:4 Bb5:4 F5:4 | C5:4 F5:4 A5:6 G5:2 | E5:4 G5:4 A5:8 |
                        F5:6 A5:2 D6:4 C6:4 | Bb5:4 D6:4 G5:8 | F5:4 Bb5:4 D6:4 C6:2 Bb5:2`;
    const THEME = `${THEME_HEAD} | A5:8 C#6:4 E6:4`;
    const THEME_TURN = `${THEME_HEAD} | A5:12 E5:4`;
    const CHORDS_HEAD = 'Dm | Bb | F | A7 | Dm | Gm | Bb';
    const CHORDS_A = `${CHORDS_HEAD} | A7`;

    // B：ヘ長調の側へ回って、明るくなる
    const CHORDS_B = 'F | C | Dm | Am | Bb | F | Gm | A7';
    const SONG_B = `A5:4 C6:4 F6:4 C6:4 | G5:4 C6:4 E6:8 | F5:4 A5:4 D6:8 | E5:4 A5:4 C6:8 |
                    D6:4 Bb5:4 F5:8 | A5:6 C6:2 F6:8 | G5:4 Bb5:4 D6:4 G5:4 | A5:8 C#6:4 E6:4`;

    // 休憩：フルートがひとりで歌う
    const CHORDS_C = 'Dm | Bb | F | A7 | Dm | Gm | Bb | A7';
    const FLUTE_C = `A5:8 D6:8 | F5:8 Bb5:8 | C6:8 F6:8 | E6:8 C#6:8 |
                     D6:8 F6:8 | G5:8 Bb5:8 | D6:8 F5:8 | C#6:8 E6:8`;

    // 分散和音とベースは、一定の歩みで刻む
    const ARP = '0 1 2 1 0 1 2 1';
    const BASS = 'R:4 R:4 5:4 R:4';
    const DRUMS = { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

    const advance = {
        title: '前へ、前へ',
        tags: ['軽快', '考えごと'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 104,
        gain: 0.13,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.58, feedback: 0.22, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.65, pan: -0.06, reverb: 0.22, delay: 0.1 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.4, pan: 0.18, breath: 0.06, vibrato: 10, reverb: 0.35, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.45, pan: 0.2, brightness: 0.5, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.3, pan: -0.2, attack: 0.5, release: 0.8, brightness: 0.5, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.5, gate: 0.8, brightness: 0.3 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.26, levels: { kick: 0.7, snare: 0.4, hat: 0.35 } }
        },
        sections: {
            // イントロ：分散和音から、ベースが入る。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | F | A7',
                comp: ARP,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ストリングスが薄く敷き、A7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ヘ長調の側へ。ドラムを軽くする
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { kick: 'x.......x.......', hat: 'x.x.x.x.x.x.x.x.' }
            },
            // 休憩：マリンバを抜き、フルートがひとりで歌う
            C: {
                chords: CHORDS_C,
                flute: FLUTE_C,
                comp: '0:4 1 2 1',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('breakthrough', { songs: { advance } });
})();
