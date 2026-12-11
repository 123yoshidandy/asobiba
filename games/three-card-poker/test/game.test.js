import { describe, it, expect } from 'vitest';
import Game, {
    evaluate, compareHands, dealerQualifies, playsByQ64, handName, anteRange, pairPlusMax, betRange,
    CATEGORY, MIN_ANTE, MAX_ANTE, START_CHIPS, COMMAND_FIELDS, ANTE_BONUS, PAIR_PLUS_PAY, DECK
} from '../public/js/game.js';
import { makeGame, dealWith, solo, playToEnd, snapshot } from './helpers.js';

const act = (game, seat, type, extra = {}) => game.applyCommand(seat, { type, ...extra });
const cat = (...cards) => evaluate(cards).category;

describe('役の判定', () => {
    it('6つの役を見分ける', () => {
        expect(cat('9H', '8H', '7H')).toBe(CATEGORY.STRAIGHT_FLUSH);
        expect(cat('7S', '7H', '7D')).toBe(CATEGORY.TRIPS);
        expect(cat('TS', '9H', '8D')).toBe(CATEGORY.STRAIGHT);
        expect(cat('KD', '9D', '4D')).toBe(CATEGORY.FLUSH);
        expect(cat('JS', 'JH', '5D')).toBe(CATEGORY.PAIR);
        expect(cat('5D', 'JS', 'JH')).toBe(CATEGORY.PAIR);   // 並びに関係なく
        expect(cat('AS', '9H', '4D')).toBe(CATEGORY.HIGH);
    });

    it('強さの順は、ストレートフラッシュ > スリーカード > ストレート > フラッシュ > ペア > ハイカード', () => {
        const order = [['9H', '8H', '7H'], ['7S', '7H', '7D'], ['TS', '9H', '8D'], ['KD', '9D', '4D'], ['JS', 'JH', '5D'], ['AS', '9H', '4D']];
        for (let i = 0; i < order.length - 1; i++) {
            expect(compareHands(evaluate(order[i]), evaluate(order[i + 1])), `${order[i]} > ${order[i + 1]}`).toBeGreaterThan(0);
        }
    });

    it('A は、いちばん強い（A K Q）ストレートにも、いちばん弱い（A 2 3）ストレートにも使える。K A 2 は違う', () => {
        expect(cat('AS', 'KH', 'QD')).toBe(CATEGORY.STRAIGHT);
        expect(cat('AS', '2H', '3D')).toBe(CATEGORY.STRAIGHT);
        expect(cat('KS', 'AH', '2D')).toBe(CATEGORY.HIGH);
        expect(cat('QS', 'KH', '2D')).toBe(CATEGORY.HIGH);
        const aceHigh = evaluate(['AS', 'KH', 'QD']);
        const aceLow = evaluate(['AS', '2H', '3D']);
        const king = evaluate(['KS', 'QH', 'JD']);
        const four = evaluate(['2S', '3H', '4D']);
        expect(compareHands(aceHigh, king)).toBeGreaterThan(0);
        expect(compareHands(four, aceLow)).toBeGreaterThan(0);   // A 2 3 は、2 3 4 より弱い
        expect(cat('AS', '2S', '3S')).toBe(CATEGORY.STRAIGHT_FLUSH);
    });

    it('同じ役は、強い数字から比べる。まったく同じなら 0（スートは比べない）', () => {
        const cmp = (a, b) => Math.sign(compareHands(evaluate(a), evaluate(b)));
        expect(cmp(['AS', '5H', '3D'], ['KS', 'QH', '9D'])).toBe(1);
        expect(cmp(['KS', '8H', '3D'], ['KH', '7D', '6C'])).toBe(1);
        expect(cmp(['KS', '8H', '3D'], ['KH', '8D', '2C'])).toBe(1);
        expect(cmp(['KS', '8H', '3D'], ['KH', '8D', '3C'])).toBe(0);
        expect(cmp(['5S', '5H', 'AD'], ['6S', '6H', '2D'])).toBe(-1);   // ペアは、ペアの数字が先
        expect(cmp(['5S', '5H', 'AD'], ['5D', '5C', 'KD'])).toBe(1);    // 同じペアは、残りの札で
        expect(cmp(['AS', '9S', '3S'], ['AH', '9H', '2H'])).toBe(1);    // フラッシュは上から順に
        expect(cmp(['4S', '4H', '4D'], ['3S', '3H', '3C'])).toBe(1);
    });

    it('役の名前', () => {
        expect(handName(['AS', 'KH', 'QD'])).toBe('ストレート');
        expect(handName(['QS', '7H', '3D'])).toBe('Qハイ');
        expect(handName(['QS', 'QH', '3D'], { short: true })).toBe('ペア');
        expect(handName(['9H', '8H', '7H'])).toBe('ストレートフラッシュ');
        expect(handName(['9H', null, '7H'])).toBe('');
    });
});

