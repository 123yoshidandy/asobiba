// 協力（ふたりで CPU と戦う）：席の順・勝敗・保存の読み込み・オンラインの通し
import { describe, it, expect, afterEach } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { resultOf, matchRecord } from 'netplay-kit/server/stats.js';
import Game from '../public/js/game.js';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const mv = (sq) => ({ type: 'move', sq });
const store = new Map();
globalThis.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key)
};

const team = (cpu = [false, false, true]) => cpu.map((isCPU, i) => ({ name: ['あお', 'あか', 'CPU'][i], isCPU, cpuLevel: 'easy' }));
const coopGame = (options = {}, cpu) => new Game(team(cpu), { coop: true, ...options });
const next = (game) => mv(game.moves(game.current)[0]);
const play = (game) => expect(game.applyCommand(game.actors()[0], next(game))).toBe(true);

describe('協力の席の順と勝敗', () => {
    it('人A → CPU → 人B → CPU → 人A の順に打ち、ふたりは同じ色を持つ', () => {
        const game = coopGame();
        const order = [];
        for (let i = 0; i < 5; i++) {
            order.push(game.actors()[0]);
            if (game.current === 0) expect(createGameView(game, game.actors()[0]).coop.turn).toBe(order.at(-1));
            play(game);
            expect(game.lastMove.seat).toBe(order.at(-1) === 2 ? 1 : 0);
        }
        expect(order).toEqual([0, 2, 1, 2, 0]);
        expect(game.applyCommand(0, next(game))).toBe(false); // CPU の番
    });

    it('CPU が先手なら CPU → 人A → CPU → 人B', () => {
        const game = coopGame({ blackSeat: 1 });
        const order = [];
        for (let i = 0; i < 4; i++) {
            order.push(game.actors()[0]);
            play(game);
        }
        expect(order).toEqual([2, 0, 2, 1]);
    });

    it('協力でなければ、記録にもビューにも協力の項目はない', () => {
        const game = new Game(team([false, true]).slice(0, 2), {});
        expect('coop' in game.persist().options).toBe(false);
        expect('coop' in createGameView(game, 0)).toBe(false);
        expect(() => new Game(team(), {})).toThrow();
    });

    it('CPU だけで、どの遊び方でも最後まで進み、記録から再現でき、結果はふたりに同じ', () => {
        for (const options of [{}, { misere: true }, { size: 6 }, { size: 6, blackSeat: 1, holes: true, opening: 'random', seed: 7 }]) {
            const game = coopGame(options, [true, true, true]);
            for (let i = 0; i < 200 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options: saved, commands } = game.persist();
            expect(Game.replay(players, saved, commands).board).toEqual(game.board);
            expect(definition.result(game)).toEqual(game.winner === null ? { draw: true } : { coop: true, won: game.winner === 0 });
            const room = { code: 'ABCD', matchId: 1, players: team([false, false]).slice(0, 2) };
            const entries = matchRecord({ gameName: 'reversi', room, result: resultOf(definition, game, room) }).entries;
            expect(entries[0].outcome).toBe(entries[1].outcome);
        }
    });
});

describe('協力の保存と待った', () => {
    afterEach(() => clearSavedGame());

    it('続きから読み込める。待ったは、人の最後の手とそのあとの CPU の手を戻す', () => {
        const controller = new LocalGameController({ players: team(), options: { coop: true } });
        expect(controller.twoPlayers).toBe(false);
        expect(controller.send(next(controller.game))).toBe(true);
        controller.cancelCpu();
        controller.game.applyCommand(2, next(controller.game));
        expect(controller.send(next(controller.game))).toBe(true);
        controller.stop();

        const saved = loadSavedGame();
        expect(saved.players).toHaveLength(3);
        const resumed = new LocalGameController(saved);
        expect(resumed.undo()).toBe(true);
        expect(resumed.game.actors()).toEqual([1]);
        expect(resumed.getView().coop).toEqual({ you: 1, turn: 1, names: ['あお', 'あか'] });
        expect(resumed.hint()).not.toBeNull();
        resumed.stop();
    });
});

describe('協力のオンライン対戦', () => {
    const start = async (settings) => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あお', 'あか']);
        await clients[0].send('setSettings', { settings: { team: 'coop', ...settings } });
        await clients[0].send('start');
        return clients;
    };
    const legalMove = (view) => mv(view.moves[0]);

    it('設定のない部屋は対戦のまま', () => {
        const game = definition.create({ players: team([false, false]).slice(0, 2), settings: {}, firstSeat: 1, random: () => 0.1 });
        expect(game.players).toHaveLength(2);
        expect(game.coop).toBe(false);
    });

    it('ふたりが交互に打ち、そのつど CPU が打つ', async () => {
        const [a, b] = await start({ first: 'team' });
        expect([a.last('state').view.myTurn, b.last('state').view.myTurn]).toEqual([true, false]);
        await a.send('command', { command: legalMove(a.last('state').view) });
        const afterA = b.last('state').view;
        expect([afterA.ply, afterA.myTurn, afterA.coop.turn, afterA.you]).toEqual([2, true, 1, 0]);
        await b.send('command', { command: legalMove(afterA) });
        const afterB = a.last('state').view;
        expect([afterB.ply, afterB.myTurn, afterB.coop.turn]).toEqual([4, true, 0]);
    });

    it('CPU が先手なら、始めた時に CPU が1手打つ', async () => {
        const [a] = await start({ first: 'cpu' });
        const view = a.last('state').view;
        expect([view.ply, view.myTurn]).toEqual([1, true]);
    });

    it('片方が抜けたら CPU がその席を引き継ぎ、残った人が打ち続ける', async () => {
        const [a, b] = await start({ first: 'team' });
        await b.send('leave');
        await a.send('command', { command: legalMove(a.last('state').view) });
        const view = a.last('state').view;
        expect([view.ply, view.myTurn, view.coop.turn]).toEqual([4, true, 0]);
    });
});
