import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import {
    initialBoard, legalMoves, applyMove, countPieces, isPlayable, squareName, squareOf, sqName, kingRow, sizeOf, piecesPerSide,
    SIZES, RED, WHITE, RED_MAN, WHITE_MAN, RED_KING
} from '../public/js/rules.js';
import { perft, analyze, WIN } from '../public/js/engine.js';
import { chooseMove, decide, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, boardFrom, gameFrom, snapshot, pathOf } from './helpers.js';

const move = (text) => ({ type: 'move', path: pathOf(text) });
const slowPerft = (board, color, depth) => (depth === 0 ? 1
    : legalMoves(board, color).reduce((sum, m) => sum + slowPerft(applyMove(board, m), 3 - color, depth - 1), 0));

// 10×10 の盤を文字列の並び（上の段から）で作る
const board10 = (rows) => {
    const code = { '.': 0, r: 1, w: 2, R: 3, W: 4 };
    return Array.from({ length: 10 }, (_, r) => (rows[r] ?? '').padEnd(10, '.')).join('').split('').map(ch => code[ch]);
};
const sq10 = (name) => squareOf(name, 10);
const path10 = (text) => text.split(/[-x×]/).map(sq10);

describe('10×10 の盤（ルール）', () => {
    it('盤の大きさは 8 と 10。1人の駒は 12 個と 20 個', () => {
        expect(SIZES).toEqual([8, 10]);
        expect([piecesPerSide(8), piecesPerSide(10)]).toEqual([12, 20]);
        expect(() => initialBoard(9)).toThrow();
    });

    it('最初の並び：20個ずつが暗いマスだけに、奥の4段。赤が下', () => {
        const board = initialBoard(10);
        expect(board).toHaveLength(100);
        expect(sizeOf(board)).toBe(10);
        expect(countPieces(board)).toEqual({ red: 20, white: 20, redKings: 0, whiteKings: 0 });
        board.forEach((p, sq) => { if (p) expect(isPlayable(sq, 10)).toBe(true); });
        expect(board[sq10('a1')]).toBe(RED_MAN);
        expect(board[sq10('b10')]).toBe(WHITE_MAN);
        // 真ん中の2段は空き
        for (let sq = 40; sq < 60; sq++) expect(board[sq]).toBe(0);
        expect(board.slice(0, 40).filter(p => p === WHITE_MAN)).toHaveLength(20);
        expect(board.slice(60).filter(p => p === RED_MAN)).toHaveLength(20);
    });

    it('マスの名前は a〜j・1〜10。8×8 の sqName は今までどおり', () => {
        expect(squareName(90, 10)).toBe('a1');
        expect(squareName(9, 10)).toBe('j10');
        expect(squareName(0, 10)).toBe('a10');
        for (let sq = 0; sq < 100; sq++) expect(squareOf(squareName(sq, 10), 10)).toBe(sq);
        expect(sqName(56)).toBe('a1');
        expect([56, 7, 0].map(sqName)).toEqual(['a1', 'h8', 'a8']);
        expect([kingRow(RED, 10), kingRow(WHITE, 10), kingRow(RED), kingRow(WHITE)]).toEqual([0, 9, 0, 7]);
    });

    it('最初に赤が指せる手は9つ。取り方・成り方は 8×8 と同じ決まり', () => {
        expect(legalMoves(initialBoard(10), RED)).toHaveLength(9);
        // 端（j 列）の駒を取る・端の段でキングになる
        const b = board10(['', '', '', '', '', '', '', '', '', '']);
        b[sq10('i3')] = RED_MAN;
        b[sq10('j4')] = WHITE_MAN;
        const none = legalMoves(b, RED);
        expect(none.every(m => m.caps.length === 0)).toBe(true);
        const c = board10([]);
        c[sq10('h4')] = RED_MAN;
        c[sq10('i5')] = WHITE_MAN;
        expect(legalMoves(c, RED).map(m => m.path)).toEqual([[sq10('h4'), sq10('j6')]]);
        const d = board10([]);
        d[sq10('c9')] = RED_MAN;
        const promoted = legalMoves(d, RED).find(m => m.path.at(-1) === sq10('b10'));
        expect(promoted.promote).toBe(true);
        expect(applyMove(d, promoted)[sq10('b10')]).toBe(RED_KING);
        const e = board10([]);
        e[sq10('c5')] = RED_MAN;
        e[sq10('d6')] = WHITE_MAN;
        expect(legalMoves(e, RED)[0].caps).toEqual([sq10('d6')]);
        expect(legalMoves(e, RED)[0].path).toEqual(path10('c5xe7'));
    });

    it('速い読み（engine）の手の列の数が、ルールだけの数と一致する', () => {
        const board = initialBoard(10);
        [9, 81].forEach((n, i) => expect(perft(board, RED, i + 1)).toBe(n));
        [1, 2, 3, 4].forEach(depth => expect(perft(board, RED, depth)).toBe(slowPerft(board, RED, depth)));
        // 取り合いのある局面でも一致する
        const random = createRandom(3);
        let b = board;
        let color = RED;
        for (let i = 0; i < 24; i++) {
            const moves = legalMoves(b, color);
            if (!moves.length) break;
            b = applyMove(b, moves[Math.floor(random() * moves.length)]);
            color = 3 - color;
        }
        [1, 2, 3].forEach(depth => expect(perft(b, color, depth)).toBe(slowPerft(b, color, depth)));
    });
});

