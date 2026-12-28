import { describe, it, expect } from 'vitest';
import Game, { HAZARDS, TREASURES, ROUNDS, fullDeck } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, stack, choose, treasure, hazard, snapshot } from './helpers.js';

// 最初の札をめくる前の状態にする
const fresh = (n = 3) => {
    const game = makeGame(n);
    game.path = [];
    game.pool = 0;
    game.players.forEach(p => { p.held = 0; });
    game.tally.forEach(row => { row.split = 0; });
    return game;
};

describe('準備', () => {
    it('山札は宝15枚と、5種類の災いが3枚ずつ', () => {
        expect(fullDeck()).toHaveLength(TREASURES.length + HAZARDS.length * 3);
        expect(() => new Game(players(2))).toThrow();
        expect(() => new Game(players(7))).toThrow();
        expect(snapshot(makeGame(4, 9))).toBe(snapshot(makeGame(4, 9)));
    });

    it('始めると、1枚目がめくられ、全員が決める番になる', () => {
        const game = makeGame(4, 3);
        expect(game.round).toBe(1);
        expect(game.path).toHaveLength(1);
        expect(game.actors()).toEqual([0, 1, 2, 3]);
    });
});

describe('宝と戻る', () => {
    it('宝は中の人で分け、余りは道に残る。戻る人は道の余りを分けて持ち帰る', () => {
        const game = fresh(4);
        stack(game, treasure(14), treasure(3));
        choose(game, [true, true, true, true]);      // 14：3ずつ、道に2
        expect(game.players.map(p => p.held).slice(0, 4).every(h => h >= 3)).toBe(true);
        expect(game.pool).toBe(2);
        choose(game, [false, false, true, true]);    // 2人が戻り、道の2を1ずつ。次の3は2人で1ずつ、道に1
        expect(game.players[0].saved).toBe(4);
        expect(game.players[1].saved).toBe(4);
        expect(game.players[2].held).toBe(4);
        expect(game.pool).toBe(1);
        expect(game.players[0].inside).toBe(false);
        expect(game.applyCommand(0, { type: 'choose', go: true })).toBe(false);
    });

    it('全員が決めるまで、何も起きない', () => {
        const game = makeGame(3);
        expect(game.applyCommand(0, { type: 'choose', go: false })).toBe(true);
        expect(game.players[0].inside).toBe(true);
        expect(game.applyCommand(0, { type: 'choose', go: true })).toBe(false);
        expect(game.applyCommand(1, { type: 'choose' })).toBe(false);
    });
});

describe('災い', () => {
    it('同じ災いが2枚出たら、残った人は手元の宝を失い、次の探検からその札を1枚抜く', () => {
        const game = fresh(3);
        stack(game, treasure(9), hazard('snake'), hazard('snake'));
        choose(game, [true, true, true]);
        choose(game, [true, true, true]);
        choose(game, [false, true, true]);
        expect(game.round).toBe(2);
        expect(game.history[0].hazard).toBe('snake');
        expect(game.history[0].players[0].banked).toBeGreaterThanOrEqual(3);
        expect(game.history[0].players[0].lost).toBe(0);
        expect(game.history[0].players[1].lost).toBeGreaterThanOrEqual(3);
        expect(game.players[1].saved).toBe(0);
        expect(game.removed).toEqual(['snake']);
        expect(game.deck.length + game.path.length).toBe(fullDeck().length - 1);
    });
});

describe('終わりと記録', () => {
    const playOut = (n, seed) => {
        const game = new Game(players(n), { seed });
        let x = seed * 7919 + 1;
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            x = (x * 1103515245 + 12345) % 2147483648;
            expect(game.applyCommand(game.actors()[0], { type: 'choose', go: (x >> 16) % 4 !== 0 })).toBe(true);
        }
        return game;
    };

    it.each([3, 4, 5, 6])('%i人の試合が5回の探検で終わり、記録から同じ状態を再現できる', (n) => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = playOut(n, seed);
            expect(game.isOver()).toBe(true);
            expect(game.history).toHaveLength(ROUNDS);
            game.players.forEach(p => expect(p.saved).toBe(game.history.reduce((s, h) => s + h.players[p.id].banked, 0)));
            const best = Math.max(...game.players.map(p => p.saved));
            expect(game.winners).toEqual(game.players.filter(p => p.saved === best).map(p => p.id));
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });
});

describe('ビュー', () => {
    it('山札の並びと、ほかの人の選びは入れない（決めたかどうかだけ）', () => {
        const a = makeGame(3, 5);
        const b = makeGame(3, 5);
        a.applyCommand(1, { type: 'choose', go: true });
        b.applyCommand(1, { type: 'choose', go: false });
        const view = createGameView(a, 0);
        expect(view).not.toHaveProperty('deck');
        expect(view.players[1].chosen).toBe(true);
        expect(JSON.stringify(view)).toBe(JSON.stringify(createGameView(b, 0)));
        expect(createGameView(a, 1).myChoice).toBe(true);
        expect(JSON.stringify(view)).not.toContain('seed');
    });
});

describe('災いの場面', () => {
    it('2枚目が出た知らせの時点では、まだ抜いた札に数えない（次の探検からは抜く）', () => {
        const game = makeGame(3);
        game.path = [hazard('rock')];
        stack(game, hazard('rock'));
        choose(game, [true]);
        expect(game.events.find(e => e.type === 'bust').state.removed).toEqual([]);
        expect(game.removed).toEqual(['rock']);
    });
});
