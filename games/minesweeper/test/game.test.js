import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, commandError, undo, makeMines, countNumbers, neighborsOf, minesLeft, LEVELS, LEVEL_IDS, normalizeLevel,
    MARK_FLAG, MARK_QUESTION
} from '../public/js/game.js';

const open = (game, i) => applyCommand(game, { type: 'open', i });

// 地雷でないマスを、順に開けて勝つ
function winByOpening(game) {
    for (let i = 0; i < game.cols * game.rows && game.status === 'playing'; i++) {
        if (!game.mines[i] && !game.opened[i]) open(game, i);
    }
}

describe('盤', () => {
    it('難しさは初級・中級・上級（9×9・16×16・30×16、地雷 10・40・99）', () => {
        expect(LEVEL_IDS).toEqual(['beginner', 'intermediate', 'expert']);
        expect(LEVELS.beginner).toMatchObject({ cols: 9, rows: 9, mines: 10 });
        expect(LEVELS.intermediate).toMatchObject({ cols: 16, rows: 16, mines: 40 });
        expect(LEVELS.expert).toMatchObject({ cols: 30, rows: 16, mines: 99 });
        expect(normalizeLevel('hard')).toBe('beginner');
    });

    it.each(LEVEL_IDS)('%s：地雷の数が合い、start とそのまわりには置かない', (level) => {
        const { cols, rows, mines } = LEVELS[level];
        for (const start of [0, cols - 1, cols * rows - 1, Math.floor(cols * rows / 2)]) {
            const placed = makeMines(level, 7, start);
            expect(placed.reduce((a, b) => a + b, 0)).toBe(mines);
            expect([start, ...neighborsOf(cols, rows)[start]].some(i => placed[i])).toBe(false);
        }
    });

    it('地雷の置き方は、シードと start で決まる', () => {
        expect(makeMines('expert', 5, 100)).toEqual(makeMines('expert', 5, 100));
        expect(makeMines('expert', 5, 100)).not.toEqual(makeMines('expert', 6, 100));
    });

    it('数字は、となりの地雷の数', () => {
        const mines = makeMines('beginner', 3, 40);
        const numbers = countNumbers(9, 9, mines);
        mines.forEach((_, i) => expect(numbers[i]).toBe(neighborsOf(9, 9)[i].filter(j => mines[j]).length));
    });
});

describe('最初の1手', () => {
    it('どのマスから開けても、地雷を踏まない（シードを変えて確かめる）', () => {
        for (let seed = 1; seed <= 60; seed++) {
            for (const level of LEVEL_IDS) {
                const game = createGame({ seed, level });
                const i = (seed * 53) % (game.cols * game.rows);
                expect(applyCommand(game, { type: 'open', i }).ok).toBe(true);
                expect(game.status).not.toBe('lost');
                expect(game.numbers[i]).toBe(0);
                expect(game.opened[i]).toBe(1);
            }
        }
    });

    it('開けるまで地雷はなく、旗は立てられる', () => {
        const game = createGame({ seed: 1, level: 'beginner' });
        expect(game.status).toBe('ready');
        expect(game.mines).toBeNull();
        expect(applyCommand(game, { type: 'mark', i: 3, mark: MARK_FLAG }).ok).toBe(true);
        expect(game.status).toBe('ready');
    });

    it('layout を添えると、その置き方になる', () => {
        const game = createGame({ seed: 1, level: 'beginner' });
        applyCommand(game, { type: 'open', i: 40, layout: 99 });
        expect(game.mines).toEqual(makeMines('beginner', 99, 40));
        expect(game.commands[0]).toEqual({ type: 'open', i: 40, layout: 99 });
    });

    it('start を渡すと、そのマスを開けた状態で始まる', () => {
        const game = createGame({ seed: 4, level: 'intermediate', start: 120, layout: 9 });
        expect(game.status).toBe('playing');
        expect(game.opened[120]).toBe(1);
        expect(game.commands).toEqual([]);
        expect(game.mines).toEqual(makeMines('intermediate', 9, 120));
        expect(() => createGame({ seed: 4, level: 'beginner', start: 999 })).toThrow();
    });
});