describe('設定（盤の大きさ・逆ルール）', () => {
    it('既定のままなら、従来と同じ：盤・手・記録・同じ試合の結果が変わらない', () => {
        const a = new Game(players([false, false]));
        const b = new Game(players([false, false]), { size: 8, misere: false });
        expect(a.board).toEqual(initialBoard());
        expect(a.board).toEqual(initialBoard(8));
        expect(a.size).toBe(8);
        expect(a.misere).toBe(false);
        expect(a.options).toEqual({});
        expect(a.persist().options).toEqual({});
        expect(a.moves()).toHaveLength(7);
        // 同じ手を打つと、同じ試合になる（既定と、既定を明示したもの）
        const random = createRandom(11);
        while (!a.isOver() && a.ply < 300) {
            const moves = a.moves();
            const path = moves[Math.floor(random() * moves.length)].path;
            expect(a.applyCommand(a.current, { type: 'move', path })).toBe(true);
            expect(b.applyCommand(b.current, { type: 'move', path })).toBe(true);
        }
        expect(b.board).toEqual(a.board);
        expect(b.winner).toBe(a.winner);
        expect(b.endReason).toBe(a.endReason);
        expect(b.logs).toEqual(a.logs);
        // ビューも、盤の大きさ 8・逆ルールなし
        const view = createGameView(a, 0);
        expect([view.size, view.misere]).toEqual([8, false]);
    });

    it('10×10 のゲーム：盤・駒の数・手・ビュー・ログのマスの名前', () => {
        const game = new Game(players([false, false]), { size: 10 });
        expect(game.board).toHaveLength(100);
        expect(game.counts()).toEqual({ red: 20, white: 20, redKings: 0, whiteKings: 0 });
        expect(game.moves()).toHaveLength(9);
        const view = createGameView(game, 0);
        expect(view.size).toBe(10);
        expect(view.board).toHaveLength(100);
        expect(game.applyCommand(0, { type: 'move', path: path10('b4-c5') })).toBe(true);
        expect(game.logs.at(-1)).toContain('b4→c5');
        expect(game.applyCommand(1, { type: 'move', path: path10('i7-h6') })).toBe(true);
        expect(game.applyCommand(0, { type: 'move', path: path10('j4-i5') })).toBe(true);
        expect(game.logs.at(-1)).toContain('j4→i5');
    });

    it('設定は記録に残り、再現しても同じ盤・同じルールになる', () => {
        const game = new Game(players([false, false]), { size: 10, misere: true });
        game.applyCommand(0, { type: 'move', path: game.moves()[0].path });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.options).toEqual({ size: 10, misere: true });
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.misere).toBe(true);
        expect(createGameView(again, 0).misere).toBe(true);
    });

    it('おかしな設定は作れない', () => {
        expect(() => new Game(players(), { size: 9 })).toThrow();
        expect(() => new Game(players(), { size: '10' })).toThrow();
        expect(() => new Game(players(), { misere: 'yes' })).toThrow();
    });
});

