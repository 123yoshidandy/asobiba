import { describe, it, expect } from 'vitest';
import { pickSquare, chosenSquare, tapCell, treasureShare, decidingPlace, stakes, warSides, announceLines } from '../public/js/choices.js';
import { squareCells } from '../public/js/board.js';
import { at, newGame, clearBoard, putTile, putLeader } from './helpers.js';
import { finalValues } from '../public/js/game.js';
import { COLORS } from '../public/js/data.js';

describe('記念碑の場所を選ぶ', () => {
    const squares = [at(2, 2), at(2, 3)]; // 横に重なる2つの正方形

    it('初めは1つ目。候補にない値は使わない', () => {
        expect(chosenSquare(squares, null)).toBe(squares[0]);
        expect(chosenSquare(squares, squares[1])).toBe(squares[1]);
    });

    it('片方だけに含まれるマスを押すと、そちらになる', () => {
        expect(pickSquare(squares, squares[0], squareCells(squares[1])[1])).toBe(squares[1]);
        expect(pickSquare(squares, squares[1], squareCells(squares[0])[0])).toBe(squares[0]);
    });

    it('両方に含まれるマスは、押すたびに替わる。外のマスは変えない', () => {
        const shared = squareCells(squares[0])[1];
        expect(pickSquare(squares, squares[0], shared)).toBe(squares[1]);
        expect(pickSquare(squares, squares[1], shared)).toBe(squares[0]);
        expect(pickSquare(squares, squares[1], at(8, 8))).toBe(squares[1]);
    });
});

describe('盤を押したときの下書きと確定', () => {
    const legal = new Set([at(2, 2)]);
    const near = { legal, cell: at(2, 3), point: { x: 3.2, y: 2.5 }, snap: 1.6 };

    it('置けるマスは、下書きと同じマスを押したときだけ確定する', () => {
        const tap = { legal, cell: at(2, 2), point: { x: 2.5, y: 2.5 }, snap: 1.6 };
        expect(tapCell({ ...tap, target: null })).toEqual({ pick: at(2, 2), confirm: false });
        expect(tapCell({ ...tap, target: at(2, 2) })).toEqual({ pick: at(2, 2), confirm: true });
    });

    it('置けないマスは吸い付くだけで、何回押しても確定しない', () => {
        expect(tapCell({ ...near, target: null })).toEqual({ pick: at(2, 2), confirm: false });
        expect(tapCell({ ...near, target: at(2, 2) })).toEqual({ pick: at(2, 2), confirm: false });
    });

    it('遠いマスは何も選ばない', () => {
        expect(tapCell({ legal, cell: at(2, 8), point: { x: 8.5, y: 2.5 }, target: null, snap: 1.6 })).toEqual({ pick: null, confirm: false });
    });
});

describe('結果の内訳', () => {
    it('宝物を足した色は、最後の点と合う', () => {
        const scores = { red: 3, black: 1, blue: 5, green: 1 };
        const added = treasureShare(scores, 4);
        expect(COLORS.map(c => scores[c] + added[c]).sort((a, b) => a - b)).toEqual(finalValues(scores, 4));
    });

    it('差が付いた位置を返す', () => {
        expect(decidingPlace([[2, 5, 6, 7], [2, 4, 9, 9]], 1)).toBe(1);
        expect(decidingPlace([[2, 2, 2, 2], [2, 2, 2, 2]], 2)).toBe(-1);
    });
});

describe('争いの点と強さ', () => {
    const setup = () => {
        const game = newGame(2);
        clearBoard(game);
        putLeader(game, at(2, 1), 0, 'black');
        putTile(game, at(2, 2), 'black');
        putLeader(game, at(2, 5), 1, 'black');
        putTile(game, at(2, 4), 'black');
        putTile(game, at(1, 4), 'black');
        game.war = { cell: at(2, 3), color: 'red', seat: 0, pending: [] };
        return game;
    };

    it('外乱は、負ける側のその色のタイルの数＋1点', () => {
        const conflict = { kind: 'war', leaderColor: 'black', attacker: { seat: 0, cell: at(2, 1) }, defender: { seat: 1, cell: at(2, 5) } };
        expect(stakes(setup(), conflict, 0)).toEqual({ win: 3, lose: 2 });
        expect(stakes(setup(), { ...conflict, kind: 'revolt' }, 0)).toEqual({ win: 1, lose: 1 });
    });

    it('攻める側を先に並べる', () => {
        const fight = { color: 'black', cells: [at(2, 1), at(2, 5)] };
        expect(warSides(setup(), fight, 1)).toEqual([{ seat: 1, strength: 2 }, { seat: 0, strength: 1 }]);
    });
});

describe('知らせ', () => {
    it('1回の更新分をまとめ、自分の手は省く', () => {
        const name = (seat) => `P${seat}`;
        const events = [
            { type: 'catastrophe', seat: 1, cell: 0 },
            { type: 'withdraw', seat: 0, color: 'black', cell: 1, forced: true },
            { type: 'withdraw', seat: 0, color: 'red', cell: 2 },
            { type: 'turn', seat: 0 }
        ];
        const lines = announceLines(events, 0, name);
        expect(lines.length).toBe(2);
        expect(lines[0]).toContain('P1');
        expect(lines[1]).toContain('神殿を失って');
    });
});
