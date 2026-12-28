import { describe, it, expect } from 'vitest';
import { startedGame, arrange, answer, makeCard } from './helpers.js';
import { CARDS } from '../public/js/card-data.js';

// 本体に専用の入り口がいる特性

const usable = Object.values(CARDS).filter(card => card.supported);
const byName = name => usable.find(card => card.name === name).id;
const energy = type => usable.find(card => card.kind === 'energy' && card.basic && card.energyType === type).id;
const BIG = byName('ホエルオー');

function setup({ active = BIG, bench = [BIG], theirs = BIG, opBench = [BIG] } = {}) {
    const game = startedGame(1);
    const me = game.players[game.current];
    const op = game.players[1 - game.current];
    game.turn += 4;
    game.players.forEach(player => { player.turnsTaken = 3; });
    arrange(game, me.id, { active, bench });
    arrange(game, op.id, { active: theirs, bench: opBench });
    const hand = (player, ...ids) => { player.hand = ids.map(id => makeCard(game, id)); return player.hand; };
    const discard = (player, ...ids) => { player.discard = ids.map(id => makeCard(game, id)); return player.discard; };
    const play = name => {
        const [inst] = hand(me, byName(name));
        return game.applyCommand(me.id, { type: 'playTrainer', uid: inst.uid });
    };
    const stadium = name => { game.stadium = { inst: makeCard(game, byName(name)), owner: op.id }; };
    return { game, me, op, hand, discard, play, stadium };
}
const run = (game, player, fn, trainerType = 'item', card = {}) => {
    game.withSource({ player, kind: 'trainer', trainerType, card }, fn);
    game.processEffects();
};

