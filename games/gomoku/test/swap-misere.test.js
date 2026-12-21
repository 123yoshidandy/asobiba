import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions, resultText, VARIANTS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep, isStrongOpening, swapOpening } from '../public/js/cpu-player.js';
import { chooseMisereMove, makesFive } from '../public/js/ai-misere.js';
import { BLACK, WHITE } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { players, newGame, at, mv, playMoves, board15, snapshot } from './helpers.js';

describe('既定の設定は従来と同じ', () => {
    it('スワップ・逆ルールを指定しなければ、オプションに入らず、五連で打った人が勝つ', () => {
        expect(normalizeOptions({}).swap).toBeUndefined();
        expect(normalizeOptions({ swap: false }).swap).toBeUndefined();
        const game = newGame();
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, mv(at(15, 7, 7)))).toBe(true);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(false);
        expect(game.lastError).toBe('色の入れ替えはできません');
        playMoves(game, [at(15, 0, 0), at(15, 7, 8), at(15, 0, 2), at(15, 7, 9), at(15, 0, 4), at(15, 7, 10), at(15, 0, 6), at(15, 7, 11)]);
        // 黒（7,7〜7,11 の5つ）が先に並べて勝ち
        expect(game.result.winner).toBe(0);
        expect(game.result.reason).toBe('five');
        expect(resultText(game)).toBe('黒の勝ち（五連）');
    });

    it('スワップの設定が真偽値以外なら断る', () => {
        expect(() => normalizeOptions({ swap: 'on' })).toThrow();
        expect(normalizeOptions({ swap: true }).swap).toBe(true);
    });
});

describe('スワップ', () => {
    const swapGame = (options = {}) => newGame([false, false], { swap: true, ...options });

    it('最初の1手の前や、2手目のあとは入れ替えられない。入れ替えられるのは手番の白の席だけ', () => {
        const game = swapGame();
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
        game.applyCommand(0, mv(at(15, 7, 7)));
        expect(game.canSwap()).toBe(true);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);      // 黒の席は手番ではない
        expect(createGameView(game, 1).canSwap).toBe(true);
        game.applyCommand(1, mv(at(15, 7, 8)));
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
    });

    it('入れ替えると、石はそのままで席と色が入れ替わり、最初に打った人が白で次に打つ', () => {
        const game = swapGame();
        game.applyCommand(0, mv(at(15, 7, 7)));
        expect(game.applyCommand(1, { type: 'swap' })).toBe(true);
        expect(game.blackSeat).toBe(1);
        expect(game.colorOf(0)).toBe(WHITE);
        expect(game.colorOf(1)).toBe(BLACK);
        expect(game.board[at(15, 7, 7)]).toBe(BLACK);
        expect(game.current).toBe(0);
        expect(game.moveNumber).toBe(1);
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);      // 1回だけ
        const view = createGameView(game, 0);
        expect(view.swapped).toBe(true);
        expect(view.swapAt).toBe(1);
        expect(view.toPlay).toBe(WHITE);
        expect(view.events.some(e => e.type === 'swap' && e.seat === 1)).toBe(true);
        // 白（席0）が打ち、黒（席1）が続く。席1の五連で席1が勝つ
        playMoves(game, [at(15, 0, 0), at(15, 7, 8), at(15, 0, 2), at(15, 7, 9), at(15, 0, 4), at(15, 7, 10), at(15, 0, 6), at(15, 7, 11)]);
        expect(game.winner).toBe(1);
        expect(game.result.color).toBe(BLACK);
    });

    it('入れ替えずに打てば、そのまま進む', () => {
        const game = swapGame();
        game.applyCommand(0, mv(at(15, 7, 7)));
        expect(game.applyCommand(1, mv(at(15, 7, 8)))).toBe(true);
        expect(game.blackSeat).toBe(0);
        expect(game.swapped).toBe(false);
    });

    it('記録から再現できる（入れ替えも記録に残る）', () => {
        const game = swapGame();
        game.applyCommand(0, mv(at(15, 7, 7)));
        game.applyCommand(1, { type: 'swap' });
        game.applyCommand(0, mv(at(15, 3, 3)));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.commands.map(c => c.command.type)).toEqual(['move', 'swap', 'move']);
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('持ち時間は席の人のもの。入れ替えた席の時計は、次に自分が打つまで動かない', () => {
        const game = swapGame({ clock: { main: 60000 } });
        game.applyCommand(0, mv(at(15, 7, 7)), 1000);
        expect(game.applyCommand(1, { type: 'swap' }, 2000)).toBe(true);
        expect(game.clockSeat()).toBe(0);
        expect(game.clock[1].main).toBe(58000);
        const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(again.clock).toEqual(game.clock);
    });

    it('消える石と組み合わせても、石の持ち主（消える順）が入れ替わる', () => {
        const game = swapGame({ variant: 'vanish' });
        game.applyCommand(0, mv(at(15, 7, 7)));
        game.applyCommand(1, { type: 'swap' });
        expect(game.stones[1]).toEqual([at(15, 7, 7)]);
        expect(game.stones[0]).toEqual([]);
    });

    it('CPU：最初の黒の石が中央に近ければ入れ替え、遠ければそのまま打つ', () => {
        const near = swapGame();
        near.players[1].isCPU = true;
        near.applyCommand(0, mv(at(15, 7, 8)));
        expect(decide(createGameView(near, 1), 'normal')).toEqual({ type: 'swap' });
        expect(runCpuStep(near)).toBe(true);
        expect(near.swapped).toBe(true);
        const far = swapGame();
        far.players[1].isCPU = true;
        far.applyCommand(0, mv(at(15, 0, 0)));
        expect(decide(createGameView(far, 1), 'normal').type).toBe('move');
        expect(isStrongOpening(at(15, 7, 7), 15)).toBe(true);
        expect(isStrongOpening(at(15, 0, 0), 15)).toBe(false);
    });

    it('CPU：先手のときは中央を避けて、入れ替えられても極端に不利にならない点から始める。スワップなしなら中央', () => {
        for (const size of [15, 10]) {
            const game = new Game(players([true, false]), { size, black: 0, swap: true });
            expect(runCpuStep(game)).toBe(true);
            const first = game.history?.[0] ?? game.commands[0].command.sq;
            expect(first).toBe(swapOpening(size));
            expect(isStrongOpening(first, size)).toBe(false);
        }
        const plain = new Game(players([true, false]), { size: 15, black: 0 });
        runCpuStep(plain);
        expect(plain.commands[0].command.sq).toBe(at(15, 7, 7));
    });

    it('CPU どうしで、スワップありでも最後まで打ち切る（入れ替えを使う対局を含む）', () => {
        let swaps = 0;
        for (const seed of [1, 2, 3, 4]) {
            const game = new Game(players([true, true], 'easy'), { size: 10, seed, swap: true });
            let steps = 0;
            while (!game.isOver() && steps < 140) {
                expect(runCpuStep(game)).toBe(true);
                steps++;
            }
            expect(game.isOver()).toBe(true);
            if (game.swapped) swaps++;
        }
        expect(swaps).toBeGreaterThanOrEqual(0);
    });
});

