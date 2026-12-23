import { describe, it, expect } from 'vitest';
import { suggest, hintText, commandText } from '../public/js/hint.js';
import { createGame, applyCommand, MARK_FLAG } from '../public/js/game.js';
import { pickLayout } from '../public/js/solver.js';

const solvable = (level, start, seed = 1) => {
    const { layout } = pickLayout(seed, level, start, { limit: 400 });
    return createGame({ seed, level, start, layout });
};

describe('ヒント', () => {
    it('まだ開けていないときは、最初のマスをすすめる（地雷は踏まない）', () => {
        const game = createGame({ seed: 1, level: 'beginner' });
        expect(suggest(game).kind).toBe('first');
        expect(hintText(game, suggest(game))).toMatch('最初');
    });

    it('確実に安全なマスをすすめ、それを開けても地雷を踏まない', () => {
        for (let k = 0; k < 10; k++) {
            const game = solvable('intermediate', 120 + k, k + 1);
            for (let guard = 0; guard < 400 && game.status === 'playing'; guard++) {
                const hint = suggest(game);
                if (hint.kind === 'safe') {
                    expect(game.mines[hint.cell]).toBe(0);
                    expect(game.opened[hint.cell]).toBe(0);
                    applyCommand(game, { type: 'open', i: hint.cell });
                } else if (hint.kind === 'mine') {
                    expect(game.mines[hint.cell]).toBe(1);
                    applyCommand(game, { type: 'mark', i: hint.cell, mark: MARK_FLAG });
                } else {
                    break;
                }
            }
            expect(game.status).toBe('won');
        }
    });

    it('確実に地雷のマスは、旗を立てたら、もうすすめない', () => {
        const game = solvable('beginner', 40, 3);
        // 安全なマスがなくなるまで開ける
        for (let guard = 0; guard < 200; guard++) {
            const hint = suggest(game);
            if (hint.kind !== 'safe') break;
            applyCommand(game, { type: 'open', i: hint.cell });
        }
        const hint = suggest(game);
        if (hint.kind === 'mine') {
            applyCommand(game, { type: 'mark', i: hint.cell, mark: MARK_FLAG });
            expect(suggest(game).cell).not.toBe(hint.cell);
        }
    });

    it('安全なマスに旗が立っていたら、旗がまちがいだと伝える', () => {
        const game = solvable('beginner', 40, 4);
        const hint = suggest(game);
        expect(hint.kind).toBe('safe');
        applyCommand(game, { type: 'mark', i: hint.cell, mark: MARK_FLAG });
        const next = suggest(game);
        expect(next).toMatchObject({ kind: 'wrongFlag', cell: hint.cell });
        expect(hintText(game, next)).toMatch('旗がまちがっています');
    });

    it('確実に決まるマスがなければ「運に頼る場面です」', () => {
        // 解けない盤を探し、行き詰まるまで進める
        for (let seed = 1; seed < 400; seed++) {
            const game = createGame({ seed, level: 'expert', start: 200 });
            for (let guard = 0; guard < 500 && game.status === 'playing'; guard++) {
                const hint = suggest(game);
                if (hint.kind === 'safe') applyCommand(game, { type: 'open', i: hint.cell });
                else if (hint.kind === 'mine') applyCommand(game, { type: 'mark', i: hint.cell, mark: MARK_FLAG });
                else break;
            }
            if (game.status !== 'playing') continue;
            const hint = suggest(game);
            expect(hint.kind).toBe('luck');
            expect(hint.cell).toBeNull();
            expect(hintText(game, hint)).toBe('運に頼る場面です。確実に決まるマスはありません');
            return;
        }
        throw new Error('運に頼る盤が見つからなかった');
    });

    it('根拠の数字を全部返し、盤を入れ替えて描くときは行と列を入れ替えて呼ぶ', () => {
        const game = solvable('beginner', 40, 4);
        const hint = suggest(game);
        expect(hint.basis.length).toBeGreaterThan(0);
        hint.basis.forEach(i => expect(game.opened[i]).toBe(1));
        expect(hintText(game, hint)).toMatch('地雷');
        expect(commandText(game, { type: 'open', i: 11 }, { flip: true })).toBe('3行2列を開く');
    });

    it('終わった局面では、何もすすめない', () => {
        const game = createGame({ seed: 2, level: 'beginner', start: 10, layout: 2 });
        game.status = 'lost';
        expect(suggest(game).kind).toBe('none');
    });

    it('操作を短い文にする', () => {
        const game = createGame({ seed: 1, level: 'beginner' });
        expect(commandText(game, { type: 'open', i: 10 })).toBe('2行2列を開く');
        expect(commandText(game, { type: 'chord', i: 0 })).toBe('1行1列のまわりを開く');
        expect(commandText(game, { type: 'mark', i: 0, mark: 1 })).toBe('1行1列に旗を立てる');
        expect(commandText(game, { type: 'mark', i: 0, mark: 0 })).toBe('1行1列の印を外す');
    });
});
