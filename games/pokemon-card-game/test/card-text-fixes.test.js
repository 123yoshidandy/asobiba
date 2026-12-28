import { describe, it, expect } from 'vitest';
import { CARDS, getCard, resolveCardId } from '../public/js/card-data.js';
import { RULES_VERSION } from '../public/js/game.js';
import { compileAttackText } from '../public/js/cards/attack-effects.js';
import { TRAINER_EFFECTS } from '../public/js/cards/trainers/extras.js';
import { startedGame, arrange, C } from './helpers.js';

const LIGHTNING = 'basic-lightning-energy';
const FILLER = Array(10).fill(C.potion);
const ID = name => Object.values(CARDS).find(card => card.name === name).id;
const V_POKEMON = () => Object.values(CARDS).find(card => card.kind === 'pokemon' && card.rule === 'v' && card.supported).id;

// 3ターン目の、手番のプレイヤーの番にする
function midGame(rules = RULES_VERSION) {
    const game = startedGame(1);
    game.rules = rules;
    game.turn = 3;
    game.players.forEach(player => { player.turnsTaken = 2; });
    game.turnState.energyAttached = false;
    return { game, me: game.current, opp: 1 - game.current };
}

describe('カードの文どおりの動き', () => {
    it('グラジオの決戦：使った後にバトル場に出したポケモンのワザも+80', () => {
        const { game, me, opp } = midGame();
        arrange(game, me, { active: { id: C.pikachu }, hand: [ID('グラジオの決戦')], deck: FILLER });
        const target = arrange(game, opp, { active: C['mega-charizard-y-ex'], deck: FILLER });
        game.applyCommand(me, { type: 'playTrainer', uid: game.players[me].hand[0].uid });
        arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING, LIGHTNING] } });
        game.applyCommand(me, { type: 'attack', index: 1 }); // プチボルト 30
        expect(target.active.damage).toBe(110);
    });

    it('レガシーエネルギー：自分のワザの反動などできぜつしたときは、サイドは減らない', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [resolveCardId('SV6-101')], damage: 999 }, bench: [C.pikachu], deck: FILLER });
        game.currentAttack = { player };
        game.resolvingAttack = true;
        game.checkKnockouts();
        expect(game.hasPlayerEffect(player, 'legacyEnergyUsed')).toBe(false);
    });

    it('版2の対局のグラジオの決戦は、前の動き（使った後に出したポケモンには効かない）', () => {
        const { game, me, opp } = midGame(2);
        arrange(game, me, { active: { id: C.pikachu }, hand: [ID('グラジオの決戦')], deck: FILLER });
        const target = arrange(game, opp, { active: C['mega-charizard-y-ex'], deck: FILLER });
        game.applyCommand(me, { type: 'playTrainer', uid: game.players[me].hand[0].uid });
        arrange(game, me, { active: { id: C.pikachu, energies: [LIGHTNING, LIGHTNING] } });
        game.applyCommand(me, { type: 'attack', index: 1 });
        expect(target.active.damage).toBe(30);
    });

    it('版2の対局では、自分のワザの反動などのきぜつでも、レガシーエネルギーが働く（前の動き）', () => {
        const { game, me } = midGame(2);
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [resolveCardId('SV6-101')], damage: 999 }, bench: [C.pikachu], deck: FILLER });
        game.currentAttack = { player };
        game.resolvingAttack = true;
        game.checkKnockouts();
        expect(game.hasPlayerEffect(player, 'legacyEnergyUsed')).toBe(true);
    });

    it('災いの雪山：カードの効果で手札からエネルギーをつけたときも、ダメカンがのる（版2の対局は前のまま）', () => {
        [[RULES_VERSION, 20], [2, 0]].forEach(([rules, damage]) => {
            const { game, me } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, hand: [ID('災いの雪山'), LIGHTNING], deck: FILLER });
            game.applyCommand(me, { type: 'playTrainer', uid: player.hand[0].uid });
            const inst = player.hand[0];
            game.run(null, () => {
                game.removeCard(player.hand, inst);
                game.attachAnyWay(player, [inst], () => true, 'attach-energy-target', { fromHand: true });
            });
            expect(player.active.damage).toBe(damage);
        });
    });

    it('入れ替える相手がいないときは、「新しく出てきたポケモン」へのダメージはない（版2の対局は前のまま）', () => {
        [[RULES_VERSION, 0], [2, 30]].forEach(([rules, damage]) => {
            const { game, me, opp } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, deck: FILLER });
            const opponent = arrange(game, opp, { active: { id: C['mega-charizard-y-ex'] }, bench: [], deck: FILLER });
            const effect = compileAttackText('相手のバトルポケモンをベンチポケモンと入れ替える。新しく出てきたポケモンに30ダメージ。');
            const ctx = { game, player, opponent, attacker: player.active, defender: opponent.active, damage: 0 };
            game.run(null, () => effect.after(ctx));
            expect(opponent.active.damage).toBe(damage);
        });
    });

    it('ねがいのかけはし：エネルギーは自動でつけ替えず、使うかを選べる（版2の対局は前のまま）', () => {
        [[RULES_VERSION, true], [2, false]].forEach(([rules, stays]) => {
            const { game, me, opp } = midGame(rules);
            const attacker = arrange(game, me, { active: { id: C.pikachu }, deck: FILLER });
            const player = arrange(game, opp, { active: { id: ID('ジラーチV'), energies: [LIGHTNING], damage: 999 }, bench: [C.pikachu], deck: FILLER });
            game.currentAttack = { player: attacker };
            game.resolvingAttack = true;
            game.run(null, () => game.checkKnockouts());
            expect(player.discard.some(inst => inst.id === LIGHTNING)).toBe(stays);
        });
    });

    it('「ポケモンex・V」を相手にする特性は、V もふくむ（版2の対局は前のまま）', () => {
        [[RULES_VERSION, false], [2, true]].forEach(([rules, blocked]) => {
            const { game, me, opp } = midGame(rules);
            const player = arrange(game, me, { active: { id: ID('ケッキングex') }, deck: FILLER });
            arrange(game, opp, { active: { id: ID('ジラーチV') }, deck: FILLER });
            expect(Boolean(game.hookAny('blockAttack', player, player.active))).toBe(blocked);
        });
    });

    it('マスタード：たねでない「いちげき」「れんげき」のポケモンも出せる（版2の対局はたねだけ）', () => {
        const evolved = strike => Object.keys(CARDS).find(id => getCard(id).strike === strike && getCard(id).stage > 0 && getCard(id).rule !== 'vunion');
        [[RULES_VERSION, 1], [2, 0]].forEach(([rules, count]) => {
            [['マスタード いちげきのかた', 'single', 'deck'], ['マスタード れんげきのかた', 'rapid', 'discard']].forEach(([name, strike, from]) => {
                const { game, me } = midGame(rules);
                const places = { active: { id: C.pikachu }, bench: [], hand: [ID(name)], deck: FILLER };
                places.deck = [evolved(strike), ...FILLER];
                const player = arrange(game, me, places);
                if (from === 'discard') player.discard = player.deck.splice(0, 1);
                game.applyCommand(me, { type: 'playTrainer', uid: player.hand[0].uid });
                if (game.pendingPrompt) game.applyCommand(me, { type: 'answer', answer: [0] });
                expect(player.bench.length).toBe(count);
            });
        });
    });

    it('ギーマの一手：たねでない[D]ポケモンも出せる（版2の対局はたねだけ）', () => {
        const evolved = Object.keys(CARDS).find(id => getCard(id).type === 'darkness' && getCard(id).stage > 0 && getCard(id).rule !== 'vunion');
        [[RULES_VERSION, 1], [2, 0]].forEach(([rules, count]) => {
            const { game, me } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, bench: [], hand: [ID('ギーマの一手')], deck: [evolved] });
            player.turnsTaken = 2;
            game.applyCommand(me, { type: 'playTrainer', uid: player.hand[0].uid });
            if (game.pendingPrompt) game.applyCommand(me, { type: 'answer', answer: [0] });
            expect(player.bench.length).toBe(count);
        });
    });

    it('ガッツのつるはし：ベンチがいなくても使え、[F]エネルギーは山札の上に残る（版2の対局は使えない）', () => {
        [[RULES_VERSION, true], [2, false]].forEach(([rules, usable]) => {
            const { game, me } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, bench: [], hand: [ID('ガッツのつるはし')], deck: ['basic-fighting-energy', C.pikachu] });
            expect(game.applyCommand(me, { type: 'playTrainer', uid: player.hand[0].uid })).toBe(usable);
            expect(player.deck.length).toBe(2);
        });
    });

    it('「受けている特殊状態は回復する」は取り除くので、エネルギーが外れても戻らない（版2の対局は前のまま）', () => {
        const therapy = Object.keys(CARDS).find(id => getCard(id).name === 'セラピーエネルギー');
        [[RULES_VERSION, null], [2, 'asleep']].forEach(([rules, rotation]) => {
            const { game, me } = midGame(rules);
            const player = arrange(game, me, { active: { id: C.pikachu }, hand: [therapy], deck: FILLER });
            player.active.rotation = 'asleep';
            game.applyCommand(me, { type: 'attachEnergy', uid: player.hand[0].uid, target: player.active.id });
            player.active.energies.length = 0;
            expect(player.active.rotation).toBe(rotation);
        });
    });

    it('まっちゃスピン：ワザの効果を受けないポケモンには、ダメカンをのせない', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { active: resolveCardId('M5-006') });
        player.discard = Array.from({ length: 6 }, (_, index) => ({ uid: `d${index}`, id: resolveCardId('M5-005') }));
        const opponent = arrange(game, opp, { active: C.pikachu, bench: [C.pikachu] });
        opponent.active.effects.push({ kind: 'preventAll', untilTurn: game.turn });
        const attack = getCard(resolveCardId('M5-006')).attacks.find(item => item.name === 'まっちゃスピン');
        attack.after({ game, player, opponent, attacker: player.active, defender: opponent.active });
        expect(opponent.active.damage).toBe(0);
        expect(opponent.bench[0].damage).toBe(40);
    });

    it('タイプを指定したエネルギーの数は、特殊エネルギーも数える', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: { id: C.pikachu, energies: [resolveCardId('M3-080')] } });
        const effect = compileAttackText('このポケモンについている[F]エネルギーの数×10ダメージ。');
        const ctx = { game, player, attacker: player.active, damage: 0 };
        expect(effect.expected(ctx)).toBe(10);
    });

    it('スグリ・ニュートラルセンターの「ポケモンex・V」は、V もふくむ', () => {
        const { game, me, opp } = midGame();
        const player = arrange(game, me, { active: C.pikachu });
        const opponent = arrange(game, opp, { active: V_POKEMON() });
        expect(TRAINER_EFFECTS['ニュートラルセンター'].hooks.preventDamage(game, {}, { attacker: opponent.active }, player.active)).toBe(true);
    });
});
