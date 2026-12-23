// 「続きから」の配線のテスト（ローカル対戦のコントローラーと、保存の読み込みを渡して使う）
// 使い方（ゲームの test/resume.test.js）:
//   import { describeResume } from 'test-kit/resume.js';
//   import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
//   import definition from '../server/src/game-definition.js';
//   describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, definition });
// 確かめること：操作のたびに保存する・読み込むと同じ局面と強さに戻る・決着で消える・壊れた保存や再現できない保存で止まらない
// 保存の名前は渡さなくてよい（コントローラーが書いたものから見つける）。保存の元の鍵から「続きから」に出てこなくなることだけを見る
// 人の手は、オンライン対戦の定義の CPU に選ばせて、コントローラーに送る（picker.js）
// ゲームごとの差は、次の欄で渡す:
//   setup()                  … 新しい対戦の設定（{ players, options, ... }）。既定は定義の create で作り、人1人と CPU（easy）にする
//   act(controller, command, seat) … 操作の送り方。既定は send(command)。send(seat, command) の形なら send(seat, command)
//   move(controller, seat)   … 人の手の選び方。定義の CPU で選べないゲーム向け
//   seat(controller)         … 人の手を打つ席。既定は controller.humanSeat か、CPU でない最初の席
//   players                  … 既定の setup の人数
//   maxMoves                 … 決着まで打つ、人の手の上限（既定 2000）
//   level                    … 保存して戻ることを見る強さ（既定 'easy'。ふつうの既定値と違うもの）
//   peekSaved                … 再生しないで読む関数（タイトルで「続きから」を出すか決めるもの）。渡すと、load との違いも見る
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { createMovePicker } from './picker.js';

// 「次へ」「見送る」のように、定義の CPU が選ばない（CPU だけの卓でしか打たない）手。通るものを人の手にする
const ACKS = ['next', 'nextRound', 'pass'];
const TIMEOUT_MS = 180_000;
const STEP_MS = 60_000;     // 待ち時間のあいだに、CPU の手を進める
const CHECK_MOVES = 6;      // 保存を毎回見る、人の手の数
const BROKEN = ['{', 'null', '[]', '"x"', '{}', '{"players":[],"options":{},"commands":{}}'];

export function createMemoryStorage() {
    const map = new Map();
    return {
        map,
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
        clear: () => map.clear(),
        key: (i) => [...map.keys()][i] ?? null,
        get length() { return map.size; }
    };
}

const isOver = (game) => (typeof game.isOver === 'function' ? game.isOver() : Boolean(game.isOver));
const json = (value) => JSON.parse(JSON.stringify(value));