describe('ディーラーの資格と基本戦略', () => {
    it('ディーラーは、Q ハイ以上（ペア以上か、いちばん強い札が Q・K・A）で資格あり', () => {
        expect(dealerQualifies(['QS', '7H', '3D'])).toBe(true);
        expect(dealerQualifies(['KS', '2H', '3D'])).toBe(true);
        expect(dealerQualifies(['AS', '2H', '4D'])).toBe(true);
        expect(dealerQualifies(['JS', '9H', '8D'])).toBe(false);
        expect(dealerQualifies(['2S', '2H', '3D'])).toBe(true);     // 2 のペアでも資格あり
        expect(dealerQualifies(['9S', '8H', '7D'])).toBe(true);     // ストレート
    });

    it('基本戦略：Q-6-4 以上ならプレイ、それ未満はフォールド', () => {
        expect(playsByQ64(['QS', '6H', '4D'])).toBe(true);
        expect(playsByQ64(['QS', '6H', '3D'])).toBe(false);
        expect(playsByQ64(['QS', '7H', '2D'])).toBe(true);
        expect(playsByQ64(['QS', '5H', '4D'])).toBe(false);
        expect(playsByQ64(['KS', '2H', '3D'])).toBe(true);
        expect(playsByQ64(['JS', 'TH', '9D'])).toBe(true);          // ストレート
        expect(playsByQ64(['JS', '9H', '8D'])).toBe(false);
        expect(playsByQ64(['2S', '2H', '3D'])).toBe(true);          // 低いペアも
    });
});

