import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions, blackSeatOf, resultText, VANISH_LIMIT, VANISH_MAX_MOVES } from '../public/js/game.js';
import { decide } from '../public/js/cpu-player.js';
import { BLACK, WHITE, HOLE } from '../public/js/rules.js';
import { createGameView, blockedReason } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { players, newGame, at, mv, playMoves, snapshot } from './helpers.js';

// 10路を引き分けで埋める並び：(列＋2×行) を4で割った余りが 0・1 なら黒（縦横斜めに3つ以上並ばない）
function drawSequence(size = 10) {
    const black = [];
    const white = [];
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) ((c + 2 * r) % 4 < 2 ? black : white).push(r * size + c);
    }
    return black.flatMap((sq, i) => [sq, white[i]]);
}

describe('始まり', () => {
    it('黒の席はオプションで決められ、なければシードで決まる（同じシードなら同じ席）', () => {
        expect(newGame().blackSeat).toBe(0);
        expect(new Game(players([false, false]), { black: 1 }).current).toBe(1);
        const seats = new Set();
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(players([false, false]), { seed });
            expect(game.blackSeat).toBe(blackSeatOf(seed));
            expect(game.current).toBe(game.blackSeat);
            seats.add(game.blackSeat);
        }
        expect([...seats].sort()).toEqual([0, 1]);
    });

    it('オプションを確かめる', () => {
        expect(normalizeOptions({})).toEqual({ size: 15, seed: 0, black: blackSeatOf(0) });
        expect(() => normalizeOptions({ size: 19 })).toThrow();
        expect(() => normalizeOptions({ black: 2 })).toThrow();
        expect(() => normalizeOptions({ seed: -1 })).toThrow();
        expect(normalizeOptions({ size: 10, black: 1, clock: { main: 60000 } }).clock).toEqual({ main: 60000, byoyomi: 0, periods: 0, increment: 0 });
    });

    it('ビューに色と手番が入り、シードは入らない', () => {
        const game = new Game(players([false, false]), { seed: 7, black: 1 });
        const view = createGameView(game, 1);
        expect(view.colors).toEqual([WHITE, BLACK]);
        expect(view.toPlay).toBe(BLACK);
        expect(view.myTurn).toBe(true);
        expect(view.options).toEqual({ size: 15, black: 1 });
        expect(JSON.stringify(view)).not.toContain('seed');
    });
});