describe('逆ルールの勝ち負け', () => {
    it('ふつうのルールでは取った側の勝ち、逆ルールでは駒がなくなった側の勝ち', () => {
        const rows = ['', '', '', '..w', '.r'];
        const normal = gameFrom(boardFrom(rows));
        expect(normal.applyCommand(0, move('b4-d6'))).toBe(true);
        expect([normal.winner, normal.endReason]).toEqual([0, 'wiped']);
        const misere = gameFrom(boardFrom(rows), { options: { misere: true } });
        expect(misere.applyCommand(0, move('b4-d6'))).toBe(true);
        expect([misere.isOver(), misere.winner, misere.endReason]).toEqual([true, 1, 'wiped']);
        expect(misere.logs.at(-1)).toContain('P1の勝ち');
        expect(misere.logs.at(-1)).not.toContain('全部取った');
        expect(misere.applyCommand(1, move('a7-b6'))).toBe(false);
    });

    it('動かせなくなった側が勝つ（逆ルール）', () => {
        const rows = ['.w', 'r.', '.r.r'];
        const normal = gameFrom(boardFrom(rows));
        normal.applyCommand(0, move('b6-c7'));
        expect([normal.winner, normal.endReason]).toEqual([0, 'blocked']);
        const misere = gameFrom(boardFrom(rows), { options: { misere: true } });
        expect(misere.applyCommand(0, move('b6-c7'))).toBe(true);
        expect([misere.winner, misere.endReason]).toEqual([1, 'blocked']);
        expect(misere.counts().white).toBe(1);
    });

    it('取れるときは必ず取る決まりは、そのまま', () => {
        const game = gameFrom(boardFrom(['', '', '', '..w', '.r.', '...', '.r']), { options: { misere: true } });
        // c5 の白は b4 の赤に取られる位置。取る手しか指せない
        expect(game.moves().every(m => m.caps.length > 0)).toBe(true);
        expect(game.applyCommand(0, move('b2-a3'))).toBe(false);
    });

    it('引き分け（同じ局面・動かない手）は、逆ルールでも引き分け', () => {
        const kings = Array(64).fill(0);
        kings[pathOf('a1-b2')[0]] = RED_KING;
        kings[pathOf('h8-g7')[0]] = 4;
        const game = gameFrom(kings, { options: { misere: true } });
        const cycle = ['a1-b2', 'h8-g7', 'b2-a1', 'g7-h8'];
        for (let i = 0; i < 12 && !game.isOver(); i++) game.applyCommand(game.current, move(cycle[i % 4]));
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.endReason).toBe('repeat');
    });

    it('10×10 の逆ルール：ランダムな試合は、終わるときの勝者が、動けなくなった側になる', () => {
        for (const seed of [1, 2, 3]) {
            const random = createRandom(seed);
            const game = new Game(players([false, false]), { size: 10, misere: true });
            while (!game.isOver() && game.ply < 500) {
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'move', path: moves[Math.floor(random() * moves.length)].path });
            }
            if (game.endReason === 'wiped' || game.endReason === 'blocked') {
                expect(game.moves(game.winner)).toEqual([]);
                if (game.endReason === 'wiped') expect(game.seatColor(game.winner) === RED ? game.counts().red : game.counts().white).toBe(0);
            }
        }
    });
});

