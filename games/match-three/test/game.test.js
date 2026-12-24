import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
    SCORE_MOVES, SIZE, SPECIAL, STAGES, TIME_LIMIT_MS,
    applyMove, applyCommand, boardFromRows, cloneBoard, collapse, createGame, findMoves, findRuns, hasMove, planClear, progress, progressText, shuffleBoard, suggest, swapPlan
} from '../public/js/game.js';
import { bottomRows, colorsOf, filler, gameWith } from './helpers.js';

const clearEvents = (result) => result.events.filter(e => e.type === 'clear');

describe('最初の盤', () => {
    it('どのシードでも、最初から 3 つ並んでいず、動かせる手がある', () => {
        for (let seed = 0; seed < 60; seed++) {
            for (const [mode, stage] of [['score', 1], ['time', 1], ['mission', 1], ['mission', 2], ['mission', 10]]) {
                const game = createGame({ seed, mode, stage });
                expect(findRuns(game.board)).toEqual([]);
                expect(hasMove(game.board)).toBe(true);
                game.board.forEach(row => row.forEach(g => expect(g).not.toBeNull()));
            }
        }
    });

    it('ミッションの色の数に従う（5 色の面は 5 色だけ）', () => {
        const game = createGame({ seed: 5, mode: 'mission', stage: 1 });
        expect(game.colors).toBe(5);
        game.board.forEach(row => row.forEach(g => expect(g.c).toBeLessThan(5)));
    });

    it('同じシードなら同じ盤、違うシードなら（ふつう）違う盤', () => {
        expect(colorsOf(createGame({ seed: 7 }).board)).toBe(colorsOf(createGame({ seed: 7 }).board));
        expect(colorsOf(createGame({ seed: 7 }).board)).not.toBe(colorsOf(createGame({ seed: 8 }).board));
    });

    it('氷の面は、氷の数と位置が決まっている', () => {
        const game = createGame({ seed: 1, mode: 'mission', stage: 3 });
        expect(game.iceTotal).toBe(8);
        expect(game.ice.flat().filter(Boolean)).toHaveLength(8);
        expect(game.goal.type).toBe('ice');
    });
});

describe('3つ以上の並びの検出', () => {
    it('横 3・縦 4・横 5 を、最大の並びとして見つける', () => {
        const board = boardFromRows(['000.....', '..1.....', '..1.....', '..1.....', '..1.....', '22222...', '........', '........']);
        const runs = findRuns(board);
        expect(runs.map(r => `${r.dir}${r.cells.length}`).sort()).toEqual(['h3', 'h5', 'v4']);
    });

    it('2 つや、色の違う並び・レインボー・空きは数えない', () => {
        const board = boardFromRows(['00.00...', '01010...', '1*1.....', '........', '........', '........', '........', '........']);
        expect(findRuns(board)).toEqual([]);
    });

    it('特別な宝石も、色が同じなら並びに入る', () => {
        const board = boardFromRows(['0r00....', '........', '........', '........', '........', '........', '........', '........']);
        expect(findRuns(board)).toHaveLength(1);
    });
});

