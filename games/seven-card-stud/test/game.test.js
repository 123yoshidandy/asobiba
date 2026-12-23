import { describe, it, expect } from 'vitest';
import Game, {
    DECK, ANTE, BRING_IN, BET_UNITS, MAX_RAISES, START_CHIPS, evaluate, evaluateBest, bestFive, splitPots, splitResult, normalizeHands,
    upScore, bringInKey, unitOf, HAND_NAMES
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom, shuffle } from '../public/js/random.js';
import { players, makeGame, stack, run, passRound, playToEnd, totalChips, TOTAL, snapshot } from './helpers.js';

const cards = (text) => text.split(' ');
const category = (text) => evaluate(cards(text)).category;
const best = (text) => evaluateBest(cards(text));

describe('役の判定', () => {
    it('10種類の役を見分ける', () => {
        const ladder = ['AS JD 8C 5H 3D', 'TS TH 7D 4C 2S', 'JS JD 5C 5H AD', '8S 8H 8D KC 3S', '5S 6D 7C 8H 9S', '2D 7D 9D JD KD', 'QS QH QD 4C 4S', '9S 9H 9D 9C KD', '5H 6H 7H 8H 9H', 'TS JS QS KS AS'];
        ladder.forEach((hand, i) => {
            expect(category(hand), hand).toBe(i);
            expect(evaluate(cards(hand)).name).toBe(HAND_NAMES[i]);
        });
        const scores = ladder.map(hand => evaluate(cards(hand)).score);
        scores.slice(1).forEach((s, i) => expect(s).toBeGreaterThan(scores[i]));
    });

    it('A-2-3-4-5 はストレート（5が最高）。A から K へ回り込むものは、ストレートではない', () => {
        expect(category('AS 2D 3C 4H 5S')).toBe(4);
        expect(evaluate(cards('AS 2D 3C 4H 5S')).score).toBeLessThan(evaluate(cards('2S 3D 4C 5H 6S')).score);
        expect(category('AH 2H 3H 4H 5H')).toBe(8);
        expect(category('KS AD 2C 3H 4S')).toBe(0);
        expect(category('AS KD QC JH 9S')).toBe(0);
    });

    it('同じ役は、決め手の数字・キッカーの順に比べる。スートは関係ない', () => {
        const score = (text) => evaluate(cards(text)).score;
        expect(score('KS KD 5C 4H 3S')).toBeGreaterThan(score('QS QD AC KH JS'));
        expect(score('KS KD 5C 4H 3S')).toBeGreaterThan(score('KC KH 5S 4D 2S'));
        expect(score('KS KD 5C 4H 3S')).toBe(score('KC KH 5S 4D 3C'));
        expect(score('AS AD KC KH 2S')).toBeGreaterThan(score('KS KD QC QH AS'));
    });

    it('5枚でなければ投げる', () => {
        expect(() => evaluate(cards('AS KD QC JH'))).toThrow('5枚');
        expect(() => bestFive(cards('AS KD QC JH'))).toThrow();
    });
});