describe('本体に専用の入り口がいる特性', () => {
    it('どっきりほうし：相手の番に相手の効果で手札から捨てられると、相手の手札もすべて捨てる', () => {
        const { game, me, op, hand } = setup();
        hand(me, BIG, BIG);
        const [mushroom] = hand(op, 'S11-009');
        run(game, me, () => game.moveCard(op.hand, op.discard, mushroom));
        expect(me.hand.length).toBe(0);
    });

    it('ロストブロック：相手がとるサイドはロストゾーンに置く', () => {
        const { game, me, op } = setup({ opBench: ['S11-061'] });
        op.active.damage = 999;
        const prizes = me.prizes.length;
        const held = me.hand.length;
        game.checkKnockouts();
        game.processEffects();
        expect([me.prizes.length, me.hand.length, me.lostZone.length]).toEqual([prizes - 1, held, 1]);
    });

    it('ロストブロック：同時にきぜつしたガメノデスは、バトル場でもベンチでも働かない', () => {
        for (const spec of [{ theirs: 'S11-061' }, { opBench: ['S11-061'] }]) {
            const { game, me, op } = setup(spec);
            op.active.damage = 999;
            op.bench[0].damage = 999;
            op.bench.push(game.createPokemon(makeCard(game, BIG)));
            game.checkKnockouts();
            game.processEffects();
            expect(me.lostZone.length).toBe(0);
        }
    });

    it('きんきゅうエントリー：番のはじめに引いたら、ベンチに出して3枚引く', () => {
        const { game, op, hand } = setup();
        hand(op);
        op.deck.unshift(makeCard(game, 'S11-075'));
        game.startTurn(op.id);
        game.processEffects();
        answer(game, true);
        expect(op.bench.map(pokemon => game.topCard(pokemon).name)).toContain('メタグロス');
        expect(op.hand.length).toBe(3);
    });

    it('くちないさいぼう：ワザのダメージできぜつすると、手札にもどる', () => {
        const { game, me, op } = setup({ theirs: 'S12-042' });
        const target = op.active;
        game.resolvingAttack = true;
        game.dealAttackDamage({ game, player: me, opponent: op, attacker: me.active, defender: target, attack: {} }, target, 999);
        game.checkKnockouts();
        expect(op.hand.map(inst => game.cardName(inst))).toContain('ランクルス');
    });

    it('オーバーヒーター：相手のやけどは、コインがオモテでも回復しない', () => {
        const { game, op } = setup({ active: 'S5R-016' });
        op.active.burned = true;
        for (let i = 0; i < 6; i++) game.pokemonCheckup();
        expect(op.active.burned).toBe(true);
    });

    it('エナジーファクトリー：マタドガスの基本悪エネルギーは2個ぶん', () => {
        const { game, me } = setup({ active: { id: 'S6K-046', energies: [energy('darkness')] }, bench: ['S6K-046'] });
        expect(game.energyUnits(me.active)).toEqual(['darkness', 'darkness']);
    });

    it('ふてぶてしっぽ：相手のグッズではエネルギーをトラッシュも手札にもどすこともできない', () => {
        const { game, me, op } = setup({ theirs: { id: BIG, energies: [energy('water')] }, opBench: ['S6K-059'] });
        const [inst] = op.active.energies;
        run(game, me, () => {
            expect(game.canAffect(op.active, 'energy')).toBe(false);
            expect(game.removeEnergy(op.active, inst, 'hand')).toBe(false);
            expect(game.moveCard(op.active.energies, op.discard, inst)).toBe(false);
        });
        expect(op.active.energies.length).toBe(1);
    });

    it('みはりばん：ベンチの基本エネルギーは、相手のサポートでトラッシュされない（バトル場は別）', () => {
        const { game, me, op } = setup({
            theirs: { id: BIG, energies: [energy('water')] }, opBench: [{ id: 'S9a-055', energies: [energy('water')] }]
        });
        run(game, me, () => {
            expect(game.removeEnergy(op.bench[0], op.bench[0].energies[0])).toBe(false);
            expect(game.removeEnergy(op.active, op.active.energies[0])).toBe(true);
        }, 'supporter');
    });

    it('ぬるぬるルーム：相手が手札からつけるエネルギーは、ウラならトラッシュ', () => {
        const { game, me, hand } = setup({ theirs: 'S8-078' });
        game.flipCoin = () => false;
        const [inst] = hand(me, energy('water'));
        game.applyCommand(me.id, { type: 'attachEnergy', uid: inst.uid, target: me.active.id });
        expect([me.active.energies.length, me.discard.includes(inst), game.turnState.energyAttached]).toEqual([0, true, true]);
    });

    it('ついかオーダー：マスターを使っても番が終わらない', () => {
        const { game, me, play } = setup({ active: 'S8b-201' });
        me.deck.unshift(makeCard(game, energy('water')));
        play('マスター');
        answer(game, [me.bench[0]]);
        answer(game, [game.pendingPrompt.cards[0].uid]);
        expect(game.current).toBe(me.id);
    });

    it('ディノクライ：トラッシュの闘エネルギーをたねの闘ポケモンにつけて、番が終わる', () => {
        const { game, me, op, discard } = setup({ active: 'SV1S-050', bench: [] });
        const insts = discard(me, energy('fighting'), energy('fighting'));
        const attacker = me.active;
        expect(game.applyCommand(me.id, { type: 'useAbility', target: attacker.id })).toBe(true);
        answer(game, insts.map(inst => inst.uid));
        expect(attacker.energies.length).toBe(2);
        expect(game.current).toBe(op.id);
    });

    it('どくぶくろ：相手のどくは、進化しても回復しない', () => {
        const { game, op } = setup({ active: 'SV1S-052' });
        op.active.poisoned = true;
        game.clearConditionsOnStageChange(op.active);
        expect(op.active.poisoned).toBe(true);
    });

    it('タンデムユニット：雷のたねを2枚までベンチに出す', () => {
        const { game, me } = setup({ active: 'SV1V-106', bench: [] });
        const spark = usable.find(card => card.kind === 'pokemon' && card.stage === 0 && card.type === 'lightning' && !card.ability).id;
        me.deck.unshift(makeCard(game, spark), makeCard(game, spark));
        game.applyCommand(me.id, { type: 'useAbility', target: me.active.id });
        expect(game.pendingPrompt.cards.every(inst => game.cardOf(inst).type === 'lightning')).toBe(true);
        answer(game, game.pendingPrompt.cards.slice(0, 2).map(inst => inst.uid));
        expect(me.bench.length).toBe(2);
    });

    it('すなでかくす：相手のグッズは、トラッシュのトレーナーズを山札にもどせない', () => {
        const { game, me, discard } = setup({ theirs: 'SV2a-027' });
        const [supporter] = discard(me, byName('ナンジャモ'));
        const friend = CARDS[byName('ともだちてちょう')];
        run(game, me, () => {
            expect(game.isDiscardLocked(supporter)).toBe(true);
            expect(game.moveCard(me.discard, me.deck, supporter)).toBe(false);
        }, 'item', friend);
        expect(game.isDiscardLocked(supporter)).toBe(false);
    });

    it('ラッキーボーナス：ウラのサイドから取ったら、ベンチに出してコインでもう1枚', () => {
        const { game, me, op } = setup();
        me.prizes[0] = makeCard(game, 'SV2a-113');
        const before = me.prizes.length;
        game.flipCoin = () => true;
        op.active.damage = 999;
        game.checkKnockouts();
        game.processEffects();
        answer(game, true);
        expect(me.bench.map(pokemon => game.topCard(pokemon).name)).toContain('ラッキー');
        expect(me.prizes.length).toBe(before - 2);
    });

    it('ラッキーボーナス：相手の番やポケモンチェックで取ったサイドでは聞かない', () => {
        for (const during of ['opponent', 'checkup']) {
            const { game, me, op } = setup();
            me.prizes[0] = makeCard(game, 'SV2a-113');
            if (during === 'opponent') game.current = op.id;
            else game.betweenTurns = true;
            op.active.damage = 999;
            game.checkKnockouts();
            game.processEffects();
            expect(game.pendingPrompt?.purpose).not.toBe('ability-SV2a-113');
            expect(me.hand.map(inst => inst.id)).toContain('SV2a-113');
        }
    });

    it('ぬるぬるルーム：特性で手札からつけるときも投げ、ウラなら続きも起きない', () => {
        for (const [id, type, draws] of [['SV5a-017', 'fire', 0], ['SV6-131', 'grass', 0], [byName('カミツオロチex'), 'grass', 0]]) {
            const { game, me, hand } = setup({ active: id, theirs: 'S8-078' });
            game.flipCoin = () => false;
            const [inst] = hand(me, energy(type));
            const deck = me.deck.length;
            expect(game.applyCommand(me.id, { type: 'useAbility', target: me.active.id })).toBe(true);
            for (let i = 0; game.pendingPrompt && i < 6; i++) {
                const { type: kind } = game.pendingPrompt;
                answer(game, kind === 'pokemon' ? [me.active] : kind === 'cards' ? game.pendingPrompt.cards.slice(0, 1).map(item => item.uid) : [0]);
            }
            expect([me.active.energies.length, me.discard.includes(inst), deck - me.deck.length]).toEqual([0, true, draws]);
        }
    });

    it('めぐみのしお：ポケモンチェックのたびに自分の全員が20回復する', () => {
        const { game, me } = setup({ active: 'SV2D-048' });
        me.bench[0].damage = 50;
        game.pokemonCheckup();
        expect(me.bench[0].damage).toBe(30);
    });

    it('いてつくわざわい：おたがいに回復しない', () => {
        const { game, me } = setup({ theirs: 'SV2P-006' });
        me.active.damage = 50;
        game.heal(me.active, 30);
        expect(me.active.damage).toBe(50);
    });

    it('にどね：ねむりのコインは2回', () => {
        const { game, me } = setup({ active: 'SV2P-062' });
        me.active.rotation = 'asleep';
        const before = game.coinFlips ?? 0;
        game.pokemonCheckup();
        expect(game.coinFlips - before).toBe(2);
    });

    it('ダブルタイプ：草と炎の2つのタイプ', () => {
        const { game, me } = setup({ active: 'SV3-011' });
        expect(game.typesOf(me.active)).toEqual(['grass', 'fire']);
    });

    it('しんげつ：ソルロックがいれば、自分のポケモンはスタジアムの効果を受けない', () => {
        const { game, me, op, stadium } = setup({ active: 'SV3-047', bench: [byName('ソルロック')], theirs: byName('カビゴン') });
        stadium('エキサイトスタジアム');
        expect(game.maxHp(me.active)).toBe(CARDS['SV3-047'].hp);
        expect(game.maxHp(op.active)).toBe(CARDS[byName('カビゴン')].hp + 30);
        me.bench = [];
        expect(game.maxHp(me.active)).toBe(CARDS['SV3-047'].hp + 30);
    });

    it('ねんきんコロニー：相手のトレーナーズは、トラッシュのカードを手札に加えられない', () => {
        const { game, me, op, discard, play } = setup({ theirs: 'SV4M-068' });
        discard(me, energy('water'), energy('water'));
        expect(play('エネルギー回収')).toBe(false);
        op.active = game.createPokemon(makeCard(game, BIG));
        expect(play('エネルギー回収')).toBe(true);
    });
});
