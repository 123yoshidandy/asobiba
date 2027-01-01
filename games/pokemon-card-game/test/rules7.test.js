import { describe, it, expect } from 'vitest';
import { CARDS } from '../public/js/card-data.js';
import { startedGame, arrange, answer } from './helpers.js';

const idOf = test => Object.values(CARDS).find(card => card.supported && test(card)).id;
const byName = name => idOf(card => card.name === name);
const SNORLAX = byName('カビゴン');
const WATER = 'basic-water-energy';
const FIRE = 'basic-fire-energy';

// 版と場を決めて、3番目の番（自分の番）にする
function midGame(rules, mine, theirs = { active: SNORLAX, bench: [SNORLAX] }) {
    const game = startedGame(3);
    game.rules = rules;
    game.turn = 3;
    game.current = 0;
    game.players[0].turnsTaken = 2;
    const me = arrange(game, 0, mine);
    const opp = arrange(game, 1, theirs);
    return { game, me, opp };
}

const play = game => game.applyCommand(0, { type: 'playTrainer', uid: game.players[0].hand[0].uid });

describe('版7の直し', () => {
    it.each([[6, -30], [7, 0]])('アイアンディフェンダーは鋼でないポケモンを軽くしない（版%s）', (rules, change) => {
        const { game, me, opp } = midGame(rules, { active: SNORLAX, bench: [], hand: [byName('アイアンディフェンダー')] });
        expect(play(game)).toBe(true);
        const effect = me.effects.find(item => item.kind === 'ironDefender');
        expect(effect.hooks.damageTaken(game, { player: me }, { player: opp }, me.active)).toBe(change);
    });

    it.each([[6, true], [7, false]])('ダメカンのないメガシンカex にミツルの思いやりを使えるか（版%s）', (rules, usable) => {
        const mega = idOf(card => card.kind === 'pokemon' && card.name.startsWith('メガ') && card.rule);
        const { game } = midGame(rules, { active: { id: mega, energies: [WATER] }, bench: [], hand: [byName('ミツルの思いやり')] });
        expect(play(game)).toBe(usable);
    });

    it.each([[6, true], [7, false]])('トラッシュから選ぶカードで、何も選ばずに終われるか（版%s）', (rules, accepted) => {
        for (const name of ['つりざおMAX', 'クララ', 'タラゴン']) {
            const { game, me } = midGame(rules, { active: SNORLAX, bench: [], hand: [byName(name)] });
            me.discard = [{ uid: 'd1', id: WATER }];
            expect(play(game)).toBe(true);
            // クララは、ポケモンがなければ、基本エネルギーを選ぶ
            expect(game.applyCommand(0, { type: 'answer', answer: [] })).toBe(accepted);
        }
    });

    it.each([[6, 0], [7, 1]])('ヒスイのヘビーボールは、たねがなくてもサイドを切る（版%s）', (rules, shuffled) => {
        const { game, me } = midGame(rules, { hand: [byName('ヒスイのヘビーボール')], prizes: [WATER, FIRE, WATER, FIRE, WATER, FIRE] });
        let calls = 0;
        const random = game.random;
        game.random = () => { calls++; return random(); };
        expect(play(game)).toBe(true);
        expect(Number(calls > 0)).toBe(shuffled);
        expect(me.prizes.length).toBe(6);
    });

    const TOOL = byName('ふうせん');

    // どうぐを2枚つけた相手のバトルポケモン
    function twoTools(rules, card, hand = []) {
        const setup = midGame(rules, { active: SNORLAX, bench: [], hand: [byName(card), ...hand] }, { active: { id: SNORLAX, tool: TOOL }, bench: [] });
        setup.opp.active.tool2 = { uid: 'second', id: TOOL };
        return setup;
    }

    it.each([[6, 1], [7, 0]])('ツールスクラッパーは、1匹の2枚のどうぐを選べる（版%s）', (rules, left) => {
        const { game, opp } = twoTools(rules, 'ツールスクラッパー');
        expect(play(game)).toBe(true);
        if (rules < 7) answer(game, [opp.active]);
        else {
            answer(game, [0]);
            answer(game, [0]);
        }
        expect(game.toolsOf(opp.active).length).toBe(left);
    });

    it.each([[6, 1], [7, 2]])('ヒートバーナーで選べるどうぐの数（版%s）', (rules, count) => {
        const { game } = twoTools(rules, 'ヒートバーナー', [FIRE]);
        expect(play(game)).toBe(true);
        answer(game, [FIRE]);
        expect(game.pendingPrompt.options.filter(option => option.includes('どうぐ')).length).toBe(count);
    });

    it.each([[6, false, true], [7, false, false], [7, true, true]])('ポケモンキャッチャー（版%s・オモテ %s）', (rules, heads, asks) => {
        const { game } = midGame(rules, { active: SNORLAX, bench: [], hand: [byName('ポケモンキャッチャー')] });
        game.flipCoin = () => heads;
        expect(play(game)).toBe(true);
        expect(Boolean(game.pendingPrompt)).toBe(asks);
    });
});
