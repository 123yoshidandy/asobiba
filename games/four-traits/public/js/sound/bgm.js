/**
 * よつぞろえの BGM：指物師の午後（ト長調の、ゆったりした軽いスウィング）
 * 選んだわけ：木の駒の形を見比べながら、次に渡す1個を考えるゲーム。手元の仕事を進める工房のように、急がず、拍のはっきりした曲にする
 * ヴィブラフォンが主題を歌い、エレピが裏拍で和音を置く。B はハ長調の和音から始まって少し広がり、休憩はマリンバの分散和音だけになる
 */
(function () {
    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const THEME = `B4:4 D5:4 G5:6 D5:2 | E5:4 G5:4 B5:6 G5:2 | E5:2 G5:2 C6:4 G5:4 E5:4 | F#5:4 A5:4 D5:8 |
                   D5:4 G5:4 B5:4 G5:4 | B5:6 G5:2 E5:8 | C5:4 E5:4 A5:6 E5:2 | F#5:4 D5:4 A4:8`;

    const CHORDS_B = 'C | G | Am | Em | C | G | Am | D';
    const SONG_B = `E5:6 G5:2 C6:8 | D5:6 G5:2 B5:8 | C5:4 E5:4 A5:8 | B4:4 E5:4 G5:8 |
                    G5:4 E5:4 C6:8 | B5:4 G5:4 D5:8 | A5:4 C6:4 E5:8 | F#5:4 A5:4 D6:8`;

    const COMP = '..x-..x-..x-..x-';
    const ARP = '0:2 1:2 2:2 3:2 2:2 1:2 0:2 2:2';
    const BASS = 'R:4 5:4 r:4 5:2 3:2';
    const DRUMS = { kick: 'x.......x.......', rim: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

    const workshop = {
        title: '指物師の午後',
        tags: ['落ち着いた', 'おしゃれ'],
        genre: 'スウィング',
        melody: ['lead'],
        bpm: 92,
        swing: 0.12,
        swingUnit: 1,
        gain: 0.1,
        reverb: { seconds: 1.4, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2200, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'vibes', volume: 0.6, pan: 0.05, reverb: 0.3, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.36, pan: -0.25, reverb: 0.2 },
            mar: { instrument: 'marimba', mode: 'arp', from: 'G3', volume: 0.28, pan: 0.3, reverb: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.35, sustain: 0.99, release: 0.1, volume: 0.75, gate: 0.75 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.5, cutoff: 6500, levels: { rim: 0.4, kick: 0.45, hat: 0.25 } }
        },
        sections: {
            intro: {
                label: 'イントロ',
                chords: 'G | Em | C | D',
                keys: COMP,
                bass: BASS
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                bass: BASS,
                drums: DRUMS
            },
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME,
                keys: COMP,
                mar: ARP,
                bass: BASS,
                drums: DRUMS
            },
            B: {
                chords: CHORDS_B,
                lead: SONG_B,
                keys: COMP,
                mar: ARP,
                bass: BASS,
                drums: DRUMS
            },
            C: {
                label: '休憩',
                chords: 'Am | Em | C | D | Am | Em | C | D',
                mar: ARP,
                keys: 'hold',
                bass: 'R:16'
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('four-traits', { songs: { workshop } });
})();