export function describeResume({ Controller, loadSaved, peekSaved = null, definition = null, setup = null, act = null, move = null, seat = null, players = null, maxMoves = 2000, level = 'easy', seed = 1 }) {
    const makeSetup = () => {
        if (setup) return setup();
        const min = definition.minPlayers ?? 2;
        const count = players ?? Math.min(Math.max(2, min), definition.maxPlayers ?? 4);
        const seats = Array.from({ length: count }, (_, i) => ({ name: i ? `CPU${i}` : 'あなた', isCPU: i > 0 }));
        const game = definition.create({ players: seats, random: createSeededRandom(seed), options: {} });
        const saved = json(game.persist());
        saved.players.forEach((p, i) => { p.isCPU = i > 0; p.cpuLevel = level; });
        // mode: 'team' … 協力ゲームで、ほかの席を CPU に任せる（使わないゲームは無視する）
        return { players: saved.players, options: saved.options, level, mode: 'team' };
    };
    const picker = definition ? createMovePicker({ definition }) : null;
    const humanSeatOf = (controller) => seat?.(controller) ?? controller.humanSeat ?? controller.humanSeats?.[0] ?? controller.game.players.findIndex(p => !p.isCPU);
    const chooseMove = (controller, at) => {
        if (move) return move(controller, at);
        const saved = json(definition.persist ? definition.persist(controller.game) : controller.game.persist());
        return picker.moveFor({ game: saved, players: [] }, at)
            ?? ACKS.map(type => ({ type })).find(command => picker.restore({ game: structuredClone(saved), players: [] }).applyCommand(at, command))
            ?? null;
    };
    const sendMove = (controller, command, at) => {
        if (act) return act(controller, command, at);
        return controller.send.length >= 2 ? controller.send(at, command) : controller.send(command);
    };

    let storage;
    let errors;
    let controllers;

    const open = (config) => {
        const controller = new Controller(config, { onUpdate: () => {}, onError: (message) => errors.push(message) });
        controllers.push(controller);
        return controller;
    };
    const runCpu = async (controller) => {
        controller.scheduleCpu?.();
        await vi.advanceTimersByTimeAsync(STEP_MS);
    };
    const start = async () => {
        const controller = open(makeSetup());
        await runCpu(controller);
        return controller;
    };
    // 人の手を1つ打つ（CPU の番は時間を進めて待つ）。決着したら false
    const humanMove = async (controller, afterSend = () => {}) => {
        for (let wait = 0; wait < 30; wait++) {
            if (isOver(controller.game)) return false;
            const at = humanSeatOf(controller);
            const command = chooseMove(controller, at);
            if (command) {
                expect(sendMove(controller, command, at), `手が通る: ${JSON.stringify(command)} ${errors.join(' / ')}`).not.toBe(false);
                afterSend();
                await runCpu(controller);
                return true;
            }
            await runCpu(controller);
        }
        if (isOver(controller.game)) return false;
        const { phase, current, commands = [] } = controller.game;
        throw new Error(`人の手も CPU の手も進みません（move・act で手の選び方を渡してください）phase=${phase} current=${current} 記録=${commands.length} 直前=${JSON.stringify(commands.at(-1))} ${errors.join(' / ')}`);
    };

    const expectSaved = (controller) => {
        const saved = loadSaved();
        if (isOver(controller.game)) return expect(saved).toBeNull();
        expect(saved, '保存がある').not.toBeNull();
        expect(saved.commands).toEqual(json(controller.game.persist()).commands);
    };
    const saveEntry = () => [...storage.map].find(([, text]) => {
        try {
            return Array.isArray(JSON.parse(text)?.commands);
        } catch {
            return false;
        }
    });

    describe('続きから', () => {
        beforeEach(() => {
            storage = createMemoryStorage();
            errors = [];
            controllers = [];
            vi.stubGlobal('localStorage', storage);
            vi.useFakeTimers();
        });
        afterEach(() => {
            controllers.forEach(controller => controller.stop?.());
            vi.useRealTimers();
            vi.unstubAllGlobals();
        });

        it('操作のたびに保存し、読み込むと同じ局面と強さに戻る', async () => {
            const controller = await start();
            expectSaved(controller);
            if (controller.level !== undefined && !setup) expect(controller.level, '強さ').toBe(level);
            let moved = 0;
            while (moved < CHECK_MOVES && await humanMove(controller, () => expectSaved(controller))) {
                moved++;
                expectSaved(controller);
            }
            expect(moved, '人の手を打てた').toBeGreaterThan(0);
            controller.stop?.();
            if (isOver(controller.game)) return;

            if (peekSaved) expect(peekSaved(), 'peek は同じ保存を返す').toEqual(loadSaved());
            const resumed = open(loadSaved());
            expect(json(resumed.game.persist())).toEqual(json(controller.game.persist()));
            expect(resumed.level).toEqual(controller.level);
            expect(resumed.mode).toEqual(controller.mode);
            if (controller.getView) expect(json(resumed.getView())).toEqual(json(controller.getView()));
            expectSaved(resumed);
            expect(errors).toEqual([]);
        }, TIMEOUT_MS);

        it('決着すると、保存が消える', async () => {
            const controller = await start();
            for (let moves = 0; moves < maxMoves && await humanMove(controller); moves++);
            expect(isOver(controller.game), '決着した').toBe(true);
            expect(loadSaved()).toBeNull();
        }, TIMEOUT_MS);

        it('壊れた保存・再現できない保存は「続きから」に出さず、止まらない', async () => {
            const controller = await start();
            // 1手で決着するゲームもあるので、操作を送った直後（CPU が進む前）の保存を使う
            let entry = saveEntry();
            await humanMove(controller, () => { entry = saveEntry() ?? entry; });
            controller.stop?.();
            const [key, text] = entry ?? [];
            expect(key, '保存がある').toBeTruthy();

            for (const broken of BROKEN) {
                storage.setItem(key, broken);
                expect(loadSaved(), broken).toBeNull();
                if (peekSaved) expect(peekSaved(), broken).toBeNull();
            }
            const saved = JSON.parse(text);
            const last = saved.commands.at(-1);
            const bogus = last?.command ? { ...last, command: { type: '__broken__' } } : { ...(last ?? { playerId: 0 }), type: '__broken__' };
            storage.setItem(key, JSON.stringify({ ...saved, commands: [...saved.commands, bogus] }));
            vi.spyOn(console, 'error').mockImplementation(() => {});
            if (peekSaved) expect(peekSaved(), 'peek は再生しないので、形が合えば返す').not.toBeNull();
            expect(loadSaved(), '再現できない操作がある保存').toBeNull();
            if (peekSaved) expect(peekSaved(), '読めなかった保存はよけるので、ボタンが消える').toBeNull();
            vi.restoreAllMocks();
        }, TIMEOUT_MS);
    });
}
