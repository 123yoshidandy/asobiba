import { describe, it, expect } from 'vitest';
import { pickSquare, chosenSquare } from '../public/js/choices.js';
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
