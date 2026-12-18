import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeLog, decodeLog } from '../public/js/race-adapter.js';
import { applyCommand, createGame, replay, step } from '../public/js/game.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings, mergeDiff } from '../public/js/solo-race/solo-race.js';
import { SoloRaceSession } from '../public/js/solo-race/solo-race-screen.js';
import { createBot } from './helpers.js';

const settings = (overrides = {}) => ({ difficulty: 'normal', minutes: 3, ...overrides });

// ボット（完璧）で frames フレーム遊んだゲーム。操作は applyCommand に通す
function played(seed, frames, config = settings()) {
    const game = adapter.create({ seed, settings: config });
    const bot = createBot(seed);
    while (game.frame < frames && game.phase !== 'over' && game.phase !== 'won') {
        for (const command of bot(game)) applyCommand(game, command);
        step(game);
    }
    return game;
}

// CPU の手（30 フレームずつ）で steps 手進めたゲーム
function cpuGame(seed, steps, level, config = settings()) {
    const game = adapter.create({ seed, settings: config });
    const random = createSeededRandom(seed + 7);
    for (let i = 0; i < steps; i++) if (adapter.cpu.step(game, { level, random }) === false) break;
    return game;
}

describe('オンライン（同じシードで制限時間のあいだの得点を競う）の定義', () => {
    it('ロビーの設定は難しさ・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ difficulty: 'normal', minutes: 2, cpuLevel: 'normal' });
        expect(definition.settings.validate({ difficulty: 'hard', minutes: 3 }, definition.settings.defaults())).toEqual({ difficulty: 'hard', minutes: 3, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ difficulty: 'insane' }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('同じシードなら同じ盤と同じ打ち出し、違うシードなら打ち出す向きかアイテムが違う', () => {
        const run = (seed) => JSON.stringify(adapter.measure(played(seed, 1200)));
        expect(run(5)).toBe(run(5));
        const lines = new Set([1, 2, 3, 4, 5, 6].map(seed => JSON.stringify(played(seed, 1500).balls)));
        expect(lines.size).toBeGreaterThan(1);
    });

    describe('記録の文字', () => {
        it('操作と行き来できる（位置・キー・打ち出し・時間の印）。書き方は一通りだけ', () => {
            const entries = [
                { t: 0, type: 'launch' }, { t: 1, type: 'aim', x: 0 }, { t: 1, type: 'aim', x: 360 }, { t: 40, type: 'key', dir: -1 },
                { t: 41, type: 'key', dir: 1 }, { t: 100, type: 'key', dir: 0 }, { t: 5000, type: 'sync' }
            ];
            const text = encodeLog(entries);
            expect(text).toBe('0L1A000Aa013M1P1nN3s4S');
            expect(decodeLog(text).map(e => e.t)).toEqual(entries.map(e => e.t));
        });

        it('文字を操作に戻して、同じ文字になる', () => {
            const game = played(3, 900);
            const text = adapter.logOf(game);
            expect(text.length).toBeGreaterThan(100);
            expect(encodeLog(decodeLog(text))).toBe(text);
            expect(decodeLog(text).at(-1).t).toBe(game.frame);
        });

        it('おかしな文字は断る（形・範囲・書き方が一通りでないもの）', () => {
            const bad = ['x', '1', '1A', '1A5', '1Aab', '1Azz', '1B', '01L', '1L ', '1L<', 'L', '1A-1', '1a5', '1A0A'];
            const rejected = bad.filter((text) => { try { decodeLog(text); return false; } catch { return true; } });
            expect(rejected).toEqual(bad);
            expect(() => decodeLog(5)).toThrow();
            expect(() => decodeLog(['1L'])).toThrow();
        });
    });

    describe('再生', () => {
        it('端末の局面と同じ結果になる。送る前の時間の印も、続きの記録になる', () => {
            const game = played(7, 2400);
            const first = adapter.logOf(game);
            const again = adapter.replay({ seed: 7, settings: settings(), log: first });
            expect(adapter.measure(again)).toEqual(adapter.measure(game));
            expect(again.frame).toBe(game.frame);
            // 続きを遊ぶと、前の記録の頭に足されるだけ
            const bot = createBot(7);
            for (let i = 0; i < 600; i++) {
                for (const command of bot(again)) applyCommand(again, command);
                step(again);
            }
            expect(adapter.logOf(again).startsWith(first)).toBe(true);
            const later = adapter.replay({ seed: 7, settings: settings(), log: adapter.logOf(again) });
            expect(adapter.measure(later)).toEqual(adapter.measure(again));
        });

        it('ゲームの replay（フレームごとの再生）と同じ局面になる', () => {
            const game = played(9, 1800);
            const log = adapter.logOf(game);
            const a = adapter.replay({ seed: 9, settings: settings(), log });
            const b = replay(9, 'normal', game.log.filter(e => e.type !== 'sync'), { maxFrames: game.frame });
            expect(JSON.stringify([a.balls, a.board, a.score, a.paddle])).toBe(JSON.stringify([b.balls, b.board, b.score, b.paddle]));
        });

        it('操作のない間の進みも、記録に入る（時間の印がないと、そこで止まった扱いになる）', () => {
            const game = played(2, 300);
            const log = adapter.logOf(game);
            expect(decodeLog(log).at(-1)).toEqual({ t: game.frame, type: 'sync' });
            expect(adapter.replay({ seed: 2, settings: settings(), log }).frame).toBe(game.frame);
            // 時間の印を取った記録は、最後の操作の時刻までしか進まない
            const entries = decodeLog(log);
            while (entries.at(-1).type === 'sync') entries.pop();
            const cut = adapter.replay({ seed: 2, settings: settings(), log: encodeLog(entries) });
            expect(cut.frame).toBe(entries.at(-1).t);
            expect(cut.frame).toBeLessThan(game.frame);
        });

        it('制限時間より長い記録は断る（余りの 2 秒まで）', () => {
            const limit = 3 * 60 * 60;
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: limit + 121, type: 'sync' }]) })).toThrow();
            expect(adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: limit + 120, type: 'sync' }]) }).frame).toBeGreaterThan(0);
        });

        it('切ってよい位置は、操作の区切り', () => {
            const text = adapter.logOf(played(4, 600));
            for (const to of [10, 33, 101, 250]) {
                const cut = adapter.logBoundary(text, 0, to);
                expect(cut).toBeLessThanOrEqual(to);
                expect(cut).toBeGreaterThan(to - 6);
                expect(() => decodeLog(text.slice(0, cut))).not.toThrow();
            }
            expect(adapter.logBoundary('1A5', 0, 3)).toBe(0);
        });
    });

    it('結果：点・終わったか・クリアしたか・ステージ・ライフ。終わるまで遊ぶと done', () => {
        const game = cpuGame(1, 600, 'easy');
        const measure = adapter.measure(game);
        expect(measure).toMatchObject({ done: true, cleared: false, lives: 0 });
        expect(measure.score).toBeGreaterThanOrEqual(0);
        expect(adapter.measure(adapter.create({ seed: 1, settings: settings() }))).toEqual({ score: 0, done: false, cleared: false, stage: 1, lives: 3, seconds: 0 });
        expect(formatMeasure({ score: 12345, stage: 2 })).toBe('12,345点 ステージ2');
    });

    it('順位は得点の高い順（同点なら先にその点になった順）。記録は差分でも受け付ける', () => {
        const random = () => 12345 / 2 ** 32;
        const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: settings(), random, now: 0 });
        const mine = (seat) => game.players[seat];
        const seed = game.seed;
        const good = adapter.logOf(played(seed, 2400));
        const weak = adapter.logOf(cpuGame(seed, 10, 'easy'));
        const off = adapter.logOf(adapter.create({ seed, settings: settings() }));
        const half = adapter.logBoundary(good, 0, Math.floor(good.length / 2));
        // 差分で2回に分けて送る
        const first = checkSoloRaceCommand(adapter, game, 0, { type: 'progress', from: 0, add: good.slice(0, half) }, 5000);
        expect(first.ok).toBe(true);
        applySoloRaceCommand(game, 0, first);
        const second = checkSoloRaceCommand(adapter, game, 0, { type: 'finish', from: half, add: good.slice(half) }, 6000);
        expect(second.ok).toBe(true);
        applySoloRaceCommand(game, 0, second);
        applySoloRaceCommand(game, 1, checkSoloRaceCommand(adapter, game, 1, { type: 'finish', log: weak }, 7000));
        applySoloRaceCommand(game, 2, checkSoloRaceCommand(adapter, game, 2, { type: 'finish', log: off }, 8000));
        expect(game.phase).toBe('end');
        const rows = standings(game, adapter.order);
        expect(rows.map(r => r.seat)).toEqual([0, 1, 2].sort((a, b) => mine(b).measure.score - mine(a).measure.score || a - b));
        expect(mine(0).measure.score).toBeGreaterThan(mine(2).measure.score);
        expect(mine(2).measure.score).toBe(0);
        expect(mine(0).log).toBe(good);
    });

    it('続きでない差分・先を飛ばした差分・書き直しは断る', () => {
        const random = () => 777 / 2 ** 32;
        const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'B' }], settings: settings(), random, now: 0 });
        const log = adapter.logOf(played(game.seed, 600));
        const at = (command) => checkSoloRaceCommand(adapter, game, 0, command, 5000).ok;
        const first = checkSoloRaceCommand(adapter, game, 0, { type: 'progress', from: 0, add: log }, 5000);
        expect(first.ok).toBe(true);
        applySoloRaceCommand(game, 0, first);
        expect(at({ type: 'progress', from: log.length + 1, add: 'N' })).toBe(false);
        expect(at({ type: 'progress', from: 0, add: `1${log.slice(1)}` })).toBe(false);
        expect(at({ type: 'progress', from: 0, add: `${log}1B` })).toBe(false);
        expect(mergeDiff(log, log.length, '')).toBe(log);
    });

    describe('CPU', () => {
        const total = (level) => [1, 2, 3, 4, 5].reduce((sum, seed) => sum + adapter.measure(cpuGame(seed, 240, level)).score, 0);

        it('つよいほど、同じ時間（2 分）の終わりの得点が高い', () => {
            const strong = total('strong');
            const normal = total('normal');
            const easy = total('easy');
            expect(strong).toBeGreaterThan(easy);
            expect(normal).toBeGreaterThan(easy);
            expect(strong).toBeGreaterThan(normal * 0.8);
        });

        it('1手は 30 フレーム（0.5 秒）。終わったら false を返して止まる', () => {
            const game = adapter.create({ seed: 3, settings: settings() });
            adapter.cpu.step(game, { level: 'normal', random: createSeededRandom(1) });
            expect(game.frame).toBe(30);
            expect(adapter.cpu.msPerStep('normal')).toBe(500);
            const done = cpuGame(1, 2000, 'easy');
            expect(adapter.measure(done).done).toBe(true);
            expect(adapter.cpu.step(done, { level: 'easy', random: createSeededRandom(1) })).toBe(false);
        });

        it('始めに予定が決まり、制限時間（3 分）を越えず、記録の長さも上限に収まる', () => {
            const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'C', isCPU: true }], settings: settings({ cpuLevel: 'strong' }), random: () => 0.5, now: 0 });
            const plan = game.players[1].plan;
            expect(plan.length).toBeGreaterThan(5);
            expect(plan.at(-1).at).toBeLessThanOrEqual(3 * 60000);
            expect(adapter.logOf(cpuGame(game.seed, 360, 'strong')).length).toBeLessThan(adapter.maxLogChars);
        });
    });

    describe('差分送り（画面の進め方）', () => {
        // 本物の SoloRaceSession を、ふりの接続（送ったものを覚える）で動かす
        function runSession({ frames, accepted = () => 0 }) {
            const sent = [];
            let view = { phase: 'playing', seat: 0, startAt: 0, endsAt: 1e12, deal: { seed: 11, settings: settings() }, players: [{ name: 'A', measure: {}, accepted: 0, finishedAt: null }] };
            const controller = { getView: () => view, send: (command) => { sent.push(command); return true; }, net: { serverNow: () => 1000 } };
            const session = new SoloRaceSession({ adapter, storageKey: 'test.race', onBegin: () => {}, storage: { getItem: () => null, setItem: () => {} } });
            session.attach(controller);
            const bot = createBot(11);
            for (let i = 0; i < frames; i++) {
                for (const command of bot(session.game)) applyCommand(session.game, command);
                step(session.game);
            }
            return { session, sent, setAccepted: (n) => { view = { ...view, players: [{ ...view.players[0], accepted: n }] }; session.view = view; } };
        }

        it('受け付けた長さからの続きだけを送る', () => {
            const { session, sent, setAccepted } = runSession({ frames: 600 });
            session.sendLog('progress');
            const full = adapter.logOf(session.game);
            expect(sent[0]).toMatchObject({ type: 'progress', from: 0 });
            expect(sent[0].add).toBe(full);
            setAccepted(full.length);
            const bot = createBot(11);
            for (let i = 0; i < 300; i++) {
                for (const command of bot(session.game)) applyCommand(session.game, command);
                step(session.game);
            }
            session.sendLog('finish');
            expect(sent[1].type).toBe('finish');
            expect(sent[1].from).toBe(full.length);
            expect(full + sent[1].add).toBe(adapter.logOf(session.game));
            expect(sent[1].add.length).toBeLessThan(full.length);
        });

        it('長い分は 12000 字ずつの progress に分け、どの切れ目も操作の区切りで、最後が確定になる', () => {
            const { session, sent } = runSession({ frames: 10500 });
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
