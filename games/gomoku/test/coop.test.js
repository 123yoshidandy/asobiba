// 協力（ふたりで CPU と戦う）：席の順・勝敗・保存の読み込み・オンラインの通し
import { describe, it, expect, afterEach } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { resultOf, matchRecord } from 'netplay-kit/server/stats.js';
import Game from '../public/js/game.js';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { mv } from './helpers.js';

const store = new Map();
globalThis.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key)
};

const team = (cpu = [false, false, true]) => cpu.map((isCPU, i) => ({ name: ['あお', 'あか', 'CPU'][i], isCPU, cpuLevel: 'easy' }));
const coopGame = (options = {}, cpu) => new Game(team(cpu), { size: 15, black: 0, coop: true, ...options });
const play = (game, sq) => expect(game.applyCommand(game.actors()[0], mv(sq))).toBe(true);

describe('協力の席の順と勝敗', () => {
    it('人A → CPU → 人B → CPU → 人A の順に打ち、ふたりは同じ色を持つ', () => {
        const game = coopGame();
        const order = [];
        for (const sq of [0, 30, 1, 31, 2]) {
            order.push(game.actors()[0]);
            play(game, sq);
        }
        expect(order).toEqual([0, 2, 1, 2, 0]);
        expect([game.board[0], game.board[1], game.board[2]]).toEqual([1, 1, 1]);
        expect(game.applyCommand(0, mv(50))).toBe(false); // CPU の番
    });

    it('CPU が先手なら CPU → 人A → CPU → 人B', () => {
        const game = coopGame({ black: 1 });
        const order = [];
        for (const sq of [0, 30, 1, 31]) {
            order.push(game.actors()[0]);
            play(game, sq);
        }
        expect(order).toEqual([2, 0, 2, 1]);
    });

    it('五つ並べるとふたりの勝ち。投了は相手の勝ち', () => {
        const game = coopGame();
        for (let i = 0; i < 4; i++) { play(game, i); play(game, 30 + i * 2); }
        play(game, 4);
        expect(game.winner).toBe(0);
        const view = createGameView(game, 1);
        expect([view.you, view.winner, view.players.length]).toEqual([0, 0, 2]);
        expect(definition.result(game)).toEqual({ coop: true, won: true });

        const lost = coopGame();
        lost.applyCommand(1, { type: 'resign' });
        expect(lost.winner).toBe(1);
        expect(definition.result(lost)).toEqual({ coop: true, won: false });
    });

    it('協力でなければ、記録にもビューにも協力の項目はない', () => {
        const game = new Game(team([false, true]).slice(0, 2), { size: 15, black: 0 });
        expect('coop' in game.persist().options).toBe(false);
        expect('coop' in createGameView(game, 0)).toBe(false);
        expect(() => new Game(team(), { size: 15 })).toThrow();
    });

    it('CPU だけで、どの遊び方でも最後まで進み、記録から再現できる', () => {
        for (const options of [{}, { variant: 'vanish' }, { variant: 'misere', swap: true }, { field: 'gravity' }, { field: 'holes', clock: { main: 600000 } }]) {
            const game = coopGame({ size: 10, seed: 5, ...options }, [true, true, true]);
            for (let i = 0; i < 300 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options: saved, commands } = game.persist();
            expect(Game.replay(players, saved, commands).board).toEqual(game.board);
        }
    });
});

describe('協力の保存と待った', () => {
    afterEach(() => clearSavedGame());

    it('続きから読み込める。待ったは、人の最後の手とそのあとの CPU の手を戻す', () => {
        const controller = new LocalGameController({ players: team(), options: { size: 15, black: 0, coop: true } });
        expect(controller.twoPlayers).toBe(false);
        expect(controller.send(mv(0))).toBe(true);
        controller.cancelThinking();
        controller.game.applyCommand(2, mv(30));
        expect(controller.send(mv(1))).toBe(true);
        controller.stop();

        const saved = loadSavedGame();
        expect(saved.players).toHaveLength(3);
        const resumed = new LocalGameController(saved);
        expect(resumed.undo()).toBe(true);
        expect(resumed.game.actors()).toEqual([1]);
        expect(resumed.getView().coop).toEqual({ you: 1, turn: 1, names: ['あお', 'あか'] });
        resumed.stop();
    });
});

describe('協力のオンライン対戦', () => {
    const start = async (settings) => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あお', 'あか']);
        await clients[0].send('setSettings', { settings: { team: 'coop', ...settings } });
        await clients[0].send('start');
        return { server, clients };
    };

    it('設定のない部屋は対戦のまま', async () => {
        const game = definition.create({ players: team([false, false]).slice(0, 2), settings: { size: '15' }, random: () => 0.1, now: 0 });
        expect(game.players).toHaveLength(2);
        expect(game.coop).toBe(false);
    });

    it('ふたりが交互に打ち、そのつど CPU が打つ', async () => {
        const { clients: [a, b] } = await start({ first: 'team' });
        expect(a.last('state').view.myTurn).toBe(true);
        expect(b.last('state').view.myTurn).toBe(false);
        await a.send('command', { command: mv(0) });
        const afterA = b.last('state').view;
        expect([afterA.moveNumber, afterA.myTurn, afterA.coop.turn, afterA.you]).toEqual([2, true, 1, 0]);
        await b.send('command', { command: mv(afterA.board.indexOf(0)) });
        const afterB = a.last('state').view;
        expect([afterB.moveNumber, afterB.myTurn, afterB.coop.turn]).toEqual([4, true, 0]);
    });

    it('CPU が先手なら、始めた時に CPU が1手打つ', async () => {
        const { clients: [a] } = await start({ first: 'cpu' });
        const view = a.last('state').view;
        expect([view.moveNumber, view.myTurn, view.colors[0]]).toEqual([1, true, 2]);
    });

    it('片方が抜けたら CPU がその席を引き継ぎ、残った人が打ち続ける', async () => {
        const { clients: [a, b] } = await start({ first: 'team' });
        await b.send('leave');
        await a.send('command', { command: mv(0) });
        const view = a.last('state').view;
        expect([view.moveNumber, view.myTurn, view.coop.turn]).toEqual([4, true, 0]);
    });

    it('ふたりに同じ結果が記録される', () => {
        const game = coopGame();
        game.applyCommand(0, { type: 'resign' });
        const room = { code: 'ABCD', matchId: 1, players: team([false, false]).slice(0, 2) };
        const record = matchRecord({ gameName: 'gomoku', room, result: resultOf(definition, game, room) });
        expect(record.entries.map(e => [e.outcome, e.coop, e.vs])).toEqual([['loss', true, []], ['loss', true, []]]);
    });
});
