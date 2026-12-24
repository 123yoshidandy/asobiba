import { undoCountToSolvable } from '../public/js/puzzles/sokoban/logic.js';
import { describe, it, expect, afterEach } from 'vitest';
import { validPuzzle, boardInfo, step, playedState, boxesDone, solveFrom, boardRows, puzzleOf } from '../public/js/puzzles/sokoban/logic.js';
import STAGES from '../public/js/puzzles/sokoban/stages.js';
import { FOG_BASE, addAround, holdBest, saveFog } from '../public/js/puzzles/sokoban/fog.js';
import { recordFree } from '../public/js/stats.js';
import sokoban from '../public/js/puzzles/sokoban/index.js';

const room = (rows) => puzzleOf(rows);
const play = (puzzle, moves) => [...moves].reduce((state, dir) => sokoban.applyInput(puzzle, state, { dir }), sokoban.initialState(puzzle));
const LEVELS = ['easy', 'normal', 'hard'];

describe('倉庫番のロジック', () => {
    it('問題の形：自分が1人で、荷物と置き場が同じ数。壊れた問題は受け付けない', () => {
        expect(validPuzzle(room(['#####', '#@$.#', '#####']))).toBe(true);
        expect(validPuzzle(room(['#####', '#@$ #', '#####']))).toBe(false); // 置き場がない
        expect(validPuzzle(room(['#####', '#  .#', '#####']))).toBe(false); // 自分も荷物もない
        expect(validPuzzle(room(['#####', '#@@$.#', '#####']))).toBe(false);
        expect(validPuzzle(room(['#####', '#@$.x#', '#####']))).toBe(false); // 知らない記号
        [null, undefined, {}, { rows: 'x' }, { rows: [] }, { rows: [1, 2, 3] }].forEach(p => expect(validPuzzle(p)).toBe(false));
    });

    it('動き：壁には進めず、荷物は押せる。先が壁・荷物なら押せない。引くことはない', () => {
        const puzzle = room(['######', '#@$$.#', '######']);
        const info = boardInfo(puzzle);
        expect(step(info, info.boxes, info.player, 'l')).toBeNull(); // 壁
        expect(step(info, info.boxes, info.player, 'r')).toBeNull(); // 荷物の先が荷物
        const free = room(['#######', '#@ $ .#', '#######']);
        const f = boardInfo(free);
        const moved = step(f, f.boxes, f.player, 'r');
        expect(moved).toMatchObject({ pushed: false, player: f.player + 1 });
        const pushed = step(f, f.boxes, moved.player, 'r');
        expect(pushed.pushed).toBe(true);
        expect(pushed.boxes).toEqual([f.boxes[0] + 1]);
        // 離れても、荷物はついてこない
        const away = step(f, pushed.boxes, pushed.player, 'l');
        expect(away.boxes).toEqual(pushed.boxes);
        expect(away.pushed).toBe(false);
        // 先が壁のときは押せない
        const wall = room(['######', '#@$#.#', '######']);
        const w = boardInfo(wall);
        expect(step(w, w.boxes, w.player, 'r')).toBeNull();
    });

    it('状態：手の列から、盤・手数・押した数を求める。反則の手を含む状態は読まない', () => {
        const puzzle = room(['#######', '#@ $ .#', '#######']);
        expect(playedState(puzzle, { moves: 'rr' })).toMatchObject({ steps: 2, pushes: 1 });
        expect(playedState(puzzle, { moves: 'rrr' })).toMatchObject({ steps: 3, pushes: 2 });
        expect(playedState(puzzle, { moves: 'u' })).toBeNull();
        expect(playedState(puzzle, { moves: 'rrrr' })).toBeNull(); // 荷物の先が壁
        expect(playedState(puzzle, { moves: 'x' })).toBeNull();
        expect(playedState(puzzle, { moves: 5 })).toBeNull();
        expect(boardRows(puzzle, { moves: 'rrr' })).toEqual(['#######', '#   @*#', '#######'].map((row, i) => (i === 1 ? '#   @*#' : row)));
    });

    it('入力：1マス動く・待った。動けない入力と、クリア後の入力は状態を変えない', () => {
        const puzzle = room(['#######', '#@ $ .#', '#######']);
        const start = sokoban.initialState(puzzle);
        expect(sokoban.applyInput(puzzle, start, { dir: 'l' })).toBe(start);
        expect(sokoban.applyInput(puzzle, start, { back: true })).toBe(start);
        const moved = sokoban.applyInput(puzzle, start, { dir: 'r' });
        expect(moved).toEqual({ moves: 'r' });
        expect(sokoban.applyInput(puzzle, moved, { back: true })).toEqual(start);
        const done = play(puzzle, 'rrr');
        expect(sokoban.check(puzzle, done)).toEqual({ solved: true, errors: [] });
        expect(sokoban.applyInput(puzzle, done, { dir: 'l' })).toBe(done);
        expect(sokoban.check(puzzle, { moves: 'rr' }).solved).toBe(false);
    });

    it('解く：押す回数が最少の手順を返す。運べない盤は dead と言う', () => {
        const puzzle = room(['#######', '#@ $ .#', '#######']);
        const info = boardInfo(puzzle);
        expect(solveFrom(puzzle, info.boxes, info.player)).toMatchObject({ status: 'solved', moves: 'rrr', pushes: 2 });
        // 荷物が壁のすみ
        const corner = room(['#####', '#$ .#', '#  @#', '#####']);
        const c = boardInfo(corner);
        expect(solveFrom(corner, c.boxes, c.player).status).toBe('dead');
        // 荷物の先が壁で、置き場の向こう側に回れない
        const stuck = room(['######', '#@$#.#', '######']);
        const s = boardInfo(stuck);
        expect(solveFrom(stuck, s.boxes, s.player).status).toBe('dead');
        // 2つの荷物が2×2の固まりになる押しは、探さない
        const block = room(['#####', '#.$ #', '#.$@#', '#####']);
        const b = boardInfo(block);
        expect(solveFrom(block, b.boxes, b.player).status).toBe('solved');
        // 探す局面の数の上限
        const open = room(['#########', '#       #', '# $ $   #', '#   .   #', '# $ . . #', '#  @  $ #', '#   .   #', '#########']);
        const o = boardInfo(open);
        expect(solveFrom(open, o.boxes, o.player, { nodeLimit: 5 }).status).toBe('unknown');
        const fast = solveFrom(open, o.boxes, o.player, { weight: 3 });
        expect(fast.status).toBe('solved');
        // 速い探し方の手順も、実際に当てれば運べる
        expect(sokoban.check(open, play(open, fast.moves)).solved).toBe(true);
    });
});

