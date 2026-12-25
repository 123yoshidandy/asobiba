import { describe, it, expect } from 'vitest';
import Game, { dealHand, HAND_SIZE, MAX_ROUNDS } from '../public/js/game.js';
import { BOARDS, SIZE } from '../public/js/boards.js';
import { applyCard, applyBelts, push, respawn, distanceField, touchFlags } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';

const cell = (x, y) => y * SIZE + x;
const robot = (x, y, dir = 0) => ({ cell: cell(x, y), dir, alive: true, flags: 0, home: cell(x, y) });
const field = (extra = {}) => ({ id: `t${JSON.stringify(extra)}`, pits: new Set(), belts: {}, flags: [], walls: new Set(), ...extra });
const players = [{ name: 'A' }, { name: 'B' }];
const first = { type: 'program', cards: [0, 1, 2, 3] };

describe('盤の上の動き', () => {
    it('前にいるロボットを押す。壁があれば、だれも動かない', () => {
        const robots = [robot(1, 5, 1), robot(2, 5)];
        expect(push(field(), robots, 0, 1)).toBe(true);
        expect(robots.map(r => r.cell)).toEqual([cell(2, 5), cell(3, 5)]);
        const walled = field({ walls: new Set([cell(3, 5) * 4 + 1]) });
        expect(push(walled, robots, 0, 1)).toBe(false);
        expect(robots.map(r => r.cell)).toEqual([cell(2, 5), cell(3, 5)]);
    });

    it('穴と盤の外に出ると落ち、残りは動かない。戻る場所から上向きで戻る', () => {
        const board = field({ pits: new Set([cell(1, 0)]) });
        const robots = [robot(0, 0, 1)];
        applyCard(board, robots, 0, 'f3');
        expect(robots[0].alive).toBe(false);
        respawn(board, robots);
        expect(robots[0]).toMatchObject({ cell: cell(0, 0), dir: 0, alive: true });
        applyCard(board, robots, 0, 'f1');
        expect(robots[0].alive).toBe(false);
    });

    it('コンベアは、行き先がぶつかる2台を動かさず、並んだ列はそろって運ぶ', () => {
        const meet = field({ belts: { [cell(1, 1)]: 1, [cell(3, 1)]: 3 } });
        const robots = [robot(1, 1), robot(3, 1)];
        applyBelts(meet, robots);
        expect(robots.map(r => r.cell)).toEqual([cell(1, 1), cell(3, 1)]);
        const line = field({ belts: { [cell(1, 1)]: 1, [cell(2, 1)]: 1 } });
        const two = [robot(1, 1), robot(2, 1)];
        applyBelts(line, two);
        expect(two.map(r => r.cell)).toEqual([cell(2, 1), cell(3, 1)]);
    });

    it('旗は順番どおりにだけ取れる', () => {
        const board = field({ flags: [cell(0, 0), cell(1, 0)] });
        const robots = [robot(1, 0)];
        expect(touchFlags(board, robots)).toBe(false);
        robots[0].cell = cell(0, 0);
        expect(touchFlags(board, robots)).toBe(true);
        expect(robots[0]).toMatchObject({ flags: 1, home: cell(0, 0) });
    });

    it('どの盤でも、すべての始めの位置から順に旗へ行ける', () => {
        for (const board of Object.values(BOARDS)) {
            expect(board.flags.length).toBe(3);
            expect(board.starts.length).toBe(4);
            for (const start of board.starts) expect(distanceField(board, 0)[start * 4]).toBeLessThan(99);
            for (let f = 1; f < board.flags.length; f++) expect(distanceField(board, f)[board.flags[f - 1] * 4]).toBeLessThan(99);
        }
    });
});

describe('対局の進行', () => {
    it('手札は席ごと・回ごとに決まる8枚', () => {
        expect(dealHand(7, 1, 0)).toHaveLength(HAND_SIZE);
        expect(dealHand(7, 1, 0)).toEqual(dealHand(7, 1, 0));
    });

    it('全員がそろうまで動かない', () => {
        const game = new Game(players, { seed: 3 });
        expect(game.applyCommand(0, first)).toBe(true);
        expect(game.applyCommand(0, first)).toBe(false);
        expect(game.lastRound).toBe(null);
        expect(game.applyCommand(1, first)).toBe(true);
        expect(game.lastRound.round).toBe(1);
        expect(game.round).toBe(2);
    });

    it('おかしな命令は断る', () => {
        const game = new Game(players, { seed: 3 });
        const before = JSON.stringify(game.persist());
        for (const cards of [[0, 1, 2], [0, 0, 1, 2], [0, 1, 2, 8], [0, 1, 2, 1.5], 'x']) {
            expect(game.applyCommand(0, { type: 'program', cards })).toBe(false);
        }
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('上限の回数で必ず終わる', () => {
        const game = new Game(players, { seed: 5 });
        while (!game.isOver()) game.applyCommand(game.actors()[0], first);
        expect(game.round).toBeLessThanOrEqual(MAX_ROUNDS);
        expect(game.winners.length).toBeGreaterThan(0);
    });
});

describe('ビュー', () => {
    it('ほかの人の手札・伏せた命令・種は入らない', () => {
        const game = new Game(players, { seed: 987654321 });
        game.applyCommand(1, first);
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(game.hands[0]);
        expect(view.yourProgram).toBe(null);
        expect(view.players[1].ready).toBe(true);
        const text = JSON.stringify(view);
        expect(text).not.toContain('987654321');
        expect(text).not.toContain(JSON.stringify(game.hands[1]));
        expect(text).not.toContain(JSON.stringify(game.programs[1]));
        expect(createGameView(game, null).hand).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('途中まで進めた対局が、同じ状態になる', () => {
        const game = new Game(players, { seed: 11, board: 'holes' });
        for (let i = 0; i < 9 && !game.isOver(); i++) game.applyCommand(game.actors()[0], { type: 'program', cards: [i % 8, (i + 1) % 8, (i + 3) % 8, (i + 5) % 8] });
        const data = game.persist();
        const again = Game.replay(data.players, data.options, data.commands);
        expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
    });
});
