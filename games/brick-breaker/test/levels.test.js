import { describe, it, expect } from 'vitest';
import { ALL_LEVELS, COLS, LEVELS, STAGES, boardOf, brickOf, countBreakable, normalizeStage } from '../public/js/levels.js';
import { DIFFICULTIES, DIFFICULTY_IDS, MAX_BALLS, applyCommand, createGame, step } from '../public/js/game.js';
import { createBot } from './helpers.js';

describe('ステージ（自作の 10 面から 3 面）', () => {
    it('自作は 10 面で、遊ぶのは 3 面（はじめ・中ほど・最後の面）。名前が重ならず、どの行も 10 文字（決まった文字だけ）', () => {
        expect(ALL_LEVELS).toHaveLength(10);
        expect(STAGES).toBe(3);
        expect(LEVELS).toHaveLength(STAGES);
        expect(LEVELS[0]).toBe(ALL_LEVELS[0]);
        expect(LEVELS[STAGES - 1]).toBe(ALL_LEVELS[9]);
        expect(new Set(ALL_LEVELS.map(l => l.name)).size).toBe(10);
        for (const level of ALL_LEVELS) {
            expect(level.rows.length).toBeGreaterThanOrEqual(4);
            expect(level.rows.length).toBeLessThanOrEqual(12);
            for (const row of level.rows) expect(row).toMatch(/^[roygbp23#.]{10}$/);
            expect(COLS).toBe(10);
        }
    });

    it('ブロックの種類：1 回・2 回・3 回で壊れるものと、壊れない壁がどれもある', () => {
        const all = ALL_LEVELS.flatMap(l => l.rows).join('');
        for (const ch of ['r', 'o', 'y', 'g', 'b', 'p', '2', '3', '#']) expect(all).toContain(ch);
        expect(brickOf('r')).toMatchObject({ hp: 1, max: 1, wall: false });
        expect(brickOf('2')).toMatchObject({ hp: 2, max: 2 });
        expect(brickOf('3')).toMatchObject({ hp: 3, max: 3 });
        expect(brickOf('#')).toMatchObject({ wall: true });
        expect(brickOf('.')).toBeNull();
    });

    it('はじめの面は 1 回で壊れるブロックだけ。進むほど、硬いブロックと壁が出る', () => {
        expect(LEVELS[0].rows.join('')).toMatch(/^[roygbp]+$/);
        expect(LEVELS[0].rows.join('')).not.toMatch(/[23#]/);
        expect(LEVELS[0].rows.join('')).not.toContain('#');
        expect(LEVELS.slice(1).every(l => l.rows.join('').includes('#'))).toBe(true);
    });

    // 壁（#）以外の空きとブロックを通れるものとして、盤の外（下）からつながっていれば、壊す順番を選べば、すべて壊せる
    it.each(ALL_LEVELS.map((level, i) => [i + 1, level]))('ステージ %i：壁だけで囲まれた壊せるブロックがない', (_, level) => {
        const rows = level.rows.length;
        const seen = new Set();
        const queue = [];
        // 盤の下の外側から入る
        for (let c = 0; c < COLS; c++) queue.push([rows, c]);
        while (queue.length) {
            const [r, c] = queue.pop();
            const key = r * COLS + c;
            if (seen.has(key) || r < 0 || r > rows || c < 0 || c >= COLS) continue;
            if (r < rows && level.rows[r][c] === '#') continue;
            seen.add(key);
            queue.push([r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]);
        }
        level.rows.forEach((row, r) => [...row].forEach((ch, c) => {
            if (ch !== '.' && ch !== '#') expect(seen.has(r * COLS + c), `(${r},${c}) '${ch}'`).toBe(true);
        }));
    });

    it('壊せるブロックの数と、盤の作り方', () => {
        const board = boardOf(LEVELS[0].rows);
        expect(board).toHaveLength(5);
        expect(countBreakable(board)).toBe(50);
        expect(countBreakable(boardOf(['#.#.#.....']))).toBe(0);
        for (const level of ALL_LEVELS) expect(countBreakable(boardOf(level.rows))).toBeGreaterThanOrEqual(25);
    });

    it('normalizeStage：範囲に収める（おかしな値は 1）', () => {
        expect(normalizeStage(0)).toBe(1);
        expect(normalizeStage(99)).toBe(STAGES);
        expect(normalizeStage('2')).toBe(2);
        expect(normalizeStage(NaN)).toBe(1);
        expect(normalizeStage(undefined)).toBe(1);
        expect(normalizeStage(2.9)).toBe(2);
    });
});

describe('難しさ', () => {
    it('3 つ（やさしい・ふつう・むずかしい）で、速さ・パドルの幅・アイテムの出やすさが、むずかしいほど厳しい', () => {
        expect(DIFFICULTY_IDS).toEqual(['easy', 'normal', 'hard']);
        const [easy, normal, hard] = DIFFICULTY_IDS.map(id => DIFFICULTIES[id]);
        expect(easy.speed).toBeLessThan(normal.speed);
        expect(normal.speed).toBeLessThan(hard.speed);
        expect(easy.pad).toBeGreaterThan(normal.pad);
        expect(normal.pad).toBeGreaterThan(hard.pad);
        expect(easy.drop).toBeGreaterThan(normal.drop);
        expect(normal.drop).toBeGreaterThan(hard.drop);
        expect(MAX_BALLS).toBeGreaterThan(3);
        for (const d of [easy, normal, hard]) expect(d.label).toBeTruthy();
    });

    // 完璧に追うボットで、3 つの難しさの遊ぶ 3 面すべてを、4 分以内にクリアできる
    it.each(DIFFICULTY_IDS.flatMap(d => LEVELS.map((_, i) => [d, i + 1])))('%s・ステージ %i：ボットがクリアできる', (difficulty, stage) => {
        const game = createGame(1, difficulty, { stage });
        const bot = createBot(1);
        while (game.phase !== 'clear' && game.phase !== 'over' && game.frame < 60 * 60 * 4) {
            for (const command of bot(game)) applyCommand(game, command);
            step(game);
        }
        expect(game.phase).toBe('clear');
        expect(game.remaining).toBe(0);
    });
});