describe('入れ替え', () => {
    it('何も消えない入れ替えは、元に戻る（盤・手数・記録は変わらない）', () => {
        const game = gameWith(bottomRows([]));
        const before = colorsOf(game.board);
        // 消えない隣どうし（filler の並びは、どの入れ替えでも消えない所がある）
        let found = null;
        for (let y = 0; y < SIZE && !found; y++) for (let x = 0; x + 1 < SIZE && !found; x++) if (!swapPlan(game.board, x, y, x + 1, y)) found = [x, y];
        const result = applyMove(game, { x1: found[0], y1: found[1], x2: found[0] + 1, y2: found[1] });
        expect(result.ok).toBe(false);
        expect(result.reason).toBe('nothing');
        expect(result.events.map(e => e.type)).toEqual(['swap', 'revert']);
        expect(colorsOf(game.board)).toBe(before);
        expect(game.moves).toBe(0);
        expect(game.movesLeft).toBe(SCORE_MOVES);
        expect(game.log).toEqual([]);
    });

    it('隣でない・盤の外は入れ替えられない', () => {
        const game = createGame({ seed: 3 });
        expect(applyMove(game, { x1: 0, y1: 0, x2: 2, y2: 0 }).reason).toBe('far');
        expect(applyMove(game, { x1: 0, y1: 0, x2: 1, y2: 1 }).reason).toBe('far');
        expect(applyMove(game, { x1: -1, y1: 0, x2: 0, y2: 0 }).reason).toBe('far');
        expect(game.moves).toBe(0);
    });

    it('並びができる入れ替えは、消えて、手数が減る', () => {
        const game = createGame({ seed: 1, mode: 'score' });
        game.board = boardWithZeros(['........', '........', '........', '........', '........', '00.0....', '..0.....', '........']);
        const result = applyMove(game, { x1: 2, y1: 5, x2: 2, y2: 6 });
        expect(result.ok).toBe(true);
        const first = clearEvents(result)[0];
        expect(first.chain).toBe(1);
        expect(first.cells.length).toBeGreaterThanOrEqual(3);
        expect(game.moves).toBe(1);
        expect(game.movesLeft).toBe(SCORE_MOVES - 1);
        expect(game.score).toBeGreaterThanOrEqual(30);
        expect(game.log).toHaveLength(1);
    });
});

// 盤の指定の行（上から 8 行）を作る。'.' の所は、色 1〜5 から決まった並びで埋める（0 は入れ替えで使う）
function boardWithZeros(rows) {
    const board = boardFromRows(rows);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!board[y][x]) board[y][x] = { c: 1 + ((x + 2 * y) % 5), s: 0 };
    return board;
}

describe('特別な宝石の生成', () => {
    const plan = (rows, swap) => {
        const board = boardWithZeros(rows);
        const [a, b] = swap;
        const p = swapPlan(board, a[0], a[1], b[0], b[1]);
        const after = cloneBoard(board);
        const t = after[a[1]][a[0]];
        after[a[1]][a[0]] = after[b[1]][b[0]];
        after[b[1]][b[0]] = t;
        return { p, planned: planClear(after, { forced: p.forced, plain: p.plain, wholeColor: p.wholeColor, prefer: swap }) };
    };

    it('横に 4 つ並べると、縦ラインボム（入れ替えた所にできる）', () => {
        const { planned } = plan(['........', '........', '........', '........', '........', '00.0....', '..0.....', '........'], [[2, 5], [2, 6]]);
        expect(planned.spawns).toEqual([{ x: 2, y: 5, c: 0, s: SPECIAL.COL }]);
        expect(planned.cleared).toHaveLength(3);
    });

    it('縦に 4 つ並べると、横ラインボム', () => {
        // (0,4) の 0 を (1,4) へ入れ替えると、x=1 の縦に 2〜5 行の 4 つがそろう
        const { planned } = plan(['........', '........', '.0......', '.0......', '0.......', '.0......', '........', '........'], [[0, 4], [1, 4]]);
        expect(planned.spawns).toEqual([{ x: 1, y: 4, c: 0, s: SPECIAL.ROW }]);
        expect(planned.cleared).toHaveLength(3);
    });

    it('横に 5 つ並べると、レインボー（色なし）', () => {
        const { planned } = plan(['........', '........', '........', '........', '........', '00.00...', '..0.....', '........'], [[2, 5], [2, 6]]);
        expect(planned.spawns).toEqual([{ x: 2, y: 5, c: -1, s: SPECIAL.RAINBOW }]);
        expect(planned.cleared).toHaveLength(4);
    });

    it('L 字に並べると、爆弾（入れ替えた所にできる）', () => {
        const { planned } = plan(['........', '........', '........', '..0.....', '..0.....', '00.0....', '........', '........'], [[2, 5], [3, 5]]);
        expect(planned.spawns).toEqual([{ x: 2, y: 5, c: 0, s: SPECIAL.BOMB }]);
        expect(planned.cleared).toHaveLength(4);
    });

    it('T 字（横 3 の真ん中から縦に 2 つ）も爆弾', () => {
        const board = boardWithZeros(['........', '........', '........', '........', '000.....', '.0......', '.0......', '........']);
        const planned = planClear(board, { prefer: [[1, 4], [1, 5]] });
        expect(planned.spawns).toEqual([{ x: 1, y: 4, c: 0, s: SPECIAL.BOMB }]);
        expect(planned.cleared).toHaveLength(4);
    });
});

