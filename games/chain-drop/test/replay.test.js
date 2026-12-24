import { describe, it, expect } from 'vitest';
import { applyCommand, replay, step } from '../public/js/game.js';
import { playing, selfPlay } from './helpers.js';

describe('記録からの再現', () => {
    it('CPU 同士の対戦は、操作の記録から同じ局面になる', () => {
        const match = selfPlay(3, 'normal', 3000);
        const again = replay(match.seed, match.mode, match.cpu, match.log, { frames: match.frame });
        expect(again).toEqual(match);
    });

    it('速く落とす操作を含む 1 人のゲームも再現できる', () => {
        const match = playing(11);
        applyCommand(match, { type: 'soft', down: true });
        for (let i = 0; i < 50; i++) step(match);
        applyCommand(match, { type: 'soft', down: false });
        applyCommand(match, { type: 'move', dir: -1 });
        for (let i = 0; i < 300; i++) step(match);
        expect(replay(11, 'solo', null, match.log, { frames: match.frame })).toEqual(match);
    });
});
