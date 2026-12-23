// 「待った」の配線のテスト（CPU 戦のコントローラーを渡して使う。人は1人）
// 使い方（ゲームの test/undo.test.js）:
//   import { describeUndo } from 'test-kit/undo.js';
//   import LocalGameController from '../public/js/game-controller.js';
//   import definition from '../server/src/game-definition.js';
//   describeUndo({ Controller: LocalGameController, definition });
// 確かめること：自分の手がないうちは戻せない・自分の直前の手の前（そのあとの CPU の手もまとめて）に戻る・保存も戻る・戻したあとも打てる・決着のあとでも戻せる
// 人の手は、オンライン対戦の定義の CPU に選ばせて、コントローラーに送る（picker.js）
//   setup … 新しい対戦の設定を返す関数。既定は定義の create で作り、人1人（先手の席）と CPU にする
//   players … 既定の setup の人数
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { createMovePicker } from './picker.js';
import { createMemoryStorage } from './resume.js';

const ACKS = ['next', 'nextRound', 'pass'];
const TIMEOUT_MS = 180_000;
const STEP_MS = 60_000;

const isOver = (game) => (typeof game.isOver === 'function' ? game.isOver() : Boolean(game.isOver));
const json = (value) => JSON.parse(JSON.stringify(value));

export function describeUndo({ Controller, definition, setup = null, players = null, maxMoves = 2000, seed = 1 }) {
    const makeSetup = () => {
        if (setup) return setup();
        const min = definition.minPlayers ?? 2;
        const count = players ?? Math.min(Math.max(2, min), definition.maxPlayers ?? 4);
        const seats = Array.from({ length: count }, (_, i) => ({ name: i ? `CPU${i}` : 'あなた', isCPU: i > 0 }));
        const game = definition.create({ players: seats, random: createSeededRandom(seed), options: {} });
        const saved = json(game.persist());
        saved.players.forEach((p, i) => { p.isCPU = i > 0; p.cpuLevel = 'easy'; });
        return { players: saved.players, options: saved.options, seed: saved.seed, level: 'easy' };
    };
    const picker = createMovePicker({ definition });

    let storage;
    let controllers;

    const open = () => {
        const controller = new Controller(makeSetup(), { onUpdate: () => {}, onError: () => {} });
        controllers.push(controller);
        return controller;
    };
    const runCpu = async (controller) => {
        controller.scheduleCpu?.();
        await vi.advanceTimersByTimeAsync(STEP_MS);
    };
    const commandsOf = (controller) => json(controller.game.commands);
    const humanSeat = (controller) => controller.humanSeat;
    const savedCommands = () => {
        for (const [, text] of storage.map) {
            const commands = JSON.parse(text)?.commands;
            if (Array.isArray(commands)) return commands;
        }
        return null;
    };
    const chooseMove = (controller) => {
        const at = humanSeat(controller);
        const saved = json(definition.persist ? definition.persist(controller.game) : controller.game.persist());
        return picker.moveFor({ game: saved, players: [] }, at)
            ?? ACKS.map(type => ({ type })).find(command => picker.restore({ game: structuredClone(saved), players: [] }).applyCommand(at, command))
            ?? null;
    };
    // 人の手を1つ打つ。決着していて打てなければ false
    const humanMove = async (controller) => {
        for (let wait = 0; wait < 30; wait++) {
            if (isOver(controller.game)) return false;
            const command = chooseMove(controller);
            if (command) {
                expect(controller.send(command), JSON.stringify(command)).not.toBe(false);
                await runCpu(controller);
                return true;
            }
            await runCpu(controller);
        }
        if (isOver(controller.game)) return false;
        throw new Error('手が進みません');
    };

    describe('待った', () => {
        beforeEach(() => {
            storage = createMemoryStorage();
            controllers = [];
            vi.stubGlobal('localStorage', storage);
            vi.useFakeTimers();
        });
        afterEach(() => {
            controllers.forEach(controller => controller.stop?.());
            vi.useRealTimers();
            vi.unstubAllGlobals();
        });

        it('自分の手がないうちは戻せない', async () => {
            const controller = open();
            await runCpu(controller);
            expect(controller.getView().canUndo).toBe(false);
            const before = commandsOf(controller);
            expect(controller.undo()).toBe(false);
            expect(commandsOf(controller)).toEqual(before);
        });

        it('自分の直前の手の前に戻り、保存も戻って、続けて打てる', async () => {
            const controller = open();
            await runCpu(controller);
            for (let i = 0; i < 3; i++) {
                const before = commandsOf(controller);
                if (!(await humanMove(controller)) || isOver(controller.game)) break;
                expect(controller.getView().canUndo).toBe(true);
                expect(controller.undo()).toBe(true);
                await runCpu(controller);
                expect(commandsOf(controller)).toEqual(before);
                expect(savedCommands()).toEqual(before);
                expect(await humanMove(controller)).toBe(true);
            }
        }, TIMEOUT_MS);

        it('決着のあとでも戻せて、対局が続く', async () => {
            const controller = open();
            await runCpu(controller);
            for (let i = 0; i < maxMoves && await humanMove(controller); i++);
            expect(isOver(controller.game)).toBe(true);
            expect(controller.undo()).toBe(true);
            expect(isOver(controller.game)).toBe(false);
            expect(savedCommands()).toEqual(commandsOf(controller));
        }, TIMEOUT_MS);
    });
}
