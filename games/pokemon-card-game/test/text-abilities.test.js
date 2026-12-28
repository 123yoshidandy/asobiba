import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// 特性の文の全体で引く効果（cards/abilities/abilities-text.js）。働き方ごとに1つ

const usable = Object.values(CARDS).filter(card => card.supported);
const withAbility = name => usable.find(card => card.ability?.name === name);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;

// 手番の人（me）と相手（op）の場を並べる
function setup({ mine, theirs = byName('カビゴン'), bench = [byName('カビゴン')], hand = [], opBench = [byName('カビゴン')] }) {
    const game = startedGame(1);
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    arrange(game, me.id, { active: mine, bench, hand });
    arrange(game, op.id, { active: theirs, bench: opBench });
    return { game, me, op };
}

describe('文の全体で引く特性', () => {
    it('いるかぎり働く：ダストフィールドは、相手のベンチを3匹にする', () => {
        const { game, op } = setup({ mine: withAbility('ダストフィールド').id, opBench: Array(5).fill(byName('カビゴン')) });
        expect(game.benchLimit(op)).toBe(3);
        game.enforceStateChecks();
        game.processEffects();
        expect(game.pendingPrompt.player).toBe(op);
        expect(game.pendingPrompt.min).toBe(2);
    });

    it('番の終わりに働く：もりのしょうきは、相手のバトルポケモンにダメカンを1個のせる', () => {
        const { game, me, op } = setup({ mine: withAbility('もりのしょうき').id });
        const target = op.active;
        game.applyCommand(me.id, { type: 'endTurn' });
        expect(target.damage).toBe(10);
    });

    it('手札から使う：サイドが多いときだけ、ベンチに出せる', () => {
        const card = withAbility('みなぎるせんこう');
        const { game, me, op } = setup({ mine: byName('カビゴン'), hand: [card.id] });
        const command = { type: 'useHandAbility', uid: me.hand[0].uid };
        expect(game.applyCommand(me.id, command)).toBe(false);
        op.prizes.length = 2;
        expect(game.applyCommand(me.id, command)).toBe(true);
        expect(me.bench.some(pokemon => game.topCard(pokemon).id === card.id)).toBe(true);
    });

    it('トラッシュから使う：ならくのうらもんは、ダメカンを3個のせてベンチに出る', () => {
        const card = withAbility('ならくのうらもん');
        const { game, me } = setup({ mine: byName('カビゴン') });
        me.discard = [makeCard(game, card.id)];
        expect(game.applyCommand(me.id, { type: 'useDiscardAction', uid: me.discard[0].uid })).toBe(true);
        expect(me.bench.at(-1).damage).toBe(30);
    });

    it('きぜつのときに働く：ライアースは、雷エネルギーを1枚引きつぐ', () => {
        const heir = withAbility('ライアース').id;
        const { game, me, op } = setup({ mine: { id: byName('カビゴン'), energies: [energy('lightning')], damage: 1000 }, bench: [heir] });
        game.resolvingAttack = true;
        game.current = op.id;
        game.checkKnockouts();
        game.processEffects();
        answer(game, [game.pendingPrompt.pokemon[0]]); // 先に、次のバトルポケモンを出す
        answer(game, true);
        expect(game.pendingPrompt.cards.length).toBe(1);
        answer(game, [game.pendingPrompt.cards[0].uid]);
        expect(me.active.energies.length).toBe(1);
    });

    it('カードを入れ替える：バトルスイッチは、ついているものを引きつぐ', () => {
        const card = withAbility('バトルスイッチ');
        const other = usable.filter(item => item.name === 'ギルガルド' && item.id !== card.id)[0] ?? card;
        const { game, me } = setup({ mine: { id: card.id, damage: 30, energies: [energy('metal')] }, hand: [other.id] });
        game.applyCommand(me.id, { type: 'useAbility', target: me.active.id });
        if (game.pendingPrompt) answer(game, [game.pendingPrompt.cards[0].uid]);
        expect(game.topCard(me.active).id).toBe(other.id);
        expect(me.active.damage).toBe(30);
        expect(me.hand.map(inst => inst.id)).toContain(card.id);
    });
});