describe('ベットの範囲', () => {
    it('アンティは、プレイの分も残すので、手持ちの半分まで。最大 200。出せなければ null', () => {
        expect(anteRange(1000)).toEqual({ min: MIN_ANTE, max: MAX_ANTE });
        expect(anteRange(300)).toEqual({ min: MIN_ANTE, max: 150 });
        expect(anteRange(25)).toEqual({ min: MIN_ANTE, max: 12 });
        expect(anteRange(19)).toBe(null);
        expect(pairPlusMax(1000, 100)).toBe(100);
        expect(pairPlusMax(300, 100)).toBe(100);
        expect(pairPlusMax(300, 140)).toBe(20);
        expect(pairPlusMax(100, 50)).toBe(0);
        expect(betRange(100)).toEqual({ min: 10, max: 50, pairMax: 80 });
    });

    it('はじめは全員がベット待ち。範囲の外・小数・二重のベットは断り、状態を変えない', () => {
        const game = makeGame(1, {}, 3);
        expect(game.phase).toBe('bet');
        expect(game.players.map(p => p.chips)).toEqual([START_CHIPS, START_CHIPS, START_CHIPS]);
        expect(game.legalFor(0).bet).toMatchObject({ min: MIN_ANTE, max: MAX_ANTE });
        const before = snapshot(game);
        for (const ante of [0, 5, 201, 12.5, -10, '50', null]) expect(act(game, 0, 'bet', { ante })).toBe(false);
        for (const pairPlus of [5, 101, -10, 15.5, '10']) expect(act(game, 0, 'bet', { ante: 50, pairPlus })).toBe(false);
        expect(act(game, 0, 'play')).toBe(false);
        expect(act(game, 0, 'next')).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(act(game, 0, 'bet', { ante: 50 })).toBe(true);
        expect(game.players[0].chips).toBe(950);
        expect(act(game, 0, 'bet', { ante: 50 })).toBe(false);
        expect(game.lastError).toBe('ベット済みです');
    });

    it('アンティとペアプラスとプレイの合計が手持ちを超えるベットは断る', () => {
        const game = new Game([{ name: 'a' }], { seed: 1, startChips: 100 });
        expect(act(game, 0, 'bet', { ante: 60 })).toBe(false);
        expect(act(game, 0, 'bet', { ante: 40, pairPlus: 30 })).toBe(false);   // 80 + 30 > 100
        expect(act(game, 0, 'bet', { ante: 40, pairPlus: 20 })).toBe(true);
        expect(game.players[0].chips).toBe(40);
        expect(act(game, 0, 'play')).toBe(true);                                // プレイの 40 が残っている
        expect(game.players[0].chips).toBe(0);
    });

    it('全員がベットしたら、3枚ずつ配る。山札は52枚で、ラウンドごとに切り直す', () => {
        const game = makeGame(3, {}, 3);
        expect(game.deck).toHaveLength(52);
        expect(new Set(game.deck)).toEqual(new Set(DECK));
        [0, 1].forEach(seat => act(game, seat, 'bet', { ante: 20 }));
        expect(game.phase).toBe('bet');
        expect(game.players[0].hand.cards).toEqual([]);
        act(game, 2, 'bet', { ante: 20 });
        expect(game.phase).toBe('decide');
        expect(game.players.every(p => p.hand.cards.length === 3)).toBe(true);
        expect(game.dealer).toHaveLength(3);
        expect(game.deck).toHaveLength(52 - 12);
        const all = [...game.players.flatMap(p => p.hand.cards), ...game.dealer];
        expect(new Set(all).size).toBe(12);
    });
});