describe('開く・旗・まわりを開く', () => {
    const play = (seed = 2) => {
        const game = createGame({ seed, level: 'beginner' });
        open(game, 40);
        return game;
    };

    it('0 のマスを開くと、つながる範囲が開く', () => {
        const game = play();
        expect(game.openedCount).toBeGreaterThan(9);
        game.opened.forEach((opened, i) => {
            if (opened && game.numbers[i] === 0) neighborsOf(9, 9)[i].forEach(j => expect(game.opened[j]).toBe(1));
        });
        expect(game.opened.every((o, i) => !o || !game.mines[i])).toBe(true);
    });

    it('地雷を踏むと負け。そのあとは操作できない', () => {
        const game = play();
        const mine = game.mines.findIndex(m => m === 1);
        const result = open(game, mine);
        expect(result.ok).toBe(true);
        expect(result.events.map(e => e.type)).toContain('boom');
        expect(game.status).toBe('lost');
        expect(game.lost).toBe(mine);
        expect(open(game, 0).ok).toBe(false);
    });

    it('地雷でないマスをすべて開けると勝ち', () => {
        const game = play(5);
        winByOpening(game);
        expect(game.status).toBe('won');
        expect(game.openedCount).toBe(81 - 10);
    });

    it('旗 → はてな → なし。旗のマスは開けない。開いたマスには付けられない', () => {
        const game = play();
        const closed = game.opened.findIndex(o => !o);
        expect(applyCommand(game, { type: 'mark', i: closed, mark: MARK_FLAG }).ok).toBe(true);
        expect(minesLeft(game)).toBe(9);
        expect(commandError(game, { type: 'open', i: closed })).toMatch('旗');
        expect(applyCommand(game, { type: 'mark', i: closed, mark: MARK_FLAG }).ok).toBe(false);
        expect(applyCommand(game, { type: 'mark', i: closed, mark: MARK_QUESTION }).ok).toBe(true);
        expect(minesLeft(game)).toBe(10);
        expect(open(game, closed).ok || game.status === 'lost').toBe(true);
        expect(applyCommand(game, { type: 'mark', i: 40, mark: MARK_FLAG }).ok).toBe(false);
    });

    it('まわりを開く：旗の数が数字と同じときだけ。まわりの閉じたマスを一度に開ける', () => {
        const game = play(8);
        const i = game.opened.findIndex((o, k) => o && game.numbers[k] > 0 && neighborsOf(9, 9)[k].some(j => !game.opened[j] && !game.mines[j]));
        expect(i).toBeGreaterThanOrEqual(0);
        const around = neighborsOf(9, 9)[i];
        expect(applyCommand(game, { type: 'chord', i }).ok).toBe(false); // 旗が足りない
        around.filter(j => game.mines[j]).forEach(j => applyCommand(game, { type: 'mark', i: j, mark: MARK_FLAG }));
        const result = applyCommand(game, { type: 'chord', i });
        expect(result.ok).toBe(true);
        expect(around.every(j => game.opened[j] || game.mines[j])).toBe(true);
        expect(game.status).not.toBe('lost');
    });

    it('まわりを開く：旗がまちがっていると、地雷を踏んで負け', () => {
        const game = play(8);
        const i = game.opened.findIndex((o, k) => o && game.numbers[k] > 0 && neighborsOf(9, 9)[k].some(j => game.mines[j]));
        const around = neighborsOf(9, 9)[i];
        const safeCell = around.find(j => !game.mines[j] && !game.opened[j]);
        const mines = around.filter(j => game.mines[j]);
        if (safeCell === undefined) return; // この盤では起こせない
        // 地雷のうち1つの旗を、安全なマスの旗に付け替える
        mines.slice(1).forEach(j => applyCommand(game, { type: 'mark', i: j, mark: MARK_FLAG }));
        applyCommand(game, { type: 'mark', i: safeCell, mark: MARK_FLAG });
        if (game.numbers[i] !== mines.length) return;
        expect(applyCommand(game, { type: 'chord', i }).ok).toBe(true);
        expect(game.status).toBe('lost');
    });

    it('正しくない操作は通らず、投げない', () => {
        const game = play();
        for (const command of [null, 3, {}, { type: 'open' }, { type: 'open', i: -1 }, { type: 'open', i: 81 }, { type: 'open', i: 1.5 }, { type: 'mark', i: 0, mark: 9 }, { type: 'chord', i: 0 }, { type: 'zzz', i: 0 }]) {
            expect(applyCommand(game, command).ok).toBe(false);
        }
        expect(game.commands.length).toBe(1);
    });
});

describe('元に戻す', () => {
    it('最後の操作を除いた局面になる。何もなければ null。地雷を踏んだ手も戻せる', () => {
        const game = createGame({ seed: 3, level: 'beginner' });
        expect(undo(game)).toBeNull();
        open(game, 40);
        expect(undo(game).status).toBe('ready');
        const before = JSON.parse(JSON.stringify(game));
        const mine = game.mines.findIndex(m => m === 1);
        open(game, mine);
        expect(game.status).toBe('lost');
        expect(undo(game)).toEqual(before);
    });

    it('最初から開けた状態の盤も、その状態まで戻る', () => {
        const game = createGame({ seed: 3, level: 'beginner', start: 10, layout: 5 });
        const first = JSON.parse(JSON.stringify(game));
        const closed = game.opened.findIndex(o => !o);
        applyCommand(game, { type: 'mark', i: closed, mark: MARK_FLAG });
        expect(undo(game)).toEqual(first);
    });
});
