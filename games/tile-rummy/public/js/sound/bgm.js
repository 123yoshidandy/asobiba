/**
 * ラミーキューブの BGM：夕方の盤面（ハ長調・4拍子で、静かに弾む）
 * 選んだわけ：タイルを並べ替えて組を探す、考える時間が長いゲームなので、ベルの澄んだ音とマリンバの分散和音で、急かさない明るさにした
 * A は主題、A' はベルが答える。B は F から G へ巡って落ち着く。休憩の C はベルだけが歌い、太鼓を抜く
 */
(function () {
    const { repeat } = Sound;

    // A の主題（8小節）。和音の構成音の上で、軽く歌う
    const THEME_HEAD = `E5:4 G5:4 C6:4 G5:4 | A5:6 E5:2 C5:4 E5:4 | F5:4 A5:4 C6:4 A5:4 | G5:6 D5:2 B4:8 |
                        E5:4 G5:4 C6:4 E6:4 | D6:6 C6:2 A5:8 | F5:4 G5:4 A5:4 C6:4`;
    const THEME = `${THEME_HEAD} | B5:4 G5:4 D5:8`;
    // A' の終わり：D から G へ伸ばして、B の F へ
    const THEME_TURN = `${THEME_HEAD} | G5:8 B5:8`;
    const CHORDS_A = 'C | Am | F | G | C | Am | F | G';

    // A' のベル：主題が伸ばしている所に、短く答える
    const BELL_ANSWER = `r:16 | r:8 G5:4 E5:4 | r:16 | r:8 B5:4 D5:4 |
                         r:16 | r:8 E5:4 C5:4 | r:16 | r:12 D5:4`;

    const COMP = '0:2 1 2 1 3 1 2 1';
    const BASS = 'R:6 R:2 5:4 R:4';
    const DRUMS = { kick: repeat('x.........x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') };

    const tileRummy = {
        title: '夕方の盤面',
        tags: ['明るい', '穏やか'],
        genre: 'ポップ',
        melody: ['lead'],
        bpm: 100,
        swing: 0.08,
        swingUnit: 2,
        gain: 0.14,
        reverb: { seconds: 1.8, tone: 0.5 },
        delay: { time: 0.75, feedback: 0.15, tone: 2400, reverb: 0.2 },
        humanize: { time: 0.008, velocity: 0.1 },
        parts: {
            lead: { instrument: 'piano', brightness: 0.7, volume: 0.72, pan: -0.08, reverb: 0.22, delay: 0.08 },
            bell: { instrument: 'bell', volume: 0.7, pan: 0.25, reverb: 0.3, delay: 0.15 },
            comp: { instrument: 'marimba', mode: 'arp', from: 'D4', volume: 0.55, pan: 0.18, reverb: 0.2 },
            bass: { instrument: 'synthBass', mode: 'bass', octave: 2, wave: 'triangle', cutoff: 300, envelope: 0.6, decay: 0.4, sustain: 0.5, release: 0.08, volume: 0.5, gate: 0.85 },
            drums: { instrument: 'drums', kit: 'soft', mode: 'drums', volume: 1, levels: { hat: 0.45, kick: 0.45, snare: 0.4 } }
        },
        sections: {
            // イントロ：マリンバとベースだけ。G で主題へ
            intro: {
                label: 'イントロ',
                chords: 'C | Am | F | G',
                comp: COMP,
                bass: BASS,
                drums: { hat: repeat('..o...o...o...o.', 4, '|') }
            },
            A: {
                chords: CHORDS_A,
                lead: THEME,
                comp: COMP,
                bass: BASS,
                drums: DRUMS
            },
            // A'：ベルが答え、A で伸ばして B へ
            A2: {
                label: "A'",
                chords: CHORDS_A,
                lead: THEME_TURN,
                bell: BELL_ANSWER,
                comp: COMP,
                bass: BASS,
                drums: { ...DRUMS, snare: repeat('................', 7, '|') + '|........o...o.o.' }
            },
            // B：F から G へ巡って、G で落ち着く
            B: {
                chords: 'F | G | Em | Am | Dm | G | C | G',
                lead: `A5:4 C6:4 F6:4 C6:4 | B5:4 D6:4 G6:4 D6:4 | G5:4 B5:4 E6:4 B5:4 | C6:8 A5:4 E5:4 |
                       D5:4 F5:4 A5:4 F5:4 | G5:4 B5:4 D6:4 B5:4 | E5:4 G5:4 C6:8 | D6:8 r:8`,
                comp: '0:2 2 1 2 3 2 1 2',
                bass: BASS,
                drums: { kick: repeat('x.......x.x.....', 8, '|'), hat: repeat('..o...o...o...o.', 8, '|') }
            },
            // 休憩：ピアノを抜き、ベルがゆっくり歌う。太鼓も抜く。G から頭の C へ戻る
            C: {
                chords: 'Am | F | C | G | Am | F | G | G',
                bell: `E5:8 C5:8 | A4:8 C5:8 | G4:8 E5:8 | B4:8 D5:8 |
                       C5:8 A4:8 | A4:8 F4:8 | D5:8 B4:8 | G4:8 B4:4 D5:4`,
                comp: '0:4 2 1 2',
                bass: 'R:16',
                drums: { hat: repeat('......o.......o.', 8, '|') }
            }
        },
        intro: ['intro'],
        loop: ['A', 'A2', 'B', 'C']
    };

    Sound.register('tile-rummy', { songs: { 'tile-rummy': tileRummy } });
})();