describe('7枚からの役の判定', () => {
    it('いちばん強い5枚で決める', () => {
        expect(best('AS KS QS JS TS 2D 3C').category).toBe(9);
        expect(best('5H 6H 7H 8H 9H 9S 9D').category).toBe(8);   // ストレートフラッシュは、フォーカード・フルハウスより強い
        expect(best('9H 9D 9C 9S KD KC 2S')).toMatchObject({ category: 7, tiebreak: [9, 13] });
        expect(best('QS QH QD 4C 4S 4D 2S')).toMatchObject({ category: 6, tiebreak: [12, 4] }); // スリーカードが2組：片方がペアの代わり
        expect(best('2H 5H 9H JH KH 3H 7C')).toMatchObject({ category: 5, tiebreak: [13, 11, 9, 5, 3] }); // 6枚のフラッシュは上の5枚
        expect(best('AH KH 9H 4H 2H 3S 5D').category).toBe(5);   // フラッシュとストレートがあるなら、フラッシュ
        expect(best('3S 4D 5C 6H 7S 7D KC')).toMatchObject({ category: 4, tiebreak: [7] });
        expect(best('2S 3D 4C 5H 6S 7D 9C')).toMatchObject({ category: 4, tiebreak: [7] });  // 6つ続くときは、いちばん上
        expect(best('AS 2D 3C 4H 5S KD 9C')).toMatchObject({ category: 4, tiebreak: [5] });
        expect(best('KS KD 9C 9H 4S 4D 2C')).toMatchObject({ category: 2, tiebreak: [13, 9, 4] });  // 3組のペアは、上の2組＋残りの最高の札
        expect(best('AS AD 9C 7H 5S 3D 2C')).toMatchObject({ category: 1, tiebreak: [14, 9, 7, 5] });
        expect(best('AS JD 9C 7H 5S 3D 2C')).toMatchObject({ category: 0, tiebreak: [14, 11, 9, 7, 5] });
    });

    it('5枚未満は、ペアなどだけを見る', () => {
        expect(evaluateBest(cards('KS KD 4C'))).toMatchObject({ category: 1, tiebreak: [13, 4] });
        expect(evaluateBest(cards('KS KD KC 4C')).category).toBe(3);
        expect(evaluateBest(cards('AS 9D')).category).toBe(0);
    });

    it('総当たりの判定（evaluate）と、5〜7枚のどの手でも一致する', () => {
        const random = createRandom(7);
        const seen = new Set();
        for (let i = 0; i < 3000; i++) {
            const hand = shuffle([...DECK], random).slice(0, 5 + (i % 3));
            const fast = evaluateBest(hand);
            const slow = bestFive(hand).ev;
            seen.add(slow.category);
            expect(fast.score, hand.join(' ')).toBe(slow.score);
            expect(fast.category).toBe(slow.category);
        }
        expect(seen.size).toBeGreaterThanOrEqual(7);
    });

    it('見せる5枚（bestFive）は、7枚の中の5枚で、役を作る', () => {
        const hand = cards('KS KD 4C 4H 9S 2D 7C');
        const five = bestFive(hand);
        expect(five.cards).toHaveLength(5);
        five.cards.forEach(card => expect(hand).toContain(card));
        expect(five.ev.score).toBe(evaluateBest(hand).score);
        expect(five.cards).toEqual(expect.arrayContaining(['KS', 'KD', '4C', '4H', '9S']));
    });
});

describe('表の札・ブリング・イン', () => {
    it('表の札の組み合わせは、フォーカード・スリーカード・ツーペア・ペア・ハイカードの順に強い。ストレート・フラッシュは見ない', () => {
        const order = ['KS KD KC KH', 'QS QD QC', 'AS AD KC KH', 'JS JD 4C', 'AS KD QC JH'];
        const scores = order.map(text => upScore(cards(text)));
        scores.slice(1).forEach((s, i) => expect(s).toBeLessThan(scores[i]));
        expect(upScore(cards('5S 5D'))).toBeGreaterThan(upScore(cards('4S 4D AC')));
        expect(upScore(cards('AS 9D'))).toBeGreaterThan(upScore(cards('KS QD')));
        expect(upScore(cards('2S 3S 4S 5S'))).toBeLessThan(upScore(cards('2D 2H')));
    });

    it('ブリング・インの札は、数字の低い順。同じ数字ならクラブ・ダイヤ・ハート・スペード。A は高い', () => {
        const sorted = ['KS', '2S', 'AC', '2C', '2H', '2D'].sort((a, b) => bringInKey(a) - bringInKey(b));
        expect(sorted).toEqual(['2C', '2D', '2H', '2S', 'KS', 'AC']);
    });

    it('そのストリートのベットの単位：3rd・4th は小さい額、5th 以降は大きい額', () => {
        expect([3, 4, 5, 6, 7].map(unitOf)).toEqual([BET_UNITS[0], BET_UNITS[0], BET_UNITS[1], BET_UNITS[1], BET_UNITS[1]]);
        expect(BET_UNITS[0]).toBeLessThan(BET_UNITS[1]);
    });
});

describe('ポットの分け方', () => {
    it('オールインの人がいると、出した額ごとにポットを分ける', () => {
        const pots = splitPots([{ id: 0, total: 30, inHand: true }, { id: 1, total: 60, inHand: true }, { id: 2, total: 100, inHand: true }]);
        expect(pots).toEqual([{ amount: 90, eligible: [0, 1, 2] }, { amount: 60, eligible: [1, 2] }, { amount: 40, eligible: [2] }]);
    });

    it('降りた人が出した分は、ポットに入る（取れるのは残った人だけ）', () => {
        const pots = splitPots([{ id: 0, total: 60, inHand: true }, { id: 1, total: 60, inHand: true }, { id: 2, total: 40, inHand: false }]);
        expect(pots).toEqual([{ amount: 160, eligible: [0, 1] }]);
    });
});