describe('ステージ', () => {
    it('難しさごとに10〜15面あり、どれも壊れていない・はじめから終わっていない・重ならない', () => {
        const seen = new Set();
        for (const level of LEVELS) {
            expect(STAGES[level].length, level).toBeGreaterThanOrEqual(10);
            expect(STAGES[level].length, level).toBeLessThanOrEqual(15);
            STAGES[level].forEach((rows, i) => {
                const puzzle = puzzleOf(rows);
                expect(validPuzzle(puzzle), `${level} ${i + 1}`).toBe(true);
                const info = boardInfo(puzzle);
                expect(boxesDone(info, info.boxes), `${level} ${i + 1} がはじめから終わっている`).toBe(false);
                const key = rows.join('/');
                expect(seen.has(key), `${level} ${i + 1} が重なっている`).toBe(false);
                seen.add(key);
                expect(Math.max(...rows.map(row => row.length)), `${level} ${i + 1} の幅`).toBeLessThanOrEqual(10);
                expect(rows.length, `${level} ${i + 1} の高さ`).toBeLessThanOrEqual(10);
            });
        }
    });

    it('どのステージも解ける：最少の手順を実際に当てると、全部の荷物が置き場に乗る', () => {
        for (const level of LEVELS) {
            STAGES[level].forEach((rows, i) => {
                const puzzle = puzzleOf(rows);
                const info = boardInfo(puzzle);
                const result = solveFrom(puzzle, info.boxes, info.player, { nodeLimit: 100000 });
                expect(result.status, `${level} ${i + 1}`).toBe('solved');
                expect(result.moves.length).toBeGreaterThan(0);
                expect(sokoban.check(puzzle, play(puzzle, result.moves)).solved, `${level} ${i + 1}`).toBe(true);
                expect(result.moves.length).toBeGreaterThanOrEqual(result.pushes);
            });
        }
    });

    it('難しくなる：荷物の数は、やさしい < ふつう ≤ むずかしい（最大値）、合計は増える', () => {
        const boxes = (rows) => rows.join('').replace(/[^$*]/g, '').length;
        const maxBoxes = LEVELS.map(level => Math.max(...STAGES[level].map(boxes)));
        expect(maxBoxes[0]).toBeLessThan(maxBoxes[1]);
        expect(maxBoxes[1]).toBeLessThanOrEqual(maxBoxes[2]);
        const total = (level) => STAGES[level].reduce((sum, rows) => sum + boxes(rows), 0);
        expect(total('easy')).toBeLessThan(total('normal'));
        expect(total('normal')).toBeLessThan(total('hard'));
    });

    it('generate：シードで面が決まる。同じシードなら同じ面で、面の番号と数を持つ', () => {
        for (const level of LEVELS) {
            const total = STAGES[level].length;
            for (const seed of [0, 1, 7, 1000, 2 ** 31]) {
                const puzzle = sokoban.generate(seed, level);
                expect(puzzle).toEqual(sokoban.generate(seed, level));
                expect(puzzle.total).toBe(total);
                expect(puzzle.stage).toBe((seed % total) + 1);
                expect(puzzle.rows).toEqual(STAGES[level][seed % total]);
            }
            // 全部の面が、シードを変えれば出てくる
            const stages = new Set(Array.from({ length: total }, (_, seed) => sokoban.generate(seed, level).stage));
            expect(stages.size).toBe(total);
        }
    });
});

