/**
 * コントラクトラミーの BGM：七つの課題（ニ短調寄りのドリア・3拍子で、腰を据えて揺れる）
 * 選んだわけ：回を重ねて課題が少しずつ難しくなる、長めで考えるゲームなので、ギターの分散和音の上でクラリネットがゆったり歌うワルツにした
 */
(function () {
    const { repeat } = Sound;

    const THEME = `D5:4 F5:4 A5:4 | G5:8 E5:4 | F5:4 A5:4 C6:4 | B5:8 G5:4 |
                   A5:4 F5:4 D5:4 | E5:4 G5:4 B5:4 | A5:8 F5:4 | D5:12`;
    const CHORDS_A = 'Dm | C | F | G | Dm | Em | F | Dm';
    const COMP = '0:4 1 2';
    const BASS = 'R:12';
    const BRUSH = { hat: repeat('....o...o...', 8, '|') };

    const song = {
        title: '七つの課題',
        tags: ['落ち着き', 'ワルツ'],
        genre: 'クラシック',
        melody: ['lead'],
        bpm: 126,
        stepsPerBar: 12,
        swing: 0,
        gain: 0.14,
        reverb: { seconds: 2.0, tone: 0.45 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'clarinet', volume: 0.66, pan: -0.1, reverb: 0.25 },
            bell: { instrument: 'bell', volume: 0.55, pan: 0.25, reverb: 0.35 },
            comp: { instrument: 'guitar', mode: 'arp', from: 'D4', volume: 0.6, pan: 0.18, reverb: 0.25 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 280, envelope: 0.5, decay: 0.5, sustain: 0.5, release: 0.1, volume: 0.48, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 0.8, levels: { hat: 0.4 } }
        },
        sections: {
            intro: { label: 'イントロ', chords: 'Dm | C | Dm | C', comp: COMP, bass: BASS },
            A: { chords: CHORDS_A, lead: THEME, comp: COMP, bass: BASS, drums: BRUSH },
            B: {
                chords: 'Bb | C | F | Dm | Bb | C | A7 | A7',
                lead: `D5:8 F5:4 | E5:8 G5:4 | A5:4 C6:4 A5:4 | F5:8 D5:4 |
                       F5:4 D5:4 Bb4:4 | G5:4 E5:4 C5:4 | E5:8 A5:4 | C#5:12`,
                comp: COMP,
                bass: BASS,
                drums: BRUSH
            },
            C: {
                chords: 'Gm | Dm | C | Dm | Gm | Dm | A7 | Dm',
                bell: `Bb5:8 G5:4 | A5:8 F5:4 | G5:8 E5:4 | F5:12 |
                       D6:8 Bb5:4 | A5:8 D5:4 | E5:8 C#5:4 | D5:12`,
                comp: COMP,
                bass: BASS
            }
        },
        intro: ['intro'],
        loop: ['A', 'B', 'A', 'C']
    };

    Sound.register('contract-rummy', { songs: { 'contract-rummy': song } });
})();
