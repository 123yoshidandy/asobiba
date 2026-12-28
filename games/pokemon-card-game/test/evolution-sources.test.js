import { describe, it, expect } from 'vitest';
import { startedGame, arrange, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// 進化元が TCGdex にないカードは、公式のカード検索のページから補う（tools/build-cards.mjs の KNOWN_EVOLUTIONS）

const usable = Object.values(CARDS).filter(card => card.supported);
const find = id => usable.find(card => card.id === id);

// 進化元のカードを場に出した形の ID（化石のグッズは、場に出ている間の形）
const baseOf = card => {
    const pokemon = usable.find(other => other.kind === 'pokemon' && other.name === card.evolvesFrom && !other.id.includes('#'));
    if (pokemon) return pokemon.id;
    return `${usable.find(other => other.name === card.evolvesFrom).id}#pokemon`;
};

describe('公式のページから補った進化元', () => {
    it('それぞれの段のカードが、進化元の上に進化できる（化石からもふくむ）', () => {
        ['S12-003', 'S12-049', 'S12-050', 'S9a-048', 'SV1S-014', 'SV2a-139', 'SV2a-140', 'SV2a-141', 'SV2a-142', 'SV2a-180', 'SV3-069', 'SV4M-082'].forEach(id => {
            const card = find(id);
            const game = startedGame(1);
            const me = game.players[game.current];
            game.turn += 4;
            me.turnsTaken = 3;
            arrange(game, me.id, { active: baseOf(card) });
            me.hand = [makeCard(game, id)];
            expect(game.checkEvolve(me, me.hand[0].uid, me.active.id)).toBe(null);
        });
    });
});
