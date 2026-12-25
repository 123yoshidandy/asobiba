import { describe, it, expect } from 'vitest';
import { boardSvg, boardHtml, marksHtml, cellPoint, tokenPosition, heightUnits, faceLabel, faceKind } from '../public/js/board-view.js';
import { BOARDS, BOARD_IDS, previewMove } from '../public/js/boards.js';

const boards = BOARD_IDS.map(id => BOARDS[id]);
const squares = (svg) => [...svg.matchAll(/data-cell="(\d+)" x="([\d.]+)" y="([\d.]+)"/g)].map(([, n, x, y]) => [Number(n), Number(x), Number(y)]);
const count = (text, part) => text.split(part).length - 1;

describe('ヘビとはしごの盤の描画', () => {
    it('どの盤も、1からゴールまでのマスを折り返して下から並べる', () => {
        for (const board of boards) {
            const list = squares(boardSvg(board));
            expect(list.map(([n]) => n)).toEqual(Array.from({ length: board.goal }, (_, i) => i + 1));
            expect(list.filter(([n, x, y]) => {
                const point = cellPoint(board, n);
                return Math.abs(point.x - 0.5 - (x - 0.025)) > 0.001 || Math.abs(point.y - 0.5 - (y - 0.025)) > 0.001;
            })).toEqual([]);
            expect(cellPoint(board, 1)).toEqual({ x: 0.5, y: board.rows - 0.5 });
            expect(cellPoint(board, board.goal)).toEqual({ x: 0.5, y: 0.5 });
        }
    });

    it('はしごとヘビを盤の定義の数だけ描く', () => {
        for (const board of boards) {
            const svg = boardSvg(board);
            expect(count(svg, 'class="ladder"')).toBe(Object.keys(board.ladders).length);
            expect(count(svg, 'class="snake"')).toBe(Object.keys(board.snakes).length);
            expect(svg).not.toContain('NaN');
        }
    });

    it('4人がどのマス（ふりだしを含む）にいても、駒は盤の中で重ならない', () => {
        for (const board of boards) {
            for (let cell = 0; cell <= board.goal; cell++) {
                const list = [0, 1, 2, 3].map(seat => tokenPosition(board, seat, cell));
                expect(new Set(list.map(p => `${p.left},${p.top}`)).size).toBe(4);
                expect(list.filter(p => p.left < 0 || p.left > 100 || p.top < 0 || p.top > 100)).toEqual([]);
            }
        }
    });

    it('駒と印を、そのマスの位置に重ねる', () => {
        const [board] = boards;
        const html = boardHtml(board, { seats: [0, 1, 2, 3].map(seat => ({ seat, pos: seat * 7, you: seat === 0 })), marks: [{ cell: 1, text: '3', kind: 'walk' }] });
        expect(html.match(/style="left:[\d.]+%;top:[\d.]+%" class="token/g)).toHaveLength(4);
        const mark = marksHtml(board, [{ cell: 1, text: '3', kind: 'walk' }]);
        expect(html).toContain(mark);
        const [, left, top] = mark.match(/left:([\d.]+)%;top:([\d.]+)%/);
        expect(Number(left)).toBeCloseTo((0.5 + 0.26) / board.cols * 100, 2);
        expect(Number(top)).toBeCloseTo((board.rows - 0.5 - 0.27) / heightUnits(board) * 100, 2);
    });

    it('目の行き先の短い字は、ゴール・動けない・はしご・ヘビを分ける', () => {
        const [board] = boards;
        const of = (pos, value) => previewMove(board, pos, value, 'exact');
        expect([faceLabel(of(94, 6)), faceKind(of(94, 6))]).toEqual(['ゴール', 'goal']);
        expect([faceLabel(of(99, 6)), faceKind(of(99, 6))]).toEqual(['動けない', 'none']);
        expect([faceLabel(of(0, 3)), faceKind(of(0, 3))]).toEqual(['↑22', 'ladder']);
        expect([faceLabel(of(24, 1)), faceKind(of(24, 1))]).toEqual(['↓5', 'snake']);
        expect([faceLabel(of(0, 1)), faceKind(of(0, 1))]).toEqual(['→1', 'walk']);
    });
});
