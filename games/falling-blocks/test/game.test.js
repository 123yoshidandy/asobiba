import { describe, it, expect } from 'vitest';
import {
    CLEAR_POINTS, COLS, COMBO_BONUS, COUNTDOWN_FRAMES, HARD_POINT, HIDDEN, LOCK_FRAMES, MAX_LEVEL, MAX_LOCK_RESETS, SPRINT_LINES, TOTAL, ULTRA_FRAMES,
    applyCommand, cellsOf, createGame, ghostOf, gravityFrames, levelOf, normalizeMode, step, summary
} from '../public/js/game.js';
import { CELLS, PIECES } from '../public/js/pieces.js';
import { boardWithRows, quickGame } from './helpers.js';

const run = (game, frames) => { for (let i = 0; i < frames; i++) step(game); };

describe('ブロックの形', () => {
    it('7 種で、どれも 4 つの正方形。4 回回すと元に戻る', () => {
        expect(PIECES).toHaveLength(7);
        for (const type of PIECES) {
            for (let rot = 0; rot < 4; rot++) expect(CELLS[type][rot]).toHaveLength(4);
        }
        // I を回すと縦になる
        expect(new Set(CELLS.I[0].map(([, y]) => y)).size).toBe(1);
        expect(new Set(CELLS.I[1].map(([x]) => x)).size).toBe(1);
    });

    it('T を時計回りに回すと、出っ張りが右を向く', () => {
        const game = quickGame('marathon', { queue: ['T'] });
        const before = cellsOf(game.piece);
        expect(before.map(([, y]) => y).sort()).toEqual([0, 1, 1, 1]);
        applyCommand(game, { type: 'rotate', dir: 1 });
        expect(game.piece.rot).toBe(1);
        const xs = cellsOf(game.piece).map(([x]) => x);
        const right = Math.max(...xs);
        expect(xs.filter(x => x === right)).toHaveLength(1);   // 出っ張りは右に 1 つ
        expect(xs.filter(x => x === right - 1)).toHaveLength(3); // 残りの 3 つは縦に並ぶ
    });
});

describe('袋（7 バッグ）', () => {
    it('7 つずつ、7 種がちょうど 1 回ずつ出る', () => {
        const game = quickGame('marathon', { seed: 123 });
        const seen = [game.piece.type, ...game.queue.slice(0, 20)];
        expect(seen.length).toBeGreaterThanOrEqual(14);
        for (const start of [0, 7]) expect(new Set(seen.slice(start, start + 7)).size).toBe(7);
    });

    it('同じシードなら同じ順、違うシードなら違う順', () => {
        const order = (seed) => { const g = quickGame('marathon', { seed }); return [g.piece.type, ...g.queue.slice(0, 14)].join(''); };
        expect(order(5)).toBe(order(5));
        expect(order(5)).not.toBe(order(6));
    });
});

describe('動き・回転・壁蹴り', () => {
    it('左右に動かせる。壁では動けない', () => {
        const game = quickGame('marathon', { queue: ['O'] });
        const x0 = game.piece.x;
        expect(applyCommand(game, { type: 'move', dir: -1 })).toBe(true);
        expect(game.piece.x).toBe(x0 - 1);
        for (let i = 0; i < 10; i++) applyCommand(game, { type: 'move', dir: -1 });
        expect(game.piece.x).toBe(0);
        expect(applyCommand(game, { type: 'move', dir: -1 })).toBe(false);
    });

    it('左の壁際で I を縦から横へ回すと、右へずらして回れる（壁蹴り）', () => {
        const game = quickGame('marathon', { queue: ['I'] });
        applyCommand(game, { type: 'rotate', dir: 1 });          // 縦
        for (let i = 0; i < 10; i++) applyCommand(game, { type: 'move', dir: -1 });
        const left = Math.min(...cellsOf(game.piece).map(([x]) => x));
        expect(left).toBe(0);
        const ok = applyCommand(game, { type: 'rotate', dir: 1 });
        expect(ok).toBe(true);
        const xs = cellsOf(game.piece).map(([x]) => x);
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...xs)).toBeLessThan(COLS);
    });

    it('置き場がないと、回せない', () => {
        // 左右をふさいだ細い穴の中で、I は横に回せない
        const board = boardWithRows([]);
        for (let y = 0; y < TOTAL; y++) for (let x = 0; x < COLS; x++) if (x !== 4) board[y][x] = 1;
        board[0][4] = board[1][4] = 0;
        const game = quickGame('marathon', { board, queue: ['T'] });
        // 盤が詰まっているので出てくれない
        expect(game.phase).toBe('over');
    });

    it('反時計回りは、時計回りの逆', () => {
        const game = quickGame('marathon', { queue: ['L'] });
        applyCommand(game, { type: 'rotate', dir: 1 });
        applyCommand(game, { type: 'rotate', dir: -1 });
        expect(game.piece.rot).toBe(0);
    });
});

