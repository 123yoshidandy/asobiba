import { describe, it, expect } from 'vitest';
import Game, { RULES } from '../public/js/game.js';
import {
    BOARD_SIZES, DEFAULT_SIZE, RED, YELLOW, dimsOf, emptyBoard, dropRow, legalColumns, applyDrop, winLineAt, isFull, countDiscs, cellOf
} from '../public/js/rules.js';
import { analyze, bruteForce, WIN } from '../public/js/engine.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, chooseMove } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import definition from '../server/src/game-definition.js';
import { snapshot, players, playCols } from './helpers.js';

const twoHumans = () => players([false, false]);
const SIZE_IDS = Object.keys(BOARD_SIZES);

// 合法な列からシード付きの乱数で打って終わりまで進める。打った記録（席と列）も返す
function randomPlayout(options, seed) {
    const game = new Game(twoHumans(), options);
    const random = createRandom(seed);
    const drops = [];
    while (!game.isOver()) {
        const list = game.moves();
        const col = list[Math.floor(random() * list.length)];
        drops.push({ seat: game.current, col });
        expect(game.applyCommand(game.current, { type: 'drop', col })).toBe(true);
    }
    return { game, drops };
}

// 盤（行の文字列。上の段から。R 赤・Y 黄・. 空き）を作る
const boardFrom = (rows) => rows.join('').split('').map(ch => (ch === 'R' ? RED : ch === 'Y' ? YELLOW : 0));

