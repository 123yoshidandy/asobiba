import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { CARDS, DECK_KEYS, deckCards } from '../public/js/cards.js';
import { applyMove, moveError, legalMoves } from '../public/js/match.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { K, N, facing, makeGame, ready } from './helpers.js';

const enter = (...cards) => ({ type: 'enter', cards });
const use = (card = null) => ({ type: 'skill', use: true, card });
const next = { type: 'next' };
const act = (m, ...moves) => moves.forEach(move => {
    expect(moveError(m, move)).toBeNull();
    applyMove(m, move);
});

describe('カード', () => {
    it.each(DECK_KEYS)('%s は40枚で、イベントは8枚', (key) => {
        const cards = deckCards(key);
        expect(cards).toHaveLength(40);
        expect(cards.filter(code => CARDS[code].event)).toHaveLength(8);
    });
});

describe('試合の進み方', () => {
    it('6枚引き、引き直しのあと、2枚をセットカードにして、サーブから始まる', () => {
        const game = makeGame(3);
        const m = game.match;
        expect(m.sides.map(s => s.hand.length)).toEqual([6, 6]);
        const first = m.turn;
        expect(game.applyCommand(first, { type: 'mulligan', cards: m.sides[first].hand.slice(0, 4) })).toBe(true);
        expect(game.applyCommand(1 - first, { type: 'mulligan', cards: [] })).toBe(true);
        expect(m.sides.map(s => [s.hand.length, s.sets.length, s.deck.length])).toEqual([[6, 2, 32], [6, 2, 32]]);
        expect([m.turn, m.phase, m.wait]).toEqual([first, 'serve', 'enter']);
    });

    it('サーブにはブロックを選べず、レシーブが届けば、トスとアタックの合計が次のオフェンスになる', () => {
        const m = ready({ hands: [[K(8)], [N(5), N(1), N(8)]] });
        m.sides[1].deck.unshift(N(6));
        act(m, enter(K(8)));
        expect(m.op).toEqual({ value: 3, from: 'serve' });
        expect([m.turn, m.phase, m.wait]).toEqual([1, 'receive', 'enter']);
        expect(m.sides[1].hand).toContain(N(6));
        act(m, enter(N(5)), enter(N(1)), enter(N(8)));
        expect(m.op).toEqual({ value: 4, from: 'attack' });
        expect(m.turn).toBe(0);
    });

    it('レシーブとトス、トスとアタックは、同じ名前にできない。レシーブとアタックは同じでもよい', () => {
        const m = facing(2, { hand: [N(7), N(7), N(7), N(1), N(1)], draw: N(6) });
        act(m, { type: 'mode', mode: 'receive' }, enter(N(7)));
        expect(moveError(m, enter(N(7)))).toBeTruthy();
        act(m, enter(N(1)));
        expect(moveError(m, enter(N(1)))).toBeTruthy();
        act(m, enter(N(7)));
        expect(m.op.value).toBe(4);
    });

    it('「－」のエリアには登場できない', () => {
        const m = ready({ hands: [[K(5), K(4)], []] });
        expect(moveError(m, enter(K(5)))).toBeTruthy();
        expect(legalMoves(m)).toEqual([enter(K(4)), { type: 'lost' }]);
    });

    it('ブロックは名前の違う3人までの合計。成功すると0で返し、サイドだけドロップする', () => {
        const m = facing(8, { hand: [N(2), N(2), N(8), N(5), N(6)] });
        act(m, { type: 'mode', mode: 'block' });
        expect(moveError(m, enter(N(2), N(2)))).toBeTruthy();
        expect(moveError(m, enter(N(2), N(8), N(5), N(6)))).toBeTruthy();
        act(m, enter(N(2), N(8), N(5)));
        expect(m.judge).toMatchObject({ dp: 8, op: 8, ok: true });
        expect(m.op).toEqual({ value: 0, from: 'block' });
        expect(m.sides[1].court.block).toEqual([N(2)]);
        expect(m.sides[1].drop).toEqual([N(8), N(5)]);
        // ブロックの返球には、ブロックを選べない
        expect(m.phase).toBe('receive');
    });

    it('届かなければロスト。両者が6枚まで引き、落とした人はセットカード1枚を加え、相手のサーブになる', () => {
        const m = facing(7, { hand: [N(1), N(8)], draw: N(6) });
        act(m, { type: 'mode', mode: 'receive' }, enter(N(1)));
        expect(m.sides[1].sets).toHaveLength(1);
        expect(m.sides[1].hand).toHaveLength(7);
        expect([m.turn, m.phase, m.set]).toEqual([0, 'serve', 2]);
        expect(m.op).toBeNull();
    });

    it('セットカードがないままロストすると負け', () => {
        const m = facing(7, { hand: [N(1)] });
        m.sides[1].sets = [];
        act(m, { type: 'mode', mode: 'receive' }, { type: 'lost' });
        expect(m.over).toEqual({ winner: 0 });
    });

    it('山札がなくなっても負けにはならない', () => {
        const m = facing(1, { hand: [N(5), N(1), N(6)] });
        m.sides[1].deck = [];
        act(m, { type: 'mode', mode: 'receive' }, enter(N(5)), enter(N(1)), enter(N(6)));
        expect(m.over).toBeNull();
        expect(m.op.value).toBe(4);
    });
});

