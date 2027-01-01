import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZE, TARGET_CHOICES, DEFAULT_TARGET, OUT_BONUS, cardPoints, handPoints, isWild, isRed3, isBlack3, sortCards, normalizeTarget,
    meldProblem, minMeldFor, evaluateMeld, pileTakeProblem, isFrozen, autoGroups, scoreHand, canastaBonus, isCanasta, isNaturalCanasta
} from '../public/js/game.js';
import { makeGame, setup, send, KINGS, ACES } from './helpers.js';
import { createGameView } from '../public/js/game-view.js';
import { findTake } from '../public/js/cpu-player.js';

const meld = (rank, cards) => ({ rank, cards });
const sevenKings = ['KS0', 'KH0', 'KD0', 'KC0', 'KS1', 'KH1', 'KD1'];

describe('凍結した山を取るときのワイルド', () => {
    const hand = ['5S0', '5H0', 'XJ0', '9C0', '7D0', 'KC0'];

    it('ナチュラル2枚があれば、ワイルドを足して、はじめの組の点に届く', () => {
        const g = makeGame();
        setup(g, { hands: [hand, ['4S0']], melds: [[], []], phase: 'draw', pile: ['8D0', '5D0'] });
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: '5', cards: ['5S0', '5H0'] }] })).toBe(false);
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: '5', cards: ['5S0', '5H0', 'XJ0'] }] })).toBe(true);
        expect(g.players[0].melds).toEqual([{ rank: '5', cards: ['5S0', '5H0', 'XJ0', '5D0'] }]);
        const view = createGameView(g, 0);
        expect(view.players[0].melds).toHaveLength(1);
    });

    it('ナチュラルが1枚とワイルドでは取れない', () => {
        const pile = ['8D0', '5D0'];
        expect(pileTakeProblem({ pile, melds: [] }, [{ rank: '5', cards: ['5S0', 'XJ0'] }])).toMatch(/凍結/);
    });

    it('画面の自動の山取りも、ワイルドを足す出し方を見つける', () => {
        const g = makeGame();
        setup(g, { hands: [hand, ['4S0']], melds: [[], []], phase: 'draw', pile: ['8D0', '5D0'] });
        const groups = findTake(createGameView(g, 0));
        expect(groups).toEqual([{ rank: '5', cards: ['5S0', '5H0', 'XJ0'] }]);
        expect(send(g, 0, { type: 'takePile', groups })).toBe(true);
    });
});

describe('札の決まり', () => {
    it('108枚（2組＋ジョーカー4枚）で、すべて違う札', () => {
        expect(DECK.length).toBe(108);
        expect(new Set(DECK).size).toBe(108);
        expect(DECK.filter(c => c[0] === 'X').length).toBe(4);
    });

    it('ワイルドは2とジョーカー。赤の3と黒の3', () => {
        expect(DECK.filter(isWild).length).toBe(8 + 4);
        expect(DECK.filter(isRed3).length).toBe(4);
        expect(DECK.filter(isBlack3).length).toBe(4);
    });

    it('札の点：ジョーカー50・2と A は20・8〜K は10・4〜7 と黒の3は5', () => {
        expect(cardPoints('XJ0')).toBe(50);
        expect(cardPoints('2S0')).toBe(20);
        expect(cardPoints('AH1')).toBe(20);
        expect(['8S0', '9S0', 'TS0', 'JS0', 'QS0', 'KS0'].every(c => cardPoints(c) === 10)).toBe(true);
        expect(['4S0', '5S0', '6S0', '7S0', '3S0', '3C1'].every(c => cardPoints(c) === 5)).toBe(true);
        expect(handPoints(['XJ0', 'KS0', '4S0'])).toBe(65);
    });

    it('手札の並び：数字順・マーク順（ワイルドは最後）', () => {
        const cards = ['2S0', 'KS0', '4H0', 'XJ0', '4S1', 'AD0'];
        expect(sortCards(cards)).toEqual(['AD0', '4S1', '4H0', 'KS0', '2S0', 'XJ0']);
        expect(sortCards(cards, 'suit')).toEqual(['4S1', 'KS0', '4H0', 'AD0', '2S0', 'XJ0']);
    });

    it('目標の点の選び方', () => {
        expect(TARGET_CHOICES).toEqual([1500, 3000, 5000]);
        expect(normalizeTarget('5000')).toBe(5000);
        expect(normalizeTarget(70)).toBe(DEFAULT_TARGET);
    });
});