describe('盤の大きさ（5×4・7×6・8×7）', () => {
    it('選べる大きさと、標準は 7×6', () => {
        expect(SIZE_IDS).toEqual(['5x4', '7x6', '8x7']);
        expect(DEFAULT_SIZE).toBe('7x6');
        expect(SIZE_IDS.map(id => [BOARD_SIZES[id].cols, BOARD_SIZES[id].rows])).toEqual([[5, 4], [7, 6], [8, 7]]);
    });

    it.each(SIZE_IDS)('%s：空の盤は列×段のマスで、盤の長さから大きさを決められる', (id) => {
        const { cols, rows } = BOARD_SIZES[id];
        const board = emptyBoard(id);
        expect(board.length).toBe(cols * rows);
        expect(dimsOf(board)).toEqual({ cols, rows });
        expect(legalColumns(board)).toEqual(Array.from({ length: cols }, (_, c) => c));
        expect(dropRow(board, cols - 1)).toBe(rows - 1);
    });

    it.each(SIZE_IDS)('%s：1列に段の数だけ積めて、いっぱいの列は落とせない', (id) => {
        const { cols, rows } = BOARD_SIZES[id];
        let board = emptyBoard(id);
        for (let i = 0; i < rows; i++) {
            const drop = applyDrop(board, 0, i % 2 ? YELLOW : RED);
            expect(drop.row).toBe(rows - 1 - i);
            expect(drop.sq).toBe(cellOf(rows - 1 - i, 0, cols));
            board = drop.board;
        }
        expect(applyDrop(board, 0, RED)).toBe(null);
        expect(legalColumns(board)).toEqual(Array.from({ length: cols - 1 }, (_, c) => c + 1));
    });

    it('4つ並びの判定が、盤の端と段の数に合う（5×4 の斜め・横、8×7 の右端）', () => {
        // 5×4：左下から右上の斜め
        const small = emptyBoard('5x4');
        [[3, 0], [2, 1], [1, 2], [0, 3]].forEach(([r, c]) => { small[cellOf(r, c, 5)] = RED; });
        expect(winLineAt(small, cellOf(0, 3, 5))).toEqual([cellOf(0, 3, 5), cellOf(1, 2, 5), cellOf(2, 1, 5), cellOf(3, 0, 5)].sort((a, b) => a - b));
        // 5×4：行をまたいで繋がらない（4列目・5列目と、次の行の1列目・2列目）
        const wrap = emptyBoard('5x4');
        [3, 4, 5, 6].forEach(sq => { wrap[sq] = RED; });
        expect(winLineAt(wrap, 4)).toBe(null);
        // 8×7：右端の列を含む横並び
        const wide = emptyBoard('8x7');
        [4, 5, 6, 7].forEach(c => { wide[cellOf(6, c, 8)] = YELLOW; });
        expect(winLineAt(wide, cellOf(6, 7, 8))).toEqual([4, 5, 6, 7].map(c => cellOf(6, c, 8)));
        // 8×7：縦に4つ
        const tall = emptyBoard('8x7');
        [3, 4, 5, 6].forEach(r => { tall[cellOf(r, 2, 8)] = RED; });
        expect(winLineAt(tall, cellOf(3, 2, 8))).toHaveLength(4);
        expect(countDiscs(tall)).toEqual({ red: 4, yellow: 0, empty: 52 });
        expect(isFull(tall)).toBe(false);
    });

    it.each(SIZE_IDS)('%s：ランダムに最後まで打てて、記録から同じ終わりを再現できる', (id) => {
        const { game } = randomPlayout(id === DEFAULT_SIZE ? {} : { size: id }, 21);
        expect(game.isOver()).toBe(true);
        expect([game.cols, game.rows]).toEqual([BOARD_SIZES[id].cols, BOARD_SIZES[id].rows]);
        const again = Game.replay(game.players, game.persist().options, game.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        const view = createGameView(game, 0);
        expect([view.size, view.cols, view.rows]).toEqual([id, game.cols, game.rows]);
    });

    it('知らない大きさは断る。盤の外の列は落とせない', () => {
        expect(() => new Game(twoHumans(), { size: '6x6' })).toThrow();
        expect(() => new Game(twoHumans(), { size: 7 })).toThrow();
        const game = new Game(twoHumans(), { size: '5x4' });
        expect(game.applyCommand(0, { type: 'drop', col: 5 })).toBe(false);
        expect(game.applyCommand(0, { type: 'drop', col: 6 })).toBe(false);
        expect(game.applyCommand(0, { type: 'drop', col: 4 })).toBe(true);
    });

    it('5×4：引き分けは、20回落として盤が埋まったとき', () => {
        let drawn = 0;
        for (let seed = 1; seed <= 200 && !drawn; seed++) {
            const { game } = randomPlayout({ size: '5x4' }, seed);
            if (game.winner === null) {
                drawn++;
                expect(game.ply).toBe(20);
                expect(isFull(game.board)).toBe(true);
            }
        }
        expect(drawn).toBe(1);
    });
});

describe('既定の設定は従来と同じ', () => {
    it('7×6・ふつうを明示しても、何も渡さないときと同じ状態になる（options に入れない）', () => {
        const plain = new Game(twoHumans(), { startedAt: 5 });
        const explicit = new Game(twoHumans(), { startedAt: 5, size: '7x6', misere: false });
        expect(plain.options).toEqual({ startedAt: 5 });
        expect(snapshot(explicit)).toBe(snapshot(plain));
        expect([plain.size, plain.cols, plain.rows, plain.misere]).toEqual(['7x6', 7, 6, false]);
    });

    it.each(Object.entries(GOLDEN()))('CPU（%s）同士の対局が、従来と同じ手順・勝者・並びになる', (level, golden) => {
        const game = new Game(players([true, true], level));
        let steps = 0;
        while (!game.isOver() && steps++ < 100) runCpuStep(game);
        // 今の打ち方で控えた値（大きさ・遊び方を足しても、既定の対局が変わらないことを確かめる）
        expect({ moves: game.commands.map(c => c.command.col).join(''), winner: game.winner, line: game.winLine }).toEqual(golden);
    });

    it('ビューは既定で 7列×6段・misere なし', () => {
        const view = createGameView(new Game(twoHumans()), 0);
        expect([view.size, view.cols, view.rows, view.misere]).toEqual(['7x6', 7, 6, false]);
    });
});

function GOLDEN() {
    return {
        normal: { moves: '33633433525515515224', winner: 1, line: [29, 30, 31, 32] }
    };
}

describe('ミゼール（逆）ルールの勝ち負け', () => {
    it('遊び方の名前と、知らない値の扱い', () => {
        expect(Object.keys(RULES)).toEqual(['normal', 'misere', 'pop', 'sides', 'three']);
        expect(() => new Game(twoHumans(), { misere: 'yes' })).toThrow();
        expect(new Game(twoHumans(), { misere: true }).options).toEqual({ misere: true });
    });

    it('4つ並べた方が負け。並べさせられた相手の勝ち', () => {
        // 赤（席0）が 0 列に3つ積み、黄が別の列を落としたあと、赤が4つ目を落とす
        const game = new Game(twoHumans(), { misere: true });
        playCols(game, [0, 1, 0, 1, 0, 1]);
        expect(game.isOver()).toBe(false);
        expect(game.applyCommand(0, { type: 'drop', col: 0 })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.winLine).toHaveLength(4);
        expect(game.logs.at(-1)).toContain('並べてしまい');
        // 同じ手順は、ふつうのルールでは赤の勝ち
        const normal = new Game(twoHumans());
        playCols(normal, [0, 1, 0, 1, 0, 1, 0]);
        expect(normal.winner).toBe(0);
    });

    it('相手が4つ並べても、並べた方が負け（黄が並べると赤の勝ち）', () => {
        const game = new Game(twoHumans(), { misere: true });
        playCols(game, [1, 0, 2, 0, 4, 0, 6]);   // 赤は一番下の段に間をあけて落とし（4つ並ばない）、黄は 0 列に3つ積む
        expect(game.isOver()).toBe(false);
        playCols(game, [0]);                      // 黄が 0 列に4つ目を落とす
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.board[game.winLine[0]]).toBe(YELLOW);
    });

    it('落とせる列が4つ並びになる1列しかないときも、落として負ける（CPU も止まらない）', () => {
        // 5×4：赤の番。落とせるのは 4 列目（右端）だけで、そこに落とすと上の段の横に赤が4つ並ぶ
        const rows = ['YRRR.', 'RYYRY', 'YRRYR', 'RYYRY'];
        const setup = (cpu) => {
            const game = new Game(players([cpu, false]), { size: '5x4', misere: true });
            game.board = boardFrom(rows);
            game.current = 0;
            return game;
        };
        const human = setup(false);
        expect(human.moves()).toEqual([4]);
        expect(human.applyCommand(0, { type: 'drop', col: 4 })).toBe(true);
        expect(human.isOver()).toBe(true);
        expect(human.winner).toBe(1);
        expect(human.winLine).toEqual([1, 2, 3, 4]);
        const cpu = setup(true);
        expect(runCpuStep(cpu)).toBe(true);
        expect([cpu.isOver(), cpu.winner]).toEqual([true, 1]);
    });

    it.each(SIZE_IDS)('%s：同じ手順なら、ふつうとミゼールで終わる手は同じで、勝ち負けが逆（引き分けは同じ）', (id) => {
        let compared = 0;
        for (let seed = 1; seed <= 60; seed++) {
            const { game: normal, drops } = randomPlayout({ size: id }, seed * 13 + 1);
            const misere = new Game(twoHumans(), { size: id, misere: true });
            for (const { seat, col } of drops) {
                if (misere.isOver()) break;
                misere.applyCommand(seat, { type: 'drop', col });
            }
            // 同じ手順なら、4つ並ぶのも同じ手で起きる。終わった手も同じ
            expect(misere.isOver()).toBe(true);
            expect(misere.commands.length).toBe(normal.commands.length);
            if (normal.winner === null) expect(misere.winner).toBe(null);
            else {
                compared++;
                expect(misere.winner).toBe(1 - normal.winner);
                expect(misere.winLine).toEqual(normal.winLine);
            }
        }
        expect(compared).toBeGreaterThan(40);
    });
});