describe('特別な宝石の働き', () => {
    const blank = () => boardWithZeros(Array(8).fill('........'));
    const place = (board, x, y, c, s) => { board[y][x] = { c, s }; };

    it('横ラインボム（ROW）は、その行を全部消す', () => {
        const board = blank();
        place(board, 3, 2, 0, SPECIAL.ROW);
        const planned = planClear(board, { forced: [[3, 2]] });
        expect(planned.cleared.filter(([, y]) => y === 2)).toHaveLength(SIZE);
        expect(planned.cleared).toHaveLength(SIZE);
    });

    it('縦ラインボム（COL）は、その列を全部消す', () => {
        const board = blank();
        place(board, 3, 2, 0, SPECIAL.COL);
        const planned = planClear(board, { forced: [[3, 2]] });
        expect(planned.cleared.filter(([x]) => x === 3)).toHaveLength(SIZE);
        expect(planned.cleared).toHaveLength(SIZE);
    });

    it('爆弾は、まわりの 3×3 を消す（盤の端では欠ける）', () => {
        const board = blank();
        place(board, 4, 4, 0, SPECIAL.BOMB);
        expect(planClear(board, { forced: [[4, 4]] }).cleared).toHaveLength(9);
        const corner = blank();
        place(corner, 0, 0, 0, SPECIAL.BOMB);
        expect(planClear(corner, { forced: [[0, 0]] }).cleared).toHaveLength(4);
    });

    it('爆風に巻き込まれた特別な宝石も働く（連鎖）', () => {
        const board = blank();
        place(board, 4, 4, 0, SPECIAL.BOMB);
        place(board, 5, 5, 1, SPECIAL.COL);
        const planned = planClear(board, { forced: [[4, 4]] });
        expect(planned.blasts.map(b => b.s).sort((a, b) => a - b)).toEqual([SPECIAL.COL, SPECIAL.BOMB]);
        expect(planned.cleared.filter(([x]) => x === 5)).toHaveLength(SIZE);
    });

    it('レインボーを入れ替えると、相手と同じ色が盤から全部消える', () => {
        const board = blank();
        place(board, 0, 0, -1, SPECIAL.RAINBOW);
        const target = board[0][1].c;
        const count = board.flat().filter(g => g.c === target).length;
        const p = swapPlan(board, 0, 0, 1, 0);
        expect(p.kind).toBe('rainbow');
        const after = cloneBoard(board);
        [after[0][0], after[0][1]] = [after[0][1], after[0][0]];
        const planned = planClear(after, { forced: p.forced, plain: p.plain, wholeColor: p.wholeColor });
        expect(planned.cleared).toHaveLength(count + 1);
        expect(planned.cleared.every(([x, y]) => after[y][x].c === target || after[y][x].s === SPECIAL.RAINBOW)).toBe(true);
    });

    it('レインボーどうしの入れ替えは、盤を全部消す', () => {
        const game = gameWith(bottomRows([]));
        game.board[0][0] = { c: -1, s: SPECIAL.RAINBOW };
        game.board[0][1] = { c: -1, s: SPECIAL.RAINBOW };
        const result = applyMove(game, { x1: 0, y1: 0, x2: 1, y2: 0 });
        expect(result.ok).toBe(true);
        expect(clearEvents(result)[0].cells).toHaveLength(SIZE * SIZE);
    });

    it('特別な宝石どうしの入れ替えは、2 つとも働く', () => {
        const game = gameWith(bottomRows([]));
        game.board[3][3] = { c: 0, s: SPECIAL.ROW };
        game.board[3][4] = { c: 1, s: SPECIAL.COL };
        const result = applyMove(game, { x1: 3, y1: 3, x2: 4, y2: 3 });
        expect(result.ok).toBe(true);
        const first = clearEvents(result)[0];
        expect(first.blasts).toHaveLength(2);
        expect(first.cells.length).toBe(SIZE + SIZE - 1);
    });

    it('ラインボムは、並びに入って消えるときにも働く', () => {
        const board = blank();
        place(board, 0, 7, 0, SPECIAL.ROW);
        place(board, 1, 7, 0, 0);
        place(board, 2, 7, 0, 0);
        const planned = planClear(board, {});
        expect(planned.cleared.filter(([, y]) => y === 7)).toHaveLength(SIZE);
    });
});