describe('組の決まり', () => {
    it('3枚以上・ワイルドは本物より少なく、3枚まで', () => {
        expect(meldProblem(meld('K', ['KS0', 'KH0']))).toMatch(/3枚以上/);
        expect(meldProblem(meld('K', ['KS0', 'KH0', 'KD0']))).toBe(null);
        expect(meldProblem(meld('K', ['KS0', 'KH0', '2S0']))).toBe(null);          // 本物2・ワイルド1
        expect(meldProblem(meld('K', ['KS0', 'KH0', '2S0', 'XJ0']))).toMatch(/半分/); // 本物2・ワイルド2
        expect(meldProblem(meld('K', ['KS0', 'KH0', 'KD0', '2S0', 'XJ0']))).toBe(null);
        expect(meldProblem(meld('K', ['KS0', 'KH0', 'KD0', 'KC0', 'KS1', 'KH1', '2S0', '2H0', 'XJ0', 'XJ1']))).toMatch(/3枚まで/);
    });

    it('カナスタは7枚以上。ナチュラルは500点・ワイルド入りは300点', () => {
        const natural = meld('K', sevenKings);
        const mixed = meld('K', [...sevenKings.slice(0, 6), '2S0']);
        expect(isCanasta(natural)).toBe(true);
        expect(isNaturalCanasta(natural)).toBe(true);
        expect(isNaturalCanasta(mixed)).toBe(false);
        expect(canastaBonus(natural)).toBe(500);
        expect(canastaBonus(mixed)).toBe(300);
        expect(canastaBonus(meld('K', sevenKings.slice(0, 6)))).toBe(0);
    });

    it('はじめの組に必要な点は、持ち点で決まる', () => {
        expect([-1, 0, 1499, 1500, 2999, 3000, 6000].map(minMeldFor)).toEqual([15, 50, 50, 90, 90, 120, 120]);
    });
});

describe('組を出せるか（evaluateMeld）', () => {
    const base = { hand: ['KS0', 'KH0', 'KD0', 'AS0', 'AH0', '2S0', '4S0', '5S0', '6S0'], melds: [], minMeld: 50 };

    it('はじめの組は、点が足りなければ出せない', () => {
        const low = evaluateMeld({ ...base, hand: ['4S0', '4H0', '4D0'], minMeld: 50 }, [{ rank: '4', cards: ['4S0', '4H0', '4D0'] }]);
        expect(low.ok).toBe(false);
        expect(low.error).toMatch(/50点以上/);
        const ok = evaluateMeld(base, [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }, { rank: 'A', cards: ['AS0', 'AH0', '2S0'] }]);
        expect(ok).toMatchObject({ ok: true, points: 30 + 60 });
        expect(ok.melds.length).toBe(2);
    });

    it('はじめの組は、複数の組の合計で満たせる。2回目からは点を問わない', () => {
        expect(evaluateMeld(base, [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }]).ok).toBe(false); // 30点
        const second = evaluateMeld({ ...base, melds: [meld('A', ['AS1', 'AH1', 'AD1'])] }, [{ rank: '4', cards: ['4S0', '2S0', '4S0'] }]);
        expect(second.ok).toBe(false);                                   // 同じ札を2回
        expect(evaluateMeld({ ...base, melds: [meld('A', ['AS1', 'AH1', 'AD1'])] }, [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }]).ok).toBe(true);
    });

    it('持っていない札・数字の違う札・3・同じ数字の組を2つ・ワイルドの入れすぎは断る', () => {
        const ctx = { ...base, minMeld: 0 };
        expect(evaluateMeld(ctx, [{ rank: 'K', cards: ['KS0', 'KH0', 'QD0'] }]).ok).toBe(false);
        expect(evaluateMeld(ctx, [{ rank: 'K', cards: ['KS0', 'KH0', '4S0'] }]).error).toMatch(/数字の違う/);
        expect(evaluateMeld(ctx, [{ rank: '3', cards: ['KS0'] }]).ok).toBe(false);
        expect(evaluateMeld(ctx, [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }, { rank: 'K', cards: [] }]).error).toMatch(/1つにまとめ/);
        expect(evaluateMeld(ctx, [{ rank: 'K', cards: ['KS0', '2S0'] }]).ok).toBe(false);
        expect(evaluateMeld({ ...ctx, hand: ['KS0', '2S0', '2H0'] }, [{ rank: 'K', cards: ['KS0', '2S0', '2H0'] }]).error).toMatch(/半分/);
        expect(evaluateMeld(ctx, []).ok).toBe(false);
        expect(evaluateMeld(ctx, null).ok).toBe(false);
    });

    it('すでにある組には、足せる。ワイルドだけでも足せる', () => {
        const ctx = { hand: ['KS1', '2S0', '4S0'], melds: [meld('K', ['KS0', 'KH0', 'KD0'])], minMeld: 50 };
        const r = evaluateMeld(ctx, [{ rank: 'K', cards: ['KS1', '2S0'] }]);
        expect(r.ok).toBe(true);
        expect(r.melds[0].cards.length).toBe(5);
    });
});