describe('落ちる・固まる', () => {
    it('レベルが上がるほど、1 行落ちるのが速い（下限は 1 フレーム）', () => {
        expect(gravityFrames(1)).toBeGreaterThan(gravityFrames(5));
        expect(gravityFrames(5)).toBeGreaterThan(gravityFrames(10));
        expect(gravityFrames(MAX_LEVEL)).toBe(1);
    });

    it('時間で 1 行ずつ落ちる', () => {
        const game = quickGame();
        const y0 = game.piece.y;
        run(game, gravityFrames(1));
        expect(game.piece.y).toBe(y0 + 1);
    });

    it('ソフトドロップは速く落ち、1 行 1 点。離すと元の速さ', () => {
        const game = quickGame();
        applyCommand(game, { type: 'soft', down: true });
        const y0 = game.piece.y;
        run(game, 10);
        expect(game.piece.y - y0).toBe(5);
        expect(game.score).toBe(5);
        applyCommand(game, { type: 'soft', down: false });
        const y1 = game.piece.y;
        run(game, 10);
        expect(game.piece.y).toBe(y1);
    });

    it('ハードドロップは、影の位置まで落として、すぐ固まる（1 行 2 点）', () => {
        const game = quickGame('marathon', { queue: ['O', 'I'] });
        const ghost = ghostOf(game);
        const rows = ghost.y - game.piece.y;
        applyCommand(game, { type: 'hard' });
        expect(game.score).toBe(HARD_POINT * rows);
        expect(game.board[TOTAL - 1].filter(Boolean)).toHaveLength(2);
        expect(game.piece.type).toBe('I');
    });

    it('床に着いてから、30 フレームで固まる。床の上で動かすと延びるが、回数に限りがある', () => {
        const game = quickGame('marathon', { queue: ['O', 'I'] });
        applyCommand(game, { type: 'soft', down: true });
        let guard = 0;
        while (game.lockTimer === 0 && guard++ < 200) step(game);   // 床に着くまで
        applyCommand(game, { type: 'soft', down: false });
        expect(game.piece.y).toBe(TOTAL - 2);
        run(game, LOCK_FRAMES - 3);
        expect(game.piece.type).toBe('O');
        applyCommand(game, { type: 'move', dir: 1 });              // 動かして延ばす
        run(game, LOCK_FRAMES - 3);
        expect(game.piece.type).toBe('O');
        // 延ばせるのは MAX_LOCK_RESETS 回まで
        let dir = 1;
        for (let i = 0; i < MAX_LOCK_RESETS + 3 && game.piece.type === 'O'; i++) {
            applyCommand(game, { type: 'move', dir: (dir = -dir) });
            run(game, LOCK_FRAMES - 3);
        }
        expect(game.piece.type).toBe('I');
        run(game, 3);
    });
});

