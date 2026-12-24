import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createTrack, reachable, moveResult, startY, traceMove, LENGTH_CHOICES } from '../public/js/rules.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import definition from '../server/src/game-definition.js';

describe('決まり', () => {
    it('どの種のコースも、ゴールまで行ける', () => {
        for (const length of LENGTH_CHOICES) {
            for (let seed = 0; seed < 30; seed++) expect(reachable(createTrack(seed, length))).toBe(true);
        }
    });

    it('前の移動に加速を足して進み、外に出る手は止まって休む', () => {
        const track = createTrack(1);
        const y = startY(track);
        expect(moveResult(track, { x: 6, y, vx: 0, vy: -1 }, 0, -1)).toMatchObject({ kind: 'ok', x: 6, y: y - 2, rest: 0 });
        expect(traceMove(track, 6, y, 0, 3)).toBe('out');
        expect(moveResult(track, { x: 6, y, vx: 0, vy: 2 }, 0, 1)).toMatchObject({ kind: 'out', rest: 3 });
    });

    it('ほかの車の点を選ぶと、ぶつかって休み、次の番が飛ぶ', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        const [a, b] = game.cars;
        expect(game.applyCommand(0, { type: 'move', ax: Math.sign(b.x - a.x), ay: -1 })).toBe(true);
        const hit = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        hit.cars[0].vx = 1;
        hit.cars[1].x = hit.cars[0].x + 1;
        expect(hit.applyCommand(0, { type: 'move', ax: 0, ay: 0 })).toBe(true);
        expect(hit.cars[0]).toMatchObject({ vx: 0, rest: 1 });
        expect(hit.applyCommand(1, { type: 'move', ax: 0, ay: -1 })).toBe(true);
        expect(hit.current).toBe(1);
        expect(hit.cars[0].rest).toBe(0);
    });

    it('記録からの再現', () => {
        const { game } = playMatch({ levels: ['strong', 'normal', 'easy'], seed: 5 });
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).cars).toEqual(game.cars);
    });

    it('1人でも最後まで走れる', () => {
        const { game } = playMatch({ levels: ['strong'], seed: 3 });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('断る操作は状態を変えない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 2 });
        const before = structuredClone(game.cars);
        expect(game.applyCommand(0, { type: 'move', ax: 2, ay: 0 })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', ax: 0, ay: 0 })).toBe(false);
        expect(game.cars).toEqual(before);
    });
});

describe('CPU と定義', () => {
    it('CPU だけのレースが最後まで進み、ふつうはやさしいに勝ち越す', () => {
        const r = runMatches({ games: 10, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('知らない長さはふつうになり、ビューに種は入らない', () => {
        const game = definition.create({ players: [{ id: 0, name: 'a' }, { id: 1, name: 'b' }], settings: { length: 'x' }, firstSeat: 1, random: () => 0.5 });
        expect(game.options.length).toBe('standard');
        expect(game.current).toBe(1);
        expect(JSON.stringify(definition.view(game, 0))).not.toContain('seed');
    });
});
