/**
 * タップビートの曲
 *   title：タイトル画面の BGM「手拍子の広場」（このゲームの新曲。変ホ長調の明るいポップ。押すときの拍をつかめるように、手拍子のような打楽器を 2・4 拍に置く）
 *   ほか：遊ぶ曲。あそびばのほかのゲームの曲データの写し（元を直しても、ここは変わらない）。曲の音の並びから、押す時刻を作る（game.js）
 */
(function () {
    const { repeat } = Sound;

    const songs = {};

    const CHORDS = 'Eb | Cm | Ab | Bb | Eb | Gm | Ab | Bb7';
    const THEME = `G5:2 Bb5:2 Eb6:4 r:2 Bb5:2 G5:4 | C6:2 Eb6:2 G6:4 r:2 Eb6:2 C6:4 | C6:4 Ab5:2 C6:2 Eb6:8 | D6:4 F6:4 Bb5:8 |
                   G5:2 Bb5:2 Eb6:4 G6:4 Eb6:4 | D6:4 Bb5:4 G5:4 Bb5:4 | Ab5:2 C6:2 Eb6:4 C6:4 Ab5:4 | F6:4 D6:4 Bb5:4 Ab5:4`;
    const ARP = '0 2 1 2 0 2 1 2';
    const BASS = 'R:4 R:2 5:2 R:4 5:4';
    const BEAT = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('o.o.o.o.o.o.o.o.', 8, '|')
    };
    songs.title = {
        title: '手拍子の広場',
        tags: ['明るい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 108,
        gain: 0.11,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.18, tone: 2600, reverb: 0.15 },
        humanize: { time: 0.004, velocity: 0.06 },
        parts: {
            lead: { instrument: 'xylophone', volume: 0.55, pan: -0.1, reverb: 0.2, delay: 0.08 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'Eb4', volume: 0.38, pan: 0.2, reverb: 0.15 },
            pad: { instrument: 'pad', mode: 'chords', center: 'Eb4', voices: 3, volume: 0.24, pan: 0, reverb: 0.3 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, volume: 0.72, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.75, levels: { hat: 0.38, kick: 0.55, snare: 0.4 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Eb | Cm | Ab | Bb7', comp: ARP, bass: BASS, drums: { snare: repeat('....x.......x...', 4, '|') } },
            A: { chords: CHORDS, lead: THEME, comp: ARP, pad: 'hold', bass: BASS, drums: BEAT },
            B: {
                chords: 'Ab | Bb | Gm | Cm | Ab | Bb | Eb | Bb7',
                lead: 'Eb6:8 C6:8 | F6:8 D6:8 | D6:4 G6:4 Bb5:8 | Eb6:8 G6:8 | C6:4 Eb6:4 Ab6:8 | F6:4 D6:4 Bb5:8 | G6:8 Eb6:8 | F6:8 D6:8',
                comp: ARP, pad: 'hold', bass: BASS, drums: BEAT
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A']
    };

    // 夜明けのひかり（games/game-2048 の曲の写し）
    songs.dawn = {
        "title": "夜明けのひかり",
        "tags": [
            "落ち着いた",
            "明るい"
        ],
        "genre": "ポップ・エレクトロ",
        "melody": [
            "lead"
        ],
        "bpm": 96,
        "gain": 0.125,
        "reverb": {
            "seconds": 1.8,
            "tone": 0.5
        },
        "delay": {
            "time": 0.75,
            "feedback": 0.22,
            "tone": 2400,
            "reverb": 0.2
        },
        "humanize": {
            "time": 0.006,
            "velocity": 0.08
        },
        "parts": {
            "lead": {
                "instrument": "epiano",
                "volume": 0.6,
                "pan": -0.1,
                "reverb": 0.25,
                "delay": 0.1
            },
            "bell": {
                "instrument": "bell",
                "volume": 0.36,
                "pan": 0.25,
                "reverb": 0.3,
                "delay": 0.15
            },
            "comp": {
                "instrument": "pluck",
                "mode": "arp",
                "from": "C4",
                "volume": 0.5,
                "pan": 0.2,
                "reverb": 0.2
            },
            "pad": {
                "instrument": "pad",
                "mode": "chords",
                "center": "D4",
                "voices": 3,
                "volume": 0.32,
                "pan": 0,
                "reverb": 0.3
            },
            "bass": {
                "instrument": "pluck",
                "mode": "bass",
                "octave": 2,
                "volume": 0.8,
                "gate": 0.85
            },
            "drums": {
                "instrument": "drums",
                "kit": "soft",
                "mode": "drums",
                "volume": 0.85,
                "levels": {
                    "hat": 0.45,
                    "kick": 0.5
                }
            }
        },
        "sections": {
            "intro": {
                "label": "イントロ",
                "chords": "C | G | Am7 | G7",
                "comp": "0:2 1 2 1 2 1 2 1",
                "bass": "R:4 r:2 R:2 5:4 R:4",
                "drums": {
                    "hat": "..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o."
                }
            },
            "A": {
                "chords": "C | G | Am7 | Fmaj7 | C | G | Fmaj7 | G7",
                "lead": "E5:4 G5:4 C6:6 B5:2 | D6:4 B5:4 G5:8 | C6:4 E6:4 A5:4 G5:4 | A5:6 G5:2 E5:8 |\n                        E5:4 G5:4 C6:6 D6:2 | E6:4 D6:4 B5:8 | C6:4 A5:4 G5:4 A5:4 | B5:6 A5:2 G5:8",
                "comp": "0:2 1 2 1 2 1 2 1",
                "bass": "R:4 r:2 R:2 5:4 R:4",
                "drums": {
                    "kick": "x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......",
                    "hat": "..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o."
                }
            },
            "A2": {
                "label": "A'",
                "chords": "C | G | Am7 | Fmaj7 | C | G | Fmaj7 | G7",
                "lead": "E5:4 G5:4 C6:6 B5:2 | D6:4 B5:4 G5:8 | C6:4 E6:4 A5:4 G5:4 | A5:6 G5:2 E5:8 |\n                        E5:4 G5:4 C6:6 D6:2 | E6:4 D6:4 B5:8 | C6:4 A5:4 G5:4 A5:4 | B5:4 D6:4 F6:4 D6:4",
                "bell": "r:16 | r:16 | r:12 E6:2 G6:2 | r:16 | r:16 | r:12 G6:2 E6:2 | r:16 | r:12 D6:2 B5:2",
                "comp": "0:2 1 2 1 2 1 2 1",
                "pad": "hold",
                "bass": "R:4 r:2 R:2 5:4 R:4",
                "drums": {
                    "kick": "x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......|x.....x.x.......",
                    "hat": "..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o."
                }
            },
            "B": {
                "chords": "Fmaj7 | G | Em7 | Am7 | Dm7 | G | C | G7",
                "lead": "A5:4 C6:4 F6:8 | D6:4 B5:4 G5:8 | B5:4 E6:4 G5:4 B5:4 | C6:4 E6:4 A5:8 |\n                       D6:4 F6:4 A5:4 C6:4 | B5:4 D6:4 G5:8 | E6:6 D6:2 C6:8 | B5:4 D6:4 B5:4 G5:4",
                "comp": "0:2 1 2 1 2 1 2 1",
                "pad": "hold",
                "bass": "R:4 r:2 R:2 5:4 R:4",
                "drums": {
                    "kick": "x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....",
                    "hat": "..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o.|..o...o...o...o."
                }
            },
            "C": {
                "chords": "C | Am7 | Fmaj7 | G | C | Am7 | Dm7 | G7",
                "bell": "E5:8 G5:8 | C6:8 A5:8 | A5:8 C6:8 | B5:8 D6:8 | E6:8 G5:8 | E6:8 C6:8 | D6:8 F6:8 | D6:8 B5:8",
                "comp": "0:4 1:4 2:4 1:4",
                "pad": "hold",
                "bass": "R:12 5:4",
                "drums": {
                    "hat": "....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o..."
                }
            }
        },
        "intro": [
            "intro"
        ],
        "loop": [
            "A",
            "A2",
            "B",
            "C"
        ]
    };

    // ひだまりの果樹園（games/fruit-merge の曲の写し）
    songs.orchard = {
        "title": "ひだまりの果樹園",
        "tags": [
            "落ち着いた",
            "かわいい"
        ],
        "genre": "ボサノバ",
        "melody": [
            "lead"
        ],
        "bpm": 92,
        "gain": 0.115,
        "reverb": {
            "seconds": 1.8,
            "tone": 0.45
        },
        "delay": {
            "time": 0.75,
            "feedback": 0.2,
            "tone": 2200,
            "reverb": 0.2
        },
        "humanize": {
            "time": 0.006,
            "velocity": 0.07
        },
        "parts": {
            "lead": {
                "instrument": "marimba",
                "volume": 0.6,
                "pan": -0.1,
                "reverb": 0.3,
                "delay": 0.1
            },
            "bell": {
                "instrument": "bell",
                "volume": 0.3,
                "pan": 0.25,
                "reverb": 0.35,
                "delay": 0.12
            },
            "comp": {
                "instrument": "pluck",
                "mode": "arp",
                "from": "C4",
                "volume": 0.42,
                "pan": 0.2,
                "reverb": 0.2
            },
            "pad": {
                "instrument": "pad",
                "mode": "chords",
                "center": "D4",
                "voices": 3,
                "volume": 0.26,
                "pan": 0,
                "reverb": 0.3
            },
            "bass": {
                "instrument": "pluck",
                "mode": "bass",
                "octave": 2,
                "volume": 0.72,
                "gate": 0.85
            },
            "drums": {
                "instrument": "drums",
                "kit": "soft",
                "mode": "drums",
                "volume": 0.65,
                "levels": {
                    "hat": 0.35,
                    "kick": 0.45,
                    "snare": 0.25
                }
            }
        },
        "sections": {
            "intro": {
                "label": "イントロ",
                "chords": "F | Dm7 | Gm7 | C7",
                "comp": "0:3 1:3 2:2 1:3 2:3 3:2",
                "bass": "R:6 5:2 R:6 5:2",
                "drums": {
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "A": {
                "chords": "F | Dm7 | Gm7 | C7 | F | Dm7 | Bb | C7",
                "lead": "A5:6 C6:2 F6:4 r:4 | F6:6 D6:2 A5:4 r:4 | Bb5:4 D6:4 G6:4 D6:4 | E6:6 C6:2 G5:8 |\n                   C6:6 A5:2 F5:4 A5:4 | D6:6 F6:2 A6:4 F6:4 | D6:4 F6:4 Bb5:4 D6:4 | C6:8 E6:4 G5:4",
                "comp": "0:3 1:3 2:2 1:3 2:3 3:2",
                "pad": "hold",
                "bass": "R:6 5:2 R:6 5:2",
                "drums": {
                    "kick": "x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.",
                    "snare": "...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..",
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "B": {
                "chords": "Bb | Am7 | Gm7 | C7 | Bb | Am7 | Dm7 | Gm7:8 C7:8",
                "lead": "D6:4 F6:4 Bb6:8 | C6:4 E6:4 A6:8 | Bb5:4 D6:4 F6:8 | E6:4 G6:4 C6:8 |\n                     F6:6 D6:2 Bb5:8 | E6:6 C6:2 A5:8 | F6:4 D6:4 A5:4 C6:4 | Bb5:4 D6:4 E6:4 C6:4",
                "comp": "0:3 1:3 2:2 1:3 2:3 3:2",
                "pad": "hold",
                "bass": "R:6 5:2 R:6 5:2",
                "drums": {
                    "kick": "x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.|x.....x.x.....x.",
                    "snare": "...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..|...x..x...x..x..",
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "C": {
                "chords": "F | Dm7 | Gm7 | C7 | F | Dm7 | Bb | C7",
                "bell": "C6:12 A5:4 | D6:12 F6:4 | D6:8 Bb5:8 | C6:12 E6:4 | F6:12 C6:4 | A5:8 D6:8 | F6:8 D6:8 | E6:16",
                "comp": "0:4 1:4 2:4 1:4",
                "pad": "hold",
                "bass": "R:12 5:4",
                "drums": {
                    "hat": "....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o..."
                }
            }
        },
        "intro": [
            "intro"
        ],
        "loop": [
            "A",
            "B",
            "A",
            "C"
        ]
    };

    // 玉突きバーの夜（games/billiards の曲の写し）
    songs.breakshot = {
        "title": "玉突きバーの夜",
        "tags": [
            "おしゃれ"
        ],
        "genre": "ゲーム音楽",
        "melody": [
            "lead"
        ],
        "bpm": 96,
        "gain": 0.07,
        "swing": 0.1,
        "swingUnit": 2,
        "reverb": {
            "seconds": 2.4,
            "tone": 0.45
        },
        "delay": {
            "time": 0.75,
            "feedback": 0.25,
            "tone": 2000,
            "reverb": 0.3
        },
        "humanize": {
            "time": 0.006,
            "velocity": 0.08
        },
        "parts": {
            "lead": {
                "instrument": "piano",
                "volume": 0.95,
                "pan": -0.1,
                "decay": 1,
                "brightness": 0.7,
                "reverb": 0.25,
                "delay": 0.1
            },
            "keys": {
                "instrument": "epiano",
                "mode": "chords",
                "center": "E4",
                "voices": 4,
                "volume": 0.42,
                "pan": 0.2,
                "reverb": 0.3
            },
            "pad": {
                "instrument": "pad",
                "mode": "chords",
                "center": "G3",
                "voices": 3,
                "volume": 0.32,
                "cutoff": 900,
                "attack": 1,
                "reverb": 0.5
            },
            "bass": {
                "instrument": "pluck",
                "mode": "bass",
                "octave": 2,
                "volume": 0.85,
                "cutoff": 320,
                "decay": 0.8,
                "gate": 0.9
            },
            "drums": {
                "instrument": "drums",
                "kit": "soft",
                "mode": "drums",
                "volume": 0.65,
                "cutoff": 6000,
                "levels": {
                    "kick": 0.8,
                    "rim": 0.4,
                    "hat": 0.35
                }
            }
        },
        "sections": {
            "intro": {
                "label": "イントロ",
                "chords": "Cmaj7 | Am7 | Dm7 | G7sus4:8 G7:8",
                "keys": "x-----x---x-----",
                "pad": "hold",
                "bass": "R:6 5:2 R:6 5:2"
            },
            "A": {
                "chords": "Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7sus4:8 G7:8",
                "lead": "E5:6 G5:2 E5:4 D5:4 | C5:4 E5:4 A5:6 G5:2 | F5:6 A5:2 F5:4 E5:4 | D5:4 F5:4 B4:4 D5:4 |\n                   G5:6 B5:2 G5:4 E5:4 | C#5:4 E5:4 G5:8 | F5:4 A5:4 D6:8 | C5:8 B4:8",
                "keys": "x-----x---x-----",
                "bass": "R:6 5:2 R:6 5:2",
                "drums": {
                    "kick": "x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......",
                    "rim": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "B": {
                "chords": "Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | A7 | Dm7 | G7",
                "lead": "A5:6 C6:2 A5:4 G5:4 | G5:4 B5:4 G5:8 | F5:6 A5:2 D6:8 | B5:4 D6:4 B5:4 G5:4 |\n                       C6:6 B5:2 G5:8 | C#6:4 A5:4 E5:8 | D5:4 F5:4 A5:8 | B4:4 D5:4 G5:8",
                "keys": "x-----x---x-----",
                "pad": "hold",
                "bass": "R:6 5:2 R:6 5:2",
                "drums": {
                    "kick": "x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......",
                    "rim": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "C": {
                "chords": "Am7 | Dm7 | Em7 | A7 | Dm7 | G7 | Cmaj7 | Cmaj7",
                "lead": "E5:8 C5:8 | D5:8 F5:8 | G5:8 E5:8 | C#5:8 E5:8 | F5:8 D5:8 | B4:8 D5:8 | E5:16 | r:16",
                "keys": "x-------x-------",
                "pad": "hold",
                "bass": "R:16",
                "drums": {
                    "kick": "x...............|x...............|x...............|x...............|x...............|x...............|x...............|x..............."
                }
            },
            "A2": {
                "label": "A'",
                "chords": "Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7",
                "lead": "E5:6 G5:2 E5:4 D5:4 | C5:4 E5:4 A5:6 G5:2 | F5:6 A5:2 F5:4 E5:4 | D5:4 F5:4 B4:4 D5:4 |\n                       G5:6 B5:2 G5:4 E5:4 | C#5:4 E5:4 A5:4 G5:4 | F5:4 A5:4 D6:4 C6:4 | B5:8 D6:8",
                "keys": "x-----x---x-----",
                "pad": "hold",
                "bass": "R:6 5:2 R:6 5:2",
                "drums": {
                    "kick": "x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......|x.......o.......",
                    "rim": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            }
        },
        "intro": [
            "intro"
        ],
        "loop": [
            "A",
            "B",
            "C",
            "A2"
        ]
    };

    // きらめきのかけら（games/match-three の曲の写し）
    songs.jewel = {
        "title": "きらめきのかけら",
        "tags": [
            "明るい",
            "軽快"
        ],
        "genre": "ポップ",
        "melody": [
            "lead"
        ],
        "bpm": 112,
        "gain": 0.113,
        "reverb": {
            "seconds": 1.5,
            "tone": 0.5
        },
        "delay": {
            "time": 0.75,
            "feedback": 0.2,
            "tone": 2600,
            "reverb": 0.2
        },
        "humanize": {
            "time": 0.004,
            "velocity": 0.06
        },
        "parts": {
            "lead": {
                "instrument": "marimba",
                "volume": 0.7,
                "pan": -0.1,
                "reverb": 0.22,
                "delay": 0.1
            },
            "bell": {
                "instrument": "bell",
                "volume": 0.32,
                "pan": 0.25,
                "reverb": 0.3,
                "delay": 0.15
            },
            "comp": {
                "instrument": "epiano",
                "mode": "chords",
                "center": "C4",
                "voices": 3,
                "volume": 0.3,
                "pan": 0.2,
                "reverb": 0.2
            },
            "pad": {
                "instrument": "pad",
                "mode": "chords",
                "center": "D4",
                "voices": 3,
                "volume": 0.28,
                "pan": 0,
                "reverb": 0.3
            },
            "bass": {
                "instrument": "pluck",
                "mode": "bass",
                "octave": 2,
                "volume": 0.72,
                "gate": 0.85
            },
            "drums": {
                "instrument": "drums",
                "kit": "soft",
                "mode": "drums",
                "volume": 0.7,
                "levels": {
                    "hat": 0.4,
                    "kick": 0.5,
                    "snare": 0.35
                }
            }
        },
        "sections": {
            "intro": {
                "label": "イントロ",
                "chords": "C | G | Am7 | G7",
                "comp": "x-----o-x---o-o-",
                "bass": "R:6 5:2 R:4 5:4",
                "drums": {
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "A": {
                "chords": "C | G | Am7 | Em7 | F | C | Dm7 | G7",
                "lead": "E5:4 G5:2 E5:2 C6:4 G5:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | C6:4 E6:2 C6:2 A5:4 E5:4 | G5:4 B5:2 D6:2 E6:6 r:2 |\n                   A5:4 C6:2 A5:2 F6:4 C6:4 | E6:4 C6:2 G5:2 E6:4 G6:4 | F6:4 D6:2 A5:2 C6:4 A5:4 | B5:4 D6:2 F6:2 G6:4 D6:2 B5:2",
                "comp": "x-----o-x---o-o-",
                "pad": "hold",
                "bass": "R:6 5:2 R:4 5:4",
                "drums": {
                    "kick": "x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "B": {
                "chords": "Am7 | F | C | G | Am7 | F | Dm7 | G7sus4:8 G7:8",
                "lead": "E6:4 C6:4 A5:4 C6:4 | C6:4 A5:2 F5:2 A5:4 C6:4 | E6:6 D6:2 C6:4 G5:4 | D6:4 B5:4 G5:4 B5:4 |\n                     C6:4 E6:4 G6:4 E6:4 | F6:4 C6:4 A5:4 C6:4 | D6:4 F6:4 A5:4 D6:4 | G6:6 F6:2 D6:4 B5:4",
                "comp": "x-----o-x---o-o-",
                "pad": "hold",
                "bass": "R:6 5:2 R:4 5:4",
                "drums": {
                    "kick": "x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "A2": {
                "label": "A'",
                "chords": "C | G | Am7 | Em7 | F | C | Dm7 | G7",
                "lead": "E5:4 G5:2 E5:2 C6:4 G5:4 | D6:4 B5:2 G5:2 B5:4 D6:4 | C6:4 E6:2 C6:2 A5:4 E5:4 | G5:4 B5:2 D6:2 E6:6 r:2 |\n                   A5:4 C6:2 A5:2 F6:4 C6:4 | E6:4 C6:2 G5:2 E6:4 G6:4 | F6:4 D6:2 A5:2 C6:4 A5:4 | B5:4 D6:2 F6:2 G6:4 D6:2 B5:2",
                "bell": "r:16 | r:12 E6:2 D6:2 | r:16 | r:12 D6:2 B5:2 | r:16 | r:12 C6:2 E6:2 | r:16 | r:12 D6:2 B5:2",
                "comp": "x-----o-x---o-o-",
                "pad": "hold",
                "bass": "R:6 5:2 R:4 5:4",
                "drums": {
                    "kick": "x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......|x.......x.......",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o.|o.o.o.o.o.o.o.o."
                }
            },
            "C": {
                "chords": "C | G | Am7 | Em7 | F | C | Dm7 | G7",
                "bell": "E6:8 C6:8 | D6:12 B5:4 | C6:8 E6:8 | E6:12 B5:4 | A5:8 C6:8 | E6:12 G5:4 | F6:8 D6:8 | B5:8 D6:8",
                "comp": "x-------x-------",
                "pad": "hold",
                "bass": "R:12 5:4",
                "drums": {
                    "hat": "....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o..."
                }
            }
        },
        "intro": [
            "intro"
        ],
        "loop": [
            "A",
            "B",
            "A2",
            "C",
            "A2"
        ]
    };

    // はずむひかり（急ぎ）（games/brick-breaker の曲の写し）
    songs.brisk = {
        "title": "はずむひかり（急ぎ）",
        "tags": [
            "軽快",
            "明るい"
        ],
        "genre": "アーケード・ポップ",
        "melody": [
            "lead"
        ],
        "bpm": 130,
        "gain": 0.137,
        "reverb": {
            "seconds": 1.3,
            "tone": 0.5
        },
        "delay": {
            "time": 0.75,
            "feedback": 0.2,
            "tone": 2400,
            "reverb": 0.2
        },
        "humanize": {
            "time": 0.004,
            "velocity": 0.06
        },
        "parts": {
            "lead": {
                "instrument": "chip",
                "wave": "pulse",
                "duty": 0.25,
                "cutoff": 2800,
                "vibrato": 4,
                "volume": 0.36,
                "pan": -0.05,
                "reverb": 0.2,
                "delay": 0.1
            },
            "bell": {
                "instrument": "bell",
                "volume": 0.34,
                "pan": 0.25,
                "reverb": 0.3,
                "delay": 0.15
            },
            "comp": {
                "instrument": "pluck",
                "mode": "arp",
                "from": "C4",
                "volume": 0.42,
                "pan": 0.2,
                "reverb": 0.2
            },
            "pad": {
                "instrument": "pad",
                "mode": "chords",
                "center": "D4",
                "voices": 3,
                "volume": 0.28,
                "pan": 0,
                "reverb": 0.3
            },
            "bass": {
                "instrument": "synthBass",
                "mode": "bass",
                "octave": 2,
                "wave": "triangle",
                "cutoff": 380,
                "envelope": 0.5,
                "decay": 0.3,
                "sustain": 0.45,
                "release": 0.1,
                "volume": 0.55,
                "gate": 0.85
            },
            "drums": {
                "instrument": "drums",
                "kit": "chip",
                "mode": "drums",
                "volume": 0.7,
                "levels": {
                    "hat": 0.45,
                    "kick": 0.55,
                    "snare": 0.4
                }
            }
        },
        "sections": {
            "intro": {
                "label": "イントロ",
                "chords": "G | Em7 | C | D7",
                "comp": "0:2 1 2 1 3 1 2 1",
                "bass": "R:4 r:2 R:2 5:2 r:2 R+:2 r:2",
                "drums": {
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "A": {
                "chords": "G | Em7 | C | D | G | Em7 | Am7 | D7sus4:8 D7:8",
                "lead": "D6:2 B5:2 G5:2 B5:2 D6:4 r:2 B5:2 | E6:2 D6:2 B5:2 G5:2 E5:4 G5:4 | C6:2 B5:2 G5:2 E5:2 G5:4 C6:4 | D6:2 E6:2 A5:2 F#5:2 A5:4 D6:4 |\n                   B5:4 D6:4 E6:4 D6:2 B5:2 | G5:2 B5:2 E6:4 D6:2 B5:2 G5:4 | A5:4 C6:4 E6:4 C6:2 A5:2 | A5:4 G5:4 F#5:4 A5:2 D6:2",
                "comp": "0:2 1 2 1 3 1 2 1",
                "pad": "hold",
                "bass": "R:4 r:2 R:2 5:2 r:2 R+:2 r:2",
                "drums": {
                    "kick": "x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "B": {
                "chords": "C | D | Bm7 | Em7 | C | D | G/B | Am7:8 D7:8",
                "lead": "E6:4 G5:2 C6:2 E6:8 | D6:4 F#5:2 A5:2 D6:8 | B5:4 D6:4 A5:4 F#5:4 | G5:4 B5:4 E6:8 |\n                     E6:4 D6:2 C6:2 G5:8 | A5:4 D6:4 C6:4 A5:4 | B5:4 D6:4 G5:4 B5:4 | E6:4 C6:4 F#5:4 A5:4",
                "comp": "0:2 1 2 1 3 1 2 1",
                "pad": "hold",
                "bass": "R:4 r:2 R:2 5:2 r:2 R+:2 r:2",
                "drums": {
                    "kick": "x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "A2": {
                "label": "A'",
                "chords": "G | Em7 | C | D | G | Em7 | Am7 | D7sus4:8 D7:8",
                "lead": "D6:2 B5:2 G5:2 B5:2 D6:4 r:2 B5:2 | E6:2 D6:2 B5:2 G5:2 E5:4 G5:4 | C6:2 B5:2 G5:2 E5:2 G5:4 C6:4 | D6:2 E6:2 A5:2 F#5:2 A5:4 D6:4 |\n                   B5:4 D6:4 E6:4 D6:2 B5:2 | G5:2 B5:2 E6:4 D6:2 B5:2 G5:4 | A5:4 C6:4 E6:4 C6:2 A5:2 | A5:4 G5:4 F#5:4 A5:2 D6:2",
                "bell": "r:16 | r:12 G6:2 E6:2 | r:16 | r:12 A5:2 D6:2 | r:16 | r:12 D6:2 B5:2 | r:16 | r:12 E6:2 D6:2",
                "comp": "0:2 1 2 1 3 1 2 1",
                "pad": "hold",
                "bass": "R:4 r:2 R:2 5:2 r:2 R+:2 r:2",
                "drums": {
                    "kick": "x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....|x.......x.x.....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "C": {
                "chords": "G | Em7 | C | D | G | Em7 | Am7 | D7",
                "bell": "B5:8 D6:8 | E6:12 B5:4 | G5:8 C6:8 | A5:12 F#5:4 | D6:8 B5:8 | G5:8 B5:8 | C6:8 E6:8 | A5:12 D6:4",
                "comp": "0:4 2 1 3",
                "pad": "hold",
                "bass": "R:12 5:4",
                "drums": {
                    "hat": "....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o..."
                }
            }
        },
        "intro": [
            "intro"
        ],
        "loop": [
            "A",
            "B",
            "A2",
            "C",
            "A2"
        ]
    };

    // ひやりとスマッシュ（games/air-hockey の曲の写し）
    songs.rink = {
        "title": "ひやりとスマッシュ",
        "tags": [
            "疾走感",
            "クール"
        ],
        "genre": "シンセ・ポップ",
        "melody": [
            "lead"
        ],
        "bpm": 138,
        "gain": 0.137,
        "reverb": {
            "seconds": 1.2,
            "tone": 0.5
        },
        "delay": {
            "time": 0.75,
            "feedback": 0.2,
            "tone": 2400,
            "reverb": 0.2
        },
        "humanize": {
            "time": 0.004,
            "velocity": 0.06
        },
        "parts": {
            "lead": {
                "instrument": "chip",
                "wave": "pulse",
                "duty": 0.25,
                "cutoff": 2800,
                "vibrato": 4,
                "volume": 0.36,
                "pan": -0.05,
                "reverb": 0.2,
                "delay": 0.1
            },
            "bell": {
                "instrument": "bell",
                "volume": 0.34,
                "pan": 0.25,
                "reverb": 0.3,
                "delay": 0.15
            },
            "comp": {
                "instrument": "pluck",
                "mode": "arp",
                "from": "C4",
                "volume": 0.42,
                "pan": 0.2,
                "reverb": 0.2
            },
            "pad": {
                "instrument": "pad",
                "mode": "chords",
                "center": "D4",
                "voices": 3,
                "volume": 0.28,
                "pan": 0,
                "reverb": 0.3
            },
            "bass": {
                "instrument": "synthBass",
                "mode": "bass",
                "octave": 2,
                "wave": "triangle",
                "cutoff": 380,
                "envelope": 0.5,
                "decay": 0.3,
                "sustain": 0.45,
                "release": 0.1,
                "volume": 0.55,
                "gate": 0.85
            },
            "drums": {
                "instrument": "drums",
                "kit": "chip",
                "mode": "drums",
                "volume": 0.7,
                "levels": {
                    "hat": 0.45,
                    "kick": 0.55,
                    "snare": 0.4
                }
            }
        },
        "sections": {
            "intro": {
                "label": "イントロ",
                "chords": "Am | F | C | E7",
                "comp": "0:2 1 2 1 3 1 2 1",
                "bass": "R:2 r:2 R:2 5:2 R+:2 r:2 5:2 r:2",
                "drums": {
                    "hat": "x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o.|x.o.x.o.x.o.x.o."
                }
            },
            "A": {
                "chords": "Am | F | C | G | Am | F | Dm7 | E7",
                "lead": "A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | A5:2 C6:2 F6:4 E6:2 C6:2 A5:4 | G5:2 C6:2 E6:4 G6:2 E6:2 C6:4 | B5:2 D6:2 G6:4 F6:2 D6:2 B5:4 |\n                   A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | A5:4 C6:2 F6:2 A6:4 F6:4 | D6:4 F6:4 A5:4 D6:4 | E6:4 G#5:4 B5:4 E6:4",
                "comp": "0:2 1 2 1 3 1 2 1",
                "pad": "hold",
                "bass": "R:2 r:2 R:2 5:2 R+:2 r:2 5:2 r:2",
                "drums": {
                    "kick": "x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo"
                }
            },
            "B": {
                "chords": "F | G | Em | Am | F | G | C | E7",
                "lead": "C6:4 A5:2 F5:2 C6:8 | D6:4 B5:2 G5:2 D6:8 | E6:4 G5:2 B5:2 E6:8 | C6:4 A5:4 E6:8 |\n                     F6:4 C6:2 A5:2 F6:8 | G6:4 D6:2 B5:2 G6:8 | E6:4 G6:4 C6:4 E6:4 | B5:4 D6:4 G#5:4 B5:4",
                "comp": "0:2 1 2 1 3 1 2 1",
                "pad": "hold",
                "bass": "R:2 r:2 R:2 5:2 R+:2 r:2 5:2 r:2",
                "drums": {
                    "kick": "x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....|x.....x...x.....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo"
                }
            },
            "A2": {
                "label": "A'",
                "chords": "Am | F | C | G | Am | F | Dm7 | E7",
                "lead": "A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | A5:2 C6:2 F6:4 E6:2 C6:2 A5:4 | G5:2 C6:2 E6:4 G6:2 E6:2 C6:4 | B5:2 D6:2 G6:4 F6:2 D6:2 B5:4 |\n                   A5:2 C6:2 E6:4 D6:2 C6:2 A5:4 | A5:4 C6:2 F6:2 A6:4 F6:4 | D6:4 F6:4 A5:4 D6:4 | E6:4 G#5:4 B5:4 E6:4",
                "bell": "r:16 | r:12 C6:2 A5:2 | r:16 | r:12 B5:2 D6:2 | r:16 | r:12 F6:2 C6:2 | r:16 | r:12 B5:2 G#5:2",
                "comp": "0:2 1 2 1 3 1 2 1",
                "pad": "hold",
                "bass": "R:2 r:2 R:2 5:2 R+:2 r:2 5:2 r:2",
                "drums": {
                    "kick": "x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....|x...x...x..x....",
                    "snare": "....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...|....x.......x...",
                    "hat": "x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo|x.o.x.o.x.o.xoxo"
                }
            },
            "C": {
                "chords": "Am | F | C | G | Am | F | Dm7 | E7",
                "bell": "E6:8 C6:8 | A5:12 C6:4 | G5:8 E6:8 | D6:12 B5:4 | C6:8 E6:8 | F6:8 A5:8 | D6:8 F6:8 | E6:12 B5:4",
                "comp": "0:4 2 1 3",
                "pad": "hold",
                "bass": "R:12 5:4",
                "drums": {
                    "hat": "....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o...|....o.......o..."
                }
            }
        },
        "intro": [
            "intro"
        ],
        "loop": [
            "A",
            "B",
            "A2",
            "C",
            "A2"
        ]
    };

    Sound.register('beat-tap', { songs, effects: {
        // 押した音（曲のじゃまをしない小さな打音）
        tick: [{ instrument: { instrument: 'drums', kit: 'soft' }, notes: 'hat:1', volume: 10 ** (-28 / 20) }]
    } });
})();