describe('ヒント', () => {
    it('はじめから、ヒントを当て続けると、どのステージも解ける（最後は null）', () => {
        for (const level of LEVELS) {
            STAGES[level].forEach((rows, i) => {
                const puzzle = puzzleOf(rows);
                let state = sokoban.initialState(puzzle);
                let guard = 0;
                while (!sokoban.check(puzzle, state).solved) {
                    const hint = sokoban.hint(puzzle, state);
                    expect(hint, `${level} ${i + 1} の ${guard} 手目`).not.toBeNull();
                    state = sokoban.applyInput(puzzle, state, hint.input);
                    expect(++guard, `${level} ${i + 1}`).toBeLessThan(400);
                }
                expect(sokoban.hint(puzzle, state)).toBeNull();
            });
        }
    });

    it('運べなくなった盤では、「待った」で戻すようにヒントを出す。戻れば、また運べる', () => {
        const puzzle = room(['#######', '#@ $  #', '#.     #'.slice(0, 7), '#######']);
        // 荷物を右へ押して壁ぎわの行き止まりにする
        const bad = play(puzzle, 'rrr');
        expect(solveFrom(puzzle, playedState(puzzle, bad).boxes, playedState(puzzle, bad).player).status).toBe('dead');
        const hint = sokoban.hint(puzzle, bad);
        expect(hint.input).toEqual({ back: true });
        expect(hint.message).toContain('待った');
        const back = sokoban.applyInput(puzzle, bad, hint.input);
        expect(back.moves).toBe('rr');
    });

    it('ヒントの文は、あと何手・押す回数を伝え、光らせるマスは自分から始まる', () => {
        const puzzle = room(['#######', '#@ $ .#', '#######']);
        const start = sokoban.initialState(puzzle);
        const hint = sokoban.hint(puzzle, start);
        expect(hint.input).toEqual({ dir: 'r' });
        expect(hint.cells).toEqual([8, 9]);
        expect(hint.message).toContain('あと 3 手');
        expect(hint.message).toContain('2 回');
    });

    it('puzzle-kit のステージ：全36面（と霧の36面）を難しさごとに並べ、シードで同じ面になる。記録欄は手数と押した数（保存は sokoban.best の形）', () => {
        expect(sokoban.stages).toHaveLength(72);
        LEVELS.forEach(level => {
            const group = sokoban.stages.filter(s => s.difficulty === level && s.seed < FOG_BASE);
            expect(group.map(s => s.seed)).toEqual(STAGES[level].map((_, i) => i));
            group.forEach(({ seed }) => expect(sokoban.generate(seed, level).rows).toEqual(STAGES[level][seed]));
        });
        const puzzle = room(['#######', '#@ $ .#', '#######']);
        const { records } = sokoban;
        expect(records.storageKey).toBe('best');
        expect(records.key(puzzle)).toBe(puzzle.rows.join('/'));
        expect(records.metrics.map(m => m.id)).toEqual(['steps', 'pushes']);
        expect(records.measure(puzzle, play(puzzle, 'rr'))).toEqual([2, 1]);
        expect(records.measure(puzzle, { moves: 'q' })).toEqual([]);
    });
});

