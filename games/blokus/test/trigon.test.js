import { describe, it, expect } from 'vitest';
import Game, { canPlaceCells, placedCells } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { TRI_ORDER, TRI_PIECES, triGeometry, rotateTri, flipTri, triMarks } from '../public/js/trigon.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const trigon = (n, cpu = false, seed = 1) => new Game(players(n, cpu), { seed, startPlayer: 0, board: 'trigon' });
// 開始点を覆うように、1マスの駒を置く（下向きのマスには、下向きの向きで置く）
const placeOne = (game, [x, y]) => {
    const orient = triGeometry(game.trigon).isUp(x, y) ? 0 : 1;
    const [[cx, cy]] = TRI_PIECES.t1.orientations[orient];
    return game.applyCommand(game.actors()[0], { type: 'place', piece: 't1', orient, x: x - cx, y: y - cy });
};
const cellsOf = (game) => game.board.filter(v => v !== -2).length;

describe('三角の盤', () => {
    it('駒は22個・110マス。向きは12通りで、回す・裏返すは同じ駒の向きになる', () => {
        expect(TRI_ORDER).toHaveLength(22);
        expect(TRI_ORDER.reduce((n, k) => n + TRI_PIECES[k].size, 0)).toBe(110);
        const canon = (k) => TRI_PIECES[k].orientations.map(o => JSON.stringify(o)).sort()[0];
        expect(new Set(TRI_ORDER.map(canon)).size).toBe(22);
        for (let t = 0; t < 12; t++) {
            expect(flipTri(flipTri(t))).toBe(t);
            expect([0, 1, 2, 3, 4, 5].reduce(r => rotateTri(r), t)).toBe(t);
        }
    });

    it('2人と4人は486マス、3人は384マスで3色', () => {
        expect(cellsOf(trigon(2))).toBe(486);
        expect(cellsOf(trigon(4))).toBe(486);
        expect(cellsOf(trigon(3))).toBe(384);
        expect(trigon(3).owners).toEqual([0, 1, 2]);
    });

    it('2人の2色は向かい合う開始点、3人は1つおきの開始点', () => {
        const two = trigon(2);
        const points = triGeometry(9).starts;
        expect(placeOne(two, points[0])).toBe(true);
        expect(placeOne(two, points[3])).toBe(false);
        expect(placeOne(two, points[1])).toBe(true);
        expect(two.startsFor(2)).toEqual([points[3]]);
        const three = trigon(3);
        const small = triGeometry(8).starts;
        expect(placeOne(three, small[0])).toBe(true);
        expect(three.startsFor(1)).toEqual([small[2], small[4]]);
    });

    it('同じ色とは頂点で接してよく、辺で接してはいけない', () => {
        const game = trigon(4);
        const [x, y] = triGeometry(9).starts[0];
        expect(placeOne(game, [x, y])).toBe(true);
        expect(canPlaceCells(game.board, 0, [[x + 1, y]], false)).toBe(false);
        expect(canPlaceCells(game.board, 0, [[x + 2, y]], false)).toBe(true);
    });

    it('CPU 同士が、人数と強さを変えても最後まで進み、記録から再現できる', () => {
        for (const levels of [['easy', 'easy'], ['easy', 'normal', 'easy'], ['strong', 'easy', 'easy', 'easy']]) {
            const game = new Game(levels.map((level, i) => ({ name: 'P' + i, isCPU: true, cpuLevel: level })), { seed: 2, board: 'trigon' });
            for (let i = 0; i < 100 && !game.isOver(); i++) runCpuStep(game);
            expect(game.isOver()).toBe(true);
            game.commands.forEach(({ command }) => expect(placedCells(command.piece, command.orient, command.x, command.y)).toHaveLength(TRI_PIECES[command.piece].size));
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
        }
    }, 120000);

    it('部屋の設定で選べて、4人まで始められる', () => {
        const settings = definition.settings.validate({ board: 'trigon' }, definition.settings.defaults());
        expect(settings).toEqual({ board: 'trigon', level: 'normal' });
        expect(definition.maxPlayersFor(settings)).toBe(4);
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings, random: () => 0.5 });
        expect(game.trigon).toBe(8);
    });
});

describe('三角の盤の色ごとの印', () => {
    it('黄・赤・緑の印を持ち、青は無地', () => {
        for (const up of [true, false]) {
            const html = triMarks(3, 2, up);
            expect(html.match(/mk-(yellow|red|green)/g)).toEqual(['mk-yellow', 'mk-red', 'mk-green']);
            expect(html).not.toContain('mk-blue');
            expect(html).not.toMatch(/NaN|undefined/);
        }
    });
});
