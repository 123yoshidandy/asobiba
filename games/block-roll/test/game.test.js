import { describe, it, expect } from 'vitest';
import Game, { DIFFICULTIES, parseBoard, roll, startState, stageCount } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { LEVELS } from '../public/js/levels.js';

describe('面', () => {
    it.each(DIFFICULTIES)('%s：12面以上あり、どれも記録した最短の手数で抜けられる', (level) => {
        expect(stageCount(level)).toBeGreaterThanOrEqual(12);
        for (const { rows, par } of LEVELS[level]) {
            const board = parseBoard(rows);
            const moves = solve(board, startState(board));
            expect(moves?.length).toBe(par);
        }
    });

    it('同じ面は2つない', () => {
        const all = DIFFICULTIES.flatMap((level) => LEVELS[level].map((l) => l.rows.join('/')));
        expect(new Set(all).size).toBe(all.length);
    });
});

describe('転がし方', () => {
    it('立つ・寝る・立つと、ますが進む', () => {
        const board = parseBoard(['S##G']);
        const lying = roll(board, startState(board), 'R');
        expect(lying.state).toMatchObject({ x: 1, o: 1 });
        const standing = roll(board, lying.state, 'R');
        expect(standing).toMatchObject({ fell: false, win: true });
    });

    it('薄い床は、寝ていれば乗れて、立つと落ちる', () => {
        const board = parseBoard(['S##x']);
        const lying = roll(board, startState(board), 'R');
        expect(roll(board, lying.state, 'R').fell).toBe(true);
        expect(roll(parseBoard(['Sxx']), startState(board), 'R').fell).toBe(false);
    });

    it('軽いスイッチは寝て触れても、重いスイッチは立ったときだけ橋が出る', () => {
        const soft = parseBoard(['Sa#1']);
        expect(roll(soft, startState(soft), 'R').state.bridges).toBe(1);
        const heavy = parseBoard(['S##A']);
        const lying = roll(heavy, startState(heavy), 'R');
        expect(lying.state.bridges).toBe(0);
        expect(roll(heavy, lying.state, 'R').state.bridges).toBe(1);
    });
});

describe('記録からの再現', () => {
    it('動かして、戻して、落ちても、同じ局面になる', () => {
        const game = new Game({ level: 'strong', stage: 0 });
        for (const dir of ['R', 'D', 'L', 'U', 'R', 'R']) game.applyCommand({ type: 'move', dir });
        game.applyCommand({ type: 'undo' });
        const again = Game.replay(game.options, game.commands);
        expect(again.state).toEqual(game.state);
        expect(again.falls).toBe(game.falls);
        expect(again.moves).toBe(game.moves);
    });

    it('手順どおりに動かすと抜けて、そのあとは受け付けない', () => {
        const game = new Game({ level: 'easy', stage: 0 });
        for (const dir of game.solution()) game.applyCommand({ type: 'move', dir });
        expect(game.solved).toBe(true);
        expect(game.moves).toBe(game.par);
        expect(game.applyCommand({ type: 'undo' })).toBeNull();
    });
});