describe('スキルとイベント', () => {
    it('ガッツが足りなければスキルは聞かれず、足りれば払って強くなる', () => {
        const poor = facing(0, { hand: [K(8), K(2), K(1)], court: { toss: [K(9)] }, draw: K(4), decks: ['nekoma', 'karasuno'] });
        act(poor, { type: 'mode', mode: 'receive' }, enter(K(8)), enter(K(2)));
        expect(poor.phase).toBe('attack');
        const rich = facing(0, { hand: [K(8), K(2), K(1)], court: { toss: [K(9), K(9)] }, draw: K(4), decks: ['nekoma', 'karasuno'] });
        act(rich, { type: 'mode', mode: 'receive' }, enter(K(8)), enter(K(2)));
        expect(rich.wait).toBe('skill');
        act(rich, use(), enter(K(1)));
        expect(rich.op.value).toBe(5);
        expect(rich.sides[1].court.toss).toEqual([K(2)]);
        expect(rich.sides[1].drop).toEqual([K(9), K(9)]);
    });

    it('縁下は手札1枚をドロップして、レシーブ+3', () => {
        const m = facing(5, { hand: [K(7), K(4)], draw: K(6), decks: ['nekoma', 'karasuno'] });
        act(m, { type: 'mode', mode: 'receive' }, enter(K(7)));
        expect(moveError(m, use(K(1)))).toBeTruthy();
        act(m, use(K(4)));
        expect(m.judge).toMatchObject({ dp: 5, ok: true });
    });

    it('月島は、相手のオフェンスが4以下のときだけ引ける', () => {
        const start = (value) => {
            const m = facing(value, { hand: [K(3), K(4)], court: { block: [K(1)] }, decks: ['nekoma', 'karasuno'] });
            act(m, { type: 'mode', mode: 'block' }, enter(K(3), K(4)));
            return m;
        };
        expect(start(4).wait).toBe('skill');
        expect(start(5).turn).toBe(0);
    });

    it('黒尾のドシャットは、ブロックが成功したら5で返す', () => {
        const m = facing(3, { hand: [N(2), N(6)], court: { block: [N(8)] } });
        act(m, { type: 'mode', mode: 'block' }, enter(N(2)), use());
        expect(m.op).toEqual({ value: 5, from: 'block' });
    });

    it('サイドの黒尾には下の札がないので、スキルは使えない', () => {
        const m = facing(3, { hand: [N(2), N(8)], court: { block: [N(5)] } });
        act(m, { type: 'mode', mode: 'block' }, enter(N(8), N(2)));
        expect(m.op).toEqual({ value: 0, from: 'block' });
    });

    it('灰羽は、アタックエリアからブロックに加わる', () => {
        const m = facing(5, { hand: [N(8), N(6)], court: { attack: [N(6), N(6), N(4)] } });
        act(m, { type: 'mode', mode: 'block' }, enter(N(8)), use());
        expect(m.judge).toMatchObject({ dp: 5, ok: true });
        expect(m.sides[1].court.attack).toEqual([]);
        expect(m.sides[1].drop).toContain(N(4));
    });

    it('孤爪は、次の相手のターンのアタックを2下げる', () => {
        const m = facing(0, { hand: [N(5), N(1), N(6)], court: { toss: [N(7), N(7)] }, draw: N(8) });
        m.sides[0].hand = [K(8), K(9), K(6)];
        m.sides[0].deck.unshift(K(4));
        act(m, { type: 'mode', mode: 'receive' }, enter(N(5)), enter(N(1)), use(), enter(N(6)));
        expect(m.op.value).toBe(5);
        act(m, { type: 'mode', mode: 'receive' }, enter(K(8)), enter(K(9)), enter(K(6)));
        expect(m.op.value).toBe(2 + 3 - 2);
    });

    it('「上を向く」は、1枚引いてレシーブ+1、4以下ならさらに+1', () => {
        const run = (receiver, op) => {
            const m = facing(op, { hand: [receiver, K(11), K(1)], draw: K(4), decks: ['nekoma', 'karasuno'] });
            m.sides[1].deck.splice(1, 0, K(6));
            act(m, { type: 'mode', mode: 'receive' }, enter(receiver), { type: 'event', card: K(11) });
            if (m.wait === 'free') act(m, next);
            return m.judge.dp;
        };
        expect(run(K(1), 4)).toBe(4);
        expect(run(K(10), 5)).toBe(5);
    });

    it('「ブロード」は、影山のトスと日向のアタックなら、相手のブロックを1人にする', () => {
        const m = facing(0, { hand: [K(8), K(2), K(1), K(12)], draw: K(4), decks: ['nekoma', 'karasuno'] });
        m.sides[1].deck.splice(1, 0, K(6));
        m.sides[0].hand = [N(2), N(8)];
        act(m, { type: 'mode', mode: 'receive' }, enter(K(8)), enter(K(2)), enter(K(1)), { type: 'event', card: K(12) });
        expect(m.op.value).toBe(4);
        act(m, { type: 'mode', mode: 'block' });
        expect(moveError(m, enter(N(2), N(8)))).toBeTruthy();
        expect(moveError(m, enter(N(2)))).toBeNull();
    });

    it('「物理攻撃」は、上の3枚から灰羽か犬岡だけを加え、残りは山札の下へ戻す', () => {
        const m = facing(1, { hand: [N(12), N(5)], draw: N(6) });
        m.sides[1].deck.splice(1, 0, N(7), N(2), N(8), N(3));
        act(m, { type: 'mode', mode: 'receive' }, { type: 'event', card: N(12) });
        expect(m.wait).toBe('look');
        expect(moveError(m, { type: 'look', card: N(2) })).toBeTruthy();
        act(m, { type: 'look', card: N(8) });
        expect(m.sides[1].hand).toContain(N(8));
        expect(m.sides[1].deck.slice(-2)).toEqual([N(2), N(3)]);
        expect(m.phase).toBe('receive');
    });
});

