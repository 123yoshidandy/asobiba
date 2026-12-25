import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, commandError, indexOf, POINTS, APEX } from '../public/js/rules.js';
import Game from '../public/js/game.js';

const players = [{ name: 'a' }, { name: 'b' }];
const spot = (level, r, c) => indexOf(level - 1, r, c);
// 玉を [置き場, 色] で置いた盤
const at = (balls, over = {}, variant = 'square') => {
    const state = { ...createState(variant), ...over };
    state.pts = Array(POINTS).fill(0);
    for (const [pt, color] of balls) state.pts[pt] = color;
    return state;
};
const raises = (state) => legalCommands(state).filter(c => c.type === 'raise');
// 1段目の左上の四角（a1・b1・a2・b2）
const corner = [spot(1, 0, 0), spot(1, 0, 1), spot(1, 1, 0), spot(1, 1, 1)];

describe('積み直し', () => {
    it('行き先を支える玉は積み直せず、同じ段へは動かせない', () => {
        const free = spot(1, 3, 3);
        const state = at([...corner.map((pt, i) => [pt, i % 2 + 1]), [free, 1]]);
        expect(raises(state)).toEqual([{ type: 'raise', from: free, to: spot(2, 0, 0) }]);
    });

    it('上に玉が載っている玉は、積み直しも戻しもできない', () => {
        const balls = [...corner.map((pt, i) => [pt, i % 2 + 1]), [spot(2, 0, 0), 2]];
        expect(commandError(at(balls), { type: 'raise', from: corner[0], to: spot(2, 0, 0) })).toBeTruthy();
        const taking = at(balls, { phase: 'take' });
        expect(legalCommands(taking)).toEqual([]);
    });

    it('持ち玉がなくても、積み直せるうちは負けない', () => {
        const state = at([...corner.map((pt, i) => [pt, i % 2 + 1]), [spot(1, 3, 3), 2]], { reserve: [3, 0] });
        const next = applyTo(state, { type: 'place', pt: spot(1, 2, 0) });
        expect([next.winner, next.turn]).toEqual([0, 2]);
        expect(legalCommands(next).every(c => c.type === 'raise')).toBe(true);
    });

    it('積み直しで四角がそろっても、玉を戻せる', () => {
        const balls = [...[0, 1, 4, 5, 2, 6].map(pt => [pt, 2]), [spot(2, 0, 0), 1], [spot(2, 1, 0), 1], [spot(2, 0, 1), 1], [spot(1, 3, 3), 1]];
        for (const pt of [8, 9, 10]) balls.push([pt, 2]);
        const next = applyTo(at(balls), { type: 'raise', from: spot(1, 3, 3), to: spot(2, 1, 1) });
        expect(next.phase).toBe('take');
        expect(next.turn).toBe(1);
        expect(next.pts[spot(1, 3, 3)]).toBe(0);
    });

    it('頂上だけが空いたら、下の玉は積み直せず、持ち玉を置くだけ', () => {
        const pts = Array.from({ length: POINTS }, (_, pt) => (pt === APEX ? 0 : pt % 2 + 1));
        const state = { ...createState(), pts, reserve: [1, 0] };
        expect(legalCommands(state)).toEqual([{ type: 'place', pt: APEX }]);
        expect(legalCommands({ ...state, reserve: [0, 1] })).toEqual([]);
    });
});

describe('玉を戻す', () => {
    const take = () => applyTo(at(corner.slice(1).map(pt => [pt, 1])), { type: 'place', pt: corner[0] });

    it('いま置いた玉も戻せて、2個戻すと自動で相手の番', () => {
        let state = take();
        state = applyTo(state, { type: 'take', pt: corner[0] });
        expect(state.phase).toBe('take');
        state = applyTo(state, { type: 'take', pt: corner[1] });
        expect([state.phase, state.turn]).toEqual(['move', 2]);
        expect(state.reserve[0]).toBe(16);
    });

    it('相手の玉は戻せず、1個も戻さずには終われない', () => {
        const state = take();
        state.pts[spot(1, 3, 3)] = 2;
        expect(commandError(state, { type: 'take', pt: spot(1, 3, 3) })).toBeTruthy();
        expect(commandError(state, { type: 'done' })).toBeTruthy();
    });

    it('2段目の3つ並びは、「四角と列」のときだけ戻せる', () => {
        const under = Array.from({ length: 16 }, (_, pt) => [pt, pt % 2 + 1]);
        const balls = [...under, [spot(2, 0, 0), 1], [spot(2, 0, 1), 1]];
        for (const [variant, phase] of [['square', 'move'], ['line', 'take']]) {
            const next = applyTo(at(balls, {}, variant), { type: 'place', pt: spot(2, 0, 2) });
            expect(next.phase).toBe(phase);
        }
    });
});

describe('区切りと勝った席', () => {
    it('手番が200回になったら引き分け', () => {
        const game = new Game(players);
        game.turns = 199;
        expect(game.applyCommand(0, { type: 'place', pt: 0 })).toBe(true);
        expect([game.reason, game.winner]).toEqual(['limit', null]);
    });

    it('先手が席1でも、戻す操作を含む記録から同じ局面になる', () => {
        const game = new Game(players, { firstSeat: 1 });
        for (const pt of [0, 8, 1, 12, 4, 15, 5]) game.applyCommand(game.current, { type: 'place', pt });
        expect(game.current).toBe(1);
        game.applyCommand(1, { type: 'take', pt: 0 });
        game.applyCommand(1, { type: 'done' });
        expect(game.current).toBe(0);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
    });
});
