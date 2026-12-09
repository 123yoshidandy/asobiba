/**
 * スピードの BGM：ダッシュ（ニ短調の速いポップス。カードを次々に出していく手の速さを、前のめりの拍で）
 * 選んだわけ：早出しのゲームなので、テンポは速め（144）。ただし目はカードの数字を追うので、16分で動くパートは置かず、
 * マリンバの8分の分散和音とベースの根音で走らせる。ピアノの主題は拍の頭を休んで駆け上がり、長い音は和音の音にする
 * A' ではベルが主題の伸ばしに答える。B はヘ長調へ明るく開き、休憩の C はピアノを抜いてベルがゆっくり歌う
 * どの区間の終わりも次の頭へ進む和音（A7 → Dm、C7 → F）にする
 */
(function () {
    const { repeat } = Sound;

    // A の主題（前半7小節は A' でも同じ）
    const THEME_HEAD = `r:2 D5:2 F5:2 A5:2 D6:4 A5:4 | Bb5:4 F5:2 D5:2 F5:6 D5:2 |
                        r:2 E5:2 G5:2 C6:2 E6:4 C6:4 | C6:4 A5:2 G5:2 E5:8 |
                        r:2 F5:2 A5:2 D6:2 C6:4 A5:4 | Bb5:4 D6:2 Bb5:2 F5:6 D5:2 |
                        r:2 G5:2 Bb5:2 D6:2 Bb5:6 G5:2`;
    // A の終わり：A7 で A' の Dm へ
    const THEME = `${THEME_HEAD} | A5:4 C#6:4 A5:4 E5:4`;
    // A' の終わり：C7 で、B の F へ
    const THEME_TURN = `${THEME_HEAD} | G5:4 Bb5:4 C6:4 E5:4`;
    const CHORDS_HEAD = 'Dm | Bb | C | Am7 | Dm | Bb | Gm7';
    const CHORDS_A = `${CHORDS_HEAD} | A7`;
    const CHORDS_A2 = `${CHORDS_HEAD} | C7`;

    // A' のベル：主題が E を伸ばす4小節目に答える
    const REPLY_A = 'r:16 | r:16 | r:16 | r:8 A5:2 C6:2 E6:4 | r:16 | r:16 | r:16 | r:16';

    // B：ヘ長調へ開く。A7 で C（Dm）か最後の A（Dm）へ
    const CHORDS_B = 'F | C | Dm | Am | Bb | F | Gm7 | A7';
    const SONG_B = `A5:6 F5:2 C5:4 F5:4 | G5:6 E5:2 C5:8 | F5:6 D5:2 A5:4 F5:4 | E5:8 r:2 C5:2 E5:2 A5:2 |
                    Bb5:6 D6:2 F5:8 | A5:6 C6:2 F5:8 | G5:4 Bb5:4 D6:4 Bb5:4 | A5:8 C#6:4 E5:4`;
    // B' のベル：主題が伸ばす所に答える
    const REPLY_B = 'r:16 | r:8 E6:2 D6:2 C6:4 | r:16 | r:16 | r:16 | r:8 C6:2 D6:2 F6:4 | r:16 | r:16';

    // 休憩：ベルがひとりでゆっくり歌う。A7 で B'（F）へは進まず、偽終止で F に開く
    const CHORDS_C = 'Dm | C | Bb | A7 | Dm | C | Bb | C7';
    const BELL_C = `D6:8 A5:8 | G5:8 E5:8 | F5:8 D5:8 | E5:8 C#5:8 |
                    F5:8 A5:8 | G5:8 C6:8 | Bb5:8 D6:8 | C6:8 E5:8`;

    // マリンバは8分の分散和音、ベースは根音と5度
    const ARP = '0:2 2 1 3 0 2 1 3';
    const ARP_SLOW = '0:4 2 1 3';
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const KICK = repeat('x.......x.......', 8, '|');
    const SNARE = repeat('....x.......x...', 8, '|');
    const HAT = repeat('x.o.x.o.x.o.x.o.', 8, '|');
    const DRUMS = { kick: KICK, hat: HAT };
    const DRUMS_FULL = { kick: KICK, snare: SNARE, hat: HAT };

    const dash = {
        title: 'ダッシュ',
        tags: ['軽快', '緊張感'],
        genre: 'ポップス',
        melody: ['lead'],
        bpm: 144,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.16, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.004, velocity: 0.08 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.05, decay: 0.6, brightness: 0.8, reverb: 0.2, delay: 0.08 },
            // A'・B' で答え、休憩の C で歌うベル
            bell: { instrument: 'bell', volume: 0.36, pan: 0.25, reverb: 0.3, delay: 0.2 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'D4', volume: 0.34, pan: -0.25, reverb: 0.18 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 4, volume: 0.42, pan: 0.2, warmth: 0.7, release: 0.4, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'A3', voices: 4, volume: 0.3, reverb: 0.35 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 400, envelope: 0.5, decay: 0.3, sustain: 0.5, release: 0.1, volume: 0.5, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, cutoff: 7500, levels: { kick: 0.5, snare: 0.32, hat: 0.26 } }
        },
        sections: {
            // イントロ：マリンバから、ベースとハイハットが入る。A7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Dm | Bb | Gm7 | A7',
                comp: ARP,
                bass: { pattern: `r:16 | ${BASS} | ${BASS} | ${BASS}` },
                drums: { hat: '................|' + repeat('x.o.x.o.x.o.x.o.', 3, '|'), kick: '................|................|' + repeat('x.......x.......', 2, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：スネアが入り、ベルが答える。C7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                bell: REPLY_A,
                comp: ARP,
                bass: BASS,
                drums: DRUMS_FULL
            },
            // B：ヘ長調へ。エレピが2拍ずつ和音を置く
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                comp: ARP,
                keys: 'x-------x-------',
                bass: BASS,
                drums: DRUMS_FULL
            },
            // 休憩：ピアノとスネアを抜き、ベルがひとりで歌う。分散和音はゆっくり、パッドを薄く敷く
            C: {
                chords: CHORDS_C,
                bell: BELL_C,
                comp: ARP_SLOW,
                pad: 'hold',
                bass: 'R:8 5:8',
                drums: { hat: HAT }
            },
            // B'：B にベルの答えを足す。A7 で最後の A へ
            B2: {
                label: "B'",
                chords: CHORDS_B,
                lead: SONG_B,
                bell: REPLY_B,
                comp: ARP,
                keys: 'x-------x-------',
                bass: BASS,
                drums: DRUMS_FULL
            },
            // 最後の A：ベルが答え、A7 で頭の Dm へ戻る
            A3: {
                label: "A''",
                chords: CHORDS_A,
                lead: THEME,
                bell: REPLY_A,
                comp: ARP,
                bass: BASS,
                drums: DRUMS_FULL
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'B2', 'A3']
    };

    Sound.register('speed', { songs: { dash } });
})();
