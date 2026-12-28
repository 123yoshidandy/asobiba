import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { startedGame, arrange, answer, C } from './helpers.js';

const FILLER = Array(10).fill(C.potion);
const WATER = 'basic-water-energy';
const FIRE = 'basic-fire-energy';

const effectOf = (id, name) => CARDS[id].attacks.find(attack => attack.name === name);

function setup({ active, bench = [], hand = [], deck = FILLER, opponent = { active: C.pikachu } }) {
    const game = startedGame(1);
    game.turn = 3;
    game.players.forEach(player => { player.turnsTaken = 2; });
    const me = game.current;
    const player = arrange(game, me, { active, bench, hand, deck });
    const other = arrange(game, 1 - me, { bench: [], hand: [], ...opponent });
    const ctx = { game, player, opponent: other, attacker: player.active, defender: other.active, damage: 0, failed: false, attack: { cost: [], damage: 0 } };
    return { game, player, other, ctx };
}

describe('追加で読み替えたワザ', () => {
    it('「〜なら、ダメージ追加」', () => {
        const attack = effectOf('S9-068', 'アイロンハンマー');
        [[[WATER], 80], [[], 0]].forEach(([energies, extra]) => {
            const { game, ctx } = setup({ active: { id: 'S9-068', energies } });
            game.run(null, () => attack.before(ctx));
            expect(ctx.damage).toBe(extra);
        });
    });

    it('1進化ポケモンを山札からベンチに出す', () => {
        const attack = effectOf('S11-043', 'サイケデリックコール');
        const { game, player, ctx } = setup({ active: 'S11-043', deck: ['M1S-022', C.pikachu] });
        game.run(null, () => attack.after(ctx));
        answer(game, ['M1S-022']);
        expect(player.bench.length).toBe(1);
    });

    it('トラッシュのポケモンをベンチに出す', () => {
        const attack = effectOf('SV2P-037', 'さいきのいのり');
        const { game, player, ctx } = setup({ active: 'SV2P-037', deck: ['M1S-022'] });
        player.discard = player.deck.splice(0, 1);
        game.run(null, () => attack.after(ctx));
        answer(game, ['M1S-022']);
        expect(player.bench.length).toBe(1);
        expect(player.discard.length).toBe(0);
    });

    it('自分のトラッシュのエネルギーを、自分のポケモンにつける', () => {
        const attack = effectOf('SV4K-016', 'フレアブリング');
        const { game, player, ctx } = setup({ active: 'SV4K-016', deck: [FIRE, FIRE] });
        player.discard = player.deck.splice(0, 2);
        game.run(null, () => attack.after(ctx));
        answer(game, [player.discard[0].uid, player.discard[1].uid]);
        expect(player.active.energies.length).toBe(2);
    });
});
