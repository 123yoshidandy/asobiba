import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeLog, decodeLog } from '../public/js/race-adapter.js';
import { ULTRA_FRAMES, applyCommand, replay, step } from '../public/js/game.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings, mergeDiff } from '../public/js/solo-race/solo-race.js';
import { SoloRaceSession } from '../public/js/solo-race/solo-race-screen.js';

const settings = () => ({});

// CPU の手（ブロック 1 個ずつ）で steps 手進めたゲーム
function cpuGame(seed, steps, level = 'normal') {
    const game = adapter.create({ seed, settings: settings() });
    const random = createSeededRandom(seed + 7);
    for (let i = 0; i < steps; i++) if (adapter.cpu.step(game, { level, random }) === false) break;
    return game;
}

describe('オンライン（同じシードで 2 分間の得点を競う）の定義', () => {
    it('ロビーの設定は、CPU の強さと、変わった遊び方の 2 つ', () => {
        const off = { invisible: false, penta: false };
        expect(definition.settings.defaults()).toEqual({ cpuLevel: 'normal', ...off });
        expect(definition.settings.validate({ cpuLevel: 'strong' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong', ...off });
        expect(definition.settings.validate({ cpuLevel: 'x' }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal', ...off });
        expect(definition.settings.validate({ penta: true }, definition.settings.defaults())).toEqual({ cpuLevel: 'normal', invisible: false, penta: true });
        // 設定の欄がない古い部屋は、今までの決まり
        expect(definition.settings.validate({ cpuLevel: 'strong' }, { cpuLevel: 'normal' })).toEqual({ cpuLevel: 'strong', ...off });
        expect(() => definition.settings.validate({ cpuLevel: 'strong' }, { cpuLevel: 1 }) && null).not.toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）。制限時間は 2 分と余り', () => {
        expect(definition.minHumans).toBeUndefined();
        expect(adapter.timeLimitMs(settings())).toBe(130000);
    });

    it('同じシードなら同じブロックの並び、違うシードなら違う並び。待ち（3 秒）なしですぐ遊べる', () => {
        const a = adapter.create({ seed: 5, settings: settings() });
        expect(a.phase).toBe('play');
        expect(JSON.stringify(adapter.create({ seed: 5, settings: settings() }).queue)).toBe(JSON.stringify(a.queue));
        expect(JSON.stringify(adapter.create({ seed: 6, settings: settings() }).queue)).not.toBe(JSON.stringify(a.queue));
        expect(a.mode).toBe('ultra');
    });

    describe('記録の文字', () => {
        it('操作と行き来できる（左右・回転・ソフト・ハード・ホールド・時間の印）。書き方は一通りだけ', () => {
            const entries = [
                { t: 0, type: 'move', dir: -1 }, { t: 1, type: 'move', dir: 1 }, { t: 1, type: 'rotate', dir: 1 }, { t: 40, type: 'rotate', dir: -1 },
                { t: 41, type: 'soft', down: true }, { t: 50, type: 'soft', down: false }, { t: 51, type: 'hard' }, { t: 52, type: 'hold' }, { t: 5000, type: 'sync' }
            ];
            const text = encodeLog(entries);
            expect(text).toBe('0L1R0C13W1D9U1H1K3tgS');
            expect(decodeLog(text)).toEqual(entries);
        });

        it('文字を操作に戻して、同じ文字になる', () => {
            const game = cpuGame(3, 60);
            const text = adapter.logOf(game);
            expect(text.length).toBeGreaterThan(100);
            expect(encodeLog(decodeLog(text))).toBe(text);
            expect(decodeLog(text).at(-1).t).toBe(game.frame);
        });

        it('おかしな文字は断る', () => {
            const bad = ['x', '1', 'L1', '1B', '01L', '1L ', 'l', '1l', 'S5', '1-L', '1LL1'];
            const rejected = bad.filter((text) => { try { decodeLog(text); return false; } catch { return true; } });
            expect(rejected).toEqual(bad);
            expect(() => decodeLog(5)).toThrow();
            expect(() => decodeLog(['1L'])).toThrow();
        });
    });

    describe('再生', () => {
        it('端末の局面と同じ結果になる。送ったあとの続きは、前の記録の頭に足されるだけ', () => {
            const game = cpuGame(7, 40);
            const first = adapter.logOf(game);
            const again = adapter.replay({ seed: 7, settings: settings(), log: first });
            expect(adapter.measure(again)).toEqual(adapter.measure(game));
            expect(again.frame).toBe(game.frame);
            expect(JSON.stringify(again.board)).toBe(JSON.stringify(game.board));
            const random = createSeededRandom(1);
            for (let i = 0; i < 10; i++) adapter.cpu.step(again, { level: 'normal', random });
            expect(adapter.logOf(again).startsWith(first)).toBe(true);
            const later = adapter.replay({ seed: 7, settings: settings(), log: adapter.logOf(again) });
            expect(adapter.measure(later)).toEqual(adapter.measure(again));
        });

        it('ゲームの replay（フレームごとの再生）と同じ局面になる', () => {
            const game = cpuGame(9, 50);
            const a = adapter.replay({ seed: 9, settings: settings(), log: adapter.logOf(game) });
            const b = replay(9, 'ultra', game.log.filter(e => e.type !== 'sync'), { countdown: 0, maxFrames: game.frame });
            expect(JSON.stringify([a.board, a.score, a.piece, a.queue])).toBe(JSON.stringify([b.board, b.score, b.piece, b.queue]));
        });

        it('操作のない間の進みも、記録に入る（時間の印を取ると、最後の操作の時刻までしか進まない）', () => {
            const game = adapter.create({ seed: 2, settings: settings() });
            applyCommand(game, { type: 'move', dir: 1 });
            for (let i = 0; i < 100; i++) step(game);
            const log = adapter.logOf(game);
            expect(decodeLog(log).at(-1)).toEqual({ t: 100, type: 'sync' });
            expect(adapter.replay({ seed: 2, settings: settings(), log }).frame).toBe(100);
            expect(adapter.logOf(game)).toBe(log);   // 進んでいなければ、増えない
            const cut = adapter.replay({ seed: 2, settings: settings(), log: encodeLog(decodeLog(log).slice(0, -1)) });
            expect(cut.frame).toBe(0);
        });

        it('2 分より長い記録は断る（余りの 2 秒まで）', () => {
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: ULTRA_FRAMES + 121, type: 'sync' }]) })).toThrow();
            expect(adapter.measure(adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: ULTRA_FRAMES + 120, type: 'sync' }]) })).done).toBe(true);
        });

        it('切ってよい位置は、操作の区切り', () => {
            const text = adapter.logOf(cpuGame(4, 20));
            for (const to of [10, 33, 101]) {
                const cut = adapter.logBoundary(text, 0, to);
                expect(cut).toBeLessThanOrEqual(to);
                expect(cut).toBeGreaterThan(to - 6);
                expect(() => decodeLog(text.slice(0, cut))).not.toThrow();
            }
            expect(adapter.logBoundary('1', 0, 1)).toBe(0);
        });
    });

    it('結果：点・終わったか・2 分遊んだか・消した列・レベル', () => {
        const fresh = adapter.measure(adapter.create({ seed: 1, settings: settings() }));
        expect(fresh).toEqual({ score: 0, done: false, cleared: false, lines: 0, level: 1, seconds: 0 });
        const full = adapter.measure(cpuGame(2, 400, 'strong'));
        expect(full).toMatchObject({ done: true, cleared: true, seconds: 120 });
        expect(full.score).toBeGreaterThan(0);
        expect(formatMeasure({ score: 12345, lines: 20 })).toBe('12,345点 20列');
    });

    it('順位は得点の高い順。記録は差分でも受け付ける。続きでない差分・書き直しは断る', () => {
        const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: settings(), random: () => 12345 / 2 ** 32, now: 0 });
        const seed = game.seed;
        const good = adapter.logOf(cpuGame(seed, 120, 'strong'));
        const weak = adapter.logOf(cpuGame(seed, 20, 'easy'));
        const off = adapter.logOf(adapter.create({ seed, settings: settings() }));
        const half = adapter.logBoundary(good, 0, Math.floor(good.length / 2));
        const first = checkSoloRaceCommand(adapter, game, 0, { type: 'progress', from: 0, add: good.slice(0, half) }, 5000);
        expect(first.ok).toBe(true);
        applySoloRaceCommand(game, 0, first);
        const at = (command) => checkSoloRaceCommand(adapter, game, 0, command, 5500).ok;
        expect(at({ type: 'progress', from: good.length + 3, add: 'H' })).toBe(false);
        expect(at({ type: 'progress', from: 0, add: `1${good.slice(1)}` })).toBe(false);
        expect(at({ type: 'progress', from: half, add: `${good.slice(half)}1B` })).toBe(false);
        const second = checkSoloRaceCommand(adapter, game, 0, { type: 'finish', from: half, add: good.slice(half) }, 6000);
        expect(second.ok).toBe(true);
        applySoloRaceCommand(game, 0, second);
        applySoloRaceCommand(game, 1, checkSoloRaceCommand(adapter, game, 1, { type: 'finish', log: weak }, 7000));
        applySoloRaceCommand(game, 2, checkSoloRaceCommand(adapter, game, 2, { type: 'finish', log: off }, 8000));
        expect(game.phase).toBe('end');
        expect(standings(game, adapter.order).map(r => r.seat)).toEqual([0, 1, 2]);
        expect(game.players[2].measure.score).toBe(0);
        expect(game.players[0].log).toBe(good);
        expect(mergeDiff(good, good.length, '')).toBe(good);
    });

    describe('CPU', () => {
        const total = (level) => [1, 2, 3].reduce((sum, seed) => sum + adapter.measure(cpuGame(seed, 400, level)).score, 0);

        it('つよいほど、同じ時間（2 分）の終わりの得点が高い', () => {
            const [strong, normal, easy] = [total('strong'), total('normal'), total('easy')];
            expect(strong).toBeGreaterThan(normal);
            expect(normal).toBeGreaterThan(easy);
        });

        it('1手はブロック 1 個。やさしいは 1.5 秒、つよいは 0.65 秒。終わったら false を返して止まる', () => {
            const game = adapter.create({ seed: 3, settings: settings() });
            adapter.cpu.step(game, { level: 'strong', random: createSeededRandom(1) });
            expect(game.pieces).toBe(2);
            expect(adapter.cpu.msPerStep('easy')).toBe(1500);
            expect(adapter.cpu.msPerStep('strong')).toBe(650);
            const done = cpuGame(1, 400, 'strong');
            expect(done.phase).toBe('done');
            expect(adapter.cpu.step(done, { level: 'strong', random: createSeededRandom(1) })).toBe(false);
        });

        it('始めに予定が決まり、制限時間を越えず、記録の長さも上限に収まる', () => {
            const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'C', isCPU: true }], settings: { cpuLevel: 'strong' }, random: () => 0.5, now: 0 });
            const plan = game.players[1].plan;
            expect(plan.length).toBeGreaterThan(5);
            expect(plan.at(-1).at).toBeLessThanOrEqual(130000);
            expect(adapter.logOf(cpuGame(game.seed, 400, 'strong')).length).toBeLessThan(adapter.maxLogChars);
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
            const { session, sent, play, setAccepted } = runSession({ steps: 40 });
            session.sendLog('progress');
            const full = adapter.logOf(session.game);
            expect(sent[0]).toMatchObject({ type: 'progress', from: 0 });
            expect(sent[0].add).toBe(full);
            setAccepted(full.length);
            play(20);
            session.sendLog('finish');
            expect(sent[1]).toMatchObject({ type: 'finish', from: full.length });
            expect(full + sent[1].add).toBe(adapter.logOf(session.game));
        });

        it('長い分は 12000 字ずつの progress に分け、どの切れ目も操作の区切りで、最後が確定になる', () => {
            const { session, sent } = runSession({ steps: 1 });
            // 操作の記録を直接のばして、24000 字を超える長さにする（実際の遊びでは届かない長さ。分け方だけを見る）
            for (let i = 0; i < 14000; i++) session.game.log.push({ t: i + 1, type: i % 3 ? 'move' : 'rotate', dir: 1 });
            session.game.frame = 14001;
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