describe('落下と連鎖', () => {
    it('collapse：空きを下へ詰める（宝石の順は変わらない）', () => {
        const g = (c) => ({ c, s: 0 });
        const out = collapse([[g(0), null], [null, g(1)], [g(2), null]]);
        expect(out.map(row => row.map(cell => (cell ? cell.c : '.')).join(''))).toEqual(['..', '0.', '21']);
    });

    it('消えたあとは、上の宝石が落ちて、空いた所に新しい宝石が入る（盤は常に埋まる）', () => {
        const game = gameWith(bottomRows([]));
        game.board = boardWithZeros(['........', '........', '........', '........', '........', '00.0....', '..0.....', '........']);
        const result = applyMove(game, { x1: 2, y1: 5, x2: 2, y2: 6 });
        expect(result.ok).toBe(true);
        const fall = result.events.find(e => e.type === 'fall');
        expect(fall.spawns.length).toBeGreaterThan(0);
        fall.moves.forEach(m => expect(m.to[1]).toBeGreaterThan(m.from[1]));
        fall.spawns.forEach(s => expect(s.from[1]).toBeLessThan(0));
        game.board.forEach(row => row.forEach(g => expect(g).not.toBeNull()));
        expect(findRuns(game.board)).toEqual([]);
    });

    it('連鎖：続けて消えるたびに、点が連鎖の数だけ増える', () => {
        const rows = bottomRows(['23232', '31123', '10030']);
        const game = gameWith(rows);
        // 下 3 行の左 5 列は 'chain' の盤。(3,7)(4,7) を入れ替えると、横 3 が消え、落ちたあとに 2 回目が起きる
        for (let y = 0; y < SIZE; y++) for (let x = 0; x < 5; x++) {
            const ch = rows[y][x];
            if (ch !== '.') game.board[y][x] = { c: Number(ch), s: 0 };
        }
        const result = applyMove(game, { x1: 3, y1: 7, x2: 4, y2: 7 });
        expect(result.ok).toBe(true);
        const clears = clearEvents(result);
        expect(clears.length).toBeGreaterThanOrEqual(2);
        expect(clears[0].chain).toBe(1);
        expect(clears[1].chain).toBe(2);
        expect(clears[0].points).toBe(clears[0].cells.length * 10);
        expect(clears[1].points).toBe(clears[1].cells.length * 10 * 2);
        expect(game.maxChain).toBeGreaterThanOrEqual(2);
        expect(game.score).toBe(clears.reduce((n, e) => n + e.points, 0));
    });

    it('どの手のあとも、盤には並びが残らず、動かせる手がある（なければシャッフルされる）', () => {
        for (let seed = 1; seed <= 25; seed++) {
            const game = createGame({ seed, mode: 'time' });
            for (let i = 0; i < 40; i++) {
                const move = findMoves(game.board)[i % findMoves(game.board).length];
                applyMove(game, { ...move, t: i });
                expect(findRuns(game.board)).toEqual([]);
                expect(hasMove(game.board)).toBe(true);
                game.board.forEach(row => row.forEach(g => expect(g).not.toBeNull()));
            }
        }
    });
});