describe('配る', () => {
    it('2〜5人。全員にアンテを取り、伏せ2枚・表1枚を配る。札は重ならない', () => {
        for (const count of [2, 3, 4, 5]) {
            const game = makeGame(5, {}, count);
            expect(game.handNo).toBe(1);
            const all = [...game.deck];
            game.players.forEach(p => {
                expect(p.down).toHaveLength(2);
                expect(p.up).toHaveLength(1);
                all.push(...p.down, ...p.up);
                expect(p.total).toBeGreaterThanOrEqual(ANTE);
            });
            expect(all).toHaveLength(52);
            expect(new Set(all).size).toBe(52);
            expect(game.street).toBe(3);
            expect(game.pot()).toBe(count * ANTE + BRING_IN);
            expect(totalChips(game)).toBe(TOTAL(count));
        }
    });

    it('人数は2〜5人', () => {
        expect(() => new Game(players(1))).toThrow('人数');
        expect(() => new Game(players(6))).toThrow('人数');
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11, {}, 4))).toBe(snapshot(makeGame(11, {}, 4)));
        expect(snapshot(makeGame(11, {}, 4))).not.toBe(snapshot(makeGame(12, {}, 4)));
    });

    it('ハンド数は10・20・30。ほかの値は10', () => {
        expect([10, 20, 30, 7, 'x', undefined].map(normalizeHands)).toEqual([10, 20, 30, 10, 10, 10]);
        expect(makeGame(1, { hands: 30 }).options.hands).toBe(30);
    });
});

// 3人。親は0（左隣から 1→2→0）。3rd の表の札は 0：K、1：5♥、2：5♣ なので、ブリング・インは5♣の席2
const THREE = [
    ['AD', '2D', 'KS', 'KC', '3H', '6D', '8S'],
    ['9C', '9H', '5H', '7S', 'JD', '2H', '4D'],
    ['TC', 'TD', '5C', 'QS', '8D', '3S', '6C']
];
const three = () => stack(makeGame(3, {}, 3), { dealer: 0, cards: THREE });

describe('ブリング・イン', () => {
    it('表の札がいちばん低い人が、強制でブリング・インを出す。同じ数字ならスートの弱い席', () => {
        const game = three();
        expect(game.players[2].street).toBe(BRING_IN);
        expect(game.players[2].total).toBe(ANTE + BRING_IN);
        expect(game.current).toBe(BRING_IN);
        expect(game.pot()).toBe(3 * ANTE + BRING_IN);
        expect(game.events.at(-1)).toMatchObject({ type: 'bringin', seat: 2, amount: BRING_IN, card: '5C' });
    });

    it('A は高い札として数える', () => {
        const game = stack(makeGame(4, {}, 2), { dealer: 1, cards: [['3D', '4D', 'AC', 'KC', '9H', '6D', '8S'], ['9C', 'TH', '2S', '7S', 'JD', '2H', '4H']] });
        expect(game.events.at(-1)).toMatchObject({ type: 'bringin', seat: 1 });
    });

    it('次に動くのは、ブリング・インの左隣。ブリング・インの人は、最後にもう一度、番が回ってくる', () => {
        const game = three();
        expect(game.turn).toBe(0);
        run(game, [[0, 'call'], [1, 'call']]);
        expect(game.street).toBe(3);
        expect(game.turn).toBe(2);
        // 自分の番では、チェックか、差額でベット（単位まで上げる）ができる
        expect(game.legalFor(2)).toMatchObject({ fold: false, check: true, call: null, bet: BET_UNITS[0] - BRING_IN, raise: null });
    });

    it('ブリング・インの人が上げると、ほかの人はもう一度応える', () => {
        const game = three();
        run(game, [[0, 'call'], [1, 'call'], [2, 'bet']]);
        expect(game.current).toBe(BET_UNITS[0]);
        expect(game.players[2].street).toBe(BET_UNITS[0]);
        expect(game.turn).toBe(0);
        expect(game.legalFor(0)).toMatchObject({ call: BET_UNITS[0] - BRING_IN, raise: BET_UNITS[0] + (BET_UNITS[0] - BRING_IN), bet: null });
    });

    it('チップがブリング・インに足りない人は、あるだけ出してオールインになる', () => {
        const game = stack(makeGame(6, {}, 3), { dealer: 0, cards: THREE, chips: [undefined, undefined, 4] });
        expect(game.players[2]).toMatchObject({ street: 4, allIn: true, chips: 0 });
        expect(game.current).toBe(BRING_IN);
    });
});

