import { describe, it, expect } from 'vitest';
import {
    generate, buildPuzzle, countSolutions, groupsOf, edgeBetween, edgeEnds, edgeCells, edgeCount, edgesOfGroups, regionsOf, regionProblem, sameShape,
    inspect, transformPuzzle, decodePuzzle, SIZES, RULE
} from '../public/js/puzzles/double-choco/logic.js';
import doubleChoco from '../public/js/puzzles/double-choco/index.js';
import pool from '../public/js/puzzles/double-choco/pool.js';
import { createRandom, randomInt } from '../public/js/random.js';
import { replay } from '../public/js/session.js';

// 4×4：白 白 灰 白 / 白 灰 灰 灰 / 白 灰 灰 白 / 白 灰 灰 白
//   A A A B / A A A B / C C C D / C D D D  と分ける答え
const GRID = {
    width: 4, height: 4,
    colors: [0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0],
    clues: [[5, 3], [10, 2]]
};
const GROUPS = [[0, 1, 2, 4, 5, 6], [3, 7], [8, 9, 10, 12], [11, 13, 14, 15]];
// 指定した領域のふちだけを引いた線（残りは1つの組とみなす）
const edgesAround = (puzzle, ...groups) => edgesOfGroups(puzzle, [...groups, puzzle.colors.map((_, i) => i).filter(i => !groups.some(g => g.includes(i)))]);

// 素朴な全探索：最初の空きマスを含むマスの組を全部作り、決まりを1つずつ確かめて、敷き詰め方を数える（小さい盤だけ）
function bruteCount(puzzle) {
    const { width: w, colors, clues } = puzzle;
    const total = colors.length;
    const near = (x, y) => Math.abs(x - y) === w || (Math.abs(x - y) === 1 && Math.floor(x / w) === Math.floor(y / w));
    const whole = (cells) => {
        let reach = cells.slice(0, 1);
        for (let k = 0; k < cells.length; k++) reach = cells.filter(x => reach.some(y => x === y || near(x, y)));
        return reach.length === cells.length;
    };
    const overlap = (a, b) => {
        const [A, B] = [a, b].map(cells => cells.map(cell => [cell % w, Math.floor(cell / w)]));
        for (let t = 0; t < 8; t++) {
            const turned = A.map(([x, y]) => {
                let p = [t & 4 ? -x : x, y];
                for (let k = 0; k < (t & 3); k++) p = [p[1], -p[0]];
                return p;
            });
            if (B.some(([bx, by]) => turned.every(([x, y]) => B.some(z => z[0] === x + bx - turned[0][0] && z[1] === y + by - turned[0][1])))) return true;
        }
        return false;
    };
    const blocks = Array.from({ length: total }, () => []);
    for (let mask = 1; mask < 1 << total; mask++) {
        const cells = [...Array(total).keys()].filter(i => mask >> i & 1);
        const [whites, grays] = [0, 1].map(color => cells.filter(cell => colors[cell] === color));
        if (whites.length !== grays.length || !whole(whites) || !whole(grays) || !whole(cells) || !overlap(whites, grays)) continue;
        if (clues.every(([cell, n]) => !cells.includes(cell) || n === whites.length)) blocks[cells[0]].push(mask);
    }
    const fill = (used) => {
        if (used === (1 << total) - 1) return 1;
        let first = 0;
        while (used >> first & 1) first++;
        return blocks[first].reduce((sum, mask) => sum + (mask & used ? 0 : fill(used | mask)), 0);
    };
    return fill(0);
}

