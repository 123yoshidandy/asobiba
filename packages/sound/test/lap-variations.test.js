import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEngine } from '../tools/lint-songs.mjs';
import { fakeContext } from './fake-audio.js';

const sandbox = {};
const Sound = loadEngine([], sandbox);

// 1小節（bpm 120 なら2秒）のループの曲。主旋律は1小節に1音だけ
function lapSong({ parts, lapVariations }) {
    const song = {
        title: 'テスト',
        bpm: 120,
        parts,
        sections: { A: { chords: 'C', lead: 'C5:16', counter: 'E5:16' } },
        loop: ['A']
    };
    if (lapVariations) song.lapVariations = lapVariations;
    return song;
}

describe('lapVariations の検査', () => {
    it('配列でなければ、組み立てるときに投げる', () => {
        const song = lapSong({ parts: { lead: { instrument: 'piano' } }, lapVariations: { lead: {} } });
        expect(() => Sound.compileSong(song)).toThrow(/lapVariations は配列で書く/);
    });

    it('ないパート・ない楽器があれば、組み立てるときに投げる', () => {
        const noPart = lapSong({ parts: { lead: { instrument: 'piano' } }, lapVariations: [{ noSuch: { volume: 0.5 } }] });
        expect(() => Sound.compileSong(noPart)).toThrow(/ないパートがあります: noSuch/);
        const noInstrument = lapSong({ parts: { lead: { instrument: 'piano' } }, lapVariations: [{ lead: { instrument: 'noSuch' } }] });
        expect(() => Sound.compileSong(noInstrument)).toThrow(/ない楽器があります: noSuch/);
    });

    it('正しい書き方なら、組み立てられる', () => {
        const song = lapSong({
            parts: { lead: { instrument: 'piano' }, counter: { instrument: 'chip', volume: 0 } },
            lapVariations: [{ counter: { volume: 0.5 } }, { lead: { instrument: 'chip' } }]
        });
        expect(() => Sound.compileSong(song)).not.toThrow();
    });
});

// プレイヤーが使うブラウザの部品を、偽物で置く（音は出さない）
function withBrowser(run) {
    const store = new Map();
    const contexts = [];
    Object.assign(sandbox, {
        // エンジンは vm の中で動くので、タイマーもそちらへ渡す（vi.useFakeTimers() のあとに呼べば、偽物が渡る）
        setInterval, clearInterval, setTimeout, clearTimeout,
        window: {
            AudioContext: function () {
                const context = Object.assign(fakeContext(), { state: 'running', destination: {}, resume() {}, suspend() {} });
                contexts.push(context);
                return context;
            }
        },
        document: { hidden: false, addEventListener() {}, removeEventListener() {} },
        navigator: {},
        localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) }
    });
    try {
        return run({ contexts });
    } finally {
        ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'window', 'document', 'navigator', 'localStorage'].forEach(key => delete sandbox[key]);
    }
}

// オシレーターの種類と鳴り始めの時刻を記録する（どの楽器で鳴ったかを見るため）
function recordStarts(context) {
    const starts = [];
    const createOscillator = context.createOscillator.bind(context);
    context.createOscillator = () => {
        const osc = createOscillator();
        const start = osc.start.bind(osc);
        osc.start = (time) => { starts.push({ type: osc.type, time }); start(time); };
        return osc;
    };
    return starts;
}

// フェーダーの音量の変え方を記録する（どの時刻から、どの音量へ変えたかを見るため）
function recordTargets(context) {
    const targets = [];
    const createGain = context.createGain.bind(context);
    context.createGain = () => {
        const gain = createGain();
        const setTargetAtTime = gain.gain.setTargetAtTime.bind(gain.gain);
        gain.gain.setTargetAtTime = (value, at, timeConstant) => {
            targets.push({ value, at, timeConstant });
            setTargetAtTime(value, at, timeConstant);
        };
        return gain;
    };
    return targets;
}

