// 伏せ駒の遊び方：並び・動き・表になる・中身を外に出さない・再現
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { decide } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { cellOf as sq, startBoard, KING } from '../public/js/rules.js';

const players = () => [{ name: 'A' }, { name: 'B' }];
const create = (seed = 1) => new Game(players(), { hidden: true, seed });

describe('伏せ駒', () => {
    it('始めの見た目はふつうの並びで、将のほかの30枚が裏。中身は側ごとの駒の入れ替え', () => {
        const game = create(3);
        expect(game.board).toEqual(startBoard());
        expect(createGameView(game, 0).hidden).toHaveLength(30);
        const inner = game.secret.filter(Boolean).sort((a, b) => a - b);
        expect(inner).toEqual(startBoard().filter(p => p && (p & 7) !== KING).sort((a, b) => a - b));
    });

    it('裏の駒は場所の駒として動き、動くと中身になる', () => {
        const game = create(4);
        const from = sq(6, 0);
        const inner = game.secret[from];
        expect(game.applyCommand(0, { type: 'move', from, to: sq(5, 0) })).toBeTruthy();
        expect(game.board[sq(5, 0)]).toBe(inner);
        expect(game.lastMove.reveal).toBe(true);
    });

    it('中身だけが違う卓は、ビューが同じ（本人・相手・観戦）', () => {
        const a = create(1);
        const b = create(2);
        expect(a.secret).not.toEqual(b.secret);
        for (const seat of [0, 1, null]) expect(JSON.stringify(createGameView(a, seat))).toBe(JSON.stringify(createGameView(b, seat)));
        expect(JSON.stringify(createGameView(a, 0))).not.toContain('seed');
    });

    it('自動対局が終わり、記録から同じ状態を再現できる', () => {
        const game = create(5);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const command = decide(createGameView(game, game.current), 'easy');
            expect(game.applyCommand(game.current, command)).toBeTruthy();
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect([again.board, again.secret, again.winner]).toEqual([game.board, game.secret, game.winner]);
    });

    it('部屋の設定で選ぶと伏せ駒になり、ふつうは記録に項目を足さない', () => {
        const start = (settings) => definition.create({ players: players(), settings, firstSeat: 0, random: createRandom(9) });
        expect(start({ variant: 'jieqi' }).options.hidden).toBe(true);
        expect(start({}).options).toEqual({ firstSeat: 0 });
    });
});