describe('行き詰まりから戻る手数', () => {
    const puzzle = { stage: 1, total: 1, rows: ['#####', '#@  #', '# $ #', '#  .#', '#####'] };

    it('荷物を動かせない所へ押したあとは、押す前まで戻す手数を言う', () => {
        const state = { moves: 'ddrur' }; // u で荷物を上の壁ぎわへ押して、そのあと1歩
        expect(undoCountToSolvable(puzzle, state)).toBe(2);
        const hint = sokoban.hint(puzzle, state);
        expect(hint.input).toEqual({ back: true });
        expect(hint.message).toContain('2手戻すと運べます');
    });
});

describe('面の番号', () => {
    it('problemKey は、シードで出る面と合う', () => {
        LEVELS.forEach(level => [0, 5, 12, 123456789].forEach(seed => {
            expect(sokoban.generate(seed, level).stage).toBe(sokoban.problemKey(seed, level) + 1);
        }));
    });
});

describe('霧の中で解く', () => {
    const memory = () => {
        const map = new Map();
        globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
        return map;
    };
    afterEach(() => { delete globalThis.localStorage; });

    it('選んでいなければ今まで通り。選ぶと同じ面が霧の問題になり、手数の記録は分かれる', () => {
        memory();
        expect(sokoban.pickSeed('easy')).toBeNull();
        saveFog(true);
        const seed = sokoban.pickSeed('easy');
        const fog = sokoban.generate(seed, 'easy');
        const plain = sokoban.generate(seed - FOG_BASE, 'easy');
        expect(fog).toEqual({ ...plain, fog: true, level: 'easy' });
        expect(sokoban.records.key(fog)).not.toBe(sokoban.records.key(plain));
        expect(sokoban.solve(fog).count).toBe(1);
    });

    it('見えるのは自分の周り2マス', () => {
        expect([...addAround(new Set(), 0, 8, 8)].sort((a, b) => a - b)).toEqual([0, 1, 2, 8, 9, 10, 16, 17, 18]);
        expect(addAround(new Set(), 27, 8, 8).size).toBe(25);
    });

    it('霧で解いた時間は最短を書き換えず、解いた数には入る', () => {
        const map = memory();
        for (const best of [50000, null]) {
            map.set('sokoban.stats', JSON.stringify({ free: { easy: { solved: 1, best } } }));
            const restore = holdBest('easy');
            const stats = JSON.parse(map.get('sokoban.stats'));
            expect(recordFree(stats, 'easy', 1000)).toBe(false);
            map.set('sokoban.stats', JSON.stringify(stats));
            restore();
            expect(JSON.parse(map.get('sokoban.stats')).free.easy).toEqual({ solved: 2, best });
        }
    });
});
