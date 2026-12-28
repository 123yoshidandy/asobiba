import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import { testOnline } from 'test-kit/online.js';
import { createSoloRaceDefinition } from '../src/solo-race-definition.js';
import { extendsLog, cleanMeasure, standings, planCpu, mergeDiff } from '../src/solo-race.js';
import { SoloRaceSession } from '../src/solo-race-screen.js';
import { testSoloRace } from '../testing.js';

// 試すための小さなゲーム：毎手 a か b を選ぶ。そのマスの値（シードと手の番号で決まる）が a なら足され、b なら半分足される。40手で終わる
const random32 = (seed) => {
    let t = (seed + 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const valueAt = (seed, n) => 1 + Math.floor(random32((seed ^ Math.imul(n + 1, 0x9E3779B1)) >>> 0) * 9);
const LIMIT = 40;

const coins = {
    order: 'score',
    settings: {
        defaults: () => ({ minutes: 3 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (![1, 3].includes(minutes)) throw new Error('時間は 1・3 分から選んでください');
            return { minutes };
        }
    },
    timeLimitMs: (settings) => settings.minutes * 60000,
    create: ({ seed }) => ({ seed, log: '', score: 0, next: valueAt(seed, 0) }),
    replay({ seed, settings, log }) {
        const game = coins.create({ seed, settings });
        for (const code of String(log)) {
            if (!coins.play(game, code)) throw new Error(`知らない手: ${code}`);
        }
        return game;
    },
    play(game, code) {
        if (game.log.length >= LIMIT || (code !== 'a' && code !== 'b')) return false;
        const value = valueAt(game.seed, game.log.length);
        game.score += code === 'a' ? value : Math.floor(value / 2);
        game.log += code;
        game.next = valueAt(game.seed, game.log.length);
        return true;
    },
    logOf: (game) => game.log,
    measure: (game) => ({ score: game.score, done: game.log.length >= LIMIT, cleared: game.score >= 150, moves: game.log.length }),
    cpu: {
        step: (game, { level, random }) => coins.play(game, level === 'easy' && random() < 0.5 ? 'b' : 'a'),
        msPerStep: (level) => ({ easy: 3000, normal: 2000, strong: 1000 })[level]
    }
};

const definition = createSoloRaceDefinition({ GameError, adapter: coins });

testOnline({ definition });
testSoloRace({ definition, adapter: coins });

// 差分送りのゲーム（記録は文字列。差分だけを送る）。上限は 30000 字にして、メッセージの上限（差分 12000 字）が下がることも見る
const coinsDiff = { ...coins, diffLog: true, maxLogChars: 30000 };
const diffDefinition = createSoloRaceDefinition({ GameError, adapter: coinsDiff });
testSoloRace({ definition: diffDefinition, adapter: coinsDiff });

describe('solo-race の部品', () => {
    it('記録の続き：文字列も配列も、頭が同じで長いものだけ', () => {
        expect(extendsLog('', 'ab')).toBe(true);
        expect(extendsLog('ab', 'ab')).toBe(true);
        expect(extendsLog('ab', 'ba')).toBe(false);
        expect(extendsLog('ab', ['a', 'b'])).toBe(false);
        expect(extendsLog([{ t: 1 }], [{ t: 1 }, { t: 2 }])).toBe(true);
        expect(extendsLog([{ t: 1 }], [{ t: 2 }])).toBe(false);
        expect(extendsLog([], 'a')).toBe(false);
    });

    it('差分：受け付けた長さからの続きと、重なる分を受け流した続きだけがつながる', () => {
        expect(mergeDiff('ab', 2, 'cd')).toBe('abcd');
        expect(mergeDiff('ab', 0, 'abcd')).toBe('abcd');
        expect(mergeDiff('ab', 1, 'bc')).toBe('abc');
        expect(mergeDiff('ab', 3, 'c')).toBeNull();
        expect(mergeDiff('ab', -1, 'ab')).toBeNull();
        expect(mergeDiff('ab', 0.5, 'ab')).toBeNull();
        expect(mergeDiff('ab', 0, 'ba')).toBeNull();
        expect(mergeDiff('ab', 1, 'xc')).toBeNull();
        expect(mergeDiff('ab', 2, ['c'])).toBeNull();
        expect(mergeDiff([1, 2], 1, [2, 3])).toEqual([1, 2, 3]);
        expect(mergeDiff([1, 2], 2, 'c')).toBeNull();
        expect(mergeDiff('ab', 2, undefined)).toBeNull();
    });

    it('結果は数と真偽値だけを残す（文字列・おかしなキーは配らない）', () => {
        expect(cleanMeasure({ score: 5, done: true, cleared: false, tile: 64, label: '<b>', 'x y': 1, n: NaN })).toEqual({ score: 5, done: true, cleared: false, tile: 64 });
        expect(cleanMeasure(null)).toEqual({ score: 0, done: false, cleared: false });
    });

    it('順位：score は点の高い順（同じ点なら先に届いた順）、clear はクリアした人を早い順に先に', () => {
        const game = {
            phase: 'end', clock: 0,
            players: [
                { isCPU: false, measure: { score: 50, cleared: false }, finishedAt: 100, reachedAt: 90 },
                { isCPU: false, measure: { score: 30, cleared: true }, finishedAt: 200, reachedAt: 200 },
                { isCPU: false, measure: { score: 50, cleared: false }, finishedAt: 50, reachedAt: 40 },
                { isCPU: false, measure: { score: 10, cleared: true }, finishedAt: 150, reachedAt: 150 }
            ]
        };
        expect(standings(game, 'score').map(r => r.seat)).toEqual([2, 0, 1, 3]);
        expect(standings(game, 'clear').map(r => r.seat)).toEqual([3, 1, 2, 0]);
    });

    it('CPU の予定は時刻の順で、制限時間を越えない。つよいほど速く進む', () => {
        const finalAt = (cpuLevel) => {
            const game = { seed: 9, settings: { minutes: 3, cpuLevel }, startAt: 0, endsAt: 180000 };
            let state = 1;
            const plan = planCpu(coins, game, () => ((state = (state * 48271) % 2147483647) / 2147483647));
            plan.forEach((entry, i) => { if (i) expect(entry.at).toBeGreaterThan(plan[i - 1].at); });
            expect(plan.at(-1).at).toBeLessThanOrEqual(180000);
            return plan.at(-1);
        };
        const strong = finalAt('strong');
        const easy = finalAt('easy');
        expect(strong.measure.done).toBe(true);
        expect(strong.at).toBeLessThan(easy.at);
    });

    it('CPU の 1 手が 1 秒より短くても、予定は 1 秒おきに残る（まとめるのは前の項目から 1 秒以内だけ。最後の結果は必ず残す）', () => {
        const quick = { ...coins, cpu: { ...coins.cpu, msPerStep: () => 300 } };
        const game = { seed: 9, settings: { minutes: 3, cpuLevel: 'strong' }, startAt: 0, endsAt: 180000 };
        let state = 1;
        const plan = planCpu(quick, game, () => ((state = (state * 48271) % 2147483647) / 2147483647));
        expect(plan.length).toBeGreaterThan(5);
        plan.slice(0, -2).forEach((entry, i) => expect(plan[i + 1].at - entry.at).toBeGreaterThanOrEqual(1000));
        expect(plan.at(-1).measure.done).toBe(true);
    });

    it('ロビーの設定は、ゲームの検証と CPU の強さをまとめる。だめな設定は GameError', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 3, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 1, cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ minutes: 1, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 7 }, definition.settings.defaults())).toThrow(GameError);
    });
});

