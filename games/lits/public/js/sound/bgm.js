/**
 * LITS の BGM：テトロの庭（ト長調・4拍子・軽く弾む）
 * 選んだわけ：色とりどりの領域に、形を1つずつはめていく、積み木遊びのようなパズルなので、明るいト長調で、マリンバの短い主題を、エレピの刻みとはじくベースが弾ませる
 * B はホ短調から始めて少し影をつけ、ベルが主題に寄り添う。休憩の C はマリンバとドラムを抜いて、パッドとベルだけにする。最後の A は、ドラムを足して賑やかにする
 * ループの終わりは D（V）で、頭のト長調に戻る
 */
(function () {
    const { repeat } = Sound;

    const A = 'D5:4 G5:4 B5:4 A5:2 G5:2 | A5:4 F#5:4 D5:4 F#5:2 A5:2 | G5:4 E5:4 B4:4 E5:2 G5:2 | E5:4 G5:4 C6:6 B5:2'
        + ' | B5:4 G5:4 D5:4 G5:4 | E5:4 C5:4 G5:4 E5:4 | F#5:4 A5:4 D6:6 C#6:2 | A5:8 F#5:4 D5:2 r:2';
    const A_END = 'D5:4 G5:4 B5:4 A5:2 G5:2 | A5:4 F#5:4 D5:4 F#5:2 A5:2 | G5:4 E5:4 B4:4 E5:2 G5:2 | E5:4 G5:4 C6:6 B5:2'
        + ' | B5:4 G5:4 D5:4 G5:4 | E5:4 C5:4 G5:4 E5:4 | F#5:4 A5:4 D6:6 C#6:2 | B5:6 G5:2 D5:8';
    const B = 'B5:4 G5:4 E5:4 G5:4 | D6:4 B5:4 F#5:4 B5:4 | C6:6 B5:2 G5:4 E5:4 | D5:4 G5:4 B5:8'
        + ' | A5:4 E5:4 C5:4 E5:4 | F#5:6 A5:2 D6:8 | B5:8 G5:4 E5:4 | A5:4 F#5:4 D5:4 r:4';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | D/F# | Em | C | G/B | C | D | D';
    const CHORDS_A2 = 'G | D/F# | Em | C | G/B | C | D | G';
    const CHORDS_B = 'Em | Bm | C | G | Am | D | Em | D';

    const KEYS = 'x..x..x.x..x..x.';
    const BASS = 'R:4 5:2 r:2 R:4 5:4';
    const BELL = '0:2 r:2 2:2 r:2 1:2 r:6';
    const DRUMS = {
        kick: repeat('x.......x.......', 8, '|'),
        snare: repeat('....x.......x...', 8, '|'),
        hat: repeat('x.x.x.x.x.x.x.x.', 8, '|')
    };

    const tetroGarden = {
        title: 'テトロの庭',
        tags: ['明るい', '軽快'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 104,
        gain: 0.09,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.2, tone: 2400, reverb: 0.25 },
        humanize: { time: 0.006, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.85, pan: -0.1, reverb: 0.25, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.58, pan: 0.15, reverb: 0.25 },
            pad: { instrument: 'pad', mode: 'chords', center: 'D4', voices: 3, volume: 0.42, pan: -0.1, attack: 0.8, release: 1.0, reverb: 0.5 },
            bell: { instrument: 'bell', mode: 'arp', from: 'D5', volume: 0.4, pan: 0.3, reverb: 0.5, delay: 0.25 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.95, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.6, cutoff: 3200, levels: { hat: 0.5, snare: 0.5 } }
        },
        sections: {
            // イントロ：エレピの刻みとベースだけで4小節。D（V）で A へ
            intro: { label: 'イントロ', chords: 'G | Em | C | D', keys: KEYS, bass: BASS },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, pad: 'hold', bass: BASS, bell: BELL },
            A2: { label: "A'", chords: CHORDS_A2, lead: A_END, keys: KEYS, bass: BASS, bell: BELL },
            // 休憩：マリンバ・刻み・ベースを抜き、パッドとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, pad: 'hold', bell: '0:4 2:4 1:4 2:4' },
            // 最後の A：ドラムを足す。D でループの頭へ
            A3: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A2', 'C', 'A3']
    };

    Sound.register('lits', { songs: { tetroGarden } });
})();