describe('山を取れるか（pileTakeProblem）', () => {
    it('黒の3とワイルドが上にあると、取れない', () => {
        expect(pileTakeProblem({ pile: ['KS0', '3S0'], melds: [] }, [{ rank: 'K', cards: [] }])).toMatch(/黒の3/);
        expect(pileTakeProblem({ pile: ['KS0', '2H0'], melds: [] }, [{ rank: 'K', cards: [] }])).toMatch(/ワイルド/);
        expect(pileTakeProblem({ pile: [], melds: [] }, [])).toMatch(/ありません/);
    });

    it('凍結（山にワイルドがある・まだ組を出していない）では、手札のナチュラル2枚が要る', () => {
        const pile = ['4D0', '2S0', 'KS0'];
        expect(isFrozen(pile, [meld('K', ['KH0', 'KD0', 'KC0'])])).toBe(true);        // ワイルドが入っている
        expect(isFrozen(['4D0', 'KS0'], [])).toBe(true);                               // まだ組がない
        expect(isFrozen(['4D0', 'KS0'], [meld('A', ['AS0', 'AH0', 'AD0'])])).toBe(false);
        expect(pileTakeProblem({ pile, melds: [] }, [{ rank: 'K', cards: ['KH0'] }])).toMatch(/ナチュラル/);
        expect(pileTakeProblem({ pile, melds: [] }, [{ rank: 'K', cards: ['KH0', '2H0'] }])).toMatch(/ナチュラル/);
        expect(pileTakeProblem({ pile, melds: [] }, [{ rank: 'K', cards: ['KH0', 'KD0'] }])).toBe(null);
        expect(pileTakeProblem({ pile, melds: [meld('K', ['KH0', 'KD0', 'KC0'])] }, [{ rank: 'K', cards: [] }])).toMatch(/凍結/);
    });

    it('凍結していなければ、自分の組に足せる。新しい組は2枚以上で作る', () => {
        const pile = ['4D0', 'KS0'];
        const melds = [meld('K', ['KH0', 'KD0', 'KC0'])];
        expect(pileTakeProblem({ pile, melds }, [{ rank: 'K', cards: [] }])).toBe(null);
        const other = [meld('A', ['AS0', 'AH0', 'AD0'])];
        expect(pileTakeProblem({ pile, melds: other }, [{ rank: 'K', cards: ['KH0'] }])).toMatch(/2枚以上/);
        expect(pileTakeProblem({ pile, melds: other }, [{ rank: 'K', cards: ['KH0', '2S0'] }])).toBe(null);
    });
});

