import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('続きから', () => {
    it('途中の保存から、同じ局面に戻る', () => {
        const game = makeGame(9, { cpu: true });
        for (let i = 0; i < 400 && !game.isOver(); i++) runCpuStep(game, game.actors()[0]);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const restored = Game.replay(saved.players, saved.options, saved.commands);
        expect(restored.publicState()).toEqual(game.publicState());
        expect(restored.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
    });
});
