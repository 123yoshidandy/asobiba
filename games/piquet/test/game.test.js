import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZE, analyzeHand, compareDeclarations, trickWinner, legalCards, pipOf, normalizeDeals, DEALS, DEFAULT_DEALS
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, setup, act, snapshot, players } from './helpers.js';

describe('札と配り', () => {
    it('32枚から、各自12枚と山札8枚を配る。最初のエルダーは席0（自分）', () => {
        const game = makeGame(3);
        expect(DECK.length).toBe(32);
        expect(game.players.map(p => p.hand.length)).toEqual([12, 12]);
        expect(game.stock.length).toBe(8);
        expect(new Set([...game.players[0].hand, ...game.players[1].hand, ...game.stock]).size).toBe(32);
        expect(game.elder).toBe(0);
        expect(game.dealer).toBe(1);
        expect(game.phase).toBe('exchange');
        expect(game.turn).toBe(0);
    });

    it('同じシードなら同じ配り。ディール数は2・4・6で、知らない値は4', () => {
        expect(makeGame(9).players[0].hand).toEqual(makeGame(9).players[0].hand);
        expect(DEALS).toEqual([2, 4, 6]);
        expect(normalizeDeals(6)).toBe(6);
        expect(normalizeDeals('x')).toBe(DEFAULT_DEALS);
        expect(normalizeDeals(3)).toBe(4);
    });

    it('札の数：A は11、10・J・Q・K は10、あとはそのまま', () => {
        expect([pipOf('AH'), pipOf('KS'), pipOf('TD'), pipOf('9C'), pipOf('7C')]).toEqual([11, 10, 10, 9, 7]);
    });
});

describe('宣言の見積もり', () => {
    it('ポイント：いちばん枚数の多いスート。同数なら札の数の合計', () => {
        // ハート 11+10+9+8=38、スペード 10+10+10+9=39 → 同じ4枚で、合計の大きいスペード
        const { point } = analyzeHand(['AH', 'KH', '9H', '8H', 'QS', 'JS', 'TS', '9S', '7C', '8C', '7D', '8D']);
        expect([point.suit, point.count, point.sum]).toEqual(['S', 4, 39]);
    });

    it('シークエンス：同じスートの3枚以上の連続。7 8 9 10 J Q K A の順', () => {
        const { sequences } = analyzeHand(['7H', '8H', '9H', 'TH', 'KH', 'AH', 'JS', 'QS', 'KS', '7C', '9C', 'AD']);
        expect(sequences.map(s => [s.suit, s.length, s.points])).toEqual([['S', 3, 3], ['H', 4, 4]]);
        expect(analyzeHand(['9S', 'TS', 'JS', 'QS', 'KS', '7C', '7D', '8D', '9D', 'AH', 'AC', '8C']).sequences.find(s => s.suit === 'S')).toMatchObject({ length: 5, points: 15 });
        // 7 8 9 10 J Q K A の8枚は18点
        expect(analyzeHand(['7H', '8H', '9H', 'TH', 'JH', 'QH', 'KH', 'AH', '7C', '8C', '9C', 'AD']).sequences.find(s => s.suit === 'H')).toMatchObject({ length: 8, points: 18 });
        // A K Q は連続（A は K の上）、A と 7 はつながらない
        expect(analyzeHand(['AH', '7H', '8H', 'QS', 'KS', 'AS', '9C', 'TC', 'JD', '8D', '7D', '9D']).sequences.map(s => s.suit)).toEqual(['D', 'S']);
    });

    it('セット：A・K・Q・J・10 の同じ数の3枚以上（9 以下は数えない）。3枚 3点、4枚 14点', () => {
        const { sets } = analyzeHand(['KC', 'KD', 'KH', 'QC', 'QD', 'QS', 'QH', '9C', '9D', '9S', '7H', '8H']);
        expect(sets.map(s => [s.cards[0][0], s.length, s.points])).toEqual([['Q', 4, 14], ['K', 3, 3]]);
    });
});

