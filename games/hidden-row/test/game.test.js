import { describe, it, expect } from 'vitest';
import Game, { TILE_COUNT } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { players, rig, snapshot, B, W } from './helpers.js';

const ids = (row) => row.map(t => t.id);

describe('ルール', () => {
    it.each([[2, 4], [3, 4], [4, 3]])('%i人は%i枚ずつ。小さい順（同じ数は黒が左）に並ぶ', (count, size) => {
        const game = new Game(players(count), { seed: 3 });
        game.players.forEach(p => {
            expect(p.row).toHaveLength(size);
            expect(ids(p.row)).toEqual(ids(p.row).sort((a, b) => a - b));
        });
        const all = [...game.players.flatMap(p => ids(p.row)), ...game.deck, game.drawn];
        expect(new Set(all).size).toBe(TILE_COUNT);
        expect(B(5)).toBeLessThan(W(5));
    });

    it('当たりは表になり、止めると引いた札を伏せて数の場所に入れる', () => {
        const game = rig({ rows: [[B(1), B(8)], [W(3), W(9)]], drawn: W(5), deck: [B(0)] });
        expect(game.applyCommand(0, { type: 'guess', target: 1, index: 0, value: 3 })).toBe(true);
        expect(game.players[1].row[0].open).toBe(true);
        expect(game.phase).toBe('decide');
        expect(game.applyCommand(0, { type: 'stop' })).toBe(true);
        expect(ids(game.players[0].row)).toEqual([B(1), W(5), B(8)]);
        expect(game.players[0].row[1].open).toBe(false);
        expect(game.turn).toBe(1);
        expect(game.drawn).toBe(B(0));
    });

    it('はずれは、引いた札を表にして入れる。はずれた数は残る', () => {
        const game = rig({ rows: [[B(1), B(8)], [W(3), W(9)]], drawn: W(5) });
        game.applyCommand(0, { type: 'guess', target: 1, index: 1, value: 4 });
        expect(game.players[1].row[1].not).toEqual([4]);
        expect(game.players[0].row[1]).toMatchObject({ id: W(5), open: true });
        expect(game.turn).toBe(1);
    });

    it('山がないときのはずれは、自分の伏せ札を1枚選んで表にする', () => {
        const game = rig({ rows: [[B(1), B(8)], [W(3), W(9)]] });
        game.applyCommand(0, { type: 'guess', target: 1, index: 0, value: 4 });
        expect(game.phase).toBe('penalty');
        expect(game.applyCommand(0, { type: 'stop' })).toBe(false);
        expect(game.applyCommand(0, { type: 'reveal', index: 1 })).toBe(true);
        expect(game.players[0].row[1].open).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('全部表になった人は脱落し、最後の1人の勝ち', () => {
        const game = rig({ rows: [[B(1)], [[W(3), false]], [B(4)]] });
        game.applyCommand(0, { type: 'guess', target: 1, index: 0, value: 3 });
        expect(game.outOrder).toEqual([1]);
        expect(game.phase).toBe('decide');
        game.applyCommand(0, { type: 'guess', target: 2, index: 0, value: 4 });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(0, { type: 'stop' })).toBe(false);
    });

    it('通らない操作は状態を変えない', () => {
        const game = rig({ rows: [[B(1), B(8)], [[W(3), true], W(9)]], drawn: W(5) });
        const before = snapshot(game);
        [[1, { type: 'stop' }], [0, { type: 'stop' }], [0, { type: 'reveal', index: 0 }], [0, { type: 'guess', target: 0, index: 0, value: 1 }],
            [0, { type: 'guess', target: 1, index: 0, value: 3 }], [0, { type: 'guess', target: 1, index: 1, value: 12 }],
            [0, { type: 'guess', target: 1, index: 9, value: 1 }], [0, { type: 'proxy' }], [0, null]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('ビュー', () => {
    it('相手の伏せた数・引いた札の数・山・シードは入らない', () => {
        const game = rig({ rows: [[B(1), B(8)], [[W(3), true], W(9)]], drawn: W(5), deck: [B(0), B(2)] });
        const view = createGameView(game, 1);
        expect(view.players[0].row.map(t => t.id)).toEqual([null, null]);
        expect(view.players[1].row.map(t => t.id)).toEqual([W(3), W(9)]);
        expect(view.drawn).toEqual({ color: 1, id: null });
        expect(view.deckCount).toBe(2);
        expect(createGameView(game, 0).drawn.id).toBe(W(5));
        const watcher = createGameView(game, null);
        expect(watcher.players.flatMap(p => p.row).map(t => t.id)).toEqual([null, null, W(3), null]);
        expect(JSON.stringify(watcher)).not.toMatch(/seed|"deck"/);
    });
});

describe('記録からの再現', () => {
    it.each([2, 3, 4])('%i人：記録から同じ局面になる', (count) => {
        const game = new Game(players(count), { seed: 77 });
        for (let i = 0; i < 500 && !game.isOver(); i++) {
            expect(game.applyCommand(game.turn, suggest(game, game.turn)), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});

describe('列に入った札の場所', () => {
    it('はずれと「止める」で、どこに入ったかを残す', () => {
        const rows = [[B(1), B(8)], [W(3), W(9)]];
        const miss = rig({ rows, drawn: W(5), deck: [B(10)] });
        miss.applyCommand(0, { type: 'guess', target: 1, index: 0, value: 0 });
        expect(miss.last.added).toBe(1);
        expect(miss.players[0].row[1]).toMatchObject({ id: W(5), open: true });
        const stop = rig({ rows, drawn: W(11), deck: [B(10)] });
        stop.applyCommand(0, { type: 'guess', target: 1, index: 0, value: 3 });
        stop.applyCommand(0, { type: 'stop' });
        expect(stop.last).toMatchObject({ kind: 'stop', seat: 0, added: 2 });
    });
});