describe('プレイ・フォールドと勝負', () => {
    const KING_PAIR = ['KS', 'KH', '4D'];
    const QUEEN_HIGH = ['QS', '9H', '2D'];

    it('勝つと、アンティもプレイも等倍で払われる', () => {
        const game = solo(KING_PAIR, QUEEN_HIGH);
        expect(game.phase).toBe('decide');
        expect(game.players[0].chips).toBe(950);
        expect(act(game, 0, 'play')).toBe(true);
        expect(game.phase).toBe('result');
        const hand = game.players[0].hand;
        expect(hand).toMatchObject({ outcome: 'win', net: 100, bonus: 0, pairPlusNet: 0 });
        expect(game.players[0].chips).toBe(1100);
    });

    it('負けると、アンティもプレイも失う', () => {
        const game = solo(['QD', '8H', '5C'], ['KS', 'KH', '2D']);
        act(game, 0, 'play');
        expect(game.players[0].hand).toMatchObject({ outcome: 'lose', net: -100 });
        expect(game.players[0].chips).toBe(900);
    });

    it('同じ強さなら引き分けで、どちらも戻る（スートは関係しない）', () => {
        const game = solo(['KS', '8H', '3D'], ['KH', '8D', '3C']);
        act(game, 0, 'play');
        expect(game.players[0].hand).toMatchObject({ outcome: 'push', net: 0 });
        expect(game.players[0].chips).toBe(1000);
    });

    it('ディーラーが資格なし（Q ハイに届かない）なら、アンティは等倍で勝ち、プレイは戻る', () => {
        const game = solo(['KS', '4H', '2C'], ['JS', '9H', '2D']);
        act(game, 0, 'play');
        expect(game.players[0].hand).toMatchObject({ outcome: 'noqualify', net: 50 });
        expect(game.players[0].chips).toBe(1050);
        expect(game.dealer).toEqual(['JS', '9H', '2D']);
        expect(game.fullState().dealer.qualifies).toBe(false);
    });

    it('資格なしでも、フォールドしたらアンティは取られる', () => {
        const game = solo(['KS', '4H', '2C'], ['JS', '9H', '2D']);
        act(game, 0, 'fold');
        expect(game.players[0].hand).toMatchObject({ outcome: 'fold', net: -50 });
        expect(game.players[0].chips).toBe(950);
    });

    it('アンティボーナス：プレイすれば、ディーラーに負けても払われる（ストレート 1・スリーカード 4・ストレートフラッシュ 5）', () => {
        expect([ANTE_BONUS[CATEGORY.STRAIGHT], ANTE_BONUS[CATEGORY.TRIPS], ANTE_BONUS[CATEGORY.STRAIGHT_FLUSH]]).toEqual([1, 4, 5]);
        const lose = solo(['9S', '8H', '7D'], ['2S', '2H', '2D']);   // ストレートが、スリーカードに負ける
        act(lose, 0, 'play');
        expect(lose.players[0].hand).toMatchObject({ outcome: 'lose', bonus: 50, net: -50 });
        const trips = solo(['7S', '7H', '7D'], ['KS', 'KH', '2D']);
        act(trips, 0, 'play');
        expect(trips.players[0].hand).toMatchObject({ outcome: 'win', bonus: 200, net: 300 });
        const flush = solo(['9H', '8H', '7H'], ['AS', 'KH', 'QD']);   // ストレートフラッシュ。ストレートに勝つ
        act(flush, 0, 'play');
        expect(flush.players[0].hand).toMatchObject({ outcome: 'win', bonus: 250, net: 350 });
        const fold = solo(['9S', '8H', '7D'], ['2S', '2H', '2D']);
        act(fold, 0, 'fold');
        expect(fold.players[0].hand).toMatchObject({ outcome: 'fold', bonus: 0, net: -50 });   // フォールドにボーナスはない
    });

    it('ペアプラス：フォールドしても、自分の3枚の役だけで決まる', () => {
        expect(PAIR_PLUS_PAY).toEqual([0, 1, 4, 6, 30, 40]);
        const fold = solo(KING_PAIR, QUEEN_HIGH, { pairPlus: 20 });
        expect(fold.players[0].chips).toBe(930);
        act(fold, 0, 'fold');
        expect(fold.players[0].hand).toMatchObject({ outcome: 'fold', pairPlusNet: 20, net: -30 });
        expect(fold.players[0].chips).toBe(970);
        const high = solo(['AS', '9H', '4D'], QUEEN_HIGH, { pairPlus: 20 });
        act(high, 0, 'fold');
        expect(high.players[0].hand).toMatchObject({ pairPlusNet: -20, net: -70 });
        // 払いの表（10 をかけたとき）
        const cases = [[['KS', 'KH', '4D'], 10], [['KD', '9D', '4D'], 40], [['TS', '9H', '8D'], 60], [['7S', '7H', '7D'], 300], [['9H', '8H', '7H'], 400]];
        for (const [cards, gain] of cases) {
            const game = solo(cards, QUEEN_HIGH, { pairPlus: 10 });
            act(game, 0, 'fold');
            expect(game.players[0].hand.pairPlusNet, cards.join('')).toBe(gain);
        }
    });

    it('全部まとめて：プレイして勝ち、ボーナスとペアプラスも当たったときの合計と、チップの増減が合う', () => {
        const game = solo(['TS', '9H', '8D'], QUEEN_HIGH, { ante: 100, pairPlus: 10 });
        act(game, 0, 'play');
        const hand = game.players[0].hand;
        // 主：+200、ボーナス：+100（ストレート 1倍）、ペアプラス：+60（6倍）
        expect(hand).toMatchObject({ outcome: 'win', mainNet: 200, bonus: 100, pairPlusNet: 60, net: 360 });
        expect(game.players[0].chips).toBe(1360);
    });

    it('選ぶのは全員が同時。全員が選ぶまで勝負にならず、選び直せない', () => {
        const game = makeGame(1, {}, 2);
        dealWith(game, [KING_PAIR, ['3S', '4H', '6D']], QUEEN_HIGH);
        expect(game.phase).toBe('decide');
        expect(game.actors()).toEqual([0, 1]);
        expect(act(game, 1, 'fold')).toBe(true);
        expect(game.phase).toBe('decide');
        expect(game.actors()).toEqual([0]);
        expect(act(game, 1, 'play')).toBe(false);
        expect(game.lastError).toBe('もう選んでいます');
        expect(act(game, 0, 'play')).toBe(true);
        expect(game.phase).toBe('result');
        expect(game.showdown).toBe(true);
    });

    it('次へを全員が押すと、次のラウンド（山札は切り直し、ベット待ち）', () => {
        const game = makeGame(1, {}, 2);
        dealWith(game, [KING_PAIR, KING_PAIR.map(c => c)], QUEEN_HIGH);
        // 同じ札は配れないので、2席目だけ別の札にして作り直す
        const g = makeGame(1, {}, 2);
        dealWith(g, [KING_PAIR, ['3S', '4H', '6D']], QUEEN_HIGH);
        act(g, 0, 'play');
        act(g, 1, 'fold');
        expect(g.phase).toBe('result');
        expect(g.legalFor(0).next).toBe(true);
        act(g, 0, 'next');
        expect(g.phase).toBe('result');
        expect(act(g, 0, 'next')).toBe(false);
        act(g, 1, 'next');
        expect(g.phase).toBe('bet');
        expect(g.round).toBe(2);
        expect(g.deck).toHaveLength(52);
        expect(g.dealer).toEqual([]);
        expect(g.players.every(p => p.hand === null)).toBe(true);
        expect(game.phase).toBe('decide');
    });
});