describe('選んだ札から組を作る（autoGroups）', () => {
    it('数字ごとにまとめ、ワイルドは足りない組へ入れる', () => {
        const { groups } = autoGroups(['KS0', 'KH0', 'AS0', 'AH0', 'AD0', '2S0'], []);
        expect(groups.find(g => g.rank === 'K').cards.sort()).toEqual(['2S0', 'KH0', 'KS0']);
        expect(groups.find(g => g.rank === 'A').cards.length).toBe(3);
    });

    it('ワイルドだけのときは、足す組を決めてもらう', () => {
        expect(autoGroups(['2S0'], []).error).toMatch(/組を押して/);
        const { groups } = autoGroups(['2S0'], [meld('K', ['KS0', 'KH0', 'KD0'])], { target: 'K' });
        expect(groups).toEqual([{ rank: 'K', cards: ['2S0'] }]);
    });

    it('3は組にできない。山を取るときは、上の札の組が入る', () => {
        expect(autoGroups(['3S0', '3H0'], []).error).toMatch(/3/);
        const { groups } = autoGroups(['KH0', 'KD0'], [], { top: 'KS0' });
        expect(groups).toEqual([{ rank: 'K', cards: ['KH0', 'KD0'] }]);
    });
});

describe('点の数え方（scoreHand）', () => {
    it('組の点＋カナスタ＋赤の3＋上がり−手札', () => {
        const melds = [meld('K', sevenKings), meld('A', ['AS0', 'AH0', 'AD0'])];
        const s = scoreHand({ melds, red3: ['3H0', '3D1'], hand: ['4S0', 'KC1'], out: true });
        expect(s).toMatchObject({ meld: 70 + 60, canasta: 500, red3: 200, out: OUT_BONUS, hand: 15, total: 130 + 500 + 200 + 100 - 15 });
    });

    it('赤の3が4枚で800点。組が1つもなければマイナス', () => {
        const four = ['3H0', '3H1', '3D0', '3D1'];
        expect(scoreHand({ melds: [meld('K', ['KS0', 'KH0', 'KD0'])], red3: four, hand: [], out: false }).red3).toBe(800);
        expect(scoreHand({ melds: [], red3: four, hand: ['KS0'], out: false })).toMatchObject({ red3: -800, total: -800 - 10 });
        expect(scoreHand({ melds: [], red3: ['3H0'], hand: [], out: false }).red3).toBe(-100);
    });
});

describe('配り方', () => {
    it('各15枚・赤の3は出して引き直し・最初の上札は組にできる札', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const g = makeGame(seed);
            g.players.forEach(p => {
                expect(p.hand.length).toBe(HAND_SIZE);
                expect(p.hand.some(isRed3)).toBe(false);
            });
            const all = [...g.stock, ...g.pile, ...g.players.flatMap(p => [...p.hand, ...p.red3])];
            expect(new Set(all).size).toBe(108);
            expect(all.length).toBe(108);
            const up = g.pile[0];
            expect(isWild(up) || up[0] === '3').toBe(false);
        }
    });

    it('配る人でない人から始まり、ラウンドごとに交代する', () => {
        const g = makeGame(2);
        expect(g.dealer).toBe(1);
        expect(g.turn).toBe(0);
        expect(g.actors()).toEqual([0]);
    });

    it('同じシードなら同じ配り方', () => {
        expect(makeGame(9).players[0].hand).toEqual(makeGame(9).players[0].hand);
        expect(makeGame(9).players[0].hand).not.toEqual(makeGame(10).players[0].hand);
    });
});

