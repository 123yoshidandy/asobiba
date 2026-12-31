import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, perft, WIN } from '../public/js/engine.js';
import { legalMoves, applyMove, initialBoard, sqName, RED, WHITE } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardFrom, gameFrom } from './helpers.js';
import { createHash } from 'node:crypto';

// 手を指さずに読むだけの確認用：盤から、赤の手番のビューを作る
const viewOf = (board, current = 0) => createGameView(gameFrom(board, { current }), current);

// ルールだけで数えた、手の列の数（engine.js の速い数え方と突き合わせる）
const slowPerft = (board, color, depth) => (depth === 0 ? 1
    : legalMoves(board, color).reduce((sum, m) => sum + slowPerft(applyMove(board, m), 3 - color, depth - 1), 0));

// シード付きの乱数で、n 手打った局面
function randomPosition(seed, plies) {
    const random = createRandom(seed);
    let board = initialBoard();
    let color = RED;
    for (let i = 0; i < plies; i++) {
        const moves = legalMoves(board, color);
        if (!moves.length) break;
        board = applyMove(board, moves[Math.floor(random() * moves.length)]);
        color = 3 - color;
    }
    return { board, color };
}

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる', () => {
        const pairs = [
            ...Array.from({ length: 4 }, (_, i) => [['easy', 'easy'], i]),
            ...Array.from({ length: 4 }, (_, i) => [['normal', 'normal'], i]),
            [['strong', 'easy'], 1], [['easy', 'strong'], 2]
        ];
        pairs.forEach(([levels, seed]) => {
            const { game } = playMatch({ levels, seed });
            expect(game.isOver(), `${levels} ${seed}`).toBe(true);
        });
    });
});

describe('CPU の強さ（3段階）', () => {
    it('旧い強さの id は、今の3段階に読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'strong'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['easy', 'normal', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(['easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
        const view = createGameView(new Game([{ name: 'a' }, { name: 'b' }]), 0);
        expect(decide(view, 'expert')).toEqual(decide(view, 'strong'));
    });

    it('どの強さも、いつも合法手を返す（局面が変われば、やさしいの手も変わる）', () => {
        const firsts = new Set();
        for (let seed = 1; seed <= 20; seed++) {
            const { board, color } = randomPosition(seed, 10 + seed);
            const view = viewOf(board, color === RED ? 0 : 1);
            if (!view.moves.length) continue;
            for (const level of CPU_LEVELS) {
                const move = chooseMove(view, level);
                expect(view.moves.some(m => m.path.join() === move.path.join()), `${level} ${seed}`).toBe(true);
            }
            firsts.add(chooseMove(view, 'easy').path.join());
        }
        expect(firsts.size).toBeGreaterThan(5);
    });

    it('同じ局面なら、いつも同じ手（ビューだけで決まる）', () => {
        const { board } = randomPosition(5, 14);
        const view = viewOf(board, board ? 0 : 0);
        CPU_LEVELS.forEach(level => expect(decide(view, level)).toEqual(decide(view, level)));
    });

    it('駒を無料で取られる手は選ばない（ふつう・つよい）', () => {
        // 赤 b4・f4（(4,1)・(4,5)）が、白 d6（(2,3)）の前へ出ると跳ばれる。端へ逃げる手なら安全
        const view = viewOf(boardFrom(['', '', '...w', '', '.r...r']));
        const unsafe = ['b4-c5', 'f4-e5'];
        for (const level of ['normal', 'strong']) {
            const move = chooseMove(view, level);
            expect(unsafe, `${level} ${move.path.map(sqName).join('-')}`).not.toContain(move.path.map(sqName).join('-'));
        }
    });

    it('ふつうは、ときどき駒を無料で取られる手を指す（見落とし）', () => {
        const view = viewOf(boardFrom(['', '', '...w', '', '.r...r']));
        const moves = Array.from({ length: 200 }, (_, ply) => chooseMove({ ...view, ply }, 'normal').path.map(sqName).join('-'));
        const lost = moves.filter(m => ['b4-c5', 'f4-e5'].includes(m)).length;
        expect(lost).toBeGreaterThan(0);
        expect(lost).toBeLessThan(60);
    });

    it('ふつうは、1手で勝てる手を必ず指す', () => {
        // 赤が b4 に出ると、白 a5 は動けない
        const view = viewOf(boardFrom(['', '', '', 'w', '', 'r.r...r']));
        for (let ply = 0; ply < 100; ply++) expect(chooseMove({ ...view, ply }, 'normal').path.map(sqName).join('-'), `${ply}`).toBe('a3-b4');
    });

    it('取った駒の数が大きい手を選ぶ（つよいは、続けて取れる手を見逃さない）', () => {
        // 分かれ道：左へ行けば2つ、右へ行けば1つ取れる。つよいは、取ったあとの形も読んで選ぶ
        const view = viewOf(boardFrom(['', '..w', '', '..w.w', '...r']));
        const move = chooseMove(view, 'strong');
        expect(view.moves.some(m => m.path.join() === move.path.join())).toBe(true);
        expect(move.caps?.length ?? view.moves.find(m => m.path.join() === move.path.join()).caps.length).toBe(2);
    });

    it('読みは、深さと局面の数で打ち切る（時間は使わない）', () => {
        const strong = think(createGameView(new Game([{ name: 'a' }, { name: 'b' }]), 0), 'strong');
        expect(strong.depth).toBeGreaterThanOrEqual(LEVELS.strong.depth);
        expect(strong.nodes).toBeLessThan(LEVELS.strong.nodeLimit * 3);
        const normal = think(createGameView(new Game([{ name: 'a' }, { name: 'b' }]), 0), 'normal');
        expect(normal.depth).toBe(LEVELS.normal.depth);
        expect(normal.nodes).toBeLessThan(strong.nodes);
    });

    it('勝ちが見えている局面では、勝つ手の点が大きい', () => {
        // 赤が取ると白の駒がなくなる
        const { scored } = analyze(boardFrom(['', '', '', '..w', '.r']), RED, { depth: 2 });
        expect(scored).toHaveLength(1);
        expect(scored[0].score).toBeGreaterThan(WIN / 2);
    });
});