describe('時間切れ', () => {
    it('ベット：していない席は前回と同じアンティ（ペアプラスなし）。選択：Q-6-4 以上ならプレイ、それ未満はフォールド', () => {
        const game = makeGame(1, {}, 3);
        act(game, 0, 'bet', { ante: 70, pairPlus: 10 });
        expect(game.applyCommand(null, { type: 'timeup' }, 100)).toBe(true);
        expect(game.players.map(p => p.hand.ante)).toEqual([70, 10, 10]);   // 初回の席は最小
        expect(game.players.map(p => p.hand.pairPlus)).toEqual([10, 0, 0]);
        expect(game.phase).toBe('decide');
        game.players[0].hand.cards = ['QS', '6H', '4D'];
        game.players[1].hand.cards = ['QS', '6H', '3D'];
        game.players[2].hand.cards = ['2S', '2H', '3D'];
        expect(game.applyCommand(null, { type: 'timeup' }, 200)).toBe(true);
        expect(game.players.map(p => p.hand.decision)).toEqual(['play', 'fold', 'play']);
        expect(game.phase).toBe('result');
        expect(game.applyCommand(null, { type: 'timeup' }, 300)).toBe(true);   // 結果：次のラウンドへ
        expect(game.phase).toBe('bet');
        expect(game.round).toBe(2);
    });

    it('端末（席のある人）は時間切れを送れない。送るものがなければ false', () => {
        const game = makeGame(1, {}, 2);
        expect(act(game, 0, 'timeup')).toBe(false);
        expect(game.applyCommand(null, { type: 'timeup' })).toBe(true);
        expect(game.applyCommand(null, { type: 'bet', ante: 10 })).toBe(false);
        expect(COMMAND_FIELDS.timeup).toEqual([]);
    });
});