describe('打つ', () => {
    it('交互に置き、手番でない人・石のある点・盤の外は断る（状態は変えない）', () => {
        const game = newGame();
        expect(game.applyCommand(0, mv(at(15, 7, 7)))).toBe(true);
        expect(game.board[at(15, 7, 7)]).toBe(BLACK);
        const before = snapshot(game);
        expect(game.applyCommand(0, mv(at(15, 7, 8)))).toBe(false);
        expect(game.lastError).toBe('今はあなたの番ではありません');
        expect(game.applyCommand(1, mv(at(15, 7, 7)))).toBe(false);
        expect(game.lastError).toBe('そこには石があります');
        expect(game.applyCommand(1, mv(225))).toBe(false);
        expect(game.applyCommand(1, mv(1.5))).toBe(false);
        expect(game.applyCommand(1, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(2, mv(0))).toBe(false);
        expect(game.applyCommand(1, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(1, mv(at(15, 6, 6)))).toBe(true);
        expect(game.board[at(15, 6, 6)]).toBe(WHITE);
        expect(game.logs).toEqual(['1. 黒：H8', '2. 白：G9']);
    });

    it('5つ並べたら勝ちで終わり、五連の石が結果に入る', () => {
        const game = newGame();
        playMoves(game, [at(15, 7, 3), at(15, 8, 3), at(15, 7, 4), at(15, 8, 4), at(15, 7, 5), at(15, 8, 5), at(15, 7, 6), at(15, 8, 6), at(15, 7, 7)]);
        expect(game.isOver()).toBe(true);
        expect(game.result).toMatchObject({ winner: 0, color: BLACK, reason: 'five' });
        expect(game.result.line).toEqual([at(15, 7, 3), at(15, 7, 4), at(15, 7, 5), at(15, 7, 6), at(15, 7, 7)]);
        expect(resultText(game)).toBe('黒の勝ち（五連）');
        expect(game.applyCommand(1, mv(0))).toBe(false);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winner: 0, reason: 'five' });
    });

    it('白が勝つこともある（白の席が1でも0でも）', () => {
        const game = new Game(players([false, false]), { black: 1 });
        playMoves(game, [at(15, 0, 0), at(15, 5, 5), at(15, 0, 2), at(15, 6, 6), at(15, 0, 4), at(15, 7, 7), at(15, 0, 6), at(15, 8, 8), at(15, 2, 0), at(15, 9, 9)]);
        expect(game.result).toMatchObject({ winner: 0, color: WHITE, reason: 'five' });
        expect(resultText(game)).toBe('白の勝ち（五連）');
    });

    it('盤が埋まったら引き分け', () => {
        const game = newGame([false, false], { size: 10 });
        playMoves(game, drawSequence());
        expect(game.isOver()).toBe(true);
        expect(game.result).toMatchObject({ winner: null, reason: 'draw' });
        expect(game.winner).toBe(null);
        expect(resultText(game)).toBe('引き分け');
    });

    it('投了は手番でなくてもでき、相手の勝ち', () => {
        const game = newGame();
        game.applyCommand(0, mv(at(15, 7, 7)));
        expect(game.applyCommand(0, { type: 'resign' })).toBe(true);
        expect(game.result).toMatchObject({ winner: 1, reason: 'resign', color: WHITE });
        expect(resultText(game)).toBe('白の勝ち（投了）');
    });
});

describe('記録からの再現', () => {
    it('乱数で打った対局を、記録から同じ局面に再現する', () => {
        for (let seed = 1; seed <= 5; seed++) {
            const random = createRandom(seed);
            const game = new Game(players([false, false]), { seed, size: seed % 2 ? 15 : 10 });
            while (!game.isOver()) {
                const moves = game.moves();
                game.applyCommand(game.current, mv(moves[Math.floor(random() * moves.length)]));
            }
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.result).toEqual(game.result);
        }
    });

    it('途中の記録からも再現でき、そのまま続けられる', () => {
        const game = newGame();
        playMoves(game, [at(15, 7, 7), at(15, 7, 8), at(15, 8, 8)]);
        const { players: p, options, commands } = game.persist();
        const again = Game.replay(p, options, commands);
        expect(again.current).toBe(1);
        expect(again.applyCommand(1, mv(at(15, 6, 6)))).toBe(true);
    });

    it('再現できない記録は投げる', () => {
        const game = newGame();
        expect(() => Game.replay(game.persist().players, game.options, [{ playerId: 1, command: mv(0) }])).toThrow();
    });
});