describe('引く', () => {
    it('山札から引くと、組を出す段階になる。赤の3は出て、引き直す', () => {
        const g = makeGame(1);
        setup(g, { phase: 'draw', stock: ['4S0', '5S0', '3H0'] });
        const before = g.players[0].hand.length;
        expect(send(g, 0, { type: 'draw' })).toBe(true);
        expect(g.phase).toBe('meld');
        expect(g.players[0].hand.length).toBe(before + 1);
        expect(g.players[0].hand).toContain('5S0');
        expect(g.players[0].red3).toContain('3H0');
        expect(g.events.at(-1)).toMatchObject({ type: 'draw', card: '5S0', reds: ['3H0'] });
    });

    it('自分の番でない・段階が違う操作は断り、状態を変えない', () => {
        const g = makeGame(1);
        const before = JSON.stringify(g.persist());
        expect(send(g, 1, { type: 'draw' })).toBe(false);
        expect(send(g, 0, { type: 'discard', card: g.players[0].hand[0] })).toBe(false);
        expect(send(g, 0, { type: 'meld', groups: [] })).toBe(false);
        expect(send(g, 0, { type: 'proxy' })).toBe(false);
        expect(send(g, 0, null)).toBe(false);
        expect(send(g, 5, { type: 'draw' })).toBe(false);
        expect(JSON.stringify(g.persist())).toBe(before);
    });
});

describe('組を出す', () => {
    const hand = ['KS0', 'KH0', 'KD0', 'AS0', 'AH0', 'AD0', '2S0', '4S0', '5C0', '9H0'];

    it('はじめの組：点が足りなければ断り、足りれば出せる。手札から消える', () => {
        const g = makeGame(1);
        setup(g, { hands: [hand] });
        expect(send(g, 0, { type: 'meld', groups: [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }] })).toBe(false);
        expect(g.lastError).toMatch(/50点以上/);
        expect(send(g, 0, { type: 'meld', groups: [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }, { rank: 'A', cards: ['AS0', 'AH0', 'AD0'] }] })).toBe(true);
        expect(g.players[0].hand).toEqual(sortCards(['2S0', '4S0', '5C0', '9H0']));
        expect(g.players[0].melds.map(m => m.rank)).toEqual(['K', 'A']);
        expect(g.phase).toBe('meld');
    });

    it('持ち点が高いと、はじめの組に必要な点が上がる', () => {
        const g = makeGame(1);
        setup(g, { hands: [hand], scores: [3000, 0] });
        expect(send(g, 0, { type: 'meld', groups: [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }, { rank: 'A', cards: ['AS0', 'AH0', 'AD0'] }] })).toBe(false);
        expect(g.lastError).toMatch(/120点以上/);
    });

    it('すでにある組に足せる（点の条件はなし）', () => {
        const g = makeGame(1);
        setup(g, { hands: [['KS1', '2S0', '4S0', '5C0']], melds: [[KINGS]] });
        expect(send(g, 0, { type: 'meld', groups: [{ rank: 'K', cards: ['KS1', '2S0'] }] })).toBe(true);
        expect(g.players[0].melds[0].cards.length).toBe(5);
    });

    it('カナスタがないと、手札を0枚・1枚にする出し方はできない', () => {
        const g = makeGame(1);
        setup(g, { hands: [['KS1', 'KH1', 'KD1', 'AS1']], melds: [[KINGS, ACES]] });
        expect(send(g, 0, { type: 'meld', groups: [{ rank: 'K', cards: ['KS1', 'KH1', 'KD1'] }] })).toBe(false);
        expect(g.lastError).toMatch(/カナスタ/);
    });

    it('7枚そろえてカナスタにして、手札を出しきると上がる（点を数えて次のラウンドへ）', () => {
        const g = makeGame(1);
        setup(g, {
            hands: [['KS1', 'KH1', 'KD1', 'KC1'], ['4S0', '5S0']], melds: [[['K', ['KS0', 'KH0', 'KD0']], ['A', ['AS0', 'AH0', 'AD0']]], [['9', ['9S0', '9H0', '9D0']]]],
            stock: ['4D0', '5D0', '6D0']
        });
        g.players[0].melds[0].cards.push('KC0', '2S0', '2H0');
        expect(send(g, 0, { type: 'meld', groups: [{ rank: 'K', cards: ['KS1', 'KH1', 'KD1', 'KC1'] }] })).toBe(true);
        const end = g.events.find(e => e.type === 'roundEnd');
        expect(end.out).toBe(0);
        expect(end.detail[0].canasta).toBe(300);   // ワイルド入りのカナスタ
        expect(end.detail[0].out).toBe(OUT_BONUS);
        expect(end.detail[1].hand).toBe(10);
        expect(g.round).toBe(2);       // 次のラウンドが配られた
    });
});