describe('ベット', () => {
    it('3rd のはじめは、フォールド・コール・ベットができる。チェックとレイズはできない', () => {
        const game = three();
        expect(game.legalFor(0)).toMatchObject({ fold: true, check: false, call: BRING_IN, bet: BET_UNITS[0], raise: null });
        expect(game.legalFor(1)).toMatchObject({ fold: false, check: false, call: null, bet: null, raise: null }); // 手番でない
    });

    it('手番でない人・できない操作は断り、状態を変えない', () => {
        const game = three();
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'call' })).toBe(false);
        expect(game.applyCommand(0, { type: 'check' })).toBe(false);   // ブリング・インに応える必要がある
        expect(game.applyCommand(0, { type: 'raise' })).toBe(false);   // まだベットがない
        expect(game.applyCommand(0, { type: 'draw', cards: [] })).toBe(false);
        expect(game.applyCommand(0, { type: 'cheat' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'call' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.lastError).toBe('参加していません');
    });

    it(`ベット、レイズは${MAX_RAISES}回まで。そのあとは、コールかフォールドだけ`, () => {
        const game = three();
        run(game, [[0, 'bet']]);
        expect(game.current).toBe(BET_UNITS[0]);
        expect(game.legalFor(1)).toMatchObject({ call: BET_UNITS[0], raise: 2 * BET_UNITS[0], bet: null, fold: true });
        run(game, [[1, 'raise'], [2, 'raise'], [0, 'raise']]);
        expect(game.current).toBe(BET_UNITS[0] * (1 + MAX_RAISES));
        expect(game.raises).toBe(MAX_RAISES);
        const legal = game.legalFor(1);
        expect(legal.raise).toBe(null);
        expect(legal.call).toBe(game.current - game.players[1].street);
        expect(game.applyCommand(1, { type: 'raise' })).toBe(false);
        expect(game.lastError).toBe(`レイズは${MAX_RAISES}回までです`);
    });

    it('コールすると、次のストリートに進む。降りた人は、そのあと動かない', () => {
        const game = three();
        run(game, [[0, 'fold'], [1, 'call'], [2, 'check']]);
        expect(game.players[0].inHand).toBe(false);
        expect(game.street).toBe(4);
        expect(game.players[0].up).toHaveLength(1);   // 降りた人には、もう配らない
        expect(game.players[1].up).toHaveLength(2);
    });

    it('チップが足りないときは、あるだけでコール（オールイン）。ベット・レイズはできない', () => {
        const game = stack(makeGame(7, {}, 3), { dealer: 0, cards: THREE, chips: [8, undefined, undefined] });
        expect(game.legalFor(0)).toMatchObject({ call: 8, bet: null, raise: null, fold: true });
        run(game, [[0, 'call']]);
        expect(game.players[0]).toMatchObject({ allIn: true, chips: 0 });
        expect(game.players[0].street).toBe(8);
    });

    it('ベットが出たあとに、動けない（オールイン）人しか残らなければ、ベットは終わる', () => {
        const game = stack(makeGame(8, {}, 3), { dealer: 0, cards: THREE, chips: [undefined, 3, 3] });
        // 席2のブリング・インは3枚だけ（オールイン）。席1もオールインでコールするしかない
        expect(game.players[2].allIn).toBe(true);
        run(game, [[0, 'bet']]);
        expect(game.turn).toBe(1);
        run(game, [[1, 'call']]);
        expect(game.players[1].allIn).toBe(true);
        expect(game.turn).not.toBe(0);  // 席0にベットに応える人はいない：ベットは終わって、先へ進む
    });

    it('みんなが降りたら、残った1人がポットを取る。伏せ札は開かない', () => {
        const game = three();
        const pot = 3 * ANTE + BET_UNITS[0] + BRING_IN;
        run(game, [[0, 'bet'], [1, 'fold'], [2, 'fold']]);
        const win = game.events.find(e => e.type === 'win');
        expect(win).toMatchObject({ seat: 0, amount: pot });
        expect(game.lastHand).toMatchObject({ kind: 'win', winners: [0], shown: [] });
        expect(game.events.some(e => e.type === 'showdown')).toBe(false);
        expect(game.handNo).toBe(2);
        expect(game.players[0].chips + game.players[1].chips + game.players[2].chips + game.pot()).toBe(TOTAL(3));
    });
});

