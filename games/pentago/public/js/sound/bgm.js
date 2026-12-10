/**
 * ペンタゴの BGM：小盤がまわる夜の円舞曲（ホ短調の3拍子で、カリンバが歌う）
 * 選んだわけ：盤をくるくる回しながら、先を読む対局。回る動きに合わせて、ゆったりした3拍子にした
 * 3拍子なので stepsPerBar: 12（1小節は16分音符12個）。カリンバが主題を歌い、はじく弦の分散和音が、輪を描くように上下する
 * A' では鈴が合いの手を入れ、B はト長調の側へ回って明るさを足す。休憩の C はフルートが長い音でひとり歌い、B7 でホ短調の頭へ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。拍の頭には和音の音を置く
    const THEME_HEAD = `E5:4 G5:4 B5:4 | C6:6 B5:2 G5:4 | D5:4 G5:4 B5:4 | A5:6 F#5:2 D5:4 |
                        G5:4 B5:4 E6:4 | E6:6 D6:2 C6:4 | A5:4 C6:4 E6:4`;
    const THEME = `${THEME_HEAD} | F#5:4 A5:4 D#6:4`;
    // A' の終わり：B7 から下りて、頭の Em へ向かう
    const THEME_TURN = `${THEME_HEAD} | D#6:4 B5:4 F#5:4`;
    const CHORDS_A = 'Em | C | G | D | Em | C | Am7 | B7';

    // A' の合いの手：主題が伸ばしている小節に、鈴が短く答える
    const ANSWER = 'r:12 | r:8 E6:2 G6:2 | r:12 | r:8 D6:2 F#6:2 | r:12 | r:8 G6:2 E6:2 | r:12 | r:12';

    // B：ト長調の側から、B7sus4 → B7 で頭へ
    const B_CHORDS = 'G | D/F# | Em | Bm | C | Am7 | D | B7sus4:6 B7:6';
    const B_THEME = `B5:6 D6:2 G5:4 | A5:4 D6:4 A5:4 | G5:4 B5:4 E6:4 | D6:6 B5:2 F#5:4 |
                     E5:4 G5:4 C6:4 | E6:6 C6:2 A5:4 | F#5:4 A5:4 D6:4 | E6:6 D#6:6`;

    // 休憩：フルートがひとりで歌う
    const C_CHORDS = 'Em | C | G | D | Em | C | Am7 | B7sus4:6 B7:6';
    const FLUTE_C = 'B5:12 | G5:12 | D6:12 | A5:12 | G5:6 B5:6 | E5:6 G5:6 | C6:12 | F#5:6 D#5:6';

    // 分散和音は、1小節で上がって下りる。ベースは1拍目と2拍目
    const ARP = '0:2 1 2 3 2 1';
    const BASS = 'R:6 5:6';
    const BRUSH = { kick: repeat('x...........', 8, '|'), hat: repeat('....o...o...', 8, '|') };

    const turntable = {
        title: '小盤の円舞曲',
        tags: ['神秘的', '落ち着いた'],
        genre: 'ワルツ',
        melody: ['lead'],
        bpm: 92,
        stepsPerBar: 12,
        gain: 0.13,
        reverb: { seconds: 2.0, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.09 },
        parts: {
            lead: { instrument: 'kalimba', volume: 0.52, pan: -0.06, reverb: 0.3, delay: 0.12 },
            // A' の合いの手
            bell: { instrument: 'bell', volume: 0.32, pan: 0.24, reverb: 0.4, delay: 0.2 },
            // 休憩の C で歌うフルート
            flute: { instrument: 'flute', volume: 0.4, pan: 0.16, breath: 0.06, vibrato: 10, reverb: 0.35, delay: 0.2 },
            comp: { instrument: 'pluck', mode: 'arp', from: 'D4', volume: 0.5, pan: 0.2, brightness: 0.55, reverb: 0.28 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.32, pan: -0.2, attack: 0.6, release: 0.9, brightness: 0.5, reverb: 0.45 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.5, decay: 0.5, sustain: 0.5, release: 0.1, volume: 0.42, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'brush', mode: 'drums', volume: 1.1, cutoff: 8000, levels: { kick: 0.4, hat: 0.45, swish: 0.5 } }
        },
        sections: {
            // イントロ：分散和音と、ベースから。B7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Em | C | Am7 | B7sus4:6 B7:6',
                comp: ARP,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: ARP,
                bass: BASS,
                drums: BRUSH
            },
            // A'：鈴が合いの手を入れ、ストリングスが薄く敷く。B7 から B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: ANSWER,
                comp: ARP,
                strings: 'hold',
                bass: BASS,
                drums: BRUSH
            },
            // B：分散和音をゆっくりにして、ドラムを減らす
            B: {
                chords: B_CHORDS,
                lead: B_THEME,
                comp: '0:4 2 1 3',
                strings: 'hold',
                bass: 'R:12',
                drums: { kick: repeat('x...........', 8, '|') }
            },
            // 休憩：カリンバとドラムを抜き、フルートがひとりで歌う
            C: {
                chords: C_CHORDS,
                flute: FLUTE_C,
                comp: '0:4 1 2',
                strings: 'hold',
                bass: 'R:12'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A2']
    };

    Sound.register('pentago', { songs: { turntable } });
})();
