import { describe, it, expect } from 'vitest';
import Game, { RULES } from '../public/js/game.js';
import { SIZES, initialBoard, legalMoves, applyMove, countStones, sqName, sqOf, BLACK, WHITE } from '../public/js/rules.js';
import { analyze, bruteForce, WIN } from '../public/js/engine.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import definition from '../server/src/game-definition.js';
import { snapshot, players } from './helpers.js';

const twoHumans = () => players([false, false]);

// 合法手からシード付きの乱数で打って終わりまで進める。打った記録（席と手）も返す
function randomPlayout(options, seed) {
    const game = new Game(twoHumans(), options);
    const random = createRandom(seed);
    const moves = [];
    while (!game.isOver()) {
        const list = game.moves();
        const sq = list[Math.floor(random() * list.length)];
        moves.push({ seat: game.current, sq });
        expect(game.applyCommand(game.current, { type: 'move', sq })).toBe(true);
    }
    return { game, moves };
}

describe('盤の大きさ（6×6・8×8・10×10）', () => {
    it('選べる大きさは 6・8・10', () => {
        expect(SIZES).toEqual([6, 8, 10]);
    });

    it.each(SIZES)('%i×%i：最初の配置は真ん中の4マスで、黒の置ける手は4つ', (size) => {
        const board = initialBoard(size);
        expect(board.length).toBe(size * size);
        const h = size / 2;
        const at = (r, c) => board[r * size + c];
        expect([at(h - 1, h - 1), at(h - 1, h), at(h, h - 1), at(h, h)]).toEqual([WHITE, BLACK, BLACK, WHITE]);
        expect(countStones(board)).toEqual({ black: 2, white: 2, empty: size * size - 4 });
        expect(legalMoves(board, BLACK).length).toBe(4);
        expect(legalMoves(board, WHITE).length).toBe(4);
    });

    it('マスの名前は大きさに合わせる（10×10 の右下は j10）', () => {
        expect(sqName(99, 10)).toBe('j10');
        expect(sqOf('j10', 10)).toBe(99);
        expect(sqName(35, 6)).toBe('f6');
        expect(sqOf('f6', 6)).toBe(35);
        expect(sqName(63)).toBe('h8');
    });

    it('端まで届く返し方が盤の大きさに合う（6×6 の1行目と、10×10 の右端の列）', () => {
        const small = Array(36).fill(0);
        for (let c = 1; c <= 4; c++) small[c] = WHITE;
        small[5] = BLACK;
        const next = applyMove(small, 0, BLACK);
        expect(next.flips.sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
        // 6 を超えて回り込まない（6×6 では 6 は2行目の左端）
        const wrap = Array(36).fill(0);
        wrap[6] = WHITE;
        wrap[7] = BLACK;
        expect(legalMoves(wrap, BLACK)).not.toContain(5);
        const big = Array(100).fill(0);
        big[19] = WHITE;
        big[29] = BLACK;
        expect(applyMove(big, 9, BLACK).flips).toEqual([19]);
    });

    it.each(SIZES)('%i×%i：ランダムに最後まで打てて、記録から同じ終わりを再現できる', (size) => {
        const { game } = randomPlayout(size === 8 ? {} : { size }, 11 + size);
        expect(game.isOver()).toBe(true);
        expect(game.size).toBe(size);
        const again = Game.replay(game.players, game.persist().options, game.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(createGameView(game, 0).size).toBe(size);
    });

    it('知らない大きさは断る。範囲外のマスは打てない', () => {
        expect(() => new Game(twoHumans(), { size: 7 })).toThrow();
        expect(() => new Game(twoHumans(), { size: '6' })).toThrow();
        const game = new Game(twoHumans(), { size: 6 });
        expect(game.applyCommand(0, { type: 'move', sq: 36 })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', sq: 63 })).toBe(false);
    });
});

describe('既定の設定は従来と同じ', () => {
    it('大きさ 8・ふつうを明示しても、何も渡さないときと同じ状態になる（options に入れない）', () => {
        const plain = new Game(twoHumans(), { startedAt: 5 });
        const explicit = new Game(twoHumans(), { startedAt: 5, size: 8, misere: false });
        expect(plain.options).toEqual({ startedAt: 5 });
        expect(snapshot(explicit)).toBe(snapshot(plain));
        expect(plain.size).toBe(8);
        expect(plain.misere).toBe(false);
    });

    it('CPU（ふつう）同士の対局が、控えた結果と同じ（棋譜の長さ・石の数・勝者）', () => {
        const game = new Game(players([true, true], 'normal'));
        let steps = 0;
        while (!game.isOver() && steps++ < 100) runCpuStep(game);
        const stones = game.counts();
        // 今の打ち方で控えた値
        expect({ moves: game.commands.length, black: stones.black, white: stones.white, winner: game.winner }).toEqual(GOLDEN_NORMAL_VS_NORMAL);
    });

    it('ビューは既定で size 8・misere なし', () => {
        const view = createGameView(new Game(twoHumans()), 0);
        expect(view.size).toBe(8);
        expect(view.misere).toBe(false);
    });
});

// 今の打ち方で、同じ対局を打たせて控えた値（大きさ・遊び方を足しても、既定の対局が変わらないことを確かめる）
const GOLDEN_NORMAL_VS_NORMAL = { moves: 60, black: 43, white: 21, winner: 0 };

describe('ミゼール（逆）ルールの勝ち負け', () => {
    it('勝ち負けの言葉がある', () => {
        expect(Object.keys(RULES)).toEqual(['normal', 'misere']);
    });

    it('知らない値は断る', () => {
        expect(() => new Game(twoHumans(), { misere: 'yes' })).toThrow();
        expect(new Game(twoHumans(), { misere: true }).options).toEqual({ misere: true });
    });

    it.each(SIZES)('%i×%i：同じ手順で終わると、ふつうとミゼールで勝ち負けが逆（同じ数は両方引き分け）', (size) => {
        let decided = 0;
        for (let seed = 1; seed <= 25; seed++) {
            const { game: normal, moves } = randomPlayout({ size }, seed * 7 + size);
            const misere = new Game(twoHumans(), { size, misere: true });
            moves.forEach(({ seat, sq }) => expect(misere.applyCommand(seat, { type: 'move', sq })).toBe(true));
            expect(misere.isOver()).toBe(true);
            if (normal.winner === null) {
                expect(misere.winner).toBe(null);
            } else {
                decided++;
                expect(misere.winner).toBe(1 - normal.winner);
            }
        }
        expect(decided).toBeGreaterThan(15);
    });

    it('少ない石の方が勝つ（石の数と勝者を直接確かめる）', () => {
        const { game } = randomPlayout({ size: 6, misere: true }, 4);
        const { black, white } = game.counts();
        expect(black).not.toBe(white);
        const fewer = black < white ? game.blackSeat : 1 - game.blackSeat;
        expect(game.winner).toBe(fewer);
        expect(game.logs.at(-1)).toContain('少ない方が勝ち');
    });

    it('終わりの1手で石が逆転する場面：ふつうは黒の勝ち、ミゼールは白の勝ち', () => {
        // 6×6：黒が1手置いて終わる盤。黒 a1 に置くと 1 行目の白を返し、黒が多く終わる（ほかに置けるマスはない）
        const rows = ['.OOOOX', 'XXXXXX', 'XXXXXX', 'XXXXXX', 'XXXXXX', 'XXXXXX'];
        const code = { '.': 0, X: BLACK, O: WHITE };
        const board = rows.join('').split('').map(ch => code[ch]);
        for (const misere of [false, true]) {
            const game = new Game(twoHumans(), { size: 6, ...(misere ? { misere: true } : {}) });
            game.board = [...board];
            game.current = 0;
            expect(game.moves()).toEqual([0]);
            expect(game.applyCommand(0, { type: 'move', sq: 0 })).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(game.counts()).toEqual({ black: 36, white: 0, empty: 0 });
            expect(game.winner).toBe(misere ? 1 : 0);
        }
    });
});

describe('ミゼールの CPU', () => {
    // 6×6 の終盤（空きが少ない）をランダムに作る
    function endgames(count) {
        const list = [];
        for (let seed = 1; list.length < count; seed++) {
            const game = new Game(twoHumans(), { size: 6 });
            const random = createRandom(seed);
            while (!game.isOver() && game.counts().empty > 7) {
                const moves = game.moves();
                game.applyCommand(game.current, { type: 'move', sq: moves[Math.floor(random() * moves.length)] });
            }
            if (!game.isOver()) list.push({ board: [...game.board], color: game.seatColor(game.current) });
        }
        return list;
    }

    it('読み切りの点が、枝刈りなしの石の差（少ない方が勝ちの向き）と一致する', () => {
        for (const { board, color } of endgames(6)) {
            const exact = analyze(board, color, { depth: 1, exact: 99, misere: true });
            expect(exact.exact).toBe(true);
            const discs = (score) => (score > 0 ? score - WIN : score < 0 ? score + WIN : 0);
            expect(Math.max(...exact.scored.map(s => discs(s.score)))).toBe(bruteForce(board, color, { misere: true }));
        }
    });

    it('ふつうの読みと、ミゼールの読みでは、最善手が変わる局面がある', () => {
        const differs = endgames(12).filter(({ board, color }) => {
            const pick = (misere) => analyze(board, color, { depth: 1, exact: 99, misere }).scored.sort((a, b) => b.score - a.score)[0].sq;
            return pick(false) !== pick(true);
        });
        expect(differs.length).toBeGreaterThan(0);
    });

    it.each([['normal', 6], ['strong', 6], ['normal', 10]])('強さ %s・%i×%i のミゼールで、ランダムに打つ相手に勝ち越す', (level, size) => {
        let wins = 0;
        const games = 4;
        for (let i = 0; i < games; i++) {
            const cpuSeat = i % 2;
            const game = new Game(players([cpuSeat === 0, cpuSeat === 1], level), { size, misere: true });
            const random = createRandom(100 + i);
            while (!game.isOver()) {
                if (game.current === cpuSeat) runCpuStep(game);
                else {
                    const moves = game.moves();
                    game.applyCommand(game.current, { type: 'move', sq: moves[Math.floor(random() * moves.length)] });
                }
            }
            if (game.winner === cpuSeat) wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(3);
    });
});

describe('オンライン対戦の設定', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], firstSeat: 0, settings });

    it('既定の設定（8×8・ふつう）は、従来と同じゲームを作る', () => {
        expect(definition.settings.defaults()).toEqual({ size: '8', rule: 'normal', holes: 'off', opening: 'standard', cards: 'off', team: 'versus', first: 'random', noCorners: 'off', count: '2', numbers: 'off', shape: 'normal', level: 'normal', clock: 'none' });
        const game = create(definition.settings.defaults());
        expect(game.size).toBe(8);
        expect(game.misere).toBe(false);
        expect(game.options).toEqual({ blackSeat: 0 });
        expect(snapshot(create(undefined))).toBe(snapshot(game));
    });

    it('大きさと遊び方を、サーバーの側で確かめて、決めた設定で作る', () => {
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ size: '10', rule: 'misere' }, current)).toEqual({ size: '10', rule: 'misere', holes: 'off', opening: 'standard', cards: 'off', team: 'versus', first: 'random', noCorners: 'off', count: '2', numbers: 'off', shape: 'normal', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: '7', rule: 'strange' }, { size: '6', rule: 'misere' })).toEqual({ size: '6', rule: 'misere', holes: 'off', opening: 'standard', cards: 'off', team: 'versus', first: 'random', noCorners: 'off', count: '2', numbers: 'off', shape: 'normal', level: 'normal', clock: 'none' });
        expect(definition.settings.validate({ size: 6 }, current)).toEqual({ size: '6', rule: 'normal', holes: 'off', opening: 'standard', cards: 'off', team: 'versus', first: 'random', noCorners: 'off', count: '2', numbers: 'off', shape: 'normal', level: 'normal', clock: 'none' });
        expect(definition.settings.validate(null, current)).toEqual(current);
        const game = create({ size: '6', rule: 'misere' });
        expect(game.size).toBe(6);
        expect(game.misere).toBe(true);
        expect(game.board.length).toBe(36);
        // 範囲外の設定が直接届いても、既定で作る
        const odd = create({ size: '99', rule: 'x' });
        expect([odd.size, odd.misere]).toEqual([8, false]);
    });

    it('両者に同じ大きさ・遊び方のビューが届き、保存して読み直しても同じ', () => {
        const game = create({ size: '10', rule: 'misere', holes: 'off', opening: 'standard' });
        [0, 1, null].forEach(seat => {
            const view = seat === null ? definition.spectatorView(game, { since: 0 }) : definition.view(game, seat, { since: 0 });
            expect([view.size, view.misere, view.board.length]).toEqual([10, true, 100]);
        });
        const first = game.moves()[0];
        const ctx = { game, seat: game.current, message: { command: { type: 'move', sq: first } }, reject: (r) => { ctx.rejected = r; } };
        definition.actions.command(ctx);
        expect(ctx.rejected).toBeUndefined();
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.size).toBe(10);
        expect(restored.misere).toBe(true);
    });

    it('ミゼールの部屋の CPU も最後まで進められ、勝者は少ない方', () => {
        const game = definition.create({ players: [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], firstSeat: 1, settings: { size: '6', rule: 'misere' } });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        const { black, white } = game.counts();
        if (black !== white) expect(game.winner).toBe(black < white ? game.blackSeat : 1 - game.blackSeat);
        expect(definition.result(game)).toEqual(game.winner === null ? { draw: true } : { winners: [game.winner] });
    });
});

