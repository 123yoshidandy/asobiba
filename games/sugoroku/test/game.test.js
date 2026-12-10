import { describe, it, expect } from 'vitest';
import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { BOARDS, goalIndex } from '../public/js/boards.js';
import { players, makeGame, fixDice, place, rollWith, findCell, snapshot } from './helpers.js';

// 効果の種類でマスを探して、その1つ手前に置く（目1で止まる）
function setupOn(boardId, type, { seat = 0, goalRule = 'bounce' } = {}) {
    const game = makeGame(2, 1, { board: boardId, goalRule });
    const at = findCell(game, c => c.fx?.type === type && (type !== 'fwd' || true));
    place(game, seat, at - 1);
    return { game, at };
}

describe('始まり', () => {
    it('2〜4人。全員がふりだしで、最初の人の番', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        const game = makeGame(3, 5, { board: 'sweets' });
        expect(game.players.map(p => p.pos)).toEqual([0, 0, 0]);
        expect(game.turn).toBe(0);
        expect(game.phase).toBe('roll');
        expect(game.options).toMatchObject({ board: 'sweets', goalRule: 'bounce' });
        expect(new Game(players(2), { board: 'zzz', goalRule: 'zzz' }).options).toMatchObject({ board: 'tokaido', goalRule: 'bounce' });
    });

    it('同じシードなら同じ目が出る。サイコロは1〜6', () => {
        const a = makeGame(2, 7);
        const b = makeGame(2, 7);
        for (let i = 0; i < 20; i++) {
            const seat = a.turn;
            a.applyCommand(seat, { type: a.phase === 'choose' ? 'choose' : 'roll', index: 0 });
            b.applyCommand(b.turn, { type: b.phase === 'choose' ? 'choose' : 'roll', index: 0 });
            expect(a.rolled === null || (a.rolled >= 1 && a.rolled <= 6)).toBe(true);
        }
        expect(snapshot(a)).toBe(snapshot(b));
    });
});

