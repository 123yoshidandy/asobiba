import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeLog, decodeLog } from '../public/js/race-adapter.js';
import { applyCommand, replay, step } from '../public/js/game.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings, mergeDiff } from '../public/js/solo-race/solo-race.js';
import { SoloRaceSession } from '../public/js/solo-race/solo-race-screen.js';

const settings = (overrides = {}) => ({ mode: 'classic', speed: 'normal', minutes: 2, ...overrides });

// CPU の手（1 マスずつ）で steps 手進めたゲーム（制限時間 limit フレームまで）
function cpuGame(seed, steps, level = 'normal', config = settings()) {
    const game = adapter.create({ seed, settings: config });
    const random = createSeededRandom(seed + 7);
    for (let i = 0; i < steps && game.t < config.minutes * 3600; i++) if (adapter.cpu.step(game, { level, random }) === false) break;
    return game;
}

describe('オンライン（同じシードで制限時間のあいだの得点を競う）の定義', () => {
    it('ロビーの設定はモード・速さ・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ mode: 'classic', speed: 'normal', minutes: 2, cpuLevel: 'normal' });
        expect(definition.settings.validate({ mode: 'warp', speed: 'hard', minutes: 3 }, definition.settings.defaults())).toEqual({ mode: 'warp', speed: 'hard', minutes: 3, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ mode: 'x' }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ speed: 'x' }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('同じシードなら同じエサ・岩、違うシードなら違う。待ち（2 秒）なしですぐ遊べる', () => {
        const a = adapter.create({ seed: 5, settings: settings({ mode: 'rocks' }) });
        expect(a.phase).toBe('play');
        const key = (game) => JSON.stringify([game.foods, game.rocks]);
        expect(key(adapter.create({ seed: 5, settings: settings({ mode: 'rocks' }) }))).toBe(key(a));
        expect(key(adapter.create({ seed: 6, settings: settings({ mode: 'rocks' }) }))).not.toBe(key(a));
        expect(a.rocks.length).toBeGreaterThan(0);
    });

    describe('記録の文字', () => {
        it('操作と行き来できる（上下左右・時間の印）。書き方は一通りだけ', () => {
            const entries = [{ t: 0, type: 'turn', dir: 'up' }, { t: 1, type: 'turn', dir: 'left' }, { t: 36, type: 'turn', dir: 'down' }, { t: 37, type: 'turn', dir: 'right' }, { t: 5000, type: 'sync' }];
            const text = encodeLog(entries);
            expect(text).toBe('0U1LzD1R3tvS');
            expect(decodeLog(text)).toEqual(entries);
        });

        it('文字を操作に戻して、同じ文字になる', () => {
            const game = cpuGame(3, 400);
            const text = adapter.logOf(game);
            expect(text.length).toBeGreaterThan(50);
            expect(encodeLog(decodeLog(text))).toBe(text);
            expect(decodeLog(text).at(-1).t).toBe(game.frame);
        });

        it('おかしな文字は断る', () => {
            const bad = ['x', '1', 'U1', '1B', '01U', '1U ', 'u', '1u', 'S5', '1-U', '1UU1'];
            const rejected = bad.filter((text) => { try { decodeLog(text); return false; } catch { return true; } });
            expect(rejected).toEqual(bad);
            expect(() => decodeLog(5)).toThrow();
            expect(() => decodeLog(['1U'])).toThrow();
        });
    });

    describe('再生', () => {
        it('端末の局面と同じ結果になる。続きは、前の記録の頭に足されるだけ', () => {
            const game = cpuGame(7, 300);
            const first = adapter.logOf(game);
            const again = adapter.replay({ seed: 7, settings: settings(), log: first });
            expect(adapter.measure(again)).toEqual(adapter.measure(game));
            expect(again.frame).toBe(game.frame);
            expect(JSON.stringify(again.snake)).toBe(JSON.stringify(game.snake));
            const random = createSeededRandom(1);
            for (let i = 0; i < 40; i++) adapter.cpu.step(again, { level: 'normal', random });
            expect(adapter.logOf(again).startsWith(first)).toBe(true);
            const later = adapter.replay({ seed: 7, settings: settings(), log: adapter.logOf(again) });
            expect(adapter.measure(later)).toEqual(adapter.measure(again));
        });

        it.each(['classic', 'warp', 'rocks'])('%s：ゲームの replay（フレームごとの再生）と同じ局面になる', (mode) => {
            const config = settings({ mode });
            const game = cpuGame(9, 500, 'normal', config);
            const a = adapter.replay({ seed: 9, settings: config, log: adapter.logOf(game) });
            const b = replay(9, mode, 'normal', game.log.filter(e => e.type !== 'sync'), { countdown: 0, maxFrames: game.frame });
            expect(JSON.stringify([a.snake, a.foods, a.rocks, a.score])).toBe(JSON.stringify([b.snake, b.foods, b.rocks, b.score]));
        });

        it('操作のない間の進みも、記録に入る（時間の印を取ると、最後の操作の時刻までしか進まない）', () => {
            const game = adapter.create({ seed: 2, settings: settings() });
            applyCommand(game, { type: 'turn', dir: 'up' });
            for (let i = 0; i < 20; i++) step(game);
            const log = adapter.logOf(game);
            expect(decodeLog(log).at(-1)).toEqual({ t: 20, type: 'sync' });
            expect(adapter.replay({ seed: 2, settings: settings(), log }).frame).toBe(20);
            expect(adapter.logOf(game)).toBe(log);   // 進んでいなければ、増えない
            const cut = adapter.replay({ seed: 2, settings: settings(), log: encodeLog(decodeLog(log).slice(0, -1)) });
            expect(cut.frame).toBe(0);
        });

        it('制限時間より長い記録は断る（余りの 2 秒まで）', () => {
            const limit = 2 * 60 * 60;
            expect(() => adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: limit + 121, type: 'sync' }]) })).toThrow();
            expect(adapter.replay({ seed: 1, settings: settings(), log: encodeLog([{ t: limit + 120, type: 'sync' }]) }).frame).toBeGreaterThan(0);
        });

        it('切ってよい位置は、操作の区切り', () => {
            const text = adapter.logOf(cpuGame(4, 300));
            for (const to of [10, 33, 101]) {
                const cut = adapter.logBoundary(text, 0, to);
                expect(cut).toBeLessThanOrEqual(to);
                expect(cut).toBeGreaterThan(to - 6);
                expect(() => decodeLog(text.slice(0, cut))).not.toThrow();
            }
            expect(adapter.logBoundary('1', 0, 1)).toBe(0);
        });
    });

    it('結果：点・終わったか・盤がうまったか・長さ・レベル。ぶつかるまで遊ぶと done', () => {
        const fresh = adapter.measure(adapter.create({ seed: 1, settings: settings() }));
        expect(fresh).toEqual({ score: 0, done: false, cleared: false, length: 3, level: 1, eaten: 0, seconds: 0 });
        const dead = adapter.measure(cpuGame(1, 3000, 'easy'));
        expect(dead.done).toBe(true);
        expect(dead.cleared).toBe(false);
        expect(formatMeasure({ score: 12345, length: 20 })).toBe('12,345点 長さ20');
    });

    it('順位は得点の高い順。記録は差分でも受け付ける。続きでない差分・書き直しは断る', () => {
        const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: settings(), random: () => 12345 / 2 ** 32, now: 0 });
        const seed = game.seed;
        const good = adapter.logOf(cpuGame(seed, 600, 'strong'));
        const weak = adapter.logOf(cpuGame(seed, 15, 'easy'));
        const off = adapter.logOf(adapter.create({ seed, settings: settings() }));
        const half = adapter.logBoundary(good, 0, Math.floor(good.length / 2));
        const first = checkSoloRaceCommand(adapter, game, 0, { type: 'progress', from: 0, add: good.slice(0, half) }, 5000);
        expect(first.ok).toBe(true);
        applySoloRaceCommand(game, 0, first);
        const at = (command) => checkSoloRaceCommand(adapter, game, 0, command, 5500).ok;
        expect(at({ type: 'progress', from: good.length + 3, add: 'U' })).toBe(false);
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
        const average = (level, config) => {
            let total = 0;
            for (let seed = 1; seed <= 8; seed++) total += adapter.measure(cpuGame(seed, 2000, level, config)).score;
            return total / 8;
        };

        it.each(['classic', 'warp'])('%s：つよい・ふつうは、やさしいより同じ時間（2 分）の終わりの得点が高い', (mode) => {
            const config = settings({ mode });
            const [strong, normal, easy] = [average('strong', config), average('normal', config), average('easy', config)];
            expect(normal).toBeGreaterThan(easy * 2);
            expect(strong).toBeGreaterThan(easy * 2);
            expect(strong).toBeGreaterThan(normal * 0.7);
        });

        it('1手は 1 マス。ヘビの間隔のはじめと最小の平均の時間。終わったら false を返して止まる', () => {
            const game = adapter.create({ seed: 3, settings: settings() });
            const head = game.snake[0];
            adapter.cpu.step(game, { level: 'strong', random: createSeededRandom(1) });
            expect(game.snake[0]).not.toBe(head);
            expect(adapter.cpu.msPerStep('normal', settings())).toBe(125);
            expect(adapter.cpu.msPerStep('normal', settings({ speed: 'hard' }))).toBe((7 + 4) / 2 * 1000 / 60);
            const done = cpuGame(1, 3000, 'easy');
            expect(done.phase).toBe('over');
            expect(adapter.cpu.step(done, { level: 'easy', random: createSeededRandom(1) })).toBe(false);
        });

        it('始めに予定が決まり、制限時間を越えず、記録の長さも上限に収まる', () => {
            const game = createSoloRace({ adapter, players: [{ name: 'A' }, { name: 'C', isCPU: true }], settings: settings({ minutes: 3, cpuLevel: 'strong' }), random: () => 0.5, now: 0 });
            const plan = game.players[1].plan;
            expect(plan.length).toBeGreaterThan(3);
            expect(plan.at(-1).at).toBeLessThanOrEqual(180000);
            expect(adapter.logOf(cpuGame(game.seed, 3000, 'strong', settings({ minutes: 3 }))).length).toBeLessThan(adapter.maxLogChars);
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
            const { session, sent, play, setAccepted } = runSession({ steps: 60 });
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
            for (let i = 0; i < 14000; i++) session.game.log.push({ t: i + 1, type: 'turn', dir: i % 2 ? 'up' : 'left' });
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
