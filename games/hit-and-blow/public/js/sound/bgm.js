/**
 * ヒット&ブローの BGM：推理の夜（イ短調で、落ち着いた軽いジャズポップ）
 * 選んだわけ：ヒントを頼りにじっくり推理するパズルに、ピアノとエレピの静かなスイング
 * イントロはベルの分散和音で、E7 から A の頭（Am7）へ。A' はベル（鉄琴）が主題に答える
 * B は和音を F から動かして明るくし、休憩の C はピアノとドラムを減らして、ベルだけが歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（Am7 → Dm7 → G7 → C → F → Dm7 → E7 → Am7）
    const THEME = `E5:4 A5:4 G5:2 E5:2 C5:4 | D5:4 F5:4 A5:4 G5:2 F5:2 | G5:4 B5:4 D6:4 B5:4 | C6:6 B5:2 G5:8 |
                   A5:4 C6:4 A5:4 F5:4 | D5:4 F5:4 A5:8 | E5:4 G#5:4 B5:4 D6:4 | C6:6 B5:2 A5:8`;
    const CHORDS_A = 'Am7 | Dm7 | G7 | C | F | Dm7 | E7 | Am7';

    // A' の最後の小節は E7 にして、B の頭の F へ進む
    const THEME_2 = THEME.replace(/\| C6:6 B5:2 A5:8$/, '| B5:8 G#5:8');
    const CHORDS_A2 = 'Am7 | Dm7 | G7 | C | F | Dm7 | E7 | E7';

    // A' のベル：主題が伸ばしている所に答える
    const BELL_A = 'r:16 | r:8 D6:4 C6:4 | r:16 | r:8 E6:4 D6:4 | r:16 | r:8 C6:4 A5:4 | r:16 | r:8 E6:4 B5:4';

    const BASS = 'R:4 r:2 R:2 5:4 r:2 R:2';
    const KEYS = 'x-----x-x-----x-';
    const KICK = repeat('x.......x.x.....', 8, '|');
    const SNARE = repeat('....x.......x...', 8, '|');
    const HAT = repeat('x.x.x.x.x.x.x.x.', 8, '|');
    const DRUMS = { kick: KICK, snare: SNARE, hat: HAT };
    const DRUMS_FILL = {
        kick: KICK,
        snare: repeat('....x.......x...', 7, '|') + '|....x.......x.xx',
        hat: HAT
    };

    const cipher = {
        title: '推理の夜',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'ジャズ・ポップ',
        melody: ['lead'],
        bpm: 96,
        gain: 0.11,
        swing: 0.12,
        swingUnit: 2,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2600 },
        humanize: { time: 0.004, velocity: 0.07 },
        parts: {
            lead: { instrument: 'piano', volume: 0.6, pan: -0.08, decay: 0.75, brightness: 0.8, reverb: 0.2, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.42, pan: 0.3, decay: 1.6, reverb: 0.35, delay: 0.2 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'E4', voices: 3, volume: 0.45, pan: -0.15, reverb: 0.25 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 320, envelope: 0.8, decay: 0.25, sustain: 0.45, release: 0.05, volume: 0.6, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 7500, levels: { kick: 0.55, snare: 0.4, hat: 0.3, rim: 0.4 } }
        },
        sections: {
            // イントロ：ベルの分散和音。3小節目からドラムが入り、E7 で A の頭へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | Dm7 | G7 | E7',
                bell: 'E5:4 A5:4 C6:4 A5:4 | F5:4 A5:4 D6:4 A5:4 | D5:4 G5:4 B5:4 G5:4 | E5:4 G#5:4 B5:4 G#5:4',
                keys: '................|................|' + KEYS + '|' + KEYS,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` },
                drums: {
                    kick: '................|................|x.......x.x.....|x.......x.x.....',
                    snare: '................|................|....x.......x...|....x...x.x.xxxx',
                    hat: '................|................|x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.'
                }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: KEYS,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ベルが答える。最後は E7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_2,
                bell: BELL_A,
                keys: KEYS,
                bass: BASS,
                drums: DRUMS_FILL
            },
            // B：F から和音が動く。D→G→E7 と進んで、休憩の Am7 へ
            B: {
                chords: 'F | G7 | Em7 | Am7 | Dm7 | G7 | C:8 E7:8 | Dm7:8 E7:8',
                lead: `C6:6 A5:2 F5:4 A5:4 | B5:6 G5:2 D5:4 G5:4 | G5:4 B5:4 D6:8 | C6:6 B5:2 A5:8 |
                       F5:4 A5:4 D6:8 | D6:4 B5:4 G5:4 F5:4 | E5:4 G5:4 G#5:4 B5:4 | F5:4 A5:4 G#5:4 B5:4`,
                keys: KEYS,
                bass: BASS,
                drums: DRUMS_FILL
            },
            // 休憩：ピアノを抜き、ベルが歌う。エレピは伸ばし、ドラムはリムとハイハットだけ。最後は E7 で A の頭へ
            C: {
                chords: 'Am7 | Am7 | Dm7 | Dm7 | F | C | Dm7 | E7',
                bell: 'A5:8 E5:8 | C6:8 B5:4 A5:4 | D5:8 F5:8 | A5:8 G5:4 F5:4 | A5:8 C6:8 | G5:8 E5:8 | F5:8 A5:4 D5:4 | G#5:8 B5:8',
                keys: 'x-------x-------',
                bass: 'R:8 5:8',
                drums: { rim: SNARE, hat: HAT }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('hit-and-blow', { songs: { cipher } });
})();
