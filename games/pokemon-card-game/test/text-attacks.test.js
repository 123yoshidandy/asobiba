import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// ワザの文の全体で引く効果（cards/attack-overrides-c.js）。仕組みごとに1つ

const energy = type => Object.values(CARDS).find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;
const energies = (type, count) => Array(count).fill(energy(type));
const byName = name => Object.values(CARDS).find(card => card.name === name && card.supported).id;
const TARGET = () => byName('カビゴン');

// 手番の人（me）のバトル場に cardId、相手（op）のバトル場に opponent を置く
function setup(cardId, { type = 'water', count = 4, opponent = TARGET(), bench = [byName('カビゴン')] } = {}) {
    const game = startedGame(1);
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    arrange(game, me.id, { active: { id: cardId, energies: energies(type, count) }, bench });
    arrange(game, op.id, { active: opponent, bench: [byName('カビゴン')] });
    return { game, me, op };
}
const use = (game, player, name) => game.applyCommand(player.id, {
    type: 'attack', index: game.topCard(player.active).attacks.findIndex(attack => attack.name === name)
});
const end = (game, player) => game.applyCommand(player.id, { type: 'endTurn' });

describe('文の全体で引くワザ', () => {
    it('遅れて働く効果：受けたポケモンは、次の相手の番の終わりにきぜつする', () => {
        const { game, me, op } = setup('SV4K-036', { type: 'fighting' });
        const target = op.active;
        expect(use(game, me, 'じわじわおとす')).toBe(true);
        expect(game.inPlay(op).includes(target)).toBe(true);
        end(game, op);
        expect(game.inPlay(op).includes(target)).toBe(false);
    });

    it('次の相手の番に残る効果：進化ポケモンからワザのダメージを受けない', () => {
        const { game, me, op } = setup('S10P-021', { opponent: Object.values(CARDS).find(card => card.kind === 'pokemon' && card.stage === 2 && card.supported).id });
        expect(use(game, me, 'フロストウォール')).toBe(true);
        const attack = { game, player: op, opponent: me, attacker: op.active, attack: { name: '' } };
        expect(game.dealAttackDamage(attack, me.active, 100)).toBe(0);
    });

    it('前の自分の番の条件：相方のワザを使っていなければ使えない', () => {
        const { game, me } = setup('S12-045', { type: 'lightning' });
        expect(use(game, me, 'デデショート')).toBe(false);
        me.lastAttack = { turn: game.turn - 2, pokemonId: 'x', cardId: byName('トゲデマル'), attack: 'トゲダッシュ' };
        expect(use(game, me, 'デデショート')).toBe(true);
    });

    it('ほかのワザを使う：相手のバトルポケモンのワザを、このワザとして使う', () => {
        const { game, me, op } = setup('SV2a-208', { type: 'psychic' });
        const copied = game.topCard(op.active).attacks.find(attack => attack.supported && attack.damage > 0);
        expect(use(game, me, 'ゲノムハック')).toBe(true);
        answer(game, [game.pendingPrompt.options.indexOf(copied.name)]);
        expect(game.logs.some(log => log.text.includes(`「${copied.name}」として使う`))).toBe(true);
    });

    it('両方がいなくなる：次のポケモンは、自分から先に出す', () => {
        const { game, me, op } = setup('SV2D-009', { type: 'grass', bench: [byName('カビゴン'), byName('カビゴン')] });
        op.bench.push(game.createPokemon({ uid: 'extra', id: TARGET() }));
        expect(use(game, me, 'まきこみトラップ')).toBe(true);
        expect(game.pendingPrompt.player).toBe(me);
        answer(game, [me.bench[0]]);
        expect(game.pendingPrompt.player).toBe(op);
    });
});
