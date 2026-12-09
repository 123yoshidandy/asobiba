/**
 * ポケモンいえるかな の BGM：草むらの冒険（ト長調で、軽やかなマリンバのポップ）
 * 選んだわけ：長く思い出しながら遊ぶので、考えごとのじゃまにならない、明るくゆったりした曲
 * マリンバの主題をピアノが追い、A' はベルが答える。B は和音の流れを変えて弦楽器を足し、C は休憩（ドラムを抜いてベルだけ）
 */
(function () {
    const { repeat } = Sound;

    // A の主題（G → Em → C → D の2周）
    const THEME = `D5:4 G5:4 B5:4 A5:4 | G5:4 E5:4 B4:8 | E5:4 G5:4 C6:4 G5:4 | F#5:4 A5:4 D6:4 A5:4 |
                   B5:6 A5:2 G5:4 D5:4 | E5:4 G5:4 B5:6 G5:2 | A5:4 C6:4 A5:4 E5:4 | D5:4 F#5:4 A5:4 D6:4`;
    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';

    // A' のベル：主題が伸ばしている所に答える
    const BELL_A = 'r:16 | r:8 D6:4 B5:4 | r:16 | r:8 D6:4 A5:4 | r:16 | r:8 D6:4 B5:4 | r:16 | r:8 F#5:4 A5:4';

    const KICK = repeat('x.......x.x.....', 8, '|');
    const SNARE = repeat('....x.......x...', 8, '|');
    const HAT = repeat('x.x.x.x.x.x.x.x.', 8, '|');
    const DRUMS = { kick: KICK, snare: SNARE, hat: HAT };
    const DRUMS_FILL = {
        kick: KICK,
        snare: repeat('....x.......x...', 7, '|') + '|....x.......x.xx',
        hat: HAT,
        crash: 'x...............|' + repeat('................', 7, '|')
    };
    const BASS = 'R:4 r:2 R:2 5:4 R:4';
    const ARP = '0:2 1 2 1 3 1 2 1';

    const zukan = {
        title: '草むらの冒険',
        tags: ['明るい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 112,
        gain: 0.09,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600 },
        humanize: { time: 0.004, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.7, pan: -0.08, reverb: 0.2, delay: 0.1 },
            piano: { instrument: 'piano', volume: 0.45, pan: 0.12, decay: 0.7, brightness: 0.8, reverb: 0.2 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.3, decay: 1.6, reverb: 0.35, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'C4', volume: 0.4, pan: -0.25, brightness: 0.7, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'D4', voices: 3, volume: 0.42, pan: -0.2, attack: 0.3, release: 0.5, brightness: 0.75, reverb: 0.4 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: 0.15, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 7500, levels: { kick: 0.6, snare: 0.45, hat: 0.35, clap: 0.35, rim: 0.4, crash: 0.35 } }
        },
        sections: {
            // イントロ：分散和音だけで始まり、最後の D（属和音）で主題へ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                comp: ARP,
                keys: '................|................|x-------x-------|x-------x-------',
                bass: { pattern: 'r:16 | r:16 | R:4 r:2 R:2 5:4 R:4 | R:4 r:2 R:2 5:4 R:4' }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ピアノが主題を重ね、ベルが答える
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                piano: THEME,
                bell: BELL_A,
                comp: ARP,
                bass: BASS,
                drums: DRUMS_FILL
            },
            // B：C から入り、和音の流れを変える。弦楽器を足す
            B: {
                chords: 'C | G/B | Am7 | D | C | G/B | Am7 | D',
                lead: `G5:4 E5:4 G5:4 C6:4 | B5:4 G5:4 D5:4 G5:4 | A5:6 G5:2 E5:8 | F#5:4 A5:4 D6:8 |
                       C6:4 G5:4 E5:4 G5:4 | D5:4 G5:4 B5:8 | C6:4 B5:4 A5:4 E5:4 | D5:4 F#5:4 A5:8`,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: { ...DRUMS_FILL, clap: SNARE }
            },
            // 休憩：マリンバとドラムを抜き、ベルがゆっくり歌う
            C: {
                chords: 'G | Em | C | D | G | Em | C | D',
                bell: 'D5:8 G5:8 | G5:8 B5:8 | E5:8 G5:8 | F#5:8 A5:8 | B5:8 G5:8 | E5:8 B4:8 | C6:8 G5:8 | A5:8 F#5:8',
                keys: 'x-------x-------',
                bass: 'R:8 5:8',
                drums: { rim: SNARE, hat: HAT }
            },
            // 最後の A'：弦楽器を足して、D で頭の G へ戻る
            A3: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                bell: BELL_A,
                strings: 'hold',
                comp: ARP,
                bass: BASS,
                drums: DRUMS_FILL
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A3']
    };

    Sound.register('pokemon-ierukana', { songs: { zukan } });
})();