describe('CPU（逆ルール・10×10）', () => {
    // 赤 d? の1個が、白の1個に取られに行ける局面（赤 f4 → e5 は白 d6 に取られて駒がなくなる。g5 へ行けば取られない）
    const trap = () => boardFrom(['', '', '...w', '', '.....r']);

    it('逆ルールでは、駒を取らせて自分の駒をなくす手を選ぶ（ふつうのルールでは選ばない）', () => {
        const view = (misere) => createGameView(gameFrom(trap(), { options: misere ? { misere: true } : {} }), 0);
        ['normal', 'strong'].forEach(level => {
            expect(chooseMove(view(true), level).path, level).toEqual(pathOf('f4-e5'));
            expect(chooseMove(view(false), level).path, level).not.toEqual(pathOf('f4-e5'));
        });
        const scored = analyze(trap(), RED, { depth: 4, misere: true });
        const best = Math.max(...scored.scored.map(s => s.score));
        expect(best).toBeGreaterThan(WIN / 2);
        // ふつうのルールの読みでは、同じ手が負け
        const plain = analyze(trap(), RED, { depth: 4 });
        const idx = plain.moves.findIndex(m => m.path.join() === pathOf('f4-e5').join());
        expect(plain.scored.find(s => s.index === idx).score).toBeLessThan(-WIN / 2);
    });

    it('逆ルールでも、決まった手で最後まで進む（CPU が1手ずつ打つ）', () => {
        const game = gameFrom(trap(), { cpu: [true, true], options: { misere: true } });
        game.players.forEach(p => { p.cpuLevel = 'normal'; });
        expect(runCpuStep(game)).toBe(true);   // 赤が、白に取られる所へ進む
        expect(runCpuStep(game)).toBe(true);   // 白は取るしかない
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
    });

    it('逆ルールで、つよいはやさしいに勝ち越し、全部終わる', () => {
        const r = runMatches({ games: 6, a: 'strong', b: 'easy', options: { misere: true } });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThanOrEqual(5);
    });

    it('10×10 でも、CPU 同士が止まらずに終わり、ふつうはやさしいに勝ち越す', () => {
        const r = runMatches({ games: 4, a: 'normal', b: 'easy', options: { size: 10 } });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThanOrEqual(3);
        const m = runMatches({ games: 2, a: 'normal', b: 'easy', options: { size: 10, misere: true } });
        expect(m.stuck).toBe(0);
    });

    it('10×10 の CPU の手は合法手で、読みの上限で1手が収まる', () => {
        const game = new Game(players([false, true], 'strong'), { size: 10 });
        game.players[1].cpuLevel = 'strong';
        game.applyCommand(0, { type: 'move', path: game.moves()[0].path });
        const view = createGameView(game, 1);
        const command = decide(view, 'strong');
        expect(game.moves().some(m => m.path.join() === command.path.join())).toBe(true);
    });
});

describe('オンラインの部屋の設定', () => {
    const two = [{ name: 'A' }, { name: 'B' }];

    it('既定は 8×8・ふつう。検査は文字で、範囲外は今の値のまま', () => {
        expect(definition.settings.defaults()).toEqual({ size: '8', rule: 'standard', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: '10', rule: 'misere' }, {})).toEqual({ size: '10', rule: 'misere', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: 10 }, { size: '8', rule: 'misere' })).toEqual({ size: '10', rule: 'misere', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: '12', rule: 'x' }, { size: '10', rule: 'misere' })).toEqual({ size: '10', rule: 'misere', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({}, definition.settings.defaults())).toEqual({ size: '8', rule: 'standard', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
    });

    it('設定どおりに部屋のゲームを作る。既定なら、従来と同じ設定（options に何も足さない）', () => {
        const plain = definition.create({ players: two, firstSeat: 1, settings: definition.settings.defaults() });
        expect(plain.options).toEqual({ redSeat: 1 });
        expect(plain.board).toEqual(initialBoard());
        expect(definition.create({ players: two }).options).toEqual({ redSeat: 0 });
        const game = definition.create({ players: two, firstSeat: 0, settings: { size: '10', rule: 'misere' } });
        expect([game.size, game.misere, game.board.length]).toEqual([10, true, 100]);
        // 保存・復元しても同じ
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        const view = definition.view(restored, 0, { since: 0 });
        expect([view.size, view.misere, view.moves.length]).toEqual([10, true, 9]);
    });

    it('部屋の CPU は、逆ルール・10×10 でも終わりまで打つ', () => {
        const game = definition.create({ players: [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], settings: { size: '10', rule: 'misere' } });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 700) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game)).toEqual(Number.isInteger(game.winner) ? { winners: [game.winner] } : { draw: true });
    });
});