describe('周回ごとの差し替え', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('2周目から主旋律の楽器が変わり、3周目もそのまま鳴る', () => {
        vi.useFakeTimers();
        const song = lapSong({
            parts: { lead: { instrument: 'piano' } },
            lapVariations: [{ lead: { instrument: 'chip' } }]
        });
        // counter の音を消す（lead だけの曲にする）
        song.sections = { A: { chords: 'C', lead: 'C5:16' } };
        Sound.register('lap-test-game', { songs: { test: song } });
        withBrowser(({ contexts }) => {
            const player = Sound.createPlayer({ library: 'lap-test-game' });
            player.unlock();
            const starts = recordStarts(contexts[0]);
            player.playBgm('test');
            expect(player.position().lap).toBe(1);

            // 1周目：ピアノ（sine の倍音）だけが鳴る（再生は currentTime + 0.06 から始まる）
            expect(starts.filter(s => s.time === 0.06).map(s => s.type)).toEqual(expect.arrayContaining(['sine']));
            expect(starts.filter(s => s.time === 0.06).every(s => s.type === 'sine')).toBe(true);
            expect(starts.filter(s => s.time === 2.06)).toEqual([]);

            // 2周目へ進む：チップ（square）に変わる（境目の直前で予約して、音を落とさない）
            contexts[0].currentTime = 2.0;
            vi.advanceTimersByTime(100);
            contexts[0].currentTime = 2.1;
            expect(player.position().lap).toBe(2);
            expect(starts.filter(s => s.time === 2.06).map(s => s.type)).toEqual(['square']);

            // 3周目：最後の指定が残り、チップのまま鳴る
            contexts[0].currentTime = 4.0;
            vi.advanceTimersByTime(100);
            contexts[0].currentTime = 4.1;
            expect(player.position().lap).toBe(3);
            expect(starts.filter(s => s.time === 4.06).map(s => s.type)).toEqual(['square']);

            player.stopBgm();
        });
    });

    it('2周目から対旋律の音量が上がり、境目の時刻からなめらかに変わる', () => {
        vi.useFakeTimers();
        const song = lapSong({
            parts: { lead: { instrument: 'piano', volume: 0.7 }, counter: { instrument: 'chip', volume: 0 } },
            lapVariations: [{ counter: { volume: 0.5 } }]
        });
        Sound.register('lap-volume-game', { songs: { test: song } });
        withBrowser(({ contexts }) => {
            const player = Sound.createPlayer({ library: 'lap-volume-game' });
            player.unlock();
            const targets = recordTargets(contexts[0]);
            player.playBgm('test');
            // 最初の予約の時点で、1周目の終わりまで来ている（折り返し）ので、2周目の境目（2.06秒）への変化がもう入っている
            expect(targets.filter(t => t.value === 0.5 && t.at === 2.06 && t.timeConstant === 0.03)).toHaveLength(1);
            expect(targets.filter(t => t.value === 0.5 && t.at !== 2.06)).toEqual([]);

            // 2周目へ進むと、3周目の境目（4.06秒）への変化も入る（最後の指定が残る）
            contexts[0].currentTime = 2.1;
            vi.advanceTimersByTime(100);
            expect(targets.filter(t => t.value === 0.5 && t.at === 4.06 && t.timeConstant === 0.03)).toHaveLength(1);

            player.stopBgm();
        });
    });

    it('試聴ページの差し替えは、周回をまたいで残る', () => {
        vi.useFakeTimers();
        const song = lapSong({
            parts: { lead: { instrument: 'piano' } },
            lapVariations: [{ lead: { instrument: 'chip' } }]
        });
        song.sections = { A: { chords: 'C', lead: 'C5:16' } };
        Sound.register('lap-override-game', { songs: { test: song } });
        withBrowser(({ contexts }) => {
            const player = Sound.createPlayer({ library: 'lap-override-game' });
            player.unlock();
            const starts = recordStarts(contexts[0]);
            // 主旋律をフルートに差し替えてから流す（1周目はフルートのはず）
            player.setOverrides('test', { lead: { instrument: 'flute' } });
            player.playBgm('test');
            // 2周目へ進む：周回の指定（チップ）が、試聴の差し替えより勝つ（境目の直前で予約して、音を落とさない）
            contexts[0].currentTime = 2.0;
            vi.advanceTimersByTime(100);
            expect(starts.filter(s => s.time === 2.06).map(s => s.type)).toEqual(['square']);
            player.stopBgm();
        });
    });
});