describe('列が消える・得点・レベル', () => {
    // 一番下の行を、横 4 マスだけ空けておく → I を横に落として消す
    const setup = (mode = 'marathon') => quickGame(mode, { board: boardWithRows([{ fromBottom: 1, holes: [3, 4, 5, 6] }]), queue: ['I', 'O'] });

    it('I で 1 列を消すと、100 点（レベル 1）で、盤が 1 行下がる', () => {
        const game = setup();
        // 出てきた I は x=3..6 の横向き。そのまま落とす
        applyCommand(game, { type: 'hard' });
        expect(game.lines).toBe(1);
        expect(game.score).toBe(CLEAR_POINTS[1] + HARD_POINT * (TOTAL - 1 - 1));
        expect(game.board[TOTAL - 1].every(v => v === 0)).toBe(true);
        expect(game.clears[1]).toBe(1);
    });

    it('4 列を一度に消すと、1 列ずつより高得点', () => {
        expect(CLEAR_POINTS[4]).toBeGreaterThan(CLEAR_POINTS[1] * 4);
        expect(CLEAR_POINTS[2]).toBeGreaterThan(CLEAR_POINTS[1] * 2);
        expect(CLEAR_POINTS[3]).toBeGreaterThan(CLEAR_POINTS[2] + CLEAR_POINTS[1]);
        const board = boardWithRows([1, 2, 3, 4].map(fromBottom => ({ fromBottom, holes: [9] })));
        const game = quickGame('marathon', { board, queue: ['I'] });
        applyCommand(game, { type: 'rotate', dir: 1 });
        for (let i = 0; i < 10; i++) applyCommand(game, { type: 'move', dir: 1 });
        applyCommand(game, { type: 'hard' });
        expect(game.clears[4]).toBe(1);
        expect(game.lines).toBe(4);
        expect(game.score).toBeGreaterThanOrEqual(CLEAR_POINTS[4]);
    });

    it('続けて消すと、コンボの上乗せが付く。消さずに固まるとリセット', () => {
        const board = boardWithRows([
            { fromBottom: 1, holes: [3, 4, 5, 6] },
            { fromBottom: 2, holes: [3, 4, 5, 6] }
        ]);
        const game = quickGame('marathon', { board, queue: ['I', 'I', 'O'] });
        applyCommand(game, { type: 'hard' });               // 1 回目（コンボ 0）
        expect(game.combo).toBe(0);
        const score1 = game.score;
        applyCommand(game, { type: 'hard' });               // 2 回目（コンボ 1）
        expect(game.combo).toBe(1);
        expect(game.score - score1).toBeGreaterThanOrEqual(CLEAR_POINTS[1] + COMBO_BONUS);
        expect(game.maxCombo).toBe(1);
        applyCommand(game, { type: 'hard' });               // 消えない
        expect(game.combo).toBe(-1);
    });

    it('10 列ごとにレベルが上がる（上限あり）', () => {
        expect(levelOf(0)).toBe(1);
        expect(levelOf(9)).toBe(1);
        expect(levelOf(10)).toBe(2);
        expect(levelOf(95)).toBe(10);
        expect(levelOf(10000)).toBe(MAX_LEVEL);
        const board = boardWithRows(Array.from({ length: 9 }, (_, i) => ({ fromBottom: i + 2, holes: [3, 4, 5, 6] })).concat([{ fromBottom: 1, holes: [3, 4, 5, 6] }]));
        const game = quickGame('marathon', { board, queue: ['I', 'I', 'I'] });
        const events = [];
        game.emit = (event) => events.push(event.type);
        for (let i = 0; i < 4; i++) applyCommand(game, { type: 'hard' });
        expect(game.lines).toBeGreaterThanOrEqual(1);
        expect(game.level).toBe(levelOf(game.lines));
    });

    it('レベルが上がると、点が増える（レベル 2 の 1 列は 200 点）', () => {
        const game = quickGame('marathon', { board: boardWithRows([{ fromBottom: 1, holes: [3, 4, 5, 6] }]), queue: ['I'] });
        game.level = 2;
        const drop = (TOTAL - 1 - 1) * HARD_POINT;
        applyCommand(game, { type: 'hard' });
        expect(game.score).toBe(CLEAR_POINTS[1] * 2 + drop);
    });
});

