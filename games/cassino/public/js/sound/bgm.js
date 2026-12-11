/**
 * カシノの BGM：ラウンジのボッサ（イ短調・4拍子で、軽く揺れる）
 * 選んだわけ：昔ながらのカジノのラウンジで札を取り合う雰囲気に、ギターの裏打ちとピアノの主題
 * A は主題、A' はアコーディオンが和音を伸ばして支え、E7 で B へ。B は F から巡って、E7 から A へ戻る
 * 休憩の C はギターを抜き、ビブラフォンがゆっくり歌う
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。拍の頭は和音の構成音に置く
    const THEME_HEAD = `E5:4 A5:2 C6:2 B5:4 A5:4 | A5:4 F5:2 A5:2 D6:4 C6:4 | B5:4 D6:2 B5:2 G5:4 F5:4 | E5:4 G5:2 C6:2 E6:8 |
                        C6:4 A5:2 F5:2 A5:4 C6:4 | D6:4 B5:2 D6:2 F6:4 D6:4 | B5:4 G#5:2 B5:2 D6:4 B5:4`;
    const THEME = `${THEME_HEAD} | A5:8 C6:4 E6:4`;
    // A' の終わり：E7 の上で止まらず、B の F へ上がる
    const THEME_TURN = `${THEME_HEAD} | E6:8 B5:4 G#5:4`;
    const CHORDS_A = 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Bm7b5 | E7 | Am7';
    const CHORDS_A2 = 'Am7 | Dm7 | G7 | Cmaj7 | Fmaj7 | Bm7b5 | E7 | E7';

    // A' のアコーディオン：和音の3度か7度を、低く伸ばす
    const ACCORDION = 'C4:16 | F4:16 | B3:16 | E4:16 | A3:16 | D4:16 | D4:16 | D4:16';

    // ギターの裏打ち（ボサノバのリズム）。ベースは根音と5度
    const COMP = 'x..x..x...x..x..';
    const BASS = 'R:6 5:2 R:6 5:2';
    const BEAT = {
        kick: repeat('x.....x.x.....x.', 8, '|'),
        snare: repeat('x..x..x...x..x..', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const lounge = {
        title: 'ラウンジのボッサ',
        tags: ['おしゃれ', '落ち着いた'],
        genre: 'ボサノバ',
        melody: ['lead'],
        bpm: 108,
        gain: 0.1,
        reverb: { seconds: 1.6, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.16, tone: 2300, reverb: 0.2 },
        humanize: { time: 0.006, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', volume: 0.64, pan: -0.08, decay: 0.7, brightness: 0.8, reverb: 0.2, delay: 0.08 },
            accordion: { instrument: 'accordion', volume: 0.45, pan: 0.3, reverb: 0.25, delay: 0.1 },
            vibes: { instrument: 'vibes', volume: 0.85, pan: 0.15, tremolo: 4, reverb: 0.3, delay: 0.15 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'E4', voices: 3, brightness: 0.55, volume: 0.42, pan: 0.2, reverb: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, sustain: 0.994, release: 0.1, volume: 0.7, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.9, levels: { kick: 0.5, snare: 0.3, hat: 0.4 } }
        },
        sections: {
            // イントロ：ギターとベースと軽いハットだけ。E7 で主題へ
            intro: {
                label: 'イントロ',
                chords: 'Am7 | Dm7 | G7 | E7',
                guitar: COMP,
                bass: BASS,
                drums: { hat: repeat('x.x.x.x.x.x.x.x.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            },
            // A'：アコーディオンが支え、E7 で B へ
            A2: {
                label: "A'",
                chords: CHORDS_A2,
                lead: THEME_TURN,
                accordion: ACCORDION,
                guitar: COMP,
                bass: BASS,
                drums: BEAT
            },
            // B：F から巡って、E7 で A へ戻る
            B: {
                chords: 'Fmaj7 | G | Em7 | Am7 | Dm7 | G7 | Cmaj7 | E7',
                lead: `A5:4 C6:4 E6:4 C6:2 A5:2 | B5:4 D6:4 G6:4 D6:4 | G5:4 B5:4 E6:4 D6:2 B5:2 | C6:4 E6:4 C6:4 A5:4 |
                       D6:4 F6:4 A5:4 C6:4 | B5:4 D6:4 F6:4 D6:4 | E6:4 G5:4 C6:4 B5:4 | B5:4 G#5:4 E6:4 D6:4`,
                guitar: COMP,
                bass: BASS,
                drums: { ...BEAT, hat: repeat('x...x...x...x...', 8, '|') }
            },
            // 休憩：ギターを抜き、ビブラフォンがゆっくり歌う。ハットだけ
            C: {
                chords: 'Fmaj7 | Em7 | Dm7 | G7 | Cmaj7 | Am7 | Bm7b5 | E7',
                vibes: `A5:8 C6:8 | G5:8 B5:8 | F5:8 A5:8 | D6:8 B5:8 | E5:8 G5:8 | C6:8 E6:8 | D6:8 F5:8 | G#5:8 B5:8`,
                guitar: 'x...............',
                bass: 'R:16',
                drums: { hat: repeat('x...x...x...x...', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C', 'A', 'A2']
    };

    Sound.register('cassino', { songs: { lounge } });
})();
