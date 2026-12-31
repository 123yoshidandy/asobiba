import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, suggest } from '../public/js/cpu-player.js';
import { analyze, evaluate, WIN, MATE } from '../public/js/engine.js';
import { RED, BLACK, KING, ROOK, HORSE, PAWN, CANNON, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';
import Game from '../public/js/game.js';
import { createHash } from 'node:crypto';

const viewOf = (board, current = 0) => createGameView(gameWith(board, { current }), current);

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'easy', 'normal']);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる（引き分けも終わりに数える）', () => {
        const pairs = [
            [['easy', 'easy'], 0], [['normal', 'normal'], 0], [['easy', 'strong'], 2]
        ];
        pairs.forEach(([levels, seed]) => {
            const { game } = playMatch({ levels, seed });
            expect(game.isOver(), `${levels} ${seed}`).toBe(true);
        });
    }, 180000);

    it('ふつうはやさしいに、つよいはふつうに勝ち越す（引き分けを除いて）', () => {
        const a = runMatches({ games: 6, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(5);
        expect(a.winsB).toBeLessThanOrEqual(1);
        const b = runMatches({ games: 2, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(2);
        expect(b.winsB).toBe(0);
    }, 240000);
});

describe('手の選び方', () => {
    // 黒の将 (0,4)。赤の車を (5,0) から (0,0) へ動かせば詰み
    const mateBoard = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 1, 8], [ROOK, RED, 5, 0]]);

    it('ふつう・つよいは、1手で勝ちを決める手（詰み・動ける手を奪うステイルメイト）を選ぶ', () => {
        for (const level of ['normal', 'strong']) {
            const move = chooseMove(viewOf(mateBoard), level);
            const game = gameWith(mateBoard);
            expect(game.applyCommand(0, { type: 'move', ...move }), level).toBe(true);
            expect(game.isOver(), level).toBe(true);
            expect(game.winner, level).toBe(0);
        }
    });

    it('ふつうは、ときどき読まずに指す（見落とし）。1手の詰みは必ず指す', () => {
        const free = viewOf(boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 6, 0], [CANNON, BLACK, 6, 6]]));
        let missed = 0;
        for (let ply = 0; ply < 60; ply++) {
            const move = chooseMove({ ...free, ply }, 'normal');
            if (move.from !== sq(6, 0) || move.to !== sq(6, 6)) missed++;
            const mate = gameWith(mateBoard);
            expect(mate.applyCommand(0, { type: 'move', ...chooseMove({ ...viewOf(mateBoard), ply }, 'normal') })).toBe(true);
            expect(mate.winner, `${ply}`).toBe(0);
        }
        expect(missed).toBeGreaterThan(5);
        expect(missed).toBeLessThan(40);
    });

    it('どの強さも、必ず指せる手を返す', () => {
        const game = gameWith(startBoard());
        for (const level of CPU_LEVELS) {
            const view = createGameView(game, game.current);
            const c = decide(view, level);
            expect(view.moves.some(m => m.from === c.from && m.to === c.to), level).toBe(true);
        }
    });

    it('タダで取れる駒を取る・取られる駒を逃がす（ふつう・つよい）', () => {
        // 赤の車が黒の砲を取れる（取り返されない）
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 6, 0], [CANNON, BLACK, 6, 6]]);
        for (const level of ['normal', 'strong']) {
            expect(chooseMove(viewOf(board), level, null, { slip: false }), level).toEqual({ from: sq(6, 0), to: sq(6, 6) });
        }
    });

    it('取り返される駒の取りは避ける（つよい）：守られた兵を車で取ると車を失う', () => {
        // 赤の車で黒の卒 (6,5) を取ると、黒の馬 (4,4)… ではなく、黒の車 (6,8) に取り返される。ほかに取れる駒（タダの卒 (3,0)）がある
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 6, 0], [PAWN, BLACK, 6, 5], [ROOK, BLACK, 6, 8], [PAWN, BLACK, 3, 0]]);
        const move = chooseMove(viewOf(board), 'strong');
        expect(move).not.toEqual({ from: sq(6, 0), to: sq(6, 5) });
    });

    it('やさしいも、局面を変えながら20回、指せる手を返す', () => {
        const game = gameWith(startBoard());
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const c = decide(view, 'easy');
            expect(view.moves.some(m => m.from === c.from && m.to === c.to)).toBe(true);
            game.applyCommand(game.current, c);
        }
    });

    it('3回目になる手（千日手）は避けて、別の手を選ぶ。引き分けにしかならなければ引き分けを選ぶ', () => {
        const board = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 5, 0], [PAWN, BLACK, 3, 8]]);
        const view = viewOf(board);
        const free = chooseMove(view, 'normal', null, { slip: false });
        // 自由な局面で選んだ手が「3回目」だと言われたら、別の手になる
        const seen = (after) => (after[free.to] && after[free.from] === 0 && after[free.to] === board[free.from] ? 2 : 0);
        const other = chooseMove(view, 'normal', seen, { slip: false });
        expect(other).not.toEqual(free);
    });
});