describe('ミゼールの CPU', () => {
    // 盤の終盤（空きが少ない）をランダムに作る
    function endgames(id, count, empties) {
        const list = [];
        for (let seed = 1; list.length < count && seed < 5000; seed++) {
            const game = new Game(twoHumans(), { size: id });
            const random = createRandom(seed);
            while (!game.isOver() && game.counts().empty > empties) {
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'drop', col: moves[Math.floor(random() * moves.length)] });
            }
            if (!game.isOver()) list.push({ board: [...game.board], color: game.seatColor(game.current) });
        }
        return list;
    }

    it.each(SIZE_IDS)('%s：読み切りの勝ち・引き分け・負けが、枝刈りなしの結果と一致する（ミゼールの向き）', (id) => {
        const positions = endgames(id, 6, 10);
        expect(positions).toHaveLength(6);
        for (const { board, color } of positions) {
            const exact = analyze(board, color, { depth: 1, exact: 99, misere: true, margin: Infinity });
            expect(exact.exact).toBe(true);
            const sign = (score) => (score > WIN / 2 ? 1 : score < -WIN / 2 ? -1 : 0);
            expect(Math.max(...exact.scored.map(s => sign(s.score)))).toBe(bruteForce(board, color, { misere: true }));
        }
    });

    it('すぐ4つ並ぶ手は避ける（ふつうなら選ぶ手を、ミゼールでは選ばない）', () => {
        // 赤が 3 列に3つ積んである。赤の番で、3 列に落とすと4つ並ぶ。ふつうは落とし、ミゼールは避ける
        const board = boardFrom(['.......', '.......', '...R...', '...R...', '...R...', 'YYY....']);
        const levels = ['easy', 'normal', 'strong'];
        for (const level of levels) {
            for (const misere of [false, true]) {
                const game = new Game(players([true, false], level), misere ? { misere: true } : {});
                game.board = [...board];
                game.current = 0;
                const view = createGameView(game, 0);
                const picks = new Set();
                // やさしいは乱数が混じるので、盤を少し変えながら見る
                for (let i = 0; i < (level === 'easy' ? 40 : 1); i++) {
                    const v = { ...view, ply: view.ply + i };
                    picks.add(runPick(v, level));
                }
                if (level === 'easy') continue;
                if (misere) expect([...picks]).not.toContain(3);
                else expect([...picks]).toEqual([3]);
            }
        }
    });

    it.each([['normal', '5x4'], ['normal', '7x6'], ['normal', '8x7']])('強さ %s・%s のミゼールで、ランダムに打つ相手に勝ち越す', (level, id) => {
        let wins = 0;
        const games = 6;
        for (let i = 0; i < games; i++) {
            const cpuSeat = i % 2;
            const game = new Game(players([cpuSeat === 0, cpuSeat === 1], level), { ...(id !== DEFAULT_SIZE ? { size: id } : {}), misere: true });
            const random = createRandom(300 + i);
            while (!game.isOver()) {
                if (game.current === cpuSeat) runCpuStep(game);
                else {
                    const moves = game.moves();
                    game.applyCommand(game.current, { type: 'drop', col: moves[Math.floor(random() * moves.length)] });
                }
            }
            if (game.winner === cpuSeat) wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(5);
    });
});

