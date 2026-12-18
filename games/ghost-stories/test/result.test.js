import { describe, it, expect } from 'vitest';
import { resultOf } from 'netplay-kit/server/stats.js';
import definition from '../server/src/game-definition.js';

const players = [{ id: 'a', name: 'A', isCPU: false }, { id: 'b', name: 'B', isCPU: false }];
const room = { players };

const newGame = () => {
    const settings = definition.settings?.defaults?.() ?? {};
    return definition.create({ players, settings: definition.settings?.forStart ? definition.settings.forStart(settings) : settings, carry: null, matchId: 1, random: () => 0.3, now: 0 });
};

describe('オンラインの結果（協力ゲームの勝ち負けが利用者の記録に出る）', () => {
    it('終わる前は null、村を守れば協力の勝ち、守れなければ協力の負け', () => {
        const game = newGame();
        expect(definition.result(game)).toBe(null);
        game.result = { won: true, reason: 'wufeng' };
        expect(definition.result(game)).toEqual({ coop: true, won: true });
        expect(resultOf(definition, game, room)).toEqual({ coop: true, won: true });
        game.result = { won: false, reason: 'dead' };
        expect(definition.result(game)).toEqual({ coop: true, won: false });
        expect(resultOf(definition, game, room)).toEqual({ coop: true, won: false });
    });
});
