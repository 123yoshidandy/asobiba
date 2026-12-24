import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント（おすすめの手）', () => {
    it('準備と、待つ時間の目安を出し、状態を変えない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
        expect(suggest(game, 0)).toEqual({ type: 'ready' });
        game.applyCommand(0, { type: 'ready' });
        game.applyCommand(1, { type: 'ready' });
        const before = JSON.stringify(game.persist());
        expect(suggest(game, 0)).toMatchObject({ type: 'play', card: game.hands[0][0] });
        expect(suggest(game, 0).wait).toBeGreaterThan(0);
        expect(JSON.stringify(game.persist())).toBe(before);
    });
});
