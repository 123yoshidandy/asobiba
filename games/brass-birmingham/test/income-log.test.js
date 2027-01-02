import { describe, it, expect } from 'vitest';
import { collectIncome } from '../public/js/rules.js';
import { makeGame } from './helpers.js';

describe('収入が払えないときの記録', () => {
    it('点が足りないときは、実際に失った点を書く', () => {
        const game = makeGame(2);
        Object.assign(game.state.players[0], { money: 0, incomeSpace: 0, vp: 3 });
        const out = { logs: [] };
        collectIncome(game.state, out);
        expect(game.state.players[0].vp).toBe(0);
        expect(out.logs.filter(l => l.seat === 0).map(l => l.text)).toEqual(['収入が払えず、3点失った']);
    });
});