describe('ストリートの進み方', () => {
    it('4th・5th・6th は表向きに1枚ずつ、7th は伏せて配る', () => {
        const game = three();
        passRound(game);
        expect(game.street).toBe(4);
        expect(game.players.map(p => p.up)).toEqual([['KS', 'KC'], ['5H', '7S'], ['5C', 'QS']]);
        passRound(game);
        expect(game.street).toBe(5);
        expect(game.players.map(p => p.up.length)).toEqual([3, 3, 3]);
        passRound(game);
        expect(game.street).toBe(6);
        passRound(game);
        expect(game.street).toBe(7);
        expect(game.players.map(p => p.up.length)).toEqual([4, 4, 4]);
        expect(game.players.map(p => p.down)).toEqual([['AD', '2D', '8S'], ['9C', '9H', '4D'], ['TC', 'TD', '6C']]);
        const streets = game.events.filter(e => e.type === 'street');
        expect(streets.map(e => [e.street, e.faceUp])).toEqual([[4, true], [5, true], [6, true], [7, false]]);
    });

    it('ベットの単位は、3rd・4th が小さく、5th 以降が大きい', () => {
        const game = three();
        expect(game.unit).toBe(BET_UNITS[0]);
        passRound(game);
        expect(game.unit).toBe(BET_UNITS[0]);
        passRound(game);
        expect(game.unit).toBe(BET_UNITS[1]);
        expect(game.legalFor(game.turn).bet).toBe(BET_UNITS[1]);
        passRound(game);
        passRound(game);
        expect(game.unit).toBe(BET_UNITS[1]);
    });

    it('4th 以降に最初に動くのは、表の札の組み合わせがいちばん強い人（K のペア）', () => {
        const game = three();
        passRound(game);
        expect(game.turn).toBe(0);
        expect(game.events.at(-1)).toMatchObject({ type: 'first', seat: 0 });
        passRound(game);
        expect(game.turn).toBe(0);
    });

    it('表の札が同じ強さなら、親の左隣に近い人から', () => {
        const cards = [
            ['AD', '2D', '2S', '3H', '4H', '6D', '8S'],
            ['9C', '9H', '5H', '7S', 'JD', '2H', '4D'],
            ['TC', 'TD', '5C', '7D', '8D', '3S', '6C']
        ];
        const first = (dealer) => {
            const game = stack(makeGame(9, {}, 3), { dealer, cards });
            passRound(game);
            expect(game.street).toBe(4);
            expect(upScore(game.players[1].up)).toBe(upScore(game.players[2].up));
            return game.turn;
        };
        expect(first(0)).toBe(1);
        expect(first(1)).toBe(2);
    });

    it('動ける人が2人に満たないときは、ベットを飛ばして、最後まで配る', () => {
        const game = stack(makeGame(10, {}, 3), {
            dealer: 0, chips: [undefined, 0, 0],
            cards: [['AD', '2D', 'KS', 'KC', '3H', '6D', '8S'], ['9C', '9H', '5H', '7S', 'JD', '2H', '4D'], ['TC', 'TD', '5C', 'QS', '8D', '3S', '6C']]
        });
        expect(game.commands).toHaveLength(0);
        const showdown = game.events.find(e => e.type === 'showdown');
        expect(showdown.shown.map(s => s.seat)).toEqual([0, 1, 2]);
        expect(game.events.filter(e => e.type === 'street')).toHaveLength(4);
        expect(game.players[2].status).toBe('out');
    });
});

