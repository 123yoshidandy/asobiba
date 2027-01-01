import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { CARDS } from '../public/js/card-data.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { expandDeck, DECKS } from '../public/js/decks.js';
import { startedGame, arrange, answer } from './helpers.js';

const idOf = (test) => Object.values(CARDS).find(card => card.supported && test(card)).id;
const byName = name => idOf(card => card.name === name);

// 版と場を決めて、3番目の番（自分の番）にする
function midGame(rules, mine, theirs = { active: byName('カビゴン'), bench: [byName('カビゴン')] }) {
    const game = startedGame(3);
    game.rules = rules;
    game.turn = 3;
    game.current = 0;
    game.players[0].turnsTaken = 2;
    const me = arrange(game, 0, mine);
    const opp = arrange(game, 1, theirs);
    return { game, me, opp };
}

const settle = game => {
    for (let guard = 0; game.pendingPrompt && guard < 20; guard++) runCpuStep(Object.assign(game, { players: game.players.map(p => Object.assign(p, { isCPU: true })) }));
};

describe('版6の直し', () => {
    it.each([
        ['S5R-002', ['poisoned', 'burned'], null],
        ['S8-003', ['poisoned', 'burned'], 'confused']
    ])('進化したときの特性で、並んだ特殊状態がすべて付く（%s）', (id, conditions, rotation) => {
        const from = byName(CARDS[id].evolvesFrom);
        const { game, me, opp } = midGame(6, { active: from, bench: [], hand: [id] });
        expect(game.applyCommand(0, { type: 'evolve', uid: me.hand[0].uid, target: me.active.id })).toBe(true);
        if (game.pendingPrompt) game.applyCommand(0, { type: 'answer', answer: true });
        conditions.forEach(condition => expect(opp.active[condition]).toBe(true));
        expect(opp.active.rotation ?? null).toBe(rotation);
    });

    it.each([[5, false], [6, true]])('手札の超エネルギーを捨てる特性のやけど（版%s）', (rules, burned) => {
        const { game, me, opp } = midGame(rules, { active: 'S10D-023', bench: [], hand: ['basic-psychic-energy'] });
        expect(game.applyCommand(0, { type: 'useAbility', target: me.active.id })).toBe(true);
        settle(game);
        expect(Boolean(opp.active.burned)).toBe(burned);
        expect(opp.active.rotation).toBe('confused');
    });

    const bolts = ['basic-lightning-energy', 'basic-lightning-energy', 'basic-lightning-energy'];
    const mine = bench => ({ active: { id: 'SV-P-155', energies: ['basic-lightning-energy'] }, bench, hand: bolts });

    it('タイカイデンex は入れ替えてから、下がった自分に雷エネルギーを2枚まで付ける', () => {
        const { game, me, opp } = midGame(6, mine([byName('カビゴン')]));
        const bird = me.active;
        expect(game.applyCommand(0, { type: 'attack', index: 0 })).toBe(true);
        answer(game, [me.bench[0]]);
        expect(me.bench).toContain(bird);
        answer(game, [me.hand[0].uid, me.hand[1].uid]);
        expect(bird.energies.length).toBe(3);
        expect(me.hand.length).toBeGreaterThanOrEqual(1);
        expect(opp.active.damage).toBe(0);
    });

    it('タイカイデンex は、ベンチがいなければ何も付けない', () => {
        const { game, me } = midGame(6, mine([]));
        const bird = me.active;
        game.applyCommand(0, { type: 'attack', index: 0 });
        expect(bird.energies.length).toBe(1);
    });

    it('版5までのタイカイデンex の1つめのワザは、前のまま', () => {
        const { game, me, opp } = midGame(5, mine([byName('カビゴン')]));
        expect(game.attacksOf(me.active)[0].name).toBe('Attack');
        game.applyCommand(0, { type: 'attack', index: 0 });
        expect(opp.active.damage).toBe(1);
    });

    it.each([[5, 1], [6, 2]])('れんげきエネルギーの水と闘の数（版%s）', (rules, count) => {
        const energy = idOf(card => card.name === 'れんげきエネルギー');
        const { game, me } = midGame(rules, { active: { id: idOf(card => card.strike === 'rapid' && card.stage === 0), energies: [energy] }, bench: [] });
        expect(game.countEnergyOfType(me.active, 'water')).toBe(count);
        expect(game.countEnergyOfType(me.active, 'fighting')).toBe(count);
        expect(game.energyUnits(me.active).length).toBe(2);
    });

    it.each([[5, true], [6, false]])('確認の答えが真偽値でないとき（版%s）', (rules, accepted) => {
        const { game } = midGame(rules, { bench: [] });
        game.promptConfirm({ player: game.players[0], title: '使いますか？', purpose: 'test', callback: () => {} });
        expect(game.applyCommand(0, { type: 'answer', answer: 1 })).toBe(accepted);
        if (!accepted) expect(game.applyCommand(0, { type: 'answer', answer: false })).toBe(true);
    });

    it('ウラのポケモンの id は仮の値にする', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 5, decks: [expandDeck(DECKS[0]), expandDeck(DECKS[1])] });
        game.setup();
        for (let guard = 0; game.phase === 'setup' && !game.players[0].active && guard < 10; guard++) {
            const prompt = game.pendingPrompt;
            const count = prompt.type === 'cards' ? 1 : prompt.min;
            game.applyCommand(prompt.player.id, { type: 'answer', answer: prompt.type === 'confirm' ? true : [...Array(count).keys()] });
        }
        const real = game.players[0].active;
        expect(real.faceDown).toBe(true);
        expect(createGameView(game, 0).players[0].active.id).toBe(real.id);
        [1, null].forEach(viewer => {
            const view = createGameView(game, viewer);
            expect(view.players[0].active).toEqual({ id: 'hidden-0-0', faceDown: true });
            expect(JSON.stringify(view)).not.toContain(`"${real.id}"`);
        });
    });

    it('オンラインの新しい部屋は、記録から同じ配り方を再現し、画面に乱数のもとを送らない', () => {
        const players = [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }];
        const order = game => game.players.map(player => [...player.hand, ...player.deck].map(inst => inst.id).join()).join('/');
        const deal = game => {
            [0, 1].forEach(seat => game.applyCommand(seat, { type: 'deck', cards: expandDeck(DECKS[seat]) }));
            return order(game);
        };
        const first = definition.create({ players, random: () => 0.5 });
        const second = definition.create({ players, random: () => 0.5 });
        const dealt = deal(first);
        expect(deal(second)).not.toBe(dealt);
        expect(order(definition.restore(definition.persist(first)))).toBe(dealt);
        const sent = JSON.stringify([createGameView(first, 0), createGameView(first, null), first.logs]);
        [...first.startingOptions.salt, first.startingOptions.seed].forEach(word => expect(sent).not.toContain(String(word)));
        expect(Game.replay(players, { seed: 1, rules: 5 }, []).rules).toBe(5);
    });
});
