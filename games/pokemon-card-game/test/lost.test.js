import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { CARDS } from '../public/js/card-data.js';
import { createGameView } from '../public/js/game-view.js';
import { cardDetail } from '../public/js/ui/card-view.js';
import { expandDeck } from '../public/js/decks.js';
import { TEST_DECKS } from './test-decks.js';
import { startedGame, arrange, answer, makeCard, PLAYERS } from './helpers.js';

const id = name => Object.values(CARDS).find(card => card.name === name && card.supported).id;
const basicV = Object.values(CARDS).find(card => card.supported && card.rule === 'v' && card.stage === 0 && !card.ability && card.attacks.some(attack => attack.damage > 0 && !attack.text)).id;
const vstar = Object.values(CARDS).find(card => card.supported && card.rule === 'vstar').id;
const energy = type => `basic-${type}-energy`;
const vanilla = 'MC-083'; // ヒトカゲ

// 3ターン目（ワザもサポートも使える）の、プレイヤー0の番
function midGame(seed = 1) {
    const game = startedGame(seed);
    game.turn = 3;
    game.current = 0;
    game.players.forEach(player => { player.turnsTaken = 2; });
    arrange(game, 0, { active: vanilla, bench: [], hand: [], deck: Array(20).fill(energy('fire')) });
    arrange(game, 1, { active: vanilla, bench: [vanilla], hand: [], deck: Array(20).fill(energy('fire')) });
    return game;
}

const play = (game, name, target) => {
    const player = game.players[game.current];
    const inst = makeCard(game, id(name));
    player.hand.push(inst);
    const ok = game.applyCommand(player.id, { type: 'playTrainer', uid: inst.uid, target });
    if (!ok) throw new Error(game.lastError);
    return inst;
};
const fill = (game, player, n) => { player.lostZone = Array.from({ length: n }, () => makeCard(game, energy('water'))); };

describe('ロストゾーン', () => {
    it('ミラージュゲートは7枚以上で、ちがうタイプの基本エネルギーを2枚つける', () => {
        const game = midGame();
        const player = game.players[0];
        const inst = makeCard(game, id('ミラージュゲート'));
        player.hand = [inst];
        fill(game, player, 6);
        expect(game.applyCommand(0, { type: 'playTrainer', uid: inst.uid })).toBe(false);
        fill(game, player, 7);
        player.deck = [energy('fire'), energy('fire'), energy('water')].map(card => makeCard(game, card));
        expect(game.applyCommand(0, { type: 'playTrainer', uid: inst.uid })).toBe(true);
        answer(game, [energy('fire')]);
        expect(game.pendingPrompt.cards.map(card => card.id)).toEqual([energy('water')]);
        answer(game, [energy('water')]);
        expect(player.active.energies.map(card => card.id).sort()).toEqual([energy('fire'), energy('water')]);
    });

    it('アクロマの実験は5枚見て3枚加え、残りをロストゾーンに置く。ビューにも出る', () => {
        const game = midGame();
        const player = game.players[0];
        play(game, 'アクロマの実験');
        answer(game, game.pendingPrompt.cards.slice(0, 3).map(card => card.uid));
        expect(player.hand.length).toBe(3);
        expect(player.lostZone.length).toBe(2);
        expect(createGameView(game, 1).players[0].lostZone).toHaveLength(2);
    });

    it('ロストスイーパーは手札1枚と引きかえに、スタジアムやどうぐをロストゾーンに置く', () => {
        const game = midGame();
        const [player, opponent] = game.players;
        game.stadium = { inst: makeCard(game, id('ロストシティ')), owner: 1 };
        const cost = makeCard(game, energy('water'));
        player.hand = [cost];
        play(game, 'ロストスイーパー');
        answer(game, [cost.uid]);
        answer(game, [0]);
        expect(game.stadium).toBeNull();
        expect(player.lostZone.map(card => card.uid)).toEqual([cost.uid]);
        expect(opponent.lostZone).toHaveLength(1);
    });

    it('メリッサは10枚以上で、次の相手の番、ポケモンVから受けるワザのダメージを-120する', () => {
        const game = midGame();
        const player = game.players[0];
        const inst = makeCard(game, id('メリッサ'));
        player.hand = [inst];
        fill(game, player, 9);
        expect(game.applyCommand(0, { type: 'playTrainer', uid: inst.uid })).toBe(false);
        fill(game, player, 10);
        expect(game.applyCommand(0, { type: 'playTrainer', uid: inst.uid })).toBe(true);
        const attacker = arrange(game, 1, { active: basicV }).active;
        game.turn = 4;
        game.current = 1;
        const ctx = { game, player: game.players[1], attacker, defender: player.active, attack: {}, damage: 130 };
        expect(game.dealAttackDamage(ctx, player.active, 130)).toBe(10);
    });

    it('ロストシティがあると、きぜつしたポケモンはロストゾーンに置き、ついているカードはトラッシュする', () => {
        const game = midGame();
        const opponent = game.players[1];
        game.stadium = { inst: makeCard(game, id('ロストシティ')), owner: 0 };
        arrange(game, 1, { active: { id: vanilla, damage: 200, energies: [energy('fire')] }, bench: [vanilla] });
        game.checkKnockouts();
        expect(opponent.lostZone.map(card => card.id)).toEqual([vanilla]);
        expect(opponent.discard.map(card => card.id)).toEqual([energy('fire')]);
    });
});