describe('遊び方：消える石', () => {
    const p = (r, c) => at(15, r, c);
    const vanishGame = () => new Game(players([false, false]), { black: 0, variant: 'vanish' });
    // 黒は1行目、白は5行目に、離して置いていく（並ばないように1つおき）
    const spread = (n) => {
        const list = [];
        for (let i = 0; i < n; i++) list.push(p(Math.floor(i / 7) * 2, (i % 7) * 2), p(8 + Math.floor(i / 7) * 2, (i % 7) * 2));
        return list;
    };

    it('ふつうはオプションに入れず、変な遊び方は断る', () => {
        expect(normalizeOptions({}).variant).toBeUndefined();
        expect(normalizeOptions({ variant: 'standard' }).variant).toBeUndefined();
        expect(normalizeOptions({ variant: 'vanish' }).variant).toBe('vanish');
        expect(() => normalizeOptions({ variant: 'x' })).toThrow();
    });

    it(`自分の石が${VANISH_LIMIT}つあるとき、次に置くといちばん古い石が消える`, () => {
        const game = vanishGame();
        const sqs = spread(VANISH_LIMIT);
        sqs.forEach((sq, i) => expect(game.applyCommand(i % 2, mv(sq))).toBe(true));
        expect(game.vanishNext(0)).toBe(sqs[0]);
        expect(createGameView(game, 0).vanishNext).toEqual([sqs[0], sqs[1]]);
        // 消える石の点には置けない
        expect(game.applyCommand(0, mv(sqs[0]))).toBe(false);
        expect(game.lastError).toMatch('消える');
        expect(game.applyCommand(0, mv(p(14, 14)))).toBe(true);
        expect(game.board[sqs[0]]).toBe(0);
        expect(game.board[p(14, 14)]).toBe(BLACK);
        expect(game.board.filter(c => c === BLACK)).toHaveLength(VANISH_LIMIT);
        expect(game.events.some(e => e.type === 'vanish' && e.sq === sqs[0])).toBe(true);
        expect(game.vanishNext(0)).toBe(sqs[2]);
    });

    it('消えた石は並びに数えない。置いたあとの盤で五連を見る', () => {
        const game = vanishGame();
        // 黒：0行目に4つ（古い）＋離れた3つ → 8つ目で 0行目の左端が消えるので、右に足しても4つ
        const black = [p(0, 0), p(0, 1), p(0, 2), p(0, 3), p(4, 0), p(4, 4), p(4, 8)];
        const white = [p(10, 0), p(10, 3), p(10, 6), p(12, 0), p(12, 3), p(12, 6), p(14, 0), p(14, 6)];
        black.forEach((sq, i) => { game.applyCommand(0, mv(sq)); game.applyCommand(1, mv(white[i])); });
        expect(game.applyCommand(0, mv(p(0, 4)))).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.board[p(0, 0)]).toBe(0);
        game.applyCommand(1, mv(white[7]));
        // 消えた左端の代わりに右へ伸ばせば五連（このとき消えるのは p(0, 1)）なので、まだ4つ
        expect(game.applyCommand(0, mv(p(0, 5)))).toBe(true);
        expect(game.isOver()).toBe(false);
    });

    it(`盤は埋まらないので、${VANISH_MAX_MOVES}手で引き分け。記録から同じ盤を再現する`, () => {
        const game = new Game(players([false, false]), { black: 0, variant: 'vanish', size: 10 });
        const cycle = [];
        // 黒は偶数の列、白は奇数の列に、行をずらしながら置く（3つ以上縦に続かない）
        for (let i = 0; game.moveNumber < VANISH_MAX_MOVES && i < 10000; i++) {
            const seat = game.current;
            const free = game.moves().filter(sq => (sq % 2 === seat) && !cycle.includes(sq));
            const sq = free[(i * 7) % free.length];
            if (!game.applyCommand(seat, mv(sq))) throw new Error(game.lastError);
            if (game.isOver()) break;
        }
        expect(game.isOver()).toBe(true);
        if (game.winner === null) {
            expect(game.moveNumber).toBe(VANISH_MAX_MOVES);
            expect(game.result.reason).toBe('draw');
        }
        const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(again.board).toEqual(game.board);
        expect(again.stones).toEqual(game.stones);
    });

    it('CPU は消える石の点を選ばず、消えたあとの盤で読む', () => {
        const game = vanishGame();
        const sqs = spread(VANISH_LIMIT);
        sqs.forEach((sq, i) => game.applyCommand(i % 2, mv(sq)));
        const command = decide(createGameView(game, 0), 'normal');
        expect(command.type).toBe('move');
        expect(command.sq).not.toBe(sqs[0]);
        expect(game.applyCommand(0, command)).toBe(true);
    });
});

describe('置けない点を押したときの知らせ', () => {
    const view = { board: [0, 1, 2, HOLE], current: 1, vanishNext: [1, 2] };

    it('穴・手番の側の次に消える石・石がある点で、わけが違う', () => {
        expect(blockedReason(view, 3)).toBe('そこは穴です');
        expect(blockedReason(view, 2)).toBe('次に消える石の点には置けません');
        expect(blockedReason(view, 1)).toBe('そこには石があります');
    });
});