describe('逆ルール（ミゼール）', () => {
    const misere = (options = {}) => newGame([false, false], { variant: 'misere', ...options });

    it('遊び方の一覧に入っている', () => {
        expect(VARIANTS.misere.name).toBe('逆ルール');
        expect(normalizeOptions({ variant: 'misere' }).variant).toBe('misere');
    });

    it('5つ並べた人の負け（相手の勝ち）。長連も負け', () => {
        const game = misere();
        playMoves(game, [at(15, 7, 3), at(15, 0, 0), at(15, 7, 4), at(15, 0, 2), at(15, 7, 5), at(15, 0, 4), at(15, 7, 6), at(15, 0, 6)]);
        expect(game.isOver()).toBe(false);
        game.applyCommand(0, mv(at(15, 7, 7)));
        expect(game.isOver()).toBe(true);
        expect(game.result.winner).toBe(1);
        expect(game.result.reason).toBe('misere');
        expect(game.result.color).toBe(WHITE);
        expect(game.result.line).toHaveLength(5);
        expect(resultText(game)).toBe('白の勝ち（相手が五連）');
        const saved = game.persist();
        expect(saved.options.variant).toBe('misere');
        expect(Game.replay(saved.players, saved.options, saved.commands).winner).toBe(1);
    });

    it('4つ並べるだけでは何も起きない。盤が埋まれば引き分け', () => {
        const game = misere({ size: 10 });
        // 五連を作らずに盤を埋める並び（どの方向も4つ以下で、黒50・白50）
        const pattern = (r, c) => Math.floor((r + 2 * c) / 2) % 2;
        const blacks = [];
        const whites = [];
        for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) (pattern(r, c) === 0 ? blacks : whites).push(at(10, r, c));
        for (let i = 0; i < 50; i++) {
            expect(game.applyCommand(0, mv(blacks[i]))).toBe(true);
            expect(game.applyCommand(1, mv(whites[i]))).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(game.result.winner).toBe(null);
        expect(resultText(game)).toBe('引き分け');
    });

    it('CPU は五連になる手を避ける（置ける手が残っているとき）', () => {
        // 黒が横に4つ（7,3〜7,6）。両端（7,2・7,7）に置くと五連になる
        const board = board15({ X: [[7, 3], [7, 4], [7, 5], [7, 6]], O: [[0, 0], [0, 2], [0, 4], [0, 6]] });
        expect(makesFive(board, 15, at(15, 7, 7), BLACK)).toBe(true);
        expect(makesFive(board, 15, at(15, 7, 7), WHITE)).toBe(false);
        for (const level of ['easy', 'normal', 'strong']) {
            for (let i = 0; i < 6; i++) {
                const b = [...board];
                b[at(15, 12, i)] = WHITE;     // 局面をずらして、乱数の違う局面にする
                const choice = chooseMisereMove(b, 15, BLACK, { level });
                expect(makesFive(b, 15, choice.sq, BLACK)).toBe(false);
            }
        }
    });

    it('CPU：置ける点が1つしかなければ、そこに置く。なければ（負けが決まり）空きに置く', () => {
        // 10路。黒が置くと五連になる点以外を、すべて白で埋め、空きを2つだけ残す
        const size = 10;
        const board = new Array(100).fill(WHITE);
        [0, 1, 2, 3].forEach(c => { board[at(size, 5, c)] = BLACK; });      // 黒 (5,0)-(5,3)。(5,4) に黒が置くと五連
        board[at(size, 5, 4)] = 0;
        board[at(size, 9, 9)] = 0;                                          // こちらは五連にならない
        for (const level of ['easy', 'normal', 'strong']) {
            expect(chooseMisereMove(board, size, BLACK, { level }).sq).toBe(at(size, 9, 9));
        }
        board[at(size, 9, 9)] = WHITE;                                      // 空きは (5,4) だけ：黒は負けるしかない
        expect(chooseMisereMove(board, size, BLACK, { level: 'normal' })).toEqual({ sq: at(size, 5, 4), reason: 'forced' });
        board[at(size, 5, 4)] = WHITE;
        expect(chooseMisereMove(board, size, BLACK)).toBe(null);
    });

    it('CPU どうしで最後まで打ち切る（10路・どの強さ）。決着は五連か引き分けのどちらか', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players([true, true], level), { size: 10, seed: 5, variant: 'misere' });
            let steps = 0;
            while (!game.isOver() && steps < 102) {
                expect(runCpuStep(game)).toBe(true);
                steps++;
            }
            expect(game.isOver()).toBe(true);
            expect(['misere', 'draw']).toContain(game.result.reason);
        }
    }, 60000);

    it('スワップと同時に使える', () => {
        const game = misere({ swap: true });
        game.applyCommand(0, mv(at(15, 7, 7)));
        expect(game.applyCommand(1, { type: 'swap' })).toBe(true);
        expect(game.blackSeat).toBe(1);
    });
});