describe('ショーダウン', () => {
    it('いちばん強い役の人が、ポットを取る。残った人の札が7枚とも開く', () => {
        const game = three();
        passRound(game); passRound(game); passRound(game); passRound(game); passRound(game);
        const showdown = game.events.find(e => e.type === 'showdown');
        const pot = 3 * (ANTE + BRING_IN);
        expect(showdown.payouts).toEqual({ 0: pot });
        expect(showdown.state.players[0].chips).toBe(START_CHIPS - ANTE - BRING_IN + pot);
        expect(showdown.shown.map(s => s.seat)).toEqual([0, 1, 2]);
        const mine = showdown.shown[0];
        expect([...mine.down, ...mine.up]).toHaveLength(7);
        expect(mine.best).toHaveLength(5);
        expect(mine.name).toBe('ワンペア');
        expect(showdown.shown[1].name).toBe('ワンペア');
        expect(game.lastHand).toMatchObject({ kind: 'showdown', winners: [0] });
    });

    it('同点は分ける。余りは親の左隣に近い人へ。降りた人の札は開かない', () => {
        const game = stack(makeGame(12, {}, 3), {
            dealer: 0,
            cards: [['4C', '4D', 'KS'], ['AD', 'KC', '5H', '9S', '7D', '3C', '2S'], ['AC', 'KD', '5C', '9H', '7S', '3D', '2C']]
        });
        run(game, [[0, 'fold'], [1, 'call']]);
        run(game, [[2, 'check']]);
        for (let i = 0; i < 4; i++) passRound(game);
        const showdown = game.events.find(e => e.type === 'showdown');
        const pot = 3 * ANTE + BRING_IN * 2;
        expect(pot % 2).toBe(1);
        expect(showdown.shown.map(s => s.seat)).toEqual([1, 2]);
        expect(showdown.payouts).toEqual({ 1: (pot + 1) / 2, 2: (pot - 1) / 2 });
        expect(game.lastHand.winners).toEqual([1, 2]);
    });

    it('オールインの人は、自分が出した分までのポットだけを取る（サイドポット）', () => {
        const game = stack(makeGame(13, {}, 3), {
            dealer: 0, chips: [12, undefined, undefined],
            cards: [
                ['AS', 'AD', 'KS', 'AH', 'AC', '3C', '8D'],
                ['QS', 'QD', '5H', 'QH', '2C', '2D', '9S'],
                ['JS', 'JD', '9C', 'JH', '4C', '6D', '7S']
            ]
        });
        run(game, [[2, 'bet'], [0, 'call'], [1, 'call']]);
        expect(game.players[0]).toMatchObject({ allIn: true, total: ANTE + 12 });
        for (let i = 0; i < 4; i++) passRound(game);
        const showdown = game.events.find(e => e.type === 'showdown');
        const main = (ANTE + 12) * 3;
        const side = (ANTE + BET_UNITS[0] - (ANTE + 12)) * 2;
        expect(showdown.payouts).toEqual({ 0: main, 1: side });
        expect(showdown.pots.map(p => p.winners)).toEqual([[0], [1]]);
        expect(showdown.shown.map(s => s.name)).toEqual(['フォーカード', 'フルハウス', 'スリーカード']);
    });

    it('チップが尽きた人は外れる。1人だけ残ったら終わる', () => {
        let ended = null;
        for (let seed = 1; seed <= 60 && !ended; seed++) {
            const game = playToEnd(makeGame(seed, { hands: 30 }, 2));
            if (game.handNo < 30) ended = game;
        }
        expect(ended).not.toBe(null);
        expect(ended.players.filter(p => p.status === 'out')).toHaveLength(1);
        expect(ended.result.standings.at(-1).chips).toBe(0);
        expect(ended.winners).toHaveLength(1);
    });

    it('順位は、チップの多い順。同じなら同順位。チップが尽きた人は、あとまで残った人が上', () => {
        const game = makeGame(14, {}, 4);
        game.players[0].chips = 500;
        game.players[1].chips = 500;
        game.players[2].chips = 0;
        game.players[2].outAt = 3;
        game.players[3].chips = 0;
        game.players[3].outAt = 5;
        expect(game.ranking()).toEqual([
            { seat: 0, chips: 500, rank: 1 }, { seat: 1, chips: 500, rank: 1 },
            { seat: 3, chips: 0, rank: 3 }, { seat: 2, chips: 0, rank: 4 }
        ]);
    });

    it('どの人数・回数でも、最後まで進み、チップの合計は変わらない', () => {
        for (const [count, hands] of [[2, 30], [3, 20], [5, 10]]) {
            for (let seed = 1; seed <= 3; seed++) {
                const game = playToEnd(makeGame(seed, { hands }, count));
                expect(game.isOver()).toBe(true);
                expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(TOTAL(count));
                expect(game.handNo).toBeLessThanOrEqual(hands);
            }
        }
    });
});