describe('捨てる・上がる', () => {
    it('1枚捨てると、番が交代して、山の上に載る', () => {
        const g = makeGame(1);
        setup(g, { hands: [['KS0', 'KH0', '4S0']], pile: ['9D0'] });
        expect(send(g, 0, { type: 'discard', card: '4S0' })).toBe(true);
        expect(g.pile.at(-1)).toBe('4S0');
        expect(g.turn).toBe(1);
        expect(g.phase).toBe('draw');
        expect(g.thrown[0]).toEqual(['4S0']);
    });

    it('持っていない札は捨てられない', () => {
        const g = makeGame(1);
        setup(g, { hands: [['KS0', 'KH0', '4S0']] });
        expect(send(g, 0, { type: 'discard', card: '5S0' })).toBe(false);
        expect(send(g, 0, { type: 'discard', card: 'ZZ' })).toBe(false);
    });

    it('カナスタがなければ、最後の1枚は捨てられない。あれば上がり', () => {
        const g = makeGame(1);
        setup(g, { hands: [['4S0']], melds: [[KINGS]] });
        expect(send(g, 0, { type: 'discard', card: '4S0' })).toBe(false);
        expect(g.lastError).toMatch(/カナスタ/);
        const h = makeGame(1);
        setup(h, { hands: [['4S0'], ['5S0', '6S0']], melds: [[['K', sevenKings]], [['9', ['9S0', '9H0', '9D0']]]] });
        expect(send(h, 0, { type: 'discard', card: '4S0' })).toBe(true);
        const end = h.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ out: 0 });
        expect(end.detail[0]).toMatchObject({ canasta: 500, out: 100, meld: 70 });
        expect(end.detail[1]).toMatchObject({ hand: 10, meld: 30, total: 20 });
    });
});

describe('山を取る', () => {
    const pile = ['4D0', '5D0', '6D0', '4C0', 'KS0'];

    it('凍結していない：自分の組に上の札を足して、残りの山は手札に入る', () => {
        const g = makeGame(1);
        setup(g, { phase: 'draw', hands: [['AS0', 'AH0', '9S0', '9H0']], melds: [[KINGS]], pile });
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: 'K', cards: [] }] })).toBe(true);
        expect(g.pile).toEqual([]);
        expect(g.players[0].melds[0].cards.length).toBe(4);
        expect(g.players[0].hand.length).toBe(4 + 4);
        expect(g.known[0].sort()).toEqual(['4C0', '4D0', '5D0', '6D0']);
        expect(g.phase).toBe('meld');
    });

    it('まだ組を出していない：ナチュラル2枚と上の札で、はじめの点（50）を満たすなら取れる', () => {
        const g = makeGame(1);
        setup(g, { phase: 'draw', hands: [['KH0', 'KD0', 'AS0', 'AH0', 'AD0', '9S0']], pile });
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: 'K', cards: ['KH0', 'KD0'] }] })).toBe(false);   // 30点では足りない
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: 'K', cards: ['KH0', 'KD0'] }, { rank: 'A', cards: ['AS0', 'AH0', 'AD0'] }] })).toBe(true);
        expect(g.players[0].melds.map(m => m.rank)).toEqual(['K', 'A']);
        expect(g.players[0].hand.length).toBe(1 + 4);
    });

    it('黒の3が上にあると、取れない', () => {
        const g = makeGame(1);
        setup(g, { phase: 'draw', hands: [['KH0', 'KD0']], melds: [[KINGS]], pile: ['4D0', '3S0'] });
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: 'K', cards: [] }] })).toBe(false);
        expect(g.lastError).toMatch(/黒の3|ありません|取る札/);
    });

    it('取ったあとに手札が0・1枚になり、カナスタもなければ断る', () => {
        const g = makeGame(1);
        setup(g, { phase: 'draw', hands: [['KH0', 'KD0']], melds: [[ACES]], pile: ['KS0'] });
        expect(send(g, 0, { type: 'takePile', groups: [{ rank: 'K', cards: ['KH0', 'KD0'] }] })).toBe(false);
        expect(g.lastError).toMatch(/カナスタ/);
    });
});