describe('終わり方', () => {
    it('決めた回数で終わる。席が1つなら、初めより増えれば勝ち', () => {
        const game = solo(['KS', 'KH', '4D'], ['QS', '9H', '2D'], { options: { rounds: 1 } });
        act(game, 0, 'play');
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.result.standings).toEqual([{ seat: 0, rank: 1, chips: 1100 }]);
        const loser = solo(['QD', '8H', '5C'], ['KS', 'KH', '2D'], { options: { rounds: 1 } });
        act(loser, 0, 'play');
        expect(loser.isOver()).toBe(true);
        expect(loser.winners).toEqual([]);
        const even = solo(['KS', '8H', '3D'], ['KH', '8D', '3C'], { options: { rounds: 1 } });
        act(even, 0, 'play');
        expect(even.winners).toEqual([]);
        expect(act(even, 0, 'next')).toBe(false);   // 終わったゲームは受け付けない
        expect(even.lastError).toBe('ゲームは終わっています');
    });

    it('席が2つ以上なら、チップがいちばん多い席が勝ち。同じ額は同順位', () => {
        const game = makeGame(1, { rounds: 1 }, 3);
        dealWith(game, [['KS', 'KH', '4D'], ['QD', '8H', '5C'], ['3S', '4H', '6D']], ['QS', '9H', '2D']);
        act(game, 0, 'play');
        act(game, 1, 'play');
        act(game, 2, 'fold');
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.chips)).toEqual([1100, 900, 950]);
        expect(game.winners).toEqual([0]);
        expect(game.ranking()).toEqual([{ seat: 0, rank: 1, chips: 1100 }, { seat: 2, rank: 2, chips: 950 }, { seat: 1, rank: 3, chips: 900 }]);
        const tie = makeGame(1, { rounds: 1 }, 2);
        dealWith(tie, [['KS', '8H', '3D'], ['KH', '8D', '3C']], ['QS', '9H', '2D']);
        act(tie, 0, 'fold');
        act(tie, 1, 'fold');
        expect(tie.winners).toEqual([0, 1]);
    });

    it('チップがアンティを出せないほど少なくなった席は座って見る。人間の席がすべてなくなったら終わる', () => {
        const game = new Game([{ name: 'a' }, { name: 'b', isCPU: true }], { seed: 1, startChips: 40, rounds: 20 });
        dealWith(game, [['QD', '8H', '5C'], ['QD', '8H', '5C'].map((c, i) => ['KC', '9C', '3S'][i])], ['KS', 'KH', '2D'], 20);
        act(game, 0, 'play');
        act(game, 1, 'play');
        expect(game.players.map(p => p.chips)).toEqual([0, 0]);
        expect(game.players.map(p => p.status)).toEqual(['broke', 'broke']);
        expect(game.isOver()).toBe(true);
    });

    it('CPU の席だけがなくなっても、人間が残れば続く。なくなった席は次のラウンドを待たない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b', isCPU: true }], { seed: 1, startChips: 40, rounds: 20 });
        dealWith(game, [['KS', 'KH', '4D'], ['QD', '8H', '5C']], ['QS', '9H', '2D'], 20);
        act(game, 0, 'play');
        act(game, 1, 'play');
        expect(game.players.map(p => p.status)).toEqual(['seated', 'broke']);
        expect(game.phase).toBe('result');
        expect(game.players[1].ready).toBe(true);
        act(game, 0, 'next');
        expect(game.phase).toBe('bet');
        expect(game.legalFor(1).bet).toBe(null);
        expect(game.actors()).toEqual([0]);
    });
});

describe('全体', () => {
    it('どんな席数でも、最後まで進み、チップの合計がつじつまが合う', () => {
        for (const count of [1, 2, 3, 5]) {
            const game = playToEnd(makeGame(40 + count, { rounds: 10 }, count), ['easy', 'normal', 'strong', 'random', 'normal']);
            expect(game.isOver()).toBe(true);
            expect(game.players.every(p => p.chips >= 0 && Number.isInteger(p.chips))).toBe(true);
            expect(game.result.standings).toHaveLength(count);
        }
    });
});
