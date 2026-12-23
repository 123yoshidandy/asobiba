import { describe, it, expect } from 'vitest';
import { pickSquare, chosenSquare, tapCell } from '../public/js/choices.js';
import { squareCells } from '../public/js/board.js';
import { at } from './helpers.js';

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