describe('シャッフル', () => {
    // どの入れ替えでも消えない盤（6 色を斜めにずらして並べる）
    const dead = () => {
        const game = createGame({ seed: 4 });
        for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) game.board[y][x] = { c: filler(x, y), s: 0 };
        return game;
    };

    it('動かせる手がない盤を作れる', () => {
        expect(hasMove(dead().board)).toBe(false);
    });

    it('シャッフルすると、同じ宝石のまま並びが変わり、3 つ並ばず、動かせる手がある', () => {
        const game = dead();
        game.board[2][2] = { c: 3, s: SPECIAL.BOMB };
        const before = game.board.flat().map(g => `${g.c}:${g.s}`).sort();
        const original = colorsOf2(game.board);
        shuffleBoard(game);
        expect(game.board.flat().map(g => `${g.c}:${g.s}`).sort()).toEqual(before);
        expect(colorsOf2(game.board)).not.toBe(original);
        expect(findRuns(game.board)).toEqual([]);
        expect(hasMove(game.board)).toBe(true);
    });

    it('同じシードなら、シャッフルの結果も同じ', () => {
        const a = dead();
        const b = dead();
        shuffleBoard(a);
        shuffleBoard(b);
        expect(colorsOf2(a.board)).toBe(colorsOf2(b.board));
    });
});

const colorsOf2 = (board) => board.map(row => row.map(g => `${g.c}${g.s}`).join(',')).join('/');

describe('氷', () => {
    it('氷の上の宝石が消えると、その氷が割れる（消えない所の氷は残る）', () => {
        const game = createGame({ seed: 2, mode: 'mission', stage: 3 });
        game.ice = Array.from({ length: SIZE }, () => Array(SIZE).fill(false));
        game.ice[5][0] = true;
        game.ice[5][4] = true;
        game.iceTotal = 2;
        game.iceBroken = 0;
        game.board = boardWithZeros(['........', '........', '........', '........', '........', '00.0....', '..0.....', '........']);
        const result = applyMove(game, { x1: 2, y1: 5, x2: 2, y2: 6 });
        expect(result.ok).toBe(true);
        expect(game.ice[5][0]).toBe(false);
        expect(game.ice[5][4]).toBe(true);
        expect(game.iceBroken).toBe(1);
        expect(clearEvents(result)[0].ice).toEqual([[0, 5]]);
    });

    it('氷を割ると、数（進み具合）が増える', () => {
        const game = createGame({ seed: 2, mode: 'mission', stage: 3 });
        expect(progress(game)).toEqual({ now: 0, target: 8 });
    });
});

describe('ミッションの達成判定', () => {
    const setup = (stage) => {
        const game = createGame({ seed: 9, mode: 'mission', stage });
        game.board = boardWithZeros(['........', '........', '........', '........', '........', '00.0....', '..0.....', '........']);
        return game;
    };
    const move = (game) => applyMove(game, { x1: 2, y1: 5, x2: 2, y2: 6 });

    it('ミッションは 30 面あり、目標は 3 種類（点・赤・氷）', () => {
        expect(STAGES).toHaveLength(30);
        expect(new Set(STAGES.map(s => s.goal.type))).toEqual(new Set(['score', 'red', 'ice']));
        STAGES.forEach(s => { expect(s.moves).toBeGreaterThan(0); expect(s.colors).toBeGreaterThanOrEqual(5); });
        STAGES.filter(s => s.goal.type === 'ice').forEach(s => expect(s.ice).not.toBeNull());
    });

    it('点の目標：届いた手で、クリアになる', () => {
        const game = setup(1);
        game.score = game.goal.target - 20;
        move(game);
        expect(game.outcome).toBe('cleared');
        expect(game.over).toBe(true);
    });

    it('赤（色 0）を消した数で、クリアになる（ほかの色は数えない）', () => {
        const game = setup(2);
        game.redCleared = game.goal.target - 3;
        move(game);
        expect(game.redCleared).toBeGreaterThanOrEqual(game.goal.target);
        expect(game.outcome).toBe('cleared');
        const other = setup(2);
        other.board = boardWithZeros(['........', '........', '........', '........', '........', '11.1....', '..1.....', '........']);
        other.redCleared = other.goal.target - 3;
        const result = move(other);
        expect(result.ok).toBe(true);
        expect(other.outcome).toBe(null);
    });

    it('氷を全部割ると、クリアになる', () => {
        const game = setup(3);
        game.ice = Array.from({ length: SIZE }, () => Array(SIZE).fill(false));
        game.ice[5][0] = true;
        game.iceTotal = 1;
        game.iceBroken = 0;
        move(game);
        expect(game.outcome).toBe('cleared');
    });

    it('手数を使い切って、目標に届かなければ失敗', () => {
        const game = setup(1);
        game.movesLeft = 1;
        move(game);
        expect(game.over).toBe(true);
        expect(game.outcome).toBe('failed');
    });

    it('終わったあとは、入れ替えられない', () => {
        const game = setup(1);
        game.movesLeft = 1;
        move(game);
        const again = applyMove(game, { x1: 0, y1: 0, x2: 1, y2: 0 });
        expect(again.ok).toBe(false);
        expect(again.reason).toBe('over');
    });
});

