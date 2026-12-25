/** カロ（両端を止められた五は勝ちにならない） */
import { describe, it, expect } from 'vitest';
import Game, { trioConflict } from '../public/js/game.js';
import { createBoard, winningLine, BLACK, WHITE } from '../public/js/rules.js';
import { Position, VALUE, chooseMove, findVcf } from '../public/js/ai.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const at = (x, y) => y * 15 + x;
// 横1列（y=7）に、x から文字の順に置く（X 黒・O 白・. 空き）
const line = (x, cells, y = 7) => {
    const board = createBoard(15);
    [...cells].forEach((ch, i) => {
        if (ch !== '.') board[at(x + i, y)] = ch === 'X' ? BLACK : WHITE;
    });
    return board;
};
const wins = (board, x) => winningLine(board, 15, at(x, 7), { caro: true }) !== null;

describe('カロ', () => {
    it('両端を相手に止められた五は勝ちにならない。片端・盤の端・6つ以上は勝ち', () => {
        expect(wins(line(2, 'OXXXXXO'), 5)).toBe(false);
        expect(wins(line(2, 'OXXXXX.'), 5)).toBe(true);
        expect(wins(line(0, 'XXXXXO'), 2)).toBe(true);
        expect(wins(line(2, 'OXXXXXXO'), 5)).toBe(true);
    });

    it('CPU は、止められた五になる点を勝ちと数えない', () => {
        const pos = new Position(line(2, 'OXXXX.O'), 15, { caro: true });
        expect(pos.value(at(7, 7), BLACK)).toBeLessThan(VALUE.FIVE);
        expect(findVcf(pos, BLACK, 1)).toBeNull();
        // 開いた四でも、先の石で片方が止まれば勝てる
        const open = new Position(line(3, 'XXXX'), 15, { caro: true });
        expect(open.value(at(7, 7), BLACK)).toBeGreaterThanOrEqual(VALUE.FIVE);
        expect(chooseMove(line(2, 'OXXXX..'), 15, BLACK, { level: 'strong', caro: true }).sq).toBe(at(7, 7));
    });

    it('両端が止まった五では終わらない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { variant: 'caro', black: 0 });
        const moves = [[3, 7], [2, 7], [4, 7], [8, 7], [5, 7], [0, 0], [6, 7], [0, 1], [7, 7]];
        moves.forEach(([x, y]) => expect(game.applyCommand(game.current, { type: 'move', sq: at(x, y) })).toBe(true));
        expect(game.isOver()).toBe(false);
    });

    it('3人とは選べず、ロビーで3人にすると外れる', () => {
        expect(trioConflict({ variant: 'caro' })).toBeTruthy();
        expect(definition.settings.validate({ variant: 'caro' }, {}).variant).toBe('caro');
        expect(definition.settings.validate({ count: '3' }, { variant: 'caro' }).variant).toBe('standard');
    });

    it('CPU どうしで最後まで進み、記録から再現できる', () => {
        const game = new Game([{ name: 'a', isCPU: true, cpuLevel: 'normal' }, { name: 'b', isCPU: true, cpuLevel: 'normal' }], { variant: 'caro', seed: 3 });
        for (let i = 0; i < 230 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).result).toEqual(game.result);
    });
});
