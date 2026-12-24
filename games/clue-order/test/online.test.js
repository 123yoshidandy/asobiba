import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('途中で席が CPU に替わる', () => {
    it('自由な言葉と「次へ」を使った人が抜けても、記録からやり直せる', () => {
        const game = new Game([{ name: 'あ' }, { name: 'い' }], { seed: 3 });
        for (let n = 0; game.phase !== 'reveal'; n++) {
            const seat = game.actors()[0];
            const command = game.phase === 'clue'
                ? { type: 'clue', word: null, text: `ことば${'あいうえお'[n]}` }
                : { type: 'place', pos: game.row.filter(id => game.cards[id].number < game.cards[game.step].number).length };
            expect(game.applyCommand(seat, command)).toBe(true);
        }
        expect(game.applyCommand(0, { type: 'next' })).toBe(true);
        const saved = game.persist();
        saved.players[0].isCPU = true;
        const restored = Game.replay(saved.players, saved.options, saved.commands);
        expect(restored.freeText).toBe(true);
        expect(restored.round).toBe(2);
    });
});