describe('ラウンドと勝敗', () => {
    it('山札がなくなったら、次の番でラウンドが終わる（上がりのボーナスなし）', () => {
        const g = makeGame(1);
        setup(g, { hands: [['4S0', '5S0', '6S0'], ['7S0', '8S0']], stock: [] });
        expect(send(g, 0, { type: 'discard', card: '4S0' })).toBe(true);
        const end = g.events.find(e => e.type === 'roundEnd');
        expect(end.out).toBe(null);
        expect(end.detail[0].out).toBe(0);
        expect(g.round).toBe(2);
    });

    it('目標の点に着いたら、ゲームが終わる。勝ちは点の多い人', () => {
        const g = makeGame(1, { target: 1500 });
        setup(g, { hands: [['4S0'], ['5S0', '6S0']], melds: [[['K', sevenKings]], []], scores: [1450, 1000] });
        expect(send(g, 0, { type: 'discard', card: '4S0' })).toBe(true);
        expect(g.isOver()).toBe(true);
        expect(g.winners).toEqual([0]);
        expect(g.players[0].score).toBeGreaterThanOrEqual(1500);
        expect(send(g, 1, { type: 'draw' })).toBe(false);
    });

    it('2人とも目標に着いて同点なら、次のラウンドへ', () => {
        const g = makeGame(1, { target: 1500 });
        setup(g, { hands: [['4S0', '6S0'], ['5S0']], scores: [1600, 1600], stock: [] });
        expect(send(g, 0, { type: 'discard', card: '4S0' })).toBe(true);
        // どちらも組がなく、手札は5点ずつ残る：同じ点だけ減って、同点のまま続く
        expect(g.players[0].score).toBe(g.players[1].score);
        expect(g.isOver()).toBe(false);
        expect(g.round).toBe(2);
    });

    it('点の見え方：公開の状態に、組・赤の3・はじめの組に必要な点がある。手札の中身はない', () => {
        const g = makeGame(1);
        const state = g.publicState();
        expect(state.players[0]).toMatchObject({ count: 15, score: 0, minMeld: 50 });
        expect(JSON.stringify(state)).not.toContain('hand');
        expect(state.stockCount).toBe(g.stock.length);
    });
});

describe('記録からの再現', () => {
    it('同じ操作の記録から、同じゲームになる', async () => {
        const { runCpuStep, cpuActors, PROFILES } = await import('../public/js/cpu-player.js');
        const g = makeGame(5, { target: 1500 });
        for (let i = 0; i < 400 && !g.isOver(); i++) runCpuStep(g, cpuActors(g)[0] ?? g.actors()[0], PROFILES.normal);
        const saved = g.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(JSON.stringify(again.players)).toBe(JSON.stringify(g.players));
        expect(again.logs).toEqual(g.logs);
        expect(again.winners).toEqual(g.winners);
    });

    it('記録には、余計な項目を残さない', () => {
        const g = makeGame(1);
        setup(g, { hands: [['KS0', 'KH0', 'KD0', 'AS0', 'AH0', 'AD0', '4S0', '5S0', '6S0']] });
        send(g, 0, { type: 'meld', extra: 'x'.repeat(50), groups: [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'], junk: 1 }, { rank: 'A', cards: ['AS0', 'AH0', 'AD0'], junk: 2 }] });
        expect(g.commands.at(-1).command).toEqual({ type: 'meld', groups: [{ rank: 'K', cards: ['KS0', 'KH0', 'KD0'] }, { rank: 'A', cards: ['AS0', 'AH0', 'AD0'] }] });
    });
});