describe('記録とビュー', () => {
    it.each([1, 2, 3, 4])('最後まで進み、札は減らず、記録から同じ局面になる（シード %i）', (seed) => {
        const game = makeGame(seed, { deckA: 'random', deckB: 'random' });
        for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES.normal), game.lastError).toBe(true);
        expect(game.winners).toHaveLength(1);
        game.match.sides.forEach(s => {
            const all = [...s.deck, ...s.hand, ...s.sets, ...s.drop, ...s.events, ...s.wing, ...Object.values(s.court).flat()];
            expect(all).toHaveLength(40);
        });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.match).toEqual(game.match);
        expect(back.logs).toEqual(game.logs);
    });

    it('相手の手札・山札・セットカードは、枚数しか見えない', () => {
        const game = makeGame(5);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.match.sides[1].hand);
        view.players.forEach(p => {
            expect(p.hand ?? p.deck ?? p.sets).toBeUndefined();
            expect(p.handCount).toBe(6);
        });
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('山札の上を見ている間の札は、見ている人にだけ見える', () => {
        const game = makeGame(1);
        const m = facing(1, { hand: [N(12), N(5)], draw: N(6) });
        act(m, { type: 'mode', mode: 'receive' }, { type: 'event', card: N(12) });
        game.match = m;
        expect(createGameView(game, 1).look).toHaveLength(3);
        expect(createGameView(game, 0).look).toEqual([]);
        expect(createGameView(game, null).look).toEqual([]);
    });
});
