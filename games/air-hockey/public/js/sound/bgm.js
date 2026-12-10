/**
 * エアホッケーの BGM：ひやりとスマッシュ（イ短調・疾走感のあるシンセ・ポップ）
 * 選んだわけ：パックを目で追い続ける短い対戦なので、テンポは速め（138）で、細い矩形波を控えめにした主旋律と、はねるベース・軽い太鼓で前へ進める。
 * A は主題、B は和音が開いて明るくなる。A2 は主題にベルの合いの手を足す。C は休憩で、チップと太鼓を抜き、ベルだけがゆっくり歌う
 * ループの終わりは E7 で、頭の Am へ戻る
 *
 * 効果音：パックの音（マレットに当たる hit・壁 wall・ゴール goal・サーブ serve・カウント count）はこのゲームだけの音をここに書く。
 * 勝ち・負けは共通の効果音（win・lose）
 */
(function () {
    const { repeat } = Sound;

    const CHORDS_A = 'Am | F | C | G | Am | F | Dm7 | E7';
    const THEME = `A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | A5:2 C6:2 F6:4 E6:2 C6:2 A5:4 | G5:2 C6:2 E6:4 G6:2 E6:2 C6:4 | B5:2 D6:2 G6:4 F6:2 D6:2 B5:4 |
                   A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | A5:4 C6:2 F6:2 A6:4 F6:4 | D6:4 F6:4 A5:4 D6:4 | E6:4 G#5:4 B5:4 E6:4`;
    const ANSWER = `r:16 | r:12 C6:2 A5:2 | r:16 | r:12 B5:2 D6:2 | r:16 | r:12 F6:2 C6:2 | r:16 | r:12 B5:2 G#5:2`;
    const CHORDS_B = 'F | G | Em | Am | F | G | C | E7';
    const THEME_B = `C6:4 A5:2 F5:2 C6:8 | D6:4 B5:2 G5:2 D6:8 | E6:4 G5:2 B5:2 E6:8 | C6:4 A5:4 E6:8 |
                     F6:4 C6:2 A5:2 F6:8 | G6:4 D6:2 B5:2 G6:8 | E6:4 G6:4 C6:4 E6:4 | B5:4 D6:4 G#5:4 B5:4`;
    const CHORDS_C = 'Am | F | C | G | Am | F | Dm7 | E7';
    const BELL_C = `E6:8 C6:8 | A5:12 C6:4 | G5:8 E6:8 | D6:12 B5:4 | C6:8 E6:8 | F6:8 A5:8 | D6:8 F6:8 | E6:12 B5:4`;
    const ARP = '0:2 1 2 1 3 1 2 1';
    const ARP_SLOW = '0:4 2 1 3';
    const BASS = 'R:2 r:2 R:2 5:2 R+:2 r:2 5:2 r:2';

    const BEAT = {
        kick: repeat('x...x...x..x....', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.o.x.o.x.o.xoxo', 8, '|')
    };

    const song = {
        title: 'ひやりとスマッシュ',
        tags: ['疾走感', 'クール'],
        genre: 'シンセ・ポップ',
        melody: ['lead'],
        bpm: 138,
        gain: 0.137,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.06 },
        parts: {
            lead: { instrument: 'chip', wave: 'pulse', duty: 0.25, cutoff: 2800, vibrato: 4, volume: 0.36, pan: -0.05, reverb: 0.2, delay: 0.1 },
            bell: { instrument: 'bell', volume: 0.34, pan: 0.25, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.42, pan: 0.2, reverb: 0.2 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.28, pan: 0, reverb: 0.3 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 380, envelope: 0.5, decay: 0.3, sustain: 0.45, release: 0.1, volume: 0.55, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'chip', mode: 'drums', volume: 0.7, levels: { hat: 0.45, kick: 0.55, snare: 0.4 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Am | F | C | E7', comp: ARP, bass: BASS, drums: { hat: repeat('x.o.x.o.x.o.x.o.', 4, '|') } },
            A: { chords: CHORDS_A, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
            B: { chords: CHORDS_B, lead: THEME_B, comp: ARP, pad: 'hold', bass: BASS, drums: { ...BEAT, kick: repeat('x.....x...x.....', 8, '|') } },
            A2: { label: "A'", chords: CHORDS_A, lead: THEME, bell: ANSWER, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
            C: { chords: CHORDS_C, bell: BELL_C, comp: ARP_SLOW, pad: 'hold', bass: 'R:12 5:4', drums: { hat: repeat('....o.......o...', 8, '|') } }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'A2']
    };

    const db = (value) => 10 ** (value / 20);
    const soft = { instrument: 'drums', kit: 'soft' };
    const effects = {
        // マレットがパックを打つ：硬めの乾いた音（打つ強さで3段階）
        hit0: [{ instrument: soft, notes: 'tomMid:1@0.6', volume: db(-28) }, { instrument: { instrument: 'marimba', decay: 0.25 }, notes: 'A4:1', unit: 0.04, volume: db(-33) }],
        hit1: [{ instrument: soft, notes: 'tomLow:1@0.8', volume: db(-26) }, { instrument: { instrument: 'marimba', decay: 0.3 }, notes: 'E5:1', unit: 0.04, volume: db(-31) }],
        hit2: [{ instrument: soft, notes: 'tomLow:1@1', volume: db(-24) }, { instrument: { instrument: 'vibes', decay: 0.4, ring: 0.05 }, notes: 'A5:1', unit: 0.05, volume: db(-30) }],
        // 壁：軽く短い
        wall: [{ instrument: soft, notes: 'rim:1@0.7', volume: db(-30) }, { instrument: { instrument: 'marimba', decay: 0.2 }, notes: 'C5:1', unit: 0.04, volume: db(-36) }],
        // ゴール：上がって落ちる
        goal: [{ instrument: { instrument: 'vibes', decay: 0.8, ring: 0.12 }, notes: 'A5:1 C6:1 E6:2 A6:4', unit: 0.06, volume: db(-27), reverb: 0.25 }],
        // サーブ（始まり）：短い合図
        serve: [{ instrument: { instrument: 'bell', decay: 0.5 }, notes: 'E6:3', unit: 0.06, volume: db(-34) }],
        // カウント：ぽ
        count: [{ instrument: { instrument: 'marimba', decay: 0.3 }, notes: 'A5:2', unit: 0.05, volume: db(-31) }]
    };

    Sound.register('air-hockey', { songs: { rink: song }, effects });
})();
