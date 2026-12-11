/**
 * ヨテの BGM：サバンナの昼下がり（ト長調。マリンバが歌い、はじく弦が和音を転がす、明るく軽やかな西アフリカ風のフォーク）
 * 選んだわけ：西アフリカで遊ばれてきた盤なので、木の実の殻を置くような、乾いて弾む音の曲。主題は五音階を中心に、跳ねるように
 * マリンバが主題を歌い、はじく弦（コラのつもり）が分散和音を刻み、小さな太鼓が拍を支える。A' は弦が薄く敷き、B で下属調（ハ長調）へ寄り道する
 * 休憩の C は、太鼓とマリンバを抜き、ベルがひとりで歌う。最後は D（属和音）で A の頭のトへ戻る
 */
(function () {
    const { repeat } = Sound;

    // A の主題（G | Em | C | D | G | Em | Am | D）。長い音は和音の音にする
    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const THEME = `D5:4 B4:2 D5:2 G5:6 D5:2 | E5:4 G5:4 B5:4 G5:2 E5:2 | E5:6 G5:2 C6:4 G5:4 | A5:4 F#5:4 D5:4 F#5:4 |
                   G5:4 D5:4 B4:4 D5:4 | E5:4 B4:4 G4:4 B4:4 | C5:4 E5:4 A5:6 E5:2 | F#5:4 A5:4 D6:6 A5:2`;
    // A' の終わり：下りて、B の頭のハへ向かう
    const THEME_TURN = `D5:4 B4:2 D5:2 G5:6 D5:2 | E5:4 G5:4 B5:4 G5:2 E5:2 | E5:6 G5:2 C6:4 G5:4 | A5:4 F#5:4 D5:4 F#5:4 |
                        G5:4 D5:4 B4:4 D5:4 | E5:4 B4:4 G4:4 B4:4 | C5:4 E5:4 A5:6 E5:2 | A5:4 F#5:4 D5:4 A4:4`;

    // B：ハ長調へ寄り道する。D のまま、A の頭（ト）へ戻る
    const CHORDS_B = 'C | G | Am | D | C | G | D | D';
    const SONG_B = `G5:6 E5:2 C5:4 E5:4 | D5:4 G5:4 B5:6 G5:2 | A5:4 E5:4 C5:4 E5:4 | F#5:6 A5:2 D6:4 A5:4 |
                    E5:4 G5:4 C6:4 G5:4 | B5:4 G5:4 D5:4 B4:4 | A4:4 D5:4 F#5:4 A5:4 | D6:8 A5:4 F#5:4`;

    // 休憩：ベルがひとりで歌う。太鼓とマリンバを抜く
    const CHORDS_C = 'G | G | Em | Em | C | C | D | D';
    const BELL_C = `D6:8 B5:8 | G5:8 B5:8 | E6:8 B5:8 | G5:16 |
                    E5:8 G5:8 | C6:8 G5:8 | A5:8 F#5:8 | D5:12 r:4`;

    // はじく弦は、和音の音を8分で転がす。ギターは、控えめにかき鳴らす
    const STRUM = 'x-------x---x---';
    const ARP = '0:2 2:2 1:2 3:2 2:2 1:2 3:2 1:2';
    const BASS = 'R:4 r:2 R:2 5:4 r:2 R:2';
    // 小さな太鼓：低い音と、縁を打つ音。跳ねるリズム
    const DRUMS = { kick: 'x.....x...x.....', rim: '..x...x...x...x.' };

    const savanna = {
        title: 'サバンナの昼下がり',
        tags: ['軽快'],
        genre: 'ワールド',
        melody: ['lead'],
        bpm: 104,
        gain: 0.117,
        reverb: { seconds: 1.8, tone: 0.55 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.6, pan: 0.05, reverb: 0.25, delay: 0.12 },
            bell: { instrument: 'bell', volume: 0.4, pan: 0.2, reverb: 0.4, delay: 0.2 },
            kora: { instrument: 'pluck', mode: 'arp', from: 'G3', brightness: 0.6, volume: 0.5, pan: -0.28, reverb: 0.3, delay: 0.1 },
            guitar: { instrument: 'guitar', mode: 'chords', center: 'D4', voices: 3, strum: 0.02, brightness: 0.5, gate: 0.5, volume: 0.38, pan: 0.25, reverb: 0.2 },
            strings: { instrument: 'strings', mode: 'chords', center: 'C4', voices: 3, volume: 0.4, pan: -0.15, attack: 0.5, release: 0.8, brightness: 0.55, reverb: 0.4 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.994, release: 0.08, volume: 0.9, gate: 0.7 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.7, cutoff: 8000, levels: { rim: 0.45, kick: 0.6 } }
        },
        sections: {
            // イントロ：はじく弦から、ベースが入る。D（属和音）で終えて、A のトへ
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                kora: ARP,
                guitar: STRUM,
                bass: { pattern: `r:16 | r:16 | ${BASS} | ${BASS}` }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                kora: ARP,
                guitar: STRUM,
                bass: BASS,
                drums: DRUMS
            },
            // A'：弦が薄く敷く。終わりで B へ向かう
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                kora: ARP,
                guitar: STRUM,
                strings: 'hold',
                bass: BASS,
                drums: DRUMS
            },
            // B：ハ長調へ寄り道する。太鼓を増やす
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                kora: ARP,
                guitar: STRUM,
                strings: 'hold',
                bass: BASS,
                drums: { kick: repeat('x.....x...x.x...', 8, '|'), rim: DRUMS.rim }
            },
            // 休憩：ベルがひとりで歌う。ギターは小節に1つ
            C: {
                label: '休憩',
                chords: CHORDS_C,
                bell: BELL_C,
                kora: ARP,
                guitar: 'x---------------',
                strings: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('yote', { songs: { savanna } });
})();