describe('宣言の比べ方', () => {
    it('種類ごとに、勝った人だけが得点し、勝った札が見える。勝ちの点は、自分のすべての分', () => {
        const mine = ['AH', 'KH', 'QH', 'JH', '9H', 'KS', 'KD', 'KC', '8S', '7D', '9C', '7C']; // ハート5・シークエンス J-Q-K-A（4）・K の4枚
        const theirs = ['AS', 'QS', 'JS', 'TS', '8S', '9S', 'AD', 'QD', 'AC', 'TC', '8H', '7H']; // スペード6・シークエンス 8-9-10-J-Q（5）
        const { results, gains, revealed } = compareDeclarations([mine, theirs]);
        const by = Object.fromEntries(results.map(r => [r.cat, r]));
        expect(by.point).toMatchObject({ winner: 1, points: 6 });
        expect(by.sequence).toMatchObject({ winner: 1, points: 15 });
        expect(by.set).toMatchObject({ winner: 0, points: 14 }); // K の4枚
        expect(gains).toEqual([14, 21]);
        expect(revealed[0]).toEqual(expect.arrayContaining(['KS', 'KD', 'KC', 'KH']));
        expect(revealed[1]).toEqual(expect.arrayContaining(['8S', '9S', 'TS', 'JS', 'QS']));
    });

    it('同じ長さなら、シークエンスは上の札、セットは数の大きいほう。完全に同じなら引き分け（だれにも入らない）', () => {
        const a = ['7H', '8H', '9H', 'KC', 'QD', '9C', '8D', '7S', '8S', '9S', 'TC', 'JD'];
        const b = ['7S', '8S', '9S', 'TH', 'JH', 'QH', 'KD', '7C', '8C', '9C', '7D', '9D'];
        const r1 = compareDeclarations([['TS', 'JS', 'QS', '7H', '9H', 'KC', '8C', '9D', 'AD', '7D', '8D', 'KS'], ['7H', '8H', '9H', 'KC', 'QD', '9C', '8D', 'AS', '8S', 'QC', '7C', 'JD']]);
        expect(r1.results.find(r => r.cat === 'sequence').winner).toBe(0);
        const tie = compareDeclarations([a, b]);
        expect(tie.results.find(r => r.cat === 'sequence')).toMatchObject({ winner: 1 }); // 5枚と3枚
        const same = compareDeclarations([
            ['7H', '8H', '9H', 'KC', 'QD', '9C', 'AD', '7S', '8S', 'JC', 'TC', 'JD'],
            ['7C', '8C', '9C', 'KH', 'QS', '9H', 'AS', '7D', '8D', 'JH', 'TH', 'JS']
        ]);
        expect(same.results.find(r => r.cat === 'sequence')).toMatchObject({ winner: null, points: 0 });
    });

    it('片方しか持っていない種類は、その人の勝ち。どちらも持っていなければ「なし」', () => {
        const none = ['7H', '9H', 'KS', '8S', 'QD', '7D', 'JC', '9C', 'AC', 'TD', 'TS', 'AD'];
        const r = compareDeclarations([none, ['7C', '8C', '9C', 'KC', 'AH', 'TH', 'QS', '7S', '9D', '8D', 'JS', 'AS']]);
        expect(r.results.find(x => x.cat === 'sequence')).toMatchObject({ winner: 1, points: 3 });
        expect(r.results.find(x => x.cat === 'set').text).toBe('なし');
    });
});

describe('交換', () => {
    it('エルダーは1〜5枚、ヤンガーは0枚から残りの山札まで。山札の上から同じ枚数を引く', () => {
        const game = makeGame(4);
        const hand0 = [...game.players[0].hand];
        const top = game.stock.slice(0, 3);
        expect(game.exchangeRange(0)).toEqual({ min: 1, max: 5 });
        expect(game.exchangeRange(1)).toBe(null);
        expect(game.applyCommand(0, { type: 'exchange', cards: [] })).toBe(false);
        expect(game.applyCommand(0, { type: 'exchange', cards: hand0.slice(0, 6) })).toBe(false);
        expect(game.applyCommand(1, { type: 'exchange', cards: [] })).toBe(false); // 番ではない
        expect(game.applyCommand(0, { type: 'exchange', cards: ['9X'] })).toBe(false);
        expect(game.applyCommand(0, { type: 'exchange', cards: [hand0[0], hand0[0]] })).toBe(false);
        expect(game.applyCommand(0, { type: 'exchange', cards: hand0.slice(0, 3) })).toBe(true);
        expect(game.players[0].hand.length).toBe(12);
        top.forEach(c => expect(game.players[0].hand).toContain(c));
        hand0.slice(0, 3).forEach(c => expect(game.players[0].hand).not.toContain(c));
        expect(game.players[0].discards).toEqual(hand0.slice(0, 3));
        expect(game.stock.length).toBe(5);
        expect(game.exchangeRange(1)).toEqual({ min: 0, max: 5 });
        expect(game.applyCommand(1, { type: 'exchange', cards: game.players[1].hand.slice(0, 6) })).toBe(false);
        expect(game.applyCommand(1, { type: 'exchange', cards: [] })).toBe(true);
        expect(game.phase).toBe('play');
    });

    it('両方が交換すると、宣言が比べられて点が入り、エルダーが先に出す', () => {
        const game = makeGame(4);
        act(game, { type: 'exchange', cards: game.players[0].hand.slice(0, 1) }, { type: 'exchange', cards: [] });
        expect(game.declaration.results.map(r => r.cat)).toEqual(['point', 'sequence', 'set']);
        expect(game.scores[0]).toBe(game.declaration.gains[0]);
        expect(game.scores[1]).toBe(game.declaration.gains[1]);
        expect(game.turn).toBe(game.elder);
        const events = game.events.map(e => e.type);
        expect(events.slice(-3)).toEqual(['deal', 'exchange', 'exchange'].slice(0, 0).concat(['exchange', 'exchange', 'declare']).slice(-3));
    });

    it('宣言で見せた札は、相手のビューにも載り、出すと消える。捨てた札は本人にしか見えない', () => {
        const game = makeGame(4);
        act(game, { type: 'exchange', cards: game.players[0].hand.slice(0, 2) }, { type: 'exchange', cards: [] });
        const v1 = createGameView(game, 1);
        game.revealed[0].forEach(c => expect(v1.known[0]).toContain(c));
        expect(createGameView(game, 0).discards.length).toBe(2);
        expect(createGameView(game, 1).discards.length).toBe(0);
    });
});

