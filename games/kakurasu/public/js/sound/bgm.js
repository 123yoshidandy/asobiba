/**
 * カクラスの BGM：数え歌（ト長調・4拍子・軽快）
 * 選んだわけ：行と列の数を足しながら、ひとつずつ塗っていく手触りに合わせて、マリンバの弾む主題に、エレピの刻みと軽いドラムを合わせた。B はハ長調寄りに開け、休憩の C は、マリンバとドラムを抜いて、エレピとベルだけにする
 * ループの最後は D（V）で、頭のト長調に戻る
 */
(function () {
    const A = 'G5:4 B4:2 D5:2 G5:4 F#5:2 D5:2 | E5:4 G5:2 E5:2 B4:4 r:4 | E5:4 G5:2 E5:2 C5:4 E5:2 G5:2 | F#5:4 A5:2 F#5:2 D5:8'
        + ' | B5:4 G5:2 D5:2 B4:4 D5:4 | G5:4 E5:2 B4:2 E5:8 | A5:4 E5:2 C5:2 A4:4 C5:2 E5:2 | F#5:2 A5:2 D6:4 A5:2 F#5:2 D5:4';
    const B = 'C6:4 B5:2 G5:2 E5:4 G5:4 | D6:4 B5:2 G5:2 D5:4 G5:4 | C6:4 A5:2 E5:2 A5:4 C6:4 | A5:4 F#5:2 D5:2 F#5:4 A5:4'
        + ' | E6:4 C6:2 G5:2 E5:4 G5:4 | D6:4 B5:2 G5:2 B5:8 | E6:4 C6:2 A5:2 C6:4 E5:4 | A5:4 C6:2 A5:2 F#5:8';
    const REST = 'r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16 | r:16';

    const CHORDS_A = 'G | Em | C | D | G | Em | Am | D';
    const CHORDS_B = 'C | G/B | Am | D | C | G | Am | D7';

    const BASS = 'R:4 r:2 5:2 R:4 r:2 5:2';
    const BELL = '0:2 r:2 2 r:2 1 r:6';
    const KEYS = 'x---..x---x.....';
    const DRUMS = { kick: 'x.......x.......', hat: 'x.x.x.x.x.x.x.x.' };

    const tallyTime = {
        title: '数え歌',
        tags: ['軽快', '明るい'],
        genre: 'ポップ',
        melody: ['lead'],
        stepsPerBar: 16,
        bpm: 108,
        gain: 0.1,
        reverb: { seconds: 1.2, tone: 0.5 },
        delay: { time: 0.69, feedback: 0.2, tone: 2200, reverb: 0.25 },
        humanize: { time: 0.008, velocity: 0.07 },
        parts: {
            lead: { instrument: 'marimba', volume: 0.62, pan: -0.1, reverb: 0.2, delay: 0.1 },
            keys: { instrument: 'epiano', mode: 'chords', center: 'D4', voices: 3, volume: 0.55, pan: 0.15, reverb: 0.25 },
            bell: { instrument: 'bell', mode: 'arp', from: 'D5', volume: 0.3, pan: 0.3, reverb: 0.4, delay: 0.2 },
            bass: { instrument: 'pluck', mode: 'bass', octave: 2, brightness: 0.3, volume: 0.8, gate: 0.8 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', levels: { hat: 0.5 }, volume: 0.6 }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'G | Em | C | D', keys: KEYS, bass: 'R:16' },
            A: { label: 'A', chords: CHORDS_A, lead: A, keys: KEYS, bass: BASS, drums: DRUMS },
            B: { label: 'B', chords: CHORDS_B, lead: B, keys: KEYS, bass: BASS, bell: BELL, drums: DRUMS },
            // 休憩：マリンバ・ベース・ドラムを抜き、エレピとベルだけ
            C: { label: 'C', chords: CHORDS_A, lead: REST, keys: KEYS, bell: '0:4 2:4 1:4 2:4' }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'C', 'A']
    };

    Sound.register('kakurasu', { songs: { tallyTime } });
})();
