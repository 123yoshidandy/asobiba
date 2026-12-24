import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

describe('ゲームの定義（game-definition）', () => {
    it.each([2, 3, 4])('%d人の CPU で最後まで進み、保存から戻すと同じになる', (count) => {
        const game = definition.create({ players: players(count, true), settings: { level: 'normal' }, random: () => 0.3 });
        let guard = 0;
        while (!definition.isOver(game) && guard++ < 60) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        const back = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(definition.view(back, 0)).toEqual(definition.view(game, 0));
        const result = definition.result(game);
        expect(result.draw || result.winners.length > 0).toBeTruthy();
    });
});