describe('トリック', () => {
    it('最初のスートを持っていれば、そのスートを出す。持っていなければ何でもよい', () => {
        expect(legalCards(['9S', 'KS', 'AH'], [{ seat: 0, card: '7S' }])).toEqual(['9S', 'KS']);
        expect(legalCards(['9H', 'KC', 'AH'], [{ seat: 0, card: '7S' }])).toEqual(['9H', 'KC', 'AH']);
        expect(legalCards(['9H', 'KC'], [])).toEqual(['9H', 'KC']);
        const game = makeGame(1);
        setup(game, { hands: [['7S', 'AH', '9C'], ['9S', 'KS', 'AD']] });
        act(game, '7S');
        expect(game.applyCommand(1, { type: 'play', card: 'AD' })).toBe(false);
        expect(game.lastError).toContain('スペード');
        expect(game.applyCommand(1, { type: 'play', card: 'KS' })).toBe(true);
    });

    it('同じスートの高いほうが取る。スートが違えば先に出した人（切り札はない）', () => {
        expect(trickWinner([{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }])).toBe(1);
        expect(trickWinner([{ seat: 0, card: 'AS' }, { seat: 1, card: 'KS' }])).toBe(0);
        expect(trickWinner([{ seat: 0, card: '7S' }, { seat: 1, card: 'AH' }])).toBe(0);
    });

    it('取った人が次に先に出す', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', 'AH', '9C'], ['KS', '7H', 'AD']], turn: 0 });
        act(game, '9S', 'KS');
        expect(game.turn).toBe(1);
        expect(game.players[1].tricks).toBe(1);
        expect(game.trick).toEqual([]);
    });

    it('10 以上の札を先に出すと1点。後から10以上の札で取ると1点。9 以下では入らない', () => {
        const game = makeGame(1);
        const hands = [['KS', '9H', '8H', '7C', '8C'], ['AS', '7H', 'TC', 'JC', 'QC']];
        setup(game, { hands, turn: 0 });
        act(game, 'KS');
        expect(game.scores).toEqual([1, 0]);
        act(game, 'AS');
        expect(game.scores).toEqual([1, 1]); // 後から A で取った
        act(game, '7H'); // 先に出したのは 7（0点）
        act(game, '9H'); // 9 で取っても（10 未満）入らない
        expect(game.scores).toEqual([1, 1]);
        // 先に9、後から10以上で取れない（スートが違う）
        const g2 = makeGame(1);
        setup(g2, { hands: [['9S', 'TD'], ['KH', '7C']], turn: 0 });
        act(g2, '9S', 'KH');
        expect(g2.scores).toEqual([0, 0]);
        const g3 = makeGame(1);
        setup(g3, { hands: [['9S', 'TD'], ['KS', '7C']], turn: 0 });
        act(g3, '9S', 'KS');
        expect(g3.scores).toEqual([0, 1]);
    });

    it('最後のトリックを取ると1点。トリックの多数（7回以上）で10点、全部取ると40点、6回ずつなら入らない', () => {
        const finish = (tricks, winner) => {
            const game = makeGame(1, { deals: 4 });
            setup(game, { hands: [['7S'], ['8S']], turn: 0, tricks, history: Array.from({ length: 11 }, () => ({ cards: [], winner: 0 })) });
            act(game, '7S', '8S');
            return { game, result: game.lastDeal };
        };
        const a = finish([6, 5]); // 席1 が最後を取って 6 回、席0 は 6 回
        expect(a.result.tricks).toEqual([6, 6]);
        expect(a.result.majority).toEqual([0, 0]);
        expect(a.game.scores).toEqual([0, 1]); // 最後のトリックの1点だけ
        const b = finish([4, 7]);
        expect(b.result.tricks).toEqual([4, 8]);
        expect(b.result.majority).toEqual([0, 10]);
        expect(b.game.scores).toEqual([0, 11]);
        const c = finish([0, 11]);
        expect(c.result.majority).toEqual([0, 40]);
        expect(c.result.lastWinner).toBe(1);
        expect(c.result.play).toEqual([0, 1]);
    });
});