describe('進む・手番', () => {
    it('目の数だけ進み、手番が移る（効果のないマス）', () => {
        const game = makeGame(2, 1, { board: 'sweets' });
        expect(game.board.cells[1].fx).toBeUndefined();
        expect(rollWith(game, 1)).toBe(true);
        expect(game.players[0].pos).toBe(1);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'move' && e.path.length === 1)).toBe(true);
    });

    it('自分の番でない人・知らない操作・選べないときの選択は、断って状態を変えない', () => {
        const game = makeGame(2, 3);
        const before = snapshot(game);
        [[1, { type: 'roll' }], [0, { type: 'choose', index: 0 }], [0, { type: 'proxy' }], [0, null], [0, 'roll'], [9, { type: 'roll' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('操作の記録には、決めた項目だけが残る', () => {
        const game = makeGame(2, 3);
        game.applyCommand(0, { type: 'roll', extra: 'x'.repeat(50) });
        expect(game.commands.at(-1)).toEqual({ playerId: 0, command: { type: 'roll' } });
    });
});

describe('マスの効果', () => {
    it('進む：効果のマスに止まると、その分進む。進んだ先の効果は起きない', () => {
        const { game, at } = setupOn('tokaido', 'fwd');
        const fx = game.board.cells[at].fx;
        rollWith(game, 1);
        expect(game.players[0].pos).toBe(at + fx.by);
        expect(game.events.some(e => e.type === 'jump' && e.from === at && e.to === at + fx.by)).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('戻る：その分戻る（ふりだしより先へは行かない）', () => {
        const { game, at } = setupOn('tokaido', 'back');
        const fx = game.board.cells[at].fx;
        rollWith(game, 1);
        expect(game.players[0].pos).toBe(Math.max(0, at + fx.by));
    });

    it('ふりだしに戻る', () => {
        const { game, at } = setupOn('tokaido', 'start');
        expect(at).toBeGreaterThan(5);
        rollWith(game, 1);
        expect(game.players[0].pos).toBe(0);
        expect(game.turn).toBe(1);
    });

    it('ワープ：行き先へ飛ぶ。行き先の効果は起きない', () => {
        const { game, at } = setupOn('tokaido', 'warp');
        const to = game.board.cells[at].fx.to;
        rollWith(game, 1);
        expect(game.players[0].pos).toBe(to);
    });

    it('1回休み：次の自分の手番を飛ばす（相手が続けて2回振る）', () => {
        const { game } = setupOn('tokaido', 'skip');
        rollWith(game, 1);
        expect(game.players[0].skip).toBe(1);
        expect(game.turn).toBe(1);
        rollWith(game, 1);
        // 席0は休み：手番は席1にもどる
        expect(game.turn).toBe(1);
        expect(game.players[0].skip).toBe(0);
        expect(game.events.some(e => e.type === 'skipped' && e.seat === 0)).toBe(true);
        rollWith(game, 1);
        expect(game.turn).toBe(0);
    });

    it('もう1回振る：同じ人がもう一度振れる（手番の数は増えない）', () => {
        const { game } = setupOn('tokaido', 'again');
        const turnsBefore = game.players[0].turns;
        rollWith(game, 1);
        expect(game.turn).toBe(0);
        expect(game.phase).toBe('roll');
        expect(game.players[0].turns).toBe(turnsBefore);
        rollWith(game, 1);
        expect(game.turn).toBe(1);
    });

    it('選ぶ：選ぶまで手番は動かず、選んだ項目が起きる（選んだ項目は記録される）', () => {
        const { game, at } = setupOn('tokaido', 'choice');
        const fx = game.board.cells[at].fx;
        rollWith(game, 1);
        expect(game.phase).toBe('choose');
        expect(game.turn).toBe(0);
        expect(game.pendingFx()).toBe(fx);
        expect(game.applyCommand(0, { type: 'roll' })).toBe(false);
        expect(game.applyCommand(0, { type: 'choose', index: 2 })).toBe(false);
        expect(game.applyCommand(1, { type: 'choose', index: 0 })).toBe(false);
        expect(game.applyCommand(0, { type: 'choose', index: 1, junk: 1 })).toBe(true);
        expect(game.commands.at(-1).command).toEqual({ type: 'choose', index: 1 });
        const o = fx.options[1];
        const expectedPos = Number.isInteger(o.by) ? Math.max(0, Math.min(goalIndex(game.board) - 1, at + o.by)) : at;
        expect(game.players[0].pos).toBe(expectedPos);
    });

    it('選んだ項目に「1回休み」があれば休む', () => {
        const game = makeGame(2, 1, { board: 'tokaido' });
        const at = 9; // 箱根の山のふもと（選ぶ）
        const shortcut = game.board.cells.findIndex((c, i) => c.fx?.type === 'choice' && c.fx.options.some(o => o.skip > 0) && i > 0);
        place(game, 0, shortcut - 1);
        rollWith(game, 1);
        const index = game.pendingFx().options.findIndex(o => o.skip > 0);
        game.applyCommand(0, { type: 'choose', index });
        expect(game.players[0].skip).toBe(game.pendingFx() ? 0 : game.board.cells[shortcut].fx.options[index].skip);
        expect(at).toBe(9);
    });

    it('3つの盤すべてで、どの効果のマスに止まっても、ゲームは壊れない', () => {
        Object.values(BOARDS).forEach(board => {
            board.cells.forEach((c, i) => {
                if (!c.fx || i === 0) return;
                const game = makeGame(2, 1, { board: board.id });
                place(game, 0, i - 1);
                expect(rollWith(game, 1), `${board.id}:${i}`).toBe(true);
                if (game.phase === 'choose') {
                    expect(game.applyCommand(0, { type: 'choose', index: i % 2 }), `${board.id}:${i} 選ぶ`).toBe(true);
                    expect(game.phase).toBe('roll');
                }
            });
        });
    });
});

describe('ゴール', () => {
    const near = (rule) => {
        const game = makeGame(2, 1, { board: 'sweets', goalRule: rule });
        place(game, 0, goalIndex(game.board) - 3);
        return game;
    };

    it('ちょうどでゴール：先に着いた人の勝ちで、そこで終わる。順位は位置の順', () => {
        const game = near('exact');
        place(game, 1, 10);
        rollWith(game, 3);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.results().map(r => [r.seat, r.rank])).toEqual([[0, 1], [1, 2]]);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(game.actors()).toEqual([]);
    });

    it('余った分は戻る：越えた分だけ戻る', () => {
        const game = makeGame(2, 1, { board: 'sweets', goalRule: 'bounce' });
        const goal = goalIndex(game.board);
        place(game, 0, goal - 1);
        rollWith(game, 2); // ゴールを1マス越える → 1マス戻って goal-1（効果のないマス）
        expect(game.players[0].pos).toBe(goal - 1);
        expect(game.isOver()).toBe(false);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'move' && e.kind === 'bounce')).toBe(true);
    });

    it('戻った先のマスに効果があれば、それが起きる（サイコロで止まったのと同じ）', () => {
        const game = near('bounce');
        const goal = goalIndex(game.board);
        rollWith(game, 5); // goal-3 から 5 → ゴールを2マス越える → goal-2（選ぶマス）
        expect(game.players[0].pos).toBe(goal - 2);
        expect(game.phase).toBe('choose');
        expect(game.board.cells[goal - 2].fx.type).toBe('choice');
    });

    it('ちょうどの目で着く：越える目は動かず、手番が移る', () => {
        const game = near('exact');
        rollWith(game, 5);
        expect(game.players[0].pos).toBe(goalIndex(game.board) - 3);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'move' && e.kind === 'blocked')).toBe(true);
    });

    it('4人でも、勝った人が1位、ほかは位置の順（同じ位置は同順位）', () => {
        const game = makeGame(4, 2, { board: 'sweets' });
        place(game, 0, goalIndex(game.board) - 1);
        place(game, 1, 20);
        place(game, 2, 20);
        place(game, 3, 5);
        rollWith(game, 1);
        expect(game.results().map(r => [r.seat, r.rank])).toEqual([[0, 1], [1, 2], [2, 2], [3, 4]]);
    });
});

describe('記録からの再現', () => {
    it('最後まで打った操作の記録から、同じゲームを作り直せる', () => {
        ['tokaido', 'sweets', 'space'].forEach((board, i) => {
            const game = makeGame(3, 40 + i, { board, goalRule: i === 1 ? 'exact' : 'bounce' });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) {
                const seat = game.turn;
                game.applyCommand(seat, game.phase === 'choose' ? { type: 'choose', index: steps % 2 } : { type: 'roll' });
            }
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.winners).toEqual(game.winners);
        });
    });

    it('記録がおかしければ、再現で例外になる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 1, command: { type: 'roll' } }])).toThrow();
    });
});

describe('動きの出来事', () => {
    it('振る → 動く → 効果 → 手番、の順で出来事が出る。seq は増え続ける', () => {
        const { game } = setupOn('tokaido', 'fwd');
        const start = game.eventSeq;
        rollWith(game, 1);
        const types = game.events.filter(e => e.seq > start).map(e => e.type);
        expect(types).toEqual(['roll', 'move', 'effect', 'jump', 'turn']);
        const seqs = game.events.map(e => e.seq);
        expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    });

    it('出来事に、サイコロの先の目（シード）は入らない', () => {
        const game = makeGame(2, 99);
        expect(JSON.stringify(game.events)).not.toMatch(/seed/);
        fixDice(game, 4);
    });
});