describe('オンライン（ロビーで決めた設定で始まる）', () => {
    it('盤の大きさとルールを決めて始めると、両方の端末に同じ設定のビューが届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { size: '10', rule: 'misere' } });
        expect(b.last('lobby').settings).toEqual({ size: '10', rule: 'misere', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
        await a.send('start');
        for (const view of [a.last('state').view, b.last('state').view]) {
            expect([view.size, view.misere, view.board.length]).toEqual([10, true, 100]);
        }
    });

    it('範囲外の設定は今の設定のまま。何も決めなければ 8×8・ふつう', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { size: '10' } });
        await a.send('setSettings', { settings: { size: '12', rule: 'x' } });
        expect(b.last('lobby').settings).toEqual({ size: '10', rule: 'standard', king: 'step', opening: 'standard', level: 'normal', clock: 'none' });
        const other = createTestServer(definition);
        const [c] = await other.createRoom(['あお', 'あか']);
        await c.send('start');
        const view = c.last('state').view;
        expect([view.size, view.misere, view.board.length]).toEqual([8, false, 64]);
    });
});

describe('とんで来る王', () => {
    // 赤のキングが a1、白の駒が d4。間は空き
    const board = () => boardFrom(['', '', '', '', '...w', '', '', 'R']);
    const names = (moves) => moves.map(m => m.path.map(squareName8).join('-')).sort();
    const squareName8 = (sq) => squareName(sq, 8);

    it('離れた駒を跳び越え、その先の空きマスのどこへでも降りられる。なしなら取れない', () => {
        expect(names(legalMoves(board(), RED, true))).toEqual(['a1-e5', 'a1-f6', 'a1-g7', 'a1-h8']);
        expect(legalMoves(board(), RED).every(m => m.caps.length === 0)).toBe(true);
    });

    it('engine の手の数は rules と同じ（8×8・10×10）', () => {
        const slow = (b, color, depth) => (depth === 0 ? 1
            : legalMoves(b, color, true).reduce((sum, m) => sum + slow(applyMove(b, m), 3 - color, depth - 1), 0));
        for (const size of [8, 10]) {
            let b = initialBoard(size);
            let color = RED;
            // 決まった手順で進め、キングが出た局面でも突き合わせる
            for (let ply = 0; ply < 120; ply++) {
                const moves = legalMoves(b, color, true);
                if (!moves.length) break;
                if (ply % 10 === 0) expect(perft(b, color, 3, false, true)).toBe(slow(b, color, 3));
                b = applyMove(b, moves[(ply * 7) % moves.length]);
                color = 3 - color;
            }
        }
    });

    it('記録・ビュー・部屋の設定。設定のない保存は今までどおり', () => {
        const game = new Game(players([false, false]), { flying: true });
        const again = Game.replay(game.persist().players, game.persist().options, []);
        expect([again.flying, createGameView(again, 0).flying]).toEqual([true, true]);
        expect(new Game(players([false, false])).flying).toBe(false);
        const room = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { ...definition.settings.defaults(), king: 'flying' } });
        expect(room.options).toEqual({ redSeat: 0, flying: true });
    });

    it('CPU 同士が最後まで進む', () => {
        const r = runMatches({ games: 2, a: 'normal', b: 'easy', options: { flying: true } });
        expect([r.finished, r.stuck]).toEqual([2, 0]);
    });
});