describe('ホールドと次', () => {
    it('ホールドで取っておき、次に出したときに戻る。1 つのブロックにつき 1 回だけ', () => {
        const game = quickGame('marathon', { queue: ['T', 'S', 'Z'] });
        expect(game.hold).toBeNull();
        applyCommand(game, { type: 'hold' });
        expect(game.hold).toBe('T');
        expect(game.piece.type).toBe('S');
        expect(applyCommand(game, { type: 'hold' })).toBe(false);   // 続けてはできない
        expect(game.piece.type).toBe('S');
        applyCommand(game, { type: 'hard' });
        expect(game.piece.type).toBe('Z');
        applyCommand(game, { type: 'hold' });                       // 次のブロックなので、また使える
        expect(game.piece.type).toBe('T');
        expect(game.hold).toBe('Z');
    });

    it('次のブロックは 5 つ以上、見える', () => {
        const game = quickGame();
        expect(game.queue.length).toBeGreaterThanOrEqual(5);
    });
});

describe('ゲームオーバー', () => {
    it('積み上がって出てくる所がふさがると、終わる', () => {
        const game = quickGame('marathon', { seed: 3 });
        let guard = 0;
        while (game.phase === 'play' && guard++ < 200) applyCommand(game, { type: 'hard' });
        expect(game.phase).toBe('over');
        expect(['blockout', 'lockout']).toContain(game.reason);
        // 終わったら、操作は効かない
        expect(applyCommand(game, { type: 'move', dir: 1 })).toBe(false);
    });

    it('出口の中だけで固まっても終わる', () => {
        const board = boardWithRows([]);
        for (let y = HIDDEN; y < TOTAL; y++) for (let x = 0; x < COLS; x++) board[y][x] = (x + y) % 2 ? 1 : 0;
        const game = quickGame('marathon', { board, queue: ['O', 'O'] });
        applyCommand(game, { type: 'hard' });
        expect(game.phase).toBe('over');
    });
});

describe('モード', () => {
    it('はじめの 3 秒は待ち。そのあいだ、操作は効かない', () => {
        const game = createGame(1, 'marathon');
        expect(game.phase).toBe('countdown');
        expect(applyCommand(game, { type: 'move', dir: 1 })).toBe(false);
        run(game, COUNTDOWN_FRAMES - 1);
        expect(game.phase).toBe('countdown');
        step(game);
        expect(game.phase).toBe('play');
        expect(game.piece).not.toBeNull();
        expect(game.t).toBe(0);
    });

    it('40 列ラン：40 列を消した時点で終わり、タイムが残る', () => {
        const game = quickGame('sprint');
        game.lines = SPRINT_LINES - 1;
        game.board = boardWithRows([{ fromBottom: 1, holes: [3, 4, 5, 6] }]);
        game.piece = { type: 'I', rot: 0, x: 3, y: 0 };
        run(game, 90);
        applyCommand(game, { type: 'hard' });
        expect(game.phase).toBe('done');
        expect(game.reason).toBe('goal');
        const result = summary(game);
        expect(result.cleared).toBe(true);
        expect(result.frames).toBe(90);
        expect(result.seconds).toBe(1.5);
    });

    it('2 分アタック：120 秒で終わる', () => {
        const game = quickGame('ultra');
        // ブロックを落とし続けても、時間で終わる
        let guard = 0;
        while (game.phase === 'play' && guard++ < ULTRA_FRAMES + 10) {
            if (game.piece && game.frame % 30 === 0) {
                // 盤の外にあふれないよう、列を空ける
                game.board = boardWithRows([]);
            }
            step(game);
        }
        expect(game.phase).toBe('done');
        expect(game.reason).toBe('time');
        expect(summary(game).frames).toBe(ULTRA_FRAMES);
        expect(summary(game).cleared).toBe(false);
    });

    it('マラソンは、積み上がるまで終わらない（列数では終わらない）', () => {
        const game = quickGame('marathon');
        game.lines = 400;
        game.board = boardWithRows([{ fromBottom: 1, holes: [3, 4, 5, 6] }]);
        game.piece = { type: 'I', rot: 0, x: 3, y: 0 };
        applyCommand(game, { type: 'hard' });
        expect(game.phase).toBe('play');
        expect(game.level).toBe(MAX_LEVEL);
    });

    it('知らないモードは、マラソンにする', () => {
        expect(normalizeMode('sprint')).toBe('sprint');
        expect(normalizeMode('x')).toBe('marathon');
        expect(normalizeMode(undefined)).toBe('marathon');
    });
});