describe('番号の石', () => {
    it('返した石の番号の合計が点になり、多い方が勝つ。記録から再現できる', () => {
        const game = new Game(twoHumans(), { numbers: true, seed: 5 });
        const random = createRandom(3);
        const scores = [0, 0];
        while (!game.isOver()) {
            const list = game.moves();
            const sq = list[Math.floor(random() * list.length)];
            const side = game.current;
            const gain = applyMove(game.board, sq, game.seatColor(side)).flips.reduce((sum, f) => sum + game.nums[f], 0);
            expect(game.applyCommand(side, { type: 'move', sq })).toBe(true);
            scores[side] += gain;
        }
        expect(game.scores).toEqual(scores);
        expect(game.winner).toBe(scores[0] > scores[1] ? 0 : scores[1] > scores[0] ? 1 : null);
        expect(snapshot(Game.replay(game.players, game.persist().options, game.commands))).toBe(snapshot(game));
        expect(createGameView(game, 0).scores).toEqual(scores);
    });

    it('CPU どうしで最後まで進む', () => {
        const game = new Game(players([true, true], 'normal'), { numbers: true, size: 6, seed: 9 });
        let guard = 0;
        while (!game.isOver() && guard++ < 100) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
    });

    it('ミゼール・3人・特別な手とは一緒に使えない。指定しない記録には入らない', () => {
        expect(() => new Game(twoHumans(), { numbers: true, misere: true })).toThrow();
        expect(() => new Game(twoHumans(), { numbers: true, cards: true })).toThrow();
        expect(new Game(twoHumans(), {}).persist().options).toEqual({});
    });
});