describe('ディールとゲームの終わり', () => {
    const playDeal = (game) => {
        const round = game.round;
        let steps = 0;
        while (!game.isOver() && game.round === round && steps++ < 400) {
            const seat = game.turn;
            if (game.phase === 'exchange') game.applyCommand(seat, { type: 'exchange', cards: game.players[seat].hand.slice(0, game.exchangeRange(seat).min) });
            else game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
        }
    };

    it('ディールが終わると親が替わって、次のディールが始まる', () => {
        const game = makeGame(2, { deals: 4 });
        playDeal(game);
        expect(game.round).toBe(2);
        expect([game.dealer, game.elder]).toEqual([0, 1]);
        expect(game.players.map(p => p.hand.length)).toEqual([12, 12]);
        expect(game.phase).toBe('exchange');
        expect(game.dealResult).toBe(null);
        expect(game.lastDeal.round).toBe(1);
    });

    it('決めた回数のディールが終わって、点が高い人が勝ち。同点ならもう1ディール', () => {
        const game = makeGame(2, { deals: 2 });
        playDeal(game);
        expect(game.isOver()).toBe(false);
        let guard = 0;
        while (!game.isOver() && guard++ < 10) playDeal(game);
        expect(game.isOver()).toBe(true);
        expect(game.round).toBeGreaterThanOrEqual(2);
        const [a, b] = game.scores;
        expect(a).not.toBe(b);
        expect(game.winners).toEqual([a > b ? 0 : 1]);
        // 終わったあとの操作は断る
        expect(game.applyCommand(0, { type: 'play', card: '7S' })).toBe(false);
    });
});

describe('操作の検証と記録', () => {
    it('断る操作は状態を変えない', () => {
        const game = makeGame(5);
        const before = snapshot(game);
        const cmds = [[0, { type: 'play', card: game.players[0].hand[0] }], [1, { type: 'exchange', cards: [] }], [0, { type: 'exchange', cards: 'x' }],
            [0, { type: 'skip' }], [0, null], [3, { type: 'exchange', cards: [] }], [0, { type: 'exchange', cards: [5] }]];
        cmds.forEach(([seat, command]) => expect(game.applyCommand(seat, command)).toBe(false));
        expect(snapshot(game)).toBe(before);
        expect(game.commands).toEqual([]);
    });

    it('記録から同じゲームを再現できる（交換を含む）', () => {
        const game = makeGame(6, { deals: 2 });
        let steps = 0;
        while (!game.isOver() && steps++ < 800) {
            const seat = game.turn;
            if (game.phase === 'exchange') game.applyCommand(seat, { type: 'exchange', cards: game.players[seat].hand.slice(0, game.exchangeRange(seat).min + (steps % 2)).slice(0, game.exchangeRange(seat).max) });
            else game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[steps % game.legalFor(seat).length] });
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('ビューには、相手の手札・山札の中身・捨てた札を載せない', () => {
        const game = makeGame(7);
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        expect(view.hand.length).toBe(12);
        expect(view.players[1].count).toBe(12);
        expect(text).not.toContain('"stock"');
        game.players[1].hand.forEach(c => expect(view.hand.includes(c) || !text.includes(`"${c}"`)).toBe(true));
        game.stock.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(createGameView(game, null).hand).toEqual([]);
        expect(players().length).toBe(2);
        expect(HAND_SIZE).toBe(12);
    });
});

describe('ディールごとの結果', () => {
    it('終わったディールの結果を順に残し、ビューに載せる。相手の捨てた札は載せない', () => {
        const game = makeGame(3, { deals: 4 });
        const step = () => {
            const seat = game.turn;
            const command = game.phase === 'exchange'
                ? { type: 'exchange', cards: game.players[seat].hand.slice(0, game.exchangeRange(seat).min) }
                : { type: 'play', card: game.legalFor(seat)[0] };
            expect(game.applyCommand(seat, command)).toBe(true);
        };
        while (game.round < 3) step();
        const view = createGameView(game, 1);
        expect(view.dealResults.map(r => r.round)).toEqual([1, 2]);
        expect(view.dealResults.at(-1)).toEqual(game.lastDeal);
        expect(view.discards).toEqual(game.players[1].discards);
        expect(createGameView(game, null).discards).toEqual([]);
    });
});
