import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, countsOf, judge, lineStatus, tanksOf, levelAfterTap, isWet, surfaceRow,
    propagate, fullDomains, solutionLevels, makeRegions, lineDeduction, LEGACY_SEED, SPECS
} from '../public/js/puzzles/aquarium/logic.js';
import aquarium from '../public/js/puzzles/aquarium/index.js';
import STAGES from '../public/js/puzzles/aquarium/stages.js';
import { createRandom } from '../public/js/random.js';

// 4×4・水槽4つの例（examples.js と同じ）。答え [1, 2, 2, 1]
const PUZZLE = {
    size: 4,
    regions: [0, 0, 1, 1, 0, 2, 2, 1, 3, 2, 2, 1, 3, 3, 3, 1],
    rows: [0, 3, 3, 4],
    cols: [2, 3, 3, 2]
};

// 水の量を全部試して、解の数を数える
function bruteCount(puzzle) {
    const tanks = tanksOf(puzzle);
    let count = 0;
    const levels = new Array(tanks.length).fill(0);
    const go = (g) => {
        if (g === tanks.length) {
            const { rows, cols } = countsOf(puzzle, levels);
            if (rows.every((v, i) => v === puzzle.rows[i]) && cols.every((v, i) => v === puzzle.cols[i])) count++;
            return;
        }
        for (let L = 0; L <= tanks[g].k; L++) { levels[g] = L; go(g + 1); }
    };
    go(0);
    return count;
}