describe('抜けた席の扱い', () => {
    it('CPU は引き継がないので leaveEffect は stop', () => {
        expect(definition.leaveEffect).toBe('stop');
    });
});

describe('切断中の送信（#255 N-5）', () => {
    it('戻るまでは送らずに待ち、戻ったら送り残しを送る', () => {
        let ready = false;
        const sent = [];
        const controller = { net: { isReady: () => ready }, send: (command) => { sent.push(command); return true; } };
        const session = new SoloRaceSession({ adapter: { logOf: () => 'abc', measure: () => ({ done: false }) }, storageKey: 'test.race', onBegin: () => {}, storage: null });
        session.controller = controller;
        session.game = {};
        session.view = { phase: 'playing', seat: 0, players: [{ finishedAt: null }], startAt: 0, endsAt: Infinity, deal: { seed: 1 } };
        session.changed();
        session.flush();
        expect(sent).toEqual([]);
        ready = true;
        session.flush();
        session.flush();
        expect(sent).toEqual([{ type: 'progress', log: 'abc' }]);
    });
});

describe('ここで終える', () => {
    it('遊んでいる間だけ確定を1回送る。前の対戦の確認の窓からは送らない', () => {
        const sent = [];
        const session = new SoloRaceSession({ adapter: { logOf: () => 'abc', measure: () => ({ done: false }) }, storageKey: 'test.race', onBegin: () => {}, storage: null });
        session.controller = { send: (command) => { sent.push(command); return true; } };
        session.game = {};
        session.startAt = 0;
        session.view = { phase: 'playing', seat: 0, players: [{ finishedAt: null }], startAt: 0, endsAt: Infinity, deal: { seed: 1 } };
        session.giveUp(123);
        expect(sent).toEqual([]);
        session.giveUp(0);
        session.giveUp(0);
        expect(sent).toEqual([{ type: 'finish', log: 'abc' }]);
        expect(session.canPlay()).toBe(false);
    });
});

