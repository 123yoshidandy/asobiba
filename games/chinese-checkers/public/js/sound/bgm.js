/**
 * ダイヤモンドゲームの BGM：星をめぐる、明るく軽やかなマリンバ（ハ長調で、跳ねるように進むポップ）
 * 選んだわけ：駒が隣を飛び越えて、ぴょんぴょん進む遊び。弾むマリンバの主題と、小刻みな分散和音で、軽快に、でも急かさずに
 * マリンバが主題を歌い、ギターの分散和音とベースが脈を打つ。A' からストリングスが薄く敷き、
 * B はヘ長調の側へ回って明るさを足し、休憩の C はマリンバとドラムを抜いて、フルートが長い音でひとり歌う。G7 でハ長調の頭へ戻る
 */
(function () {
    const THEME_HEAD = `E5:4 G5:2 E5:2 C6:6 G5:2 | A5:4 C6:2 A5:2 E5:6 C5:2 | G5:4 B5:2 G5:2 D6:6 B5:2 | C6:4 E6:2 C6:2 G5:8 |
                        E5:4 G5:2 E5:2 C6:6 G5:2 | A5:4 C6:2 A5:2 F5:6 A5:2 | D6:4 B5:2 G5:2 B5:8`;
    const THEME = `${THEME_HEAD} | C6:8 E5:4 G5:4`;
    const THEME_TURN = `${THEME_HEAD} | D6:8 B5:4 G5:4`;
    const CHORDS_HEAD = 'C | Am | G | C | C | F | G';
    const CHORDS_A = `${CHORDS_HEAD} | C`;
    const CHORDS_A2 = `${CHORDS_HEAD} | G7`;

    const CHORDS_B = 'F | G | Em | Am | F | G | C | G7:16';
    const SONG_B = `A5:4 C6:2 A5:2 F6:6 C6:2 | B5:4 D6:2 B5:2 G6:6 D6:2 | G5:4 B5:2 G5:2 E6:6 B5:2 | C6:4 E6:2 C6:2 A5:8 |
                    A5:4 C6:2 A5:2 F6:6 C6:2 | B5:4 D6:2 B5:2 G6:8 | E6:8 C6:4 G5:4 | D6:8 B5:4 G5:4`;

    const CHORDS_C = 'C | Am | F | G | C | Am | F | G7:16';
    const FLUTE_C = `E5:8 G5:8 | C6:8 A5:8 | A5:8 C6:8 | B5:8 D6:8 |
                     E6:8 C6:8 | A5:8 E5:8 | F5:8 A5:8 | G5:8 B5:8`;

    const ARP = '0:2 1 2 1 0:2 1 2 1';
    const BASS = 'R:8 5:8';
    const DRUMS = { kick: 'x.......x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

    const hop = {
        title: '星をとびこえて',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 100,
        gain: 0.13,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.22, tone: 2400, reverb: 0.3 },
        humanize: { time: 0.01, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: -0.06, decay: 0.5, reverb: 0.22, delay: 0.1 },
            flute: { instrument: 'flute', volume: 0.4, pan: 0.18, breath: 0.06, vibrato: 10, reverb: 0.35, delay: 0.2 },
            comp: { instrument: 'guitar', mode: 'arp', from: 'D4', volume: 0.5, pan: 0.2, brightness: 0.5, reverb: 0.25 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.32, pan: -0.2, attack: 0.6, release: 0.9, brightness: 0.5, reverb: 0.45 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.6, sustain: 0.5, release: 0.1, volume: 0.4, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.28, levels: { kick: 0.7, snare: 0.45, hat: 0.4 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G7:16',
                comp: ARP,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: { chords: CHORDS_A, lead: THEME, comp: ARP, bass: BASS, drums: DRUMS },
            A2: { label: "A'", chords: CHORDS_A2, lead: THEME_TURN, comp: ARP, strings: 'hold', bass: BASS, drums: DRUMS },
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: '0:4 2 1 3',
                strings: 'hold',
                bass: 'R:16',
                drums: { kick: 'x...............', hat: '....x.......x...' }
            },
            C: { chords: CHORDS_C, flute: FLUTE_C, comp: '0:4 1 2 1', strings: 'hold', bass: 'R:16' }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('chinese-checkers', { songs: { hop } });
})();
