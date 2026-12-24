import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeLog, decodeLog } from '../public/js/race-adapter.js';
import { TICKS_PER_SECOND, applyCommand, createGame, tick } from '../public/js/game.js';
import { cos, hypot, sin } from '../public/js/exact-math.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings, mergeDiff } from '../public/js/solo-race/solo-race.js';
import { SoloRaceSession } from '../public/js/solo-race/solo-race-screen.js';

const settings = (overrides = {}) => ({ minutes: 2, ...overrides });

// CPU の手（6 刻みずつ）で steps 手進めたゲーム
function cpuGame(seed, steps, level = 'normal', config = settings()) {
    const game = adapter.create({ seed, settings: config });
    const random = createSeededRandom(seed + 7);
    for (let i = 0; i < steps; i++) if (adapter.cpu.step(game, { level, random }) === false) break;
    return game;
}

// フリッパーを一定の間隔で上げ下げするだけの遊び（物理の指紋用。操作は applyCommand に通す）
function pattern(seed, ticks) {
    const game = createGame(seed);
    applyCommand(game, { type: 'plunger', down: true });
    for (let i = 0; i < 80; i++) tick(game);
    applyCommand(game, { type: 'plunger', down: false });
    let left = false;
    let right = false;
    const marks = [];
    for (let i = 1; i <= ticks && game.phase !== 'over'; i++) {
        if (i % 37 === 0) { left = !left; applyCommand(game, { type: 'flipper', side: 'left', down: left }); }
        if (i % 53 === 0) { right = !right; applyCommand(game, { type: 'flipper', side: 'right', down: right }); }
        if (game.phase === 'ready' && !game.charging && i % 11 === 0) applyCommand(game, { type: 'plunger', down: true });
        if (game.phase === 'ready' && game.charging && game.chargeTicks > 30) applyCommand(game, { type: 'plunger', down: false });
        tick(game);
        if (i % 4000 === 0) marks.push(`${game.score}:${game.world.ball.x}:${game.world.ball.y}`);
    }
    return { game, marks };
}