describe('ビュー', () => {
    it('伏せ札は本人だけ。表の札は全員に見える。山札とシードは入れない', () => {
        const game = makeGame(9, { level: 'strong' }, 4);
        const view = createGameView(game, 1);
        expect(view.you).toBe(1);
        expect(view.down).toEqual(game.players[1].down);
        expect(view.players.map(p => p.up)).toEqual(game.players.map(p => p.up));
        expect(view.players.map(p => p.downCount)).toEqual([2, 2, 2, 2]);
        const text = JSON.stringify(view);
        for (const seat of [0, 2, 3]) {
            game.players[seat].down.forEach(card => expect(text, card).not.toContain(`"${card}"`));
        }
        game.deck.slice(0, 5).forEach(card => expect(text).not.toContain(`"${card}"`));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"downs"');  // 全員の伏せ札のスナップショット（イベントの内部）は出さない
        expect(text).not.toContain('"deck"');
        expect(text).not.toContain('"level"');
        expect(createGameView(game, null).down).toEqual([]);
    });

    it('7th の伏せ札も、本人だけ。イベントにも、他人の伏せ札は付かない', () => {
        const game = three();
        for (let i = 0; i < 4; i++) passRound(game);
        expect(game.street).toBe(7);
        const view = createGameView(game, 1);
        expect(view.down).toEqual(['9C', '9H', '4D']);
        const text = JSON.stringify(view);
        ['AD', '2D', '8S', 'TC', 'TD', '6C'].forEach(card => expect(text, card).not.toContain(`"${card}"`));
        expect(view.events.at(-1).down).toEqual(['9C', '9H', '4D']);
        expect(createGameView(game, 0).events.at(-1).down).toEqual(['AD', '2D', '8S']);
    });

    it('ショーダウンで開いた札だけが、全員に見える。降りた人の伏せ札は、あとからも出ない', () => {
        const game = stack(makeGame(12, {}, 3), {
            dealer: 0,
            cards: [['4C', '4D', 'KS'], ['AD', 'KC', '5H', '9S', '7D', '3C', '2S'], ['AC', 'KD', '5C', '9H', '7S', '3D', '2C']]
        });
        run(game, [[0, 'fold'], [1, 'call']]);
        run(game, [[2, 'check']]);
        for (let i = 0; i < 4; i++) passRound(game);
        const view = createGameView(game, 0);
        const shown = view.events.find(e => e.type === 'showdown').shown;
        expect(shown.map(s => s.seat)).toEqual([1, 2]);
        expect(view.lastHand === null || view.lastHand.shown.every(s => s.seat !== 0)).toBe(true);
        const text = JSON.stringify(createGameView(game, 1).events.filter(e => e.seq <= game.events.find(x => x.type === 'showdown').seq));
        expect(text).not.toContain('"4C"');
        expect(text).not.toContain('"4D"');
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面を再現できる', () => {
        const game = playToEnd(makeGame(41, { hands: 10 }, 4));
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.result).toEqual(game.result);
    });

    it('途中までの記録からも再現でき、続きを打てる', () => {
        const game = makeGame(42, { hands: 10 }, 3);
        game.players.forEach(p => { p.isCPU = true; });
        playToEnd(game);
        const half = game.persist();
        half.commands = half.commands.slice(0, 20);
        const partial = Game.replay(half.players, half.options, half.commands);
        expect(partial.isOver()).toBe(false);
        expect(partial.commands).toHaveLength(20);
        const next = game.commands[20];
        expect(partial.applyCommand(next.playerId, next.command)).toBe(true);
    });

    it('再現できない記録は投げる', () => {
        const saved = makeGame(43).persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 3, command: { type: 'check' } }])).toThrow('再現できませんでした');
    });
});

describe('戻る分', () => {
    const players = [{ id: 0, total: 25 }, { id: 1, total: 35 }];

    it('受ける人のいない上のポットは、勝ちに数えない', () => {
        const split = splitResult({ pots: [{ amount: 50, winners: [0] }, { amount: 10, winners: [1] }], payouts: { 0: 50, 1: 10 } }, players);
        expect(split.winners).toEqual([0]);
        expect(split.won).toEqual({ 0: 50, 1: 0 });
        expect(split.refund).toEqual({ seat: 1, amount: 10 });
    });

    it('ポットを分けたときは、返す分にしない', () => {
        const split = splitResult({ pots: [{ amount: 60, winners: [0, 1] }], payouts: { 0: 30, 1: 30 } }, players);
        expect(split.winners).toEqual([0, 1]);
        expect(split.refund).toBeNull();
    });
});