describe('トラッシュから使う・どうぐで得る・対戦準備で出す', () => {
    it('ザクロは闘ポケモンのダメージを+30し、トラッシュから手札2枚と引きかえに戻せる', () => {
        const game = midGame();
        const player = game.players[0];
        const fighter = Object.values(CARDS).find(card => card.supported && card.kind === 'pokemon' && card.stage === 0 && card.type === 'fighting' && !card.ability);
        arrange(game, 0, { active: fighter.id });
        arrange(game, 1, { active: basicV });
        const inst = play(game, 'ザクロ');
        const defender = game.players[1].active;
        const ctx = { game, player, attacker: player.active, defender, attack: {}, damage: 10 };
        expect(game.dealAttackDamage(ctx, defender, 10)).toBeGreaterThanOrEqual(40 - 30);
        expect(defender.damage).toBeGreaterThanOrEqual(40);
        player.hand = [energy('fire'), energy('water')].map(card => makeCard(game, card));
        expect(game.getLegalActions(0).discardActions.map(action => action.uid)).toEqual([inst.uid]);
        expect(game.applyCommand(0, { type: 'useDiscardAction', uid: inst.uid })).toBe(true);
        answer(game, player.hand.map(card => card.uid));
        expect(player.hand.map(card => card.uid)).toEqual([inst.uid]);
    });

    it('森の封印石をつけたポケモンVは、VSTARパワーの特性を1回だけ使える', () => {
        const game = midGame();
        const player = game.players[0];
        arrange(game, 0, { active: basicV });
        play(game, '森の封印石', player.active.id);
        expect(game.getLegalActions(0).toolAbilities).toEqual([player.active.id]);
        expect(game.applyCommand(0, { type: 'useAbility', target: player.active.id, from: 'tool' })).toBe(true);
        answer(game, [game.pendingPrompt.cards[0].uid]);
        expect(player.hand).toHaveLength(1);
        expect(player.vstarUsed).toBe(true);
        expect(game.applyCommand(0, { type: 'useAbility', target: player.active.id, from: 'tool' })).toBe(false);
    });

    it('封印石は、ポケモンVでなければ特性を使えない', () => {
        const game = midGame();
        const player = game.players[0];
        play(game, '森の封印石', player.active.id);
        expect(game.getLegalActions(0).toolAbilities).toEqual([]);
    });

    it('空の封印石を使った番に、たねの「ポケモンV」が相手のVSTARを倒すと、サイドが1枚増える', () => {
        const game = midGame();
        const [player, opponent] = game.players;
        const attack = CARDS[basicV].attacks.findIndex(item => item.damage > 0 && !item.text);
        const cost = CARDS[basicV].attacks[attack].cost.map(type => energy(type === 'colorless' ? 'fire' : type));
        arrange(game, 0, { active: { id: basicV, tool: id('空の封印石'), energies: cost } });
        arrange(game, 1, { active: { id: vstar, damage: CARDS[vstar].hp - 10 }, bench: [vanilla] });
        expect(game.applyCommand(0, { type: 'useAbility', target: player.active.id, from: 'tool' })).toBe(true);
        const before = player.prizes.length;
        expect(game.applyCommand(0, { type: 'attack', index: attack })).toBe(true);
        for (let i = 0; game.pendingPrompt && i < 5; i++) game.applyCommand(game.pendingPrompt.player.id, { type: 'answer', answer: [0] });
        expect(before - player.prizes.length).toBe(3);
        expect(opponent.discard.length).toBeGreaterThan(0);
    });

    it('いちげきの巻物 貫通の巻・牙竜の巻は、いちげきのポケモンにワザを足す', () => {
        const game = midGame();
        const player = game.players[0];
        const single = Object.values(CARDS).find(card => card.supported && card.strike === 'single' && card.stage === 0);
        arrange(game, 0, { active: { id: single.id, tool: id('いちげきの巻物 貫通の巻') } });
        expect(game.attacksOf(player.active).map(attack => attack.name)).toContain('だんがんとっぱ');
        arrange(game, 0, { active: { id: single.id, tool: id('いちげきの巻物 牙竜の巻'), energies: ['fighting', 'metal', 'metal', 'fire', 'fire'].map(energy) } });
        const index = game.attacksOf(player.active).findIndex(attack => attack.name === 'ごうりきざん');
        arrange(game, 1, { active: basicV, bench: [vanilla] });
        expect(game.applyCommand(0, { type: 'attack', index })).toBe(true);
        expect(player.active.energies).toHaveLength(0);
        arrange(game, 0, { active: { id: vanilla, tool: id('いちげきの巻物 牙竜の巻') } });
        expect(game.attacksOf(player.active).map(attack => attack.name)).not.toContain('ごうりきざん');
    });

    it('カビゴンドールは対戦準備でだけ出せて、きぜつしてもサイドをとられない', () => {
        const deck = expandDeck(TEST_DECKS[0]);
        const game = new Game(PLAYERS, { seed: 3, decks: [deck, deck] });
        game.setup();
        while (game.pendingPrompt?.purpose !== 'setup-active') {
            game.applyCommand(game.pendingPrompt.player.id, { type: 'answer', answer: [0] });
        }
        const player = game.pendingPrompt.player;
        const doll = makeCard(game, id('カビゴンドール'));
        player.hand.push(doll);
        game.pendingPrompt = null;
        game.promptSetupPokemon(player);
        answer(game, [doll.uid]);
        expect(game.topCard(player.active)).toMatchObject({ kind: 'pokemon', hp: 120, noPrize: true });
        expect(cardDetail(`${doll.id}#pokemon`)).toContain('ドールをトラッシュ');

        const mid = midGame();
        const [me, opponent] = mid.players;
        const inst = makeCard(mid, id('カビゴンドール'));
        inst.form = 'pokemon';
        opponent.active = mid.createPokemon(inst);
        opponent.active.damage = 120;
        const before = me.prizes.length;
        mid.checkKnockouts();
        expect(me.prizes.length).toBe(before);
        expect(opponent.discard.map(card => card.uid)).toContain(inst.uid);
    });
});