describe('アクアリウムのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.size).toBe(spec.size);
            expect(puzzle.regions).toHaveLength(spec.size * spec.size);
            expect(puzzle.rows).toHaveLength(spec.size);
            expect(puzzle.cols).toHaveLength(spec.size);
        }
    });

    it('水槽の高さ・水面・水が入るマス：下から L 段', () => {
        const tanks = tanksOf(PUZZLE);
        expect(tanks.map(t => t.k)).toEqual([2, 4, 2, 2]);
        const t1 = tanks[1];
        expect(surfaceRow(t1, 0)).toBeNull();
        expect(surfaceRow(t1, 2)).toBe(2);
        // 右の縦長の水槽（3列目の上の1マス・4列目の4マス）に水を2段：2行目と3行目（番号 11・15）。1行目・2行目は入らない
        expect([3, 7, 11, 15].map(c => isWet(t1, 4, c, 2))).toEqual([false, false, true, true]);
        expect(countsOf(PUZZLE, [1, 2, 2, 1])).toEqual({ rows: [0, 3, 3, 4], cols: [2, 3, 3, 2] });
    });

    it('同じ水槽の同じ行は、水が入るか入らないかが同じ（くぼんだ形でも）', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(4, difficulty);
            const tanks = tanksOf(puzzle);
            for (const t of tanks) {
                for (let L = 0; L <= t.k; L++) {
                    for (let r = t.rmin; r <= t.rmax; r++) {
                        const wet = t.rowCells[r].map(c => isWet(t, puzzle.size, c, L));
                        expect(new Set(wet).size).toBe(1);
                    }
                }
            }
        }
    });

    it('マスを押す：そのマスの高さまで水が入る。水面のマスをもう一度押すと1段減る', () => {
        // 中央の水槽（2〜3行目）。マス 5・6 は2行目、9・10 は3行目
        expect(levelAfterTap(PUZZLE, [0, 0, 0, 0], 5)).toBe(2);
        expect(levelAfterTap(PUZZLE, [0, 0, 0, 0], 9)).toBe(1);
        expect(levelAfterTap(PUZZLE, [0, 0, 1, 0], 9)).toBe(0);
        expect(levelAfterTap(PUZZLE, [0, 0, 2, 0], 9)).toBe(1); // 下のマスを押すと、そこまで減る
        expect(levelAfterTap(PUZZLE, [0, 0, 2, 0], 5)).toBe(1); // 水面（2行目）をもう一度押すと1段減る
    });

    it('解の数え上げが、総当たりと合う（ランダムな小さい盤）', () => {
        for (let seed = 1; seed <= 25; seed++) {
            const random = createRandom(seed * 7919);
            const size = 4;
            const regions = makeRegions(size, 3.5, random);
            const base = { size, regions, rows: [], cols: [] };
            const levels = tanksOf(base).map(t => Math.floor(random() * (t.k + 1)));
            const puzzle = { size, regions, ...countsOf(base, levels) };
            const brute = bruteCount(puzzle);
            expect(brute).toBeGreaterThanOrEqual(1);
            expect(countSolutions(puzzle, 1000).count).toBe(brute);
            expect(countSolutions(puzzle, 2).count).toBe(Math.min(2, brute));
        }
    });

    it('どの難しさの問題も、解が1つで、解が数字と合う。水槽はどれも高さ2以上で、つながっている', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (let seed = 1; seed <= 8; seed++) {
                const puzzle = generate(seed, difficulty);
                const levels = solutionLevels(puzzle);
                expect(levels).not.toBeNull();
                expect(countsOf(puzzle, levels)).toEqual({ rows: puzzle.rows, cols: puzzle.cols });
                const { size } = puzzle;
                for (const t of tanksOf(puzzle)) {
                    expect(t.k).toBeGreaterThanOrEqual(2);
                    const inTank = new Set(t.cells);
                    const seen = new Set([t.cells[0]]);
                    const stack = [t.cells[0]];
                    while (stack.length) {
                        const c = stack.pop();
                        for (const d of [-size, size, -1, 1]) {
                            const x = c + d;
                            if (!inTank.has(x) || seen.has(x)) continue;
                            if ((d === -1 && c % size === 0) || (d === 1 && c % size === size - 1)) continue;
                            seen.add(x); stack.push(x);
                        }
                    }
                    expect(seen.size).toBe(t.cells.length);
                }
            }
        }
    });

    it('判定：超えた行の水のマスに「！」、数字が合えば解けている', () => {
        const over = judge(PUZZLE, { levels: [2, 0, 0, 0] });
        expect(over.solved).toBe(false);
        expect(over.errors).toEqual([0, 1]); // 1行目（数字 0）に水が入る 0・1（1列目の水は、数字が 2 なので超えない）
        expect(lineStatus(PUZZLE, [2, 0, 0, 0])[0].over).toBe(true);
        expect(judge(PUZZLE, { levels: [1, 2, 2, 1] }).solved).toBe(true);
        expect(judge(PUZZLE, { levels: [1, 2, 2, 0] }).solved).toBe(false);
    });

    it('伝播：正しい答えは候補から消えず、やさしい問題は理屈だけで決まる', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (let seed = 1; seed <= 20; seed++) {
                const puzzle = generate(seed, difficulty);
                const answer = solutionLevels(puzzle);
                const result = propagate(puzzle, fullDomains(puzzle));
                expect(result.contradiction).toBe(false);
                result.domains.forEach((d, g) => expect((d >> answer[g]) & 1).toBe(1));
            }
        }
        const easy = generate(1, 'easy');
        expect(propagate(easy, fullDomains(easy)).domains.every(d => (d & (d - 1)) === 0)).toBe(true);
    });

    it('矛盾する盤は、伝播が矛盾を見つける', () => {
        const puzzle = { ...PUZZLE, rows: [4, 0, 0, 0] };
        expect(propagate(puzzle, fullDomains(puzzle)).contradiction).toBe(true);
    });

    it('ヒントを当て続ければ、どの難しさでも解ける（まちがった水があっても）', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(5, difficulty);
            const answer = solutionLevels(puzzle);
            const tank = tanksOf(puzzle).find(t => answer[t.id] !== t.k);
            let state = aquarium.applyInput(puzzle, aquarium.initialState(puzzle), { type: 'level', region: tank.id, level: tank.k });
            for (let i = 0; i < 200 && !aquarium.check(puzzle, state).solved; i++) state = aquarium.applyInput(puzzle, state, aquarium.hint(puzzle, state).input);
            expect(aquarium.check(puzzle, state).solved).toBe(true);
        }
    });

    it('ヒントの理由は、数字と水槽の言葉で書かれている', () => {
        const puzzle = generate(2, 'normal');
        const hint = aquarium.hint(puzzle, aquarium.initialState(puzzle));
        expect(hint.message.length).toBeGreaterThan(10);
        expect(hint.cells.length).toBeGreaterThan(0);
    });

    it('線1本だけで決まる水槽は、答えと同じ量になり、ヒントはその数字も光らせる', () => {
        // 2行目の数字は 3。ほかの水槽が入れられるのは多くても 2 マスなので、中央の水槽は 2 段
        const found = lineDeduction(PUZZLE, fullDomains(PUZZLE));
        expect(found.level).toBe([1, 2, 2, 1][found.tank]);
        const hint = aquarium.hint(PUZZLE, aquarium.initialState(PUZZLE));
        expect(hint.cells.some(c => c >= 16)).toBe(true);
        expect(hint.message).not.toContain('あわせて考える');
    });

    it('やさしいは、水を入れる水槽が3つ以上。前の作り方のシードは、前と同じく作れる', () => {
        for (let seed = 1; seed <= 40; seed++) {
            expect(solutionLevels(generate(seed, 'easy')).filter(v => v > 0).length).toBeGreaterThanOrEqual(3);
            expect(countSolutions(generate(seed + LEGACY_SEED, 'easy'), 2).count).toBe(1);
        }
        expect(generate(3 + LEGACY_SEED, 'normal')).toEqual(generate(3, 'normal'));
    });

    it('ステージは、難しさごとに10面で、どの面も解が1つ', () => {
        for (const difficulty of Object.keys(SPECS)) {
            expect(STAGES[difficulty]).toHaveLength(10);
            for (const seed of STAGES[difficulty]) expect(countSolutions(generate(seed, difficulty), 2).count).toBe(1);
        }
    });
});

describe('途中の低い水', () => {
    it('答えより低い水は、抜かせずに、ヒントで最後まで解ける', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (const seed of [1, 2, 3]) {
                const puzzle = aquarium.generate(seed, difficulty);
                const answer = aquarium.solve(puzzle).solution.levels;
                let state = { levels: answer.map((L, g) => (g % 2 ? L : Math.max(0, L - 1))) };
                for (let i = 0; i < 200 && !aquarium.check(puzzle, state).solved; i++) {
                    const hint = aquarium.hint(puzzle, state);
                    expect(hint.input.level).toBeGreaterThan(state.levels[hint.input.region]);
                    state = aquarium.applyInput(puzzle, state, hint.input);
                }
                expect(aquarium.check(puzzle, state).solved).toBe(true);
            }
        }
    });

    it('答えより高い水は、抜くように言う', () => {
        const puzzle = aquarium.generate(1, 'easy');
        const answer = aquarium.solve(puzzle).solution.levels;
        const tank = answer.findIndex((L, g) => L < tanksOf(puzzle)[g].k);
        const levels = answer.map(() => 0);
        levels[tank] = answer[tank] + 1;
        expect(aquarium.hint(puzzle, { levels }).input).toMatchObject({ region: tank, level: 0 });
    });
});