describe('評価と読み', () => {
    it('始めの局面は、赤から見ても黒から見ても同じ評価（左右対称）', () => {
        const board = startBoard();
        expect(evaluate(board, RED)).toBe(evaluate(board, BLACK));
    });

    it('盤を180度回して赤と黒を入れ替えても、同じ評価になる', () => {
        const board = boardOf([[KING, RED, 9, 4], [KING, BLACK, 0, 3], [ROOK, RED, 4, 2], [HORSE, BLACK, 2, 6], [PAWN, RED, 3, 4], [CANNON, BLACK, 6, 1]]);
        const mirrored = Array(90).fill(0);
        board.forEach((p, i) => { if (p) mirrored[89 - i] = p ^ 8; });
        expect(evaluate(board, RED)).toBe(evaluate(mirrored, BLACK));
        expect(evaluate(board, BLACK)).toBe(evaluate(mirrored, RED));
    });

    it('駒が多いほうが有利。河を渡った兵は価値が増える', () => {
        const base = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 6, 0]]);
        const more = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [ROOK, RED, 6, 0], [HORSE, RED, 7, 1]]);
        expect(evaluate(more, RED)).toBeGreaterThan(evaluate(base, RED));
        const home = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [PAWN, RED, 6, 4]]);
        const crossed = boardOf([[KING, RED, 9, 3], [KING, BLACK, 0, 5], [PAWN, RED, 4, 4]]);
        expect(evaluate(crossed, RED)).toBeGreaterThan(evaluate(home, RED));
    });

    it('詰みの手は詰みの点。読みは同じ局面で同じ結果（時間に依存しない）', () => {
        const board = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 1, 8], [ROOK, RED, 5, 0]]);
        const a = analyze(board, RED, { depth: 3 });
        const b = analyze(board, RED, { depth: 3 });
        expect(a).toEqual(b);
        expect(a.scored[0].score).toBeGreaterThan(WIN);
        expect(a.scored.some(m => m.from === sq(5, 0) && m.to === sq(0, 0) && m.score > WIN)).toBe(true);
        // 局面の数で打ち切る読みも、同じ局面で同じ結果
        expect(analyze(board, RED, { nodes: 20000 })).toEqual(analyze(board, RED, { nodes: 20000 }));
    });

    it('詰まされている局面は、手がない（読みは空）', () => {
        const board = boardOf([[KING, BLACK, 0, 4], [KING, RED, 9, 3], [ROOK, RED, 1, 8], [ROOK, RED, 0, 0]]);
        expect(analyze(board, BLACK, { depth: 2 }).scored).toEqual([]);
        expect(MATE).toBeGreaterThan(WIN);
    });

    it('局面の数を決めた読みは、決めた数を大きく超えない（手が重くならない）', () => {
        const result = analyze(startBoard(), RED, { nodes: 30000 });
        expect(result.nodes).toBeLessThan(60000);
        expect(result.scored.length).toBeGreaterThan(0);
    });
});

describe('ヒント用の suggest', () => {
    it('人の番でなければ null', () => {
        const game = gameWith(startBoard());
        expect(suggest(game, 1)).toBeNull();
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の手の点・深さ・局面の数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }], {});
        for (let ply = 0; ply < 60 && !game.isOver(); ply++) {
            const { scored, depth, nodes } = analyze(game.board, ply % 2, { nodes: 2000, maxDepth: 5 });
            if (!scored.length) break;
            hash.update(JSON.stringify([scored, depth, nodes]));
            const move = scored[(ply * 7) % scored.length];
            game.applyCommand(game.actors()[0], { type: 'move', from: move.from, to: move.to });
        }
        expect(hash.digest('hex')).toBe('9a2da34279e162e8ba9027cbcc9ce7df51a625de');
    });
});