describe('ダブルチョコのロジック', () => {
    it('辺の番号は、点・辺・マスの間で行き来できる', () => {
        const edges = new Set();
        for (let e = 0; e < edgeCount(GRID); e++) {
            const [x1, y1, x2, y2] = edgeEnds(GRID, e);
            expect(edgeBetween(GRID, x1, y1, x2, y2)).toBe(e);
            expect(edgeBetween(GRID, x2, y2, x1, y1)).toBe(e);
            const [a, b] = edgeCells(GRID, e);
            expect(Math.abs(a - b) === 1 || Math.abs(a - b) === 4).toBe(true);
            edges.add(e);
        }
        expect(edges.size).toBe(24);
        expect(edgeBetween(GRID, 0, 0, 1, 0)).toBe(-1);
        expect(edgeBetween(GRID, 4, 1, 4, 2)).toBe(-1);
    });

    it('正しい分け方で解け、ブロックは4つ', () => {
        const state = { edges: edgesOfGroups(GRID, GROUPS) };
        expect(doubleChoco.check(GRID, state)).toEqual({ solved: true, errors: [] });
        expect(regionsOf(GRID, state.edges).regions.length).toBe(4);
    });

    it('同じ形かどうかは、回転・裏返しをして比べる', () => {
        expect(sameShape([0, 1, 4], [5, 6, 2], 4)).toBe(true);
        expect(sameShape([0, 4, 8, 9], [2, 3, 7, 11], 4)).toBe(true);
        expect(sameShape([0, 1, 2], [4, 8, 12], 4)).toBe(true);
        expect(sameShape([0, 1, 4], [5, 6, 7], 4)).toBe(false);
        expect(sameShape([0, 1], [4, 5, 6], 4)).toBe(false);
    });

    it('領域がブロックになっていない理由を見分ける', () => {
        const problemOf = (cells, clues = []) => {
            const puzzle = { ...GRID, clues };
            return regionProblem(puzzle, regionsOf(puzzle, edgesAround(puzzle, cells)).regions.find(region => region.cells.includes(cells[0])));
        };
        expect(problemOf([0, 1, 2])).toBe('count');
        expect(problemOf([4, 5], [[5, 3]])).toBe('small');
        expect(problemOf([3, 2, 6, 7, 11, 10])).toBe('count');
        expect(problemOf([0, 1, 4, 5, 6, 7])).toBe('shape');
        expect(problemOf([3, 7, 11, 10])).toBe('apart');
        expect(problemOf([4, 5, 8, 9], [[5, 1]])).toBe('big');
        expect(problemOf([4, 5, 8, 9])).toBe(null);
    });

    it('線を足しても直らない領域は、赤くして理由を添える', () => {
        const look = (...groups) => inspect(GRID, edgesAround(GRID, ...groups));
        const count = look([0, 1, 2]);
        expect(count.errors).toEqual([0, 1, 2]);
        expect(count.reason).toContain('数がちがう');
        const small = look([4, 5]);
        expect(small.errors).toEqual([4, 5]);
        expect(small.reason).toContain('数字より少ない');
        // 白と灰色が3つずつで、形がちがい、分けても直らない
        const shape = look([0, 1, 4, 5, 6, 7], [2, 3]);
        expect(shape.errors).toEqual([0, 1, 4, 5, 6, 7]);
        expect(shape.reason).toContain('形がちがう');
        expect(shape.solved).toBe(false);
    });

    it('まだ分ければ直る領域は赤くせず、分け終わったように見えるときだけ、点線の理由を出す', () => {
        // 左上の 3×2 は、上の段が白・下の段が灰色。数字が 1 なら、縦の2マスずつに分ければ直る
        const puzzle = { width: 4, height: 4, colors: [0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1], clues: [] };
        const cells = [0, 1, 2, 4, 5, 6];
        const clued = { ...puzzle, clues: [[0, 1]] };
        const result = inspect(clued, edgesAround(clued, cells));
        expect(result.errors).toEqual([]);
        expect(result.watch.slice().sort((a, b) => a - b)).toEqual(cells);
        expect(result.soft).toContain('数字より多い');
        expect(inspect(puzzle, edgesAround(puzzle, cells)).watch).toEqual([]);
    });

    it('まだ分けていないうちは、まちがいを出さない', () => {
        expect(doubleChoco.check(GRID, { edges: [] })).toEqual({ solved: false, errors: [] });
    });

    it('ブロックの中に余った線があれば、解けたことにならず、その線を示す', () => {
        const stray = edgeBetween(GRID, 1, 0, 1, 1); // ブロック A の中のマスの間（マス 0 と 1）
        const edges = [...edgesOfGroups(GRID, GROUPS), stray].sort((x, y) => x - y);
        expect(doubleChoco.check(GRID, { edges })).toEqual({ solved: false, errors: [{ edge: stray }] });
        expect(inspect(GRID, edges).reason).toContain('余った線');
    });

    it('線は、引く・消すで増減し、入力は状態を書き換えない', () => {
        const state = doubleChoco.initialState(GRID);
        const drawn = doubleChoco.applyInput(GRID, state, { edges: [5, 3], value: 1, rule: RULE });
        expect(drawn.edges).toEqual([3, 5]);
        expect(state.edges).toEqual([]);
        expect(doubleChoco.applyInput(GRID, drawn, { edges: [3], value: 1, rule: RULE })).toBe(drawn);
        expect(doubleChoco.applyInput(GRID, drawn, { edges: [3], value: 0, rule: RULE }).edges).toEqual([5]);
        expect(doubleChoco.applyInput(GRID, drawn, { edges: [999], value: 1, rule: RULE })).toBe(drawn);
    });

    it('前の版の決まりで記録した遊びかけは、再生できない保存として断る', () => {
        const state = doubleChoco.initialState(GRID);
        expect(doubleChoco.applyInput(GRID, state, { edges: [3], value: 1 })).toBe(state);
        const setup = { mode: 'free', plan: [{ type: 'double-choco', difficulty: 'easy', seed: 5 }] };
        expect(() => replay(setup, [{ type: 'input', t: 1, input: { edges: [3], value: 1 } }])).toThrow();
        expect(replay(setup, [{ type: 'input', t: 1, input: { edges: [3], value: 1, rule: RULE } }]).states[0]).toEqual({ edges: [3] });
    });

    it('解のない問題でも、ヒントは投げずに null を返す', () => {
        const puzzle = { width: 2, height: 2, colors: [0, 0, 0, 1], clues: [] };
        expect(doubleChoco.solve(puzzle)).toEqual({ count: 0, solution: null });
        expect(doubleChoco.hint(puzzle, { edges: [] })).toBeNull();
    });

    it('解を数える：2×2', () => {
        // 市松：横に2つ・縦に2つの2通り（4マスで1つは、同じ色が離れているのでだめ）
        expect(countSolutions({ width: 2, height: 2, colors: [0, 1, 1, 0], clues: [] }, 9).count).toBe(2);
        // 上が白・下が灰色：縦に2つか、全体で1つ
        const puzzle = { width: 2, height: 2, colors: [0, 0, 1, 1], clues: [] };
        expect(countSolutions(puzzle, 9).count).toBe(2);
        const one = countSolutions({ ...puzzle, clues: [[0, 2]] }, 9);
        expect(one.count).toBe(1);
        expect(groupsOf(one.solutions[0])).toEqual([[0, 1, 2, 3]]);
    });

    it('解の数は、素朴な全探索と同じ', () => {
        const random = createRandom(77);
        const seen = new Set();
        for (let n = 0; n < 40; n++) {
            const [width, height] = [[3, 4], [4, 3], [2, 5]][n % 3];
            const colors = Array.from({ length: width * height }, (_, i) => (n % 2 ? i % 2 : Number(i >= width * height / 2)));
            for (let k = 0; k < 4; k++) {
                const [a, b] = [randomInt(random, colors.length), randomInt(random, colors.length)];
                [colors[a], colors[b]] = [colors[b], colors[a]];
            }
            const clues = n % 4 < 2 ? [] : [[randomInt(random, colors.length), 1 + randomInt(random, 3)]];
            const puzzle = { width, height, colors, clues };
            const count = bruteCount(puzzle);
            seen.add(count);
            expect(countSolutions(puzzle, 100000).count, JSON.stringify(puzzle)).toBe(count);
        }
        expect(seen.size).toBeGreaterThan(3);
    }, 30000);

    it('難しさごとの大きさで、解が1つで、答えの分け方で解ける問題を出す', () => {
        for (const [difficulty, [w, h]] of Object.entries(SIZES)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width * puzzle.height).toBe(w * h);
                expect([puzzle.width, puzzle.height].sort()).toEqual([w, h].sort());
                const { count, solutions } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const edges = edgesOfGroups(puzzle, groupsOf(solutions[0]));
                expect(doubleChoco.check(puzzle, { edges }).solved).toBe(true);
            }
        }
    });

    it('同じシードなら同じ問題で、シードで変わる', () => {
        expect(generate(7, 'normal')).toEqual(generate(7, 'normal'));
        const seen = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(generate(i + 1, 'easy'))));
        expect(seen.size).toBeGreaterThan(6);
    });

    it('問題を回転・反転・白と灰色の入れ替えで変えても、解が1つのまま', () => {
        const base = buildPuzzle(5, 'easy');
        for (let t = 0; t < 16; t++) {
            const moved = transformPuzzle(base, t);
            expect(moved.width * moved.height).toBe(base.width * base.height);
            expect(countSolutions(moved, 2).count).toBe(1);
        }
    });

    it('ヒントは、まちがった線を消してから、ブロックのふちを引く', () => {
        const puzzle = generate(3, 'easy');
        const answer = doubleChoco.solve(puzzle).solution;
        const wrong = [...Array(edgeCount(puzzle)).keys()].find(e => !answer.edges.includes(e));
        const hint = doubleChoco.hint(puzzle, { edges: [wrong] });
        expect(hint.input).toEqual({ edges: [wrong], value: 0, rule: RULE });
        const first = doubleChoco.hint(puzzle, doubleChoco.initialState(puzzle));
        expect(first.input.value).toBe(1);
        first.input.edges.forEach(e => expect(answer.edges).toContain(e));
    });

    it('作ってある問題は、どれも解が1つで、答えのブロックが全部決まりどおり', () => {
        expect(pool.easy.length).toBeGreaterThanOrEqual(30);
        expect(pool.normal.length).toBeGreaterThanOrEqual(18);
        expect(pool.hard.length).toBeGreaterThanOrEqual(20);
        for (const [level, list] of Object.entries(pool)) {
            for (const entry of list) {
                const puzzle = decodePuzzle(entry);
                expect([puzzle.width, puzzle.height]).toEqual(SIZES[level]);
                const { count, solutions } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const { solved, regions } = inspect(puzzle, edgesOfGroups(puzzle, groupsOf(solutions[0])));
                expect(solved).toBe(true);
                expect(regions.every(region => regionProblem(puzzle, region) === null)).toBe(true);
            }
        }
    }, 60000);
});
