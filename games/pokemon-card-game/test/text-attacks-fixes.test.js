import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// カードの文との照合で見つかった直し

const usable = Object.values(CARDS).filter(card => card.supported);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;

// 手番の人（me）のバトル場に attackName を持つカードを置く
function setup(attackName, { type = 'water', opponent = byName('カビゴン'), bench = [byName('カビゴン')], opBench = [byName('カビゴン')], rules } = {}) {
    const game = startedGame(1);
    if (rules) game.rules = rules;
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    const card = usable.find(item => item.attacks?.some(attack => attack.name === attackName));
    arrange(game, me.id, { active: { id: card.id, energies: Array(4).fill(energy(type)) }, bench });
    arrange(game, op.id, { active: opponent, bench: opBench });
    const index = card.attacks.findIndex(attack => attack.name === attackName);
    const use = () => game.applyCommand(me.id, { type: 'attack', index });
    return { game, me, op, use };
}
// コインの出方を決める
const coins = (game, heads) => { game.flipCoin = () => heads; };
// 残りHPが hp の相手
const wounded = (name, hp) => ({ id: byName(name), damage: CARDS[byName(name)].hp - hp });

describe('照合で見つかった直し', () => {
    it('つきよのきせき：進化させるポケモンは、途中で選ぶのをやめられる', () => {
        const { game, me, use } = setup('つきよのきせき', { type: 'psychic', bench: [byName('ヒトカゲ')] });
        me.deck = [makeCard(game, usable.find(card => card.evolvesFrom === 'ヒトカゲ').id)];
        coins(game, true);
        expect(use()).toBe(true);
        expect(game.pendingPrompt.min).toBe(0);
        answer(game, []);
        expect(me.deck.length).toBe(1);
    });

    it('ふんか：効果でトラッシュされなかった山札は数えない', () => {
        const { game, me, op, use } = setup('ふんか', { type: 'fire' });
        me.deck = [makeCard(game, byName('カビゴン'))];
        op.deck = [makeCard(game, energy('water'))];
        const millDeck = game.millDeck.bind(game);
        game.millDeck = (player, count) => { if (player !== op) millDeck(player, count); };
        const target = op.active;
        use();
        expect(target.damage).toBe(50);
    });

    it('テクスチャー4：もう一度使うと、新しく選んだタイプになる', () => {
        const { game, me, op, use } = setup('テクスチャー4', { type: 'water' });
        use();
        answer(game, [0]);
        game.applyCommand(op.id, { type: 'endTurn' });
        use();
        answer(game, [1]);
        expect(game.weaknessOf(op.active)).toBe('fire');
    });

    it('ワーニング：相手のバトルポケモンが VMAX でも、5枚まで出せる', () => {
        const vmax = usable.find(card => card.rule === 'vmax').id;
        const { game, me, use } = setup('ワーニング', { type: 'psychic', opponent: vmax, bench: [] });
        me.deck = Array.from({ length: 5 }, () => makeCard(game, byName('カビゴン')));
        use();
        expect(game.pendingPrompt.max).toBe(5);
    });

    it('さるしばい：サポートは必ず1枚選ぶ', () => {
        const { game, op, use } = setup('さるしばい', { type: 'water' });
        op.discard = [makeCard(game, byName('ゼイユ'))];
        use();
        expect(game.pendingPrompt.min).toBe(1);
    });

    it('ドラゴンランチャー：トラッシュするドラメシヤを選ぶ', () => {
        const { game, me, use } = setup('ドラゴンランチャー', { type: 'psychic', bench: [byName('ドラメシヤ'), byName('ドラメシヤ')] });
        const [first, second] = me.bench;
        use();
        answer(game, [second]);
        expect(me.bench).toEqual([first]);
    });

    it('ごっつあんプリファイ：耐えた相手には、追加のサイドが残らない', () => {
        const { game, me, op, use } = setup('ごっつあんプリファイ', { type: 'lightning', opponent: wounded('カビゴン', 10) });
        game.hookAny = (name => (hook, ...args) => (hook === 'preventKnockout' ? ((args[0].damage = 0), true) : name(hook, ...args)))(game.hookAny.bind(game));
        const target = op.active;
        use();
        expect(target.bonusPrizes ?? 0).toBe(0);
    });

    it('クリティカルバイト：このワザできぜつしたときは、サイドを2枚多くとる', () => {
        const { game, me, op, use } = setup('クリティカルバイト', { type: 'darkness', opponent: wounded('カビゴン', 10), opBench: [byName('ヒトカゲ')] });
        const before = me.prizes.length;
        const target = op.active;
        use();
        answer(game, [target]);
        expect(before - me.prizes.length).toBe(3);
    });

    it('公開ずみのカードは、版4までの対局では前の動き（耐えた相手にも印が残る）', () => {
        [[4, 1], [5, 0]].forEach(([rules, expected]) => {
            const { game, op, use } = setup('おかわりファング', { type: 'darkness', opponent: wounded('ヒトカゲ', 10), rules });
            game.hookAny = (name => (hook, ...args) => (hook === 'preventKnockout' ? ((args[0].damage = 0), true) : name(hook, ...args)))(game.hookAny.bind(game));
            const target = op.active;
            use();
            expect(target.bonusPrizes ?? 0).toBe(expected);
        });
    });
});