const runPick = (view, level) => chooseMove(view, level);

describe('オンライン対戦の設定', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], firstSeat: 0, settings });

    it('既定の設定（7×6・ふつう）は、従来と同じゲームを作る', () => {
        expect(definition.settings.defaults()).toEqual({ size: '7x6', rule: 'normal', team: 'versus', first: 'random', level: 'normal', clock: 'none' });
        const game = create(definition.settings.defaults());
        expect([game.size, game.misere]).toEqual(['7x6', false]);
        expect(game.options).toEqual({ firstSeat: 0 });
        expect(snapshot(create(undefined))).toBe(snapshot(game));
    });

    it('大きさと遊び方を、サーバーの側で確かめて、決めた設定で作る', () => {
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ size: '8x7', rule: 'misere' }, current)).toEqual({ size: '8x7', rule: 'misere', team: 'versus', first: 'random', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: '9x9', rule: 'strange' }, { size: '5x4', rule: 'misere' })).toEqual({ size: '5x4', rule: 'misere', team: 'versus', first: 'random', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: 7 }, current)).toEqual(current);
        expect(definition.settings.validate(null, current)).toEqual(current);
        const game = create({ size: '5x4', rule: 'misere' });
        expect([game.size, game.cols, game.rows, game.misere, game.board.length]).toEqual(['5x4', 5, 4, true, 20]);
        const odd = create({ size: '99', rule: 'x' });
        expect([odd.size, odd.misere]).toEqual(['7x6', false]);
    });

    it('両者に同じ大きさ・遊び方のビューが届き、保存して読み直しても同じ', () => {
        const game = create({ size: '8x7', rule: 'misere' });
        [0, 1, null].forEach(seat => {
            const view = seat === null ? definition.spectatorView(game, { since: 0 }) : definition.view(game, seat, { since: 0 });
            expect([view.size, view.cols, view.rows, view.misere, view.board.length]).toEqual(['8x7', 8, 7, true, 56]);
        });
        const ctx = { game, seat: game.current, message: { command: { type: 'drop', col: 7 } }, reject: (r) => { ctx.rejected = r; } };
        definition.actions.command(ctx);
        expect(ctx.rejected).toBeUndefined();
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(snapshot(restored)).toBe(snapshot(game));
        // 盤の外の列（8 列目まで）は断る
        const bad = { game, seat: game.current, message: { command: { type: 'drop', col: 8 } }, reject: (r) => { bad.rejected = r; } };
        definition.actions.command(bad);
        expect(bad.rejected).toBeTruthy();
    });

    it('ミゼールの部屋の CPU も最後まで進められ、4つ並べた方が負ける', () => {
        const game = definition.create({ players: [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], firstSeat: 1, settings: { size: '5x4', rule: 'misere' } });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        if (game.winLine) {
            const lineColor = game.board[game.winLine[0]];
            expect(game.seatColor(game.winner)).not.toBe(lineColor);
        }
        expect(definition.result(game)).toEqual(game.winner === null ? { draw: true } : { winners: [game.winner] });
    });
});

describe('四方から', () => {
    it('端から差し込んだコマは、次のコマの手前か向こうの端で止まる。記録から再現できる', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], firstSeat: 0, settings: { rule: 'sides' } });
        expect(game.applyCommand(0, { type: 'push', side: 'top', line: 0 })).toBe(true);
        expect(game.board[35]).toBe(1);
        expect(game.applyCommand(1, { type: 'push', side: 'left', line: 5 })).toBe(false);
        expect(game.applyCommand(1, { type: 'push', side: 'right', line: 5 })).toBe(true);
        expect(game.board[36]).toBe(2);
        expect(game.applyCommand(0, { type: 'drop', col: 0 })).toBe(false);
        const again = definition.restore(definition.persist(game));
        expect(again.board).toEqual(game.board);
    });

    it('CPU どうしで最後まで進む', () => {
        const game = definition.create({ players: [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], firstSeat: 0, settings: { rule: 'sides', size: '5x4' } });
        let guard = 0;
        while (!game.isOver() && guard++ < 40) expect(definition.cpu.step(game)).toBe(true);
        expect(game.isOver()).toBe(true);
    });
});