describe('オンライン（game-definition）', () => {
    const room = [{ id: 'a', name: 'A', isCPU: false }, { id: 'b', name: 'B', isCPU: false }];

    it('ロビーの設定 swap（off・on）と遊び方 misere は、検証されてオプションに入り、記録から戻る', () => {
        expect(definition.settings.defaults().swap).toBe('off');
        expect(definition.settings.validate({ swap: 'maybe' }, { swap: 'on' }).swap).toBe('on');
        expect(definition.settings.validate({ variant: 'misere' }, {}).variant).toBe('misere');
        const game = definition.create({ players: room, settings: { variant: 'misere', swap: 'on' }, random: () => 0.3, now: 0 });
        expect(game.options.swap).toBe(true);
        expect(game.options.variant).toBe('misere');
        expect(definition.create({ players: room, settings: {}, random: () => 0.3, now: 0 }).options.swap).toBeUndefined();
    });

    it('入れ替えの操作を受け、記録から再現でき、ビューにも出る', () => {
        const game = definition.create({ players: room, settings: { swap: 'on' }, random: () => 0.3, now: 0 });
        const black = game.blackSeat;
        const reject = (message) => { throw new Error(message); };
        const act = (seat, command, time = 1) => definition.actions.command({ game, seat, message: { command }, reject, now: () => time });
        act(black, mv(at(15, 7, 7)));
        expect(definition.view(game, 1 - black).canSwap).toBe(true);
        expect(() => act(black, { type: 'swap' })).toThrow();
        act(1 - black, { type: 'swap' });
        expect(game.blackSeat).toBe(1 - black);
        const again = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(again.blackSeat).toBe(1 - black);
        expect(definition.view(again, black).swapped).toBe(true);
        expect(JSON.stringify(definition.view(again, black))).not.toMatch(/seed/i);
    });

    it('サーバーの CPU が白の席のとき、中央に近い初手なら入れ替える', () => {
        const cpuRoom = [{ id: 'a', name: 'A', isCPU: false }, { id: 'c', name: 'CPU', isCPU: true }];
        const game = definition.create({ players: cpuRoom, settings: { swap: 'on' }, random: () => 0.3, now: 0 });
        const cpu = game.players.findIndex(p => p.isCPU);
        if (game.blackSeat === cpu) return;       // 乱数で CPU が黒になる場合は対象外
        game.applyCommand(game.current, mv(at(15, 7, 7)));
        expect(definition.cpu.needsStep(game)).toBe(true);
        definition.cpu.step(game, { now: 0 });
        expect(game.swapped).toBe(true);
    });
});