describe('読みの部品（engine.js）', () => {
    it('ルールの判定と、手の列の数が一致する（ランダムな局面で、3手先まで）', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const { board, color } = randomPosition(seed, 6 + seed * 3);
            expect(perft(board, color, 3), `seed ${seed}`).toBe(slowPerft(board, color, 3));
        }
    });

    it('駒を取らずに終わる局面（動かせない）でも例外にならない', () => {
        const board = boardFrom(['.w.w', '..r']);
        expect(analyze(board, RED, { depth: 3 }).scored).toEqual([]);
        expect(analyze(board, WHITE, { depth: 3 }).scored.length).toBeGreaterThan(0);
    });
});

describe('CPU の1手', () => {
    it('runCpuStep は CPU の番だけ打つ', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(runCpuStep(game)).toBe(false);
        game.applyCommand(0, { type: 'move', path: game.moves()[0].path });
        expect(runCpuStep(game)).toBe(true);
        expect(game.current).toBe(0);
        expect(game.commands).toHaveLength(2);
    });

    it('どの強さでも、ビューだけで決められる（ゲームの内部を見ない）', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }]);
        const view = JSON.parse(JSON.stringify(createGameView(game, 0)));
        CPU_LEVELS.forEach(level => expect(decide(view, level).type).toBe('move'));
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の手の点・深さ・局面の数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const options of [{ size: 8 }, { size: 10 }, { size: 8, flying: true }, { size: 10, misere: true }]) {
            const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }], options);
            for (let ply = 0; ply < 60 && !game.isOver(); ply++) {
                const color = 1 + (ply % 2);
                const { moves, scored, depth, nodes } = analyze(game.board, color, { depth: 3, maxDepth: 8, nodeLimit: 1500, ...options });
                hash.update(JSON.stringify([scored, depth, nodes]));
                const move = moves[(ply * 7) % moves.length];
                game.applyCommand(game.current, { type: 'move', path: [...move.path] });
            }
        }
        expect(hash.digest('hex')).toBe('2e35dc0b05746662399b0454c196b19722b8ba60');
    });
});