describe('終わった局面での再開', () => {
    const open = ({ done, finishedAt = null, phase = 'playing' }) => {
        const now = Date.now();
        const view = { phase, seat: 0, startAt: now - 1000, endsAt: now + 60000, deal: { seed: 1, settings: {} }, players: [{ finishedAt }] };
        const saved = JSON.stringify({ startAt: view.startAt, seed: 1, log: 'abc' });
        const sent = [];
        const session = new SoloRaceSession({
            adapter: { create: () => ({}), replay: () => ({}), logOf: () => 'abc', measure: () => ({ done }) },
            storageKey: 'test.race', onBegin: () => {}, storage: { getItem: () => saved, setItem: () => {} }
        });
        session.attach({ getView: () => view, send: message => { sent.push(message); return true; } });
        session.stop();
        return sent;
    };

    it('確定が届く前に読み込み直したら、開いたときに1回送る', () => {
        expect(open({ done: true })).toEqual([{ type: 'finish', log: 'abc' }]);
    });

    it('途中の局面・確定が届いたあと・対戦が終わったあとは、送らない', () => {
        expect(open({ done: false })).toEqual([]);
        expect(open({ done: true, finishedAt: 1 })).toEqual([]);
        expect(open({ done: true, phase: 'end' })).toEqual([]);
    });
});

describe('端末の保存がいっぱいのとき', () => {
    it('古い途中の記録を残さない', () => {
        const data = new Map([['test.race', '{"log":"a"}']]);
        const storage = { getItem: (k) => data.get(k) ?? null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: (k) => data.delete(k) };
        const session = new SoloRaceSession({ adapter: {}, storageKey: 'test.race', onBegin: () => {}, storage });
        session.write({ log: 'ab' });
        expect(session.load()).toBeNull();
    });
});

describe('端末の保存を断る設定のとき', () => {
    it('参照が例外になる端末でも作れて、保存せずに遊べる', () => {
        const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
        try {
            const sent = [];
            const view = { phase: 'playing', seat: 0, startAt: 0, endsAt: Infinity, deal: { seed: 1, settings: {} }, players: [{ finishedAt: null }] };
            const session = new SoloRaceSession({ adapter: { create: () => ({}), logOf: () => 'abc', measure: () => ({ done: false }) }, storageKey: 'test.race', onBegin: () => {} });
            session.attach({ getView: () => view, send: (command) => { sent.push(command); return true; } });
            session.changed();
            session.flush();
            session.stop();
            expect(session.load()).toBeNull();
            expect(sent).toEqual([{ type: 'progress', log: 'abc' }]);
        } finally {
            if (before) Object.defineProperty(globalThis, 'localStorage', before);
            else delete globalThis.localStorage;
        }
    });
});