describe('スコアアタックとタイムアタック', () => {
    it('スコアアタックは、30 手で終わる', () => {
        const game = createGame({ seed: 11, mode: 'score' });
        let n = 0;
        while (!game.over && n < 100) { applyMove(game, findMoves(game.board)[0]); n++; }
        expect(n).toBe(SCORE_MOVES);
        expect(game.outcome).toBe('ended');
        expect(game.movesLeft).toBe(0);
    });

    it('タイムアタックは、60 秒を過ぎた手を受け付けず、終わる', () => {
        const game = createGame({ seed: 12, mode: 'time' });
        const first = applyMove(game, { ...findMoves(game.board)[0], t: 59000 });
        expect(first.ok).toBe(true);
        const late = applyMove(game, { ...findMoves(game.board)[0], t: TIME_LIMIT_MS });
        expect(late.ok).toBe(false);
        expect(game.over).toBe(true);
        expect(game.outcome).toBe('ended');
        expect(game.movesLeft).toBeNull();
    });

    it('end の操作で、時間切れにできる', () => {
        const game = createGame({ seed: 12, mode: 'time' });
        applyCommand(game, { type: 'end', t: TIME_LIMIT_MS });
        expect(game.over).toBe(true);
        expect(game.log.at(-1)).toEqual({ type: 'end', t: TIME_LIMIT_MS });
    });
});

describe('作り', () => {
    it('ルール（game.js）は Math.random を使わない（乱数はシードから作る 1 本だけ）', () => {
        const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'js', 'game.js'), 'utf8');
        expect(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')).not.toContain('Math.random');
    });
});

describe('ミッションは、全 30 面とも遊びきれる', () => {
    // 先を読まない簡単なボット（suggest の手を打つ）でも、どの面も、いくつかのシードのうち 1 回はクリアできる
    it.each(STAGES.map((_, i) => i + 1))('%i 面：ボットが、40 のシードのうちどれかでクリアできる', (stage) => {
        let cleared = 0;
        for (let seed = 1; seed <= 40 && !cleared; seed++) {
            const game = createGame({ seed, mode: 'mission', stage });
            while (!game.over) {
                const result = applyMove(game, suggest(game));
                if (!result.ok) throw new Error('ヒントの手が入れ替えられない');
            }
            if (game.outcome === 'cleared') cleared++;
        }
        expect(cleared).toBe(1);
    });
});

describe('目標に届いた所の表示', () => {
    it('目標の種類ごとに、いまの数と目標を出す', () => {
        expect(progressText({ mode: 'mission', goal: { type: 'score', target: 8000 }, score: 6500 })).toBe('6,500 / 8,000');
        expect(progressText({ mode: 'mission', goal: { type: 'red', target: 30 }, redCleared: 21 })).toBe('赤 21 / 30');
        expect(progressText({ mode: 'mission', goal: { type: 'ice' }, iceBroken: 5, iceTotal: 12 })).toBe('氷 5 / 12');
    });
});