describe('オンライン（同じシードで制限時間のあいだの得点を競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 2, table: 'classic', cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 3 }, definition.settings.defaults())).toEqual({ minutes: 3, table: 'classic', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('同じシードなら同じ打ち出し、違うシードなら違う打ち出し', () => {
        const launch = (seed) => {
            const game = adapter.create({ seed, settings: settings() });
            applyCommand(game, { type: 'plunger', down: true });
            for (let i = 0; i < 90; i++) tick(game);
            applyCommand(game, { type: 'plunger', down: false });
            return game.world.ball.vx;
        };
        expect(launch(5)).toBe(launch(5));
        expect(new Set([1, 2, 3, 4, 5].map(launch)).size).toBeGreaterThan(1);
    });

    describe('どのエンジンでも同じ値になる物理（端末とサーバーで再生がずれないように）', () => {
        it('自前の sin・cos は Math のものと 1e-13 以内で合い、hypot は平方根の式と同じ', () => {
            for (let i = -3000; i < 3000; i++) {
                const x = i * 0.0137;
                expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-13);
                expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-13);
            }
            expect(hypot(3, 4)).toBe(5);
            expect(sin(0)).toBe(0);
            expect(cos(0)).toBe(1);
        });

        it('決まった遊びの結果が、V8 と JavaScriptCore（Safari）で確かめた値と同じ', () => {
            // 値は、同じ操作列を Node（V8）と jsc（JavaScriptCore）で再生して、ビットまで同じだったもの。物理を直したら、ここも直す
            const expected = {
                1: { tick: 3709, score: 2330, marks: [] },
                2: { tick: 4444, score: 3010, marks: ['3000:159.2826713369313:378.1191003478207'] },
                3: { tick: 5044, score: 2690, marks: ['2160:211.00810084302185:130.71889243727028'] }
            };
            for (const seed of [1, 2, 3]) {
                const { game, marks } = pattern(seed, 24000);
                expect({ tick: game.tick, score: game.score, marks, phase: game.phase }).toEqual({ ...expected[seed], phase: 'over' });
            }
        });
    });

    describe('記録の文字', () => {
        it('操作と行き来できる（左右のフリッパー・スプリング・時間の印）。書き方は一通りだけ', () => {
            const entries = [
                { t: 0, type: 'flipper', side: 'left', down: true }, { t: 1, type: 'flipper', side: 'left', down: false },
                { t: 36, type: 'flipper', side: 'right', down: true }, { t: 37, type: 'flipper', side: 'right', down: false },
                { t: 40, type: 'plunger', down: true }, { t: 41, type: 'plunger', down: false }, { t: 42, type: 'plunger', cancel: true }, { t: 5000, type: 'sync' }
            ];
            const text = encodeLog(entries);
            expect(text).toBe('0A1BzC1D3E1F1G3tqS');
            expect(decodeLog(text)).toEqual(entries);
        });

        it('文字を操作に戻して、同じ文字になる', () => {
            const game = cpuGame(3, 600);
            const text = adapter.logOf(game);
            expect(text.length).toBeGreaterThan(50);
            expect(encodeLog(decodeLog(text))).toBe(text);
            expect(decodeLog(text).at(-1).t).toBe(game.tick);
        });

        it('おかしな文字は断る', () => {
            const bad = ['x', '1', 'A1', '1H', '01A', '1A ', 'a', '1a', 'S5', '1-A', '1AA1'];
            const rejected = bad.filter((text) => { try { decodeLog(text); return false; } catch { return true; } });
            expect(rejected).toEqual(bad);
            expect(() => decodeLog(5)).toThrow();
            expect(() => decodeLog(['1A'])).toThrow();
        });
    });

    describe('再生', () => {
        it('端末の局面と同じ結果になる。続きは、前の記録の頭に足されるだけ', () => {
            const game = cpuGame(7, 900);
            const first = adapter.logOf(game);
            const again = adapter.replay({ seed: 7, settings: settings(), log: first });
            expect(adapter.measure(again)).toEqual(adapter.measure(game));
            expect(again.tick).toBe(game.tick);
            expect(JSON.stringify(again.world.ball)).toBe(JSON.stringify(game.world.ball));
            const random = createSeededRandom(1);
            for (let i = 0; i < 200; i++) adapter.cpu.step(again, { level: 'normal', random });
            expect(adapter.logOf(again).startsWith(first)).toBe(true);
            const later = adapter.replay({ seed: 7, settings: settings(), log: adapter.logOf(again) });
            expect(adapter.measure(later)).toEqual(adapter.measure(again));
            expect(JSON.stringify(later.world.ball)).toBe(JSON.stringify(again.world.ball));
        });

        it('最後の操作の刻みの操作も入る（続きの局面が、サーバーの再生と同じになる）', () => {
            const game = adapter.create({ seed: 2, settings: settings() });
            for (let i = 0; i < 30; i++) tick(game);
            applyCommand(game, { type: 'plunger', down: true });   // 30 刻み目に、スプリングを引き始める（このあと刻みを進めない）
            const log = adapter.logOf(game);
            expect(decodeLog(log).at(-1)).toEqual({ t: 30, type: 'plunger', down: true });
            const again = adapter.replay({ seed: 2, settings: settings(), log });
            expect(again.charging).toBe(true);
            expect(again.tick).toBe(30);
        });

        it('操作のない間の進みも、記録に入る（時間の印を取ると、最後の操作の時刻までしか進まない）', () => {
            const game = adapter.create({ seed: 2, settings: settings() });
            applyCommand(game, { type: 'plunger', down: true });
            for (let i = 0; i < 100; i++) tick(game);
            const log = adapter.logOf(game);
            expect(decodeLog(log).at(-1)).toEqual({ t: 100, type: 'sync' });
            expect(adapter.replay({ seed: 2, settings: settings(), log }).tick).toBe(100);
            expect(adapter.logOf(game)).toBe(log);   // 進んでいなければ、増えない
            expect(adapter.replay({ seed: 2, settings: settings(), log: encodeLog(decodeLog(log).slice(0, -1)) }).tick).toBe(0);
        });

        it('効かない操作・ゲームが終わったあとの操作・制限時間より長い記録は断る', () => {
            const limit = 2 * 60 * TICKS_PER_SECOND;
            // 引いていないスプリングを離す・上げたままのフリッパーをまた上げる
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: 1, type: 'plunger', down: false }]) })).toThrow();
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: 1, type: 'flipper', side: 'left', down: false }]) })).toThrow();
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: 1, type: 'flipper', side: 'left', down: true }, { t: 2, type: 'flipper', side: 'left', down: true }]) })).toThrow();
            const over = cpuGame(1, 9000, 'easy', settings({ minutes: 3 }));
            if (over.phase === 'over') {
                const text = adapter.logOf(over);
                expect(() => adapter.replay({ seed: 1, settings: settings({ minutes: 3 }), log: `${text}0A` })).toThrow();
            }
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: limit + 241, type: 'sync' }]) })).toThrow();
            expect(adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: limit + 240, type: 'sync' }]) }).tick).toBe(limit + 240);
        });

        it('切ってよい位置は、操作の区切り', () => {
            const text = adapter.logOf(cpuGame(4, 400));
            for (const to of [10, 33, 101]) {
                const cut = adapter.logBoundary(text, 0, to);
                expect(cut).toBeLessThanOrEqual(to);
                expect(cut).toBeGreaterThan(to - 8);
                expect(() => decodeLog(text.slice(0, cut))).not.toThrow();
            }
            expect(adapter.logBoundary('1', 0, 1)).toBe(0);
        });
    });

    it('結果：点・終わったか・残りのボール・倍率。formatMeasure', () => {
        expect(adapter.measure(adapter.create({ seed: 1, settings: settings() }))).toEqual({ score: 0, done: false, cleared: false, balls: 3, multiplier: 1, seconds: 0 });
        const { game } = pattern(1, 24000);
        expect(adapter.measure(game)).toMatchObject({ done: true, balls: 0 });
        expect(formatMeasure({ score: 12345, balls: 2 })).toBe('12,345点 ボール2');
    });

    it('順位は得点の高い順。記録は差分でも受け付ける。続きでない差分・書き直しは断る', () => {
        const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: settings(), random: () => 12345 / 2 ** 32, now: 0 });
        const seed = game.seed;
        const good = adapter.logOf(cpuGame(seed, 1200, 'strong'));
        const weak = adapter.logOf(cpuGame(seed, 20, 'easy'));
        const off = adapter.logOf(adapter.create({ seed, settings: settings() }));
        const half = adapter.logBoundary(good, 0, Math.floor(good.length / 2));
        const first = checkSoloRaceCommand(adapter, game, 0, { type: 'progress', from: 0, add: good.slice(0, half) }, 5000);
        expect(first.ok).toBe(true);
        applySoloRaceCommand(game, 0, first);
        const at = (command) => checkSoloRaceCommand(adapter, game, 0, command, 5500).ok;
        expect(at({ type: 'progress', from: good.length + 3, add: 'A' })).toBe(false);
        expect(at({ type: 'progress', from: 0, add: `1${good.slice(1)}` })).toBe(false);
        expect(at({ type: 'progress', from: half, add: `${good.slice(half)}1B` })).toBe(false);
        const second = checkSoloRaceCommand(adapter, game, 0, { type: 'finish', from: half, add: good.slice(half) }, 6000);
        expect(second.ok).toBe(true);
        applySoloRaceCommand(game, 0, second);
        applySoloRaceCommand(game, 1, checkSoloRaceCommand(adapter, game, 1, { type: 'finish', log: weak }, 7000));
        applySoloRaceCommand(game, 2, checkSoloRaceCommand(adapter, game, 2, { type: 'finish', log: off }, 8000));
        expect(game.phase).toBe('end');
        expect(standings(game, adapter.order).map(r => r.seat)[0]).toBe(0);
        expect(game.players[2].measure.score).toBe(0);
        expect(game.players[0].log).toBe(good);
        expect(mergeDiff(good, good.length, '')).toBe(good);
    });

    describe('CPU', () => {
        const total = (level) => [1, 2, 3, 4].reduce((sum, seed) => sum + adapter.measure(cpuGame(seed, 2400, level)).score, 0);

        it('つよいほど、同じ時間（2 分）の終わりの得点が高い', () => {
            const [strong, normal, easy] = [total('strong'), total('normal'), total('easy')];
            expect(strong).toBeGreaterThan(normal);
            expect(normal).toBeGreaterThan(easy);
        });

        it('1手は 6 刻み（0.05 秒）。終わったら false を返して止まる', () => {
            const game = adapter.create({ seed: 3, settings: settings() });
            adapter.cpu.step(game, { level: 'strong', random: createSeededRandom(1) });
            expect(game.tick).toBe(6);
            expect(adapter.cpu.msPerStep('normal')).toBe(50);
            const over = pattern(1, 24000).game;
            expect(over.phase).toBe('over');
            expect(adapter.cpu.step(over, { level: 'strong', random: createSeededRandom(1) })).toBe(false);
        });

        it('始めに予定が決まり、制限時間を越えず、記録の長さも上限に収まる', () => {
            const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'C', isCPU: true }], settings: settings({ minutes: 3, cpuLevel: 'strong' }), random: () => 0.5, now: 0 });
            const plan = game.players[1].plan;
            expect(plan.length).toBeGreaterThan(3);
            expect(plan.at(-1).at).toBeLessThanOrEqual(180000);
            expect(adapter.logOf(cpuGame(game.seed, 3600, 'strong', settings({ minutes: 3 }))).length).toBeLessThan(adapter.maxLogChars);
        });
    });

    describe('差分送り（画面の進め方）', () => {
        // 本物の SoloRaceSession を、ふりの接続（送ったものを覚える）で動かす
        function runSession({ steps }) {
            const sent = [];
            let view = { phase: 'playing', seat: 0, startAt: 0, endsAt: 1e12, deal: { seed: 11, settings: settings() }, players: [{ name: 'A', measure: {}, accepted: 0, finishedAt: null }] };
            const controller = { getView: () => view, send: (command) => { sent.push(command); return true; }, net: { serverNow: () => 1000 } };
            const session = new SoloRaceSession({ adapter, storageKey: 'test.race', onBegin: () => {}, storage: { getItem: () => null, setItem: () => {} } });
            session.attach(controller);
            const random = createSeededRandom(11);
            const play = (n) => { for (let i = 0; i < n; i++) adapter.cpu.step(session.game, { level: 'strong', random }); };
            play(steps);
            return { session, sent, play, setAccepted: (n) => { view = { ...view, players: [{ ...view.players[0], accepted: n }] }; session.view = view; } };
        }

        it('受け付けた長さからの続きだけを送る', () => {
            const { session, sent, play, setAccepted } = runSession({ steps: 300 });
            session.sendLog('progress');
            const full = adapter.logOf(session.game);
            expect(sent[0]).toMatchObject({ type: 'progress', from: 0 });
            expect(sent[0].add).toBe(full);
            setAccepted(full.length);
            play(100);
            session.sendLog('finish');
            expect(sent[1]).toMatchObject({ type: 'finish', from: full.length });
            expect(full + sent[1].add).toBe(adapter.logOf(session.game));
        });

        it('長い分は 12000 字ずつの progress に分け、どの切れ目も操作の区切りで、最後が確定になる', () => {
            const { session, sent } = runSession({ steps: 1 });
            // 操作の記録を直接のばして、24000 字を超える長さにする（実際の遊びでは届かない長さ。分け方だけを見る）
            for (let i = 0; i < 14000; i++) session.game.log.push({ t: i + 1, type: 'flipper', side: i % 2 ? 'left' : 'right', down: true });
            session.game.tick = 14001;
            const full = adapter.logOf(session.game);
            expect(full.length).toBeGreaterThan(24000);
            session.sendLog('finish');
            expect(sent.length).toBeGreaterThanOrEqual(3);
            expect(sent.slice(0, -1).every(command => command.type === 'progress')).toBe(true);
            expect(sent.at(-1).type).toBe('finish');
            let rebuilt = '';
            for (const command of sent) {
                expect(command.from).toBe(rebuilt.length);
                expect(command.add.length).toBeLessThanOrEqual(12000);
                rebuilt += command.add;
                expect(() => decodeLog(rebuilt)).not.toThrow();
            }
            expect(rebuilt).toBe(full);
        });
    });
});
