import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZES, meldShape, findMelds, bestArrangement, canLayoff, layoffInto, layoffMoves, scoreRound, cardPoints, handPoints, sortCards,
    normalizeRounds, normalizeCount
} from '../public/js/game.js';
import { players, makeGame, setup, send, snapshot } from './helpers.js';

describe('組の形', () => {
    it('セット：同じ数字でマークが違う3〜4枚。5枚・数字違いは組にならない', () => {
        expect(meldShape(['7S', '7H', '7D'])).toMatchObject({ type: 'set', rank: 7 });
        expect(meldShape(['7S', '7H', '7D', '7C'])).toMatchObject({ type: 'set' });
        expect(meldShape(['7S', '7H', '8D'])).toBe(null);
        expect(meldShape(['7S', '7H'])).toBe(null);
        expect(meldShape(['7S', '7S', '7H'])).toBe(null);
    });

    it('ラン：同じマークで続く3枚以上。A は2の前にも K の後にも使えるが、K をまたげない', () => {
        expect(meldShape(['4D', '5D', '6D'])).toMatchObject({ type: 'run', suit: 'D', low: 4, high: 6 });
        expect(meldShape(['AS', '2S', '3S'])).toMatchObject({ low: 1, high: 3 });
        expect(meldShape(['KS', 'AS', 'QS'])).toMatchObject({ low: 12, high: 14, cards: ['QS', 'KS', 'AS'] });
        expect(meldShape(['KS', 'AS', '2S'])).toBe(null);
        expect(meldShape(['4D', '5H', '6D'])).toBe(null);
        expect(meldShape(['4D', '6D', '7D'])).toBe(null);
        expect(meldShape([...'A23456789TJQK'].map(r => r + 'H'))).toMatchObject({ low: 1, high: 13 });
    });

    it('手札から作れる組を挙げる（A は両端に使える）', () => {
        const melds = findMelds(['5S', '6S', '7S', '7H', '7D']).map(m => [...m].sort().join(' '));
        expect(melds).toContain('5S 6S 7S');
        expect(melds).toContain('7D 7H 7S');
        expect(findMelds(['5S', '9H', 'KD'])).toEqual([]);
        expect(findMelds(['7S', '7H', '7D', '7C']).length).toBe(5);
        expect(findMelds(['QH', 'KH', 'AH']).length).toBe(1);
        expect(findMelds(['AH', '2H', '3H', 'KH', 'QH']).map(m => m.length).sort()).toEqual([3, 3]);
    });

    it('手札を、残りの点が最も少なくなるように組に分ける', () => {
        const a = bestArrangement(['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'KD']);
        expect(a.points).toBe(19);
        expect(a.melds.length).toBe(2);
        expect(bestArrangement(['AS', '9H', 'KD']).melds).toEqual([]);
        // 7 をランに使うか、セットに使うか：残りの点が少ないほう（セット。残りは 5 と 6）
        expect(bestArrangement(['5S', '6S', '7S', '7H', '7D']).points).toBe(11);
    });
});

describe('場の組に足す', () => {
    const run = (cards) => ({ id: 'x', ...meldShape(cards) });

    it('ランは両端、セットは4枚目に足せる。A も両端', () => {
        expect(canLayoff(run(['3S', '4S', '5S']), '6S')).toBe(true);
        expect(canLayoff(run(['3S', '4S', '5S']), '2S')).toBe(true);
        expect(canLayoff(run(['3S', '4S', '5S']), '7S')).toBe(false);
        expect(canLayoff(run(['3S', '4S', '5S']), '6H')).toBe(false);
        expect(canLayoff(run(['2S', '3S', '4S']), 'AS')).toBe(true);
        expect(canLayoff(run(['QS', 'KS', 'AS']), 'JS')).toBe(true);
        expect(canLayoff(run(['JS', 'QS', 'KS']), 'AS')).toBe(true);
        expect(canLayoff(run(['3S', '4S', '5S']), 'AS')).toBe(false);
        expect(canLayoff(run(['7S', '8S', '9S']), '3S')).toBe(false);
        expect(canLayoff(run(['7H', '7D', '7C']), '7S')).toBe(true);
        expect(canLayoff(run(['7H', '7D', '7C', '7S']), '8S')).toBe(false);
        expect(canLayoff(run(['7H', '7D', '7C']), '7H')).toBe(false);
    });

    it('足したあとの形を返す', () => {
        expect(layoffInto(run(['3S', '4S', '5S']), '2S')).toMatchObject({ low: 2, high: 5 });
        expect(layoffInto(run(['2S', '3S', '4S']), 'AS')).toMatchObject({ low: 1, high: 4 });
        expect(layoffInto(run(['KS', 'QS', 'JS']), 'AS')).toMatchObject({ low: 11, high: 14 });
        expect(layoffInto(run(['3S', '4S', '5S']), '9S')).toBe(null);
    });

    it('足せる組み合わせを挙げる', () => {
        const table = [run(['3S', '4S', '5S']), { ...run(['7H', '7D', '7C']), id: 'y' }];
        expect(layoffMoves(table, ['6S', '7S', 'KD'])).toEqual([{ card: '6S', meld: 'x' }, { card: '7S', meld: 'y' }]);
    });
});

describe('点の数え方', () => {
    it('札の点：A=1・2〜10=その数・J Q K=10', () => {
        expect(['AS', '2S', 'TS', 'JS', 'QS', 'KS'].map(cardPoints)).toEqual([1, 2, 10, 10, 10, 10]);
        expect(handPoints(['AS', 'KD', '5C'])).toBe(16);
    });

    it('上がった人が、ほかの人の残りの合計をもらう', () => {
        expect(scoreRound([0, 12, 7], 0)).toEqual({ winner: 0, points: 19 });
        expect(scoreRound([5, 0], 1)).toEqual({ winner: 1, points: 5 });
    });

    it('山札がなくなったとき：一番少ない人が、差の合計をもらう。一番少ない人が同点なら動かない', () => {
        expect(scoreRound([10, 4, 7], null)).toEqual({ winner: 1, points: 6 + 3 });
        expect(scoreRound([4, 4, 9], null)).toEqual({ winner: null, points: 0 });
    });
});

describe('配り方', () => {
    it.each([[2, 10], [3, 7], [4, 7]])('%i人：手札は%i枚、残りは山札（1枚は表向きの捨て札）', (count, size) => {
        const game = makeGame(3, { count });
        expect(HAND_SIZES[count]).toBe(size);
        game.players.forEach(p => expect(p.hand.length).toBe(size));
        expect(game.pile.length).toBe(1);
        expect(game.stock.length).toBe(52 - size * count - 1);
        const all = [...game.players.flatMap(p => p.hand), ...game.pile, ...game.stock];
        expect(new Set(all).size).toBe(52);
        expect(game.phase).toBe('draw');
        expect(game.turn).toBe(0);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        expect(normalizeCount(9)).toBe(2);
        expect(normalizeRounds(4)).toBe(3);
        expect(normalizeRounds('5')).toBe(5);
    });
});

describe('番の流れ', () => {
    it('引く前は、組を出したり捨てたりできない。引いたあとは、もう1枚引けない', () => {
        const game = makeGame(2);
        expect(send(game, 0, { type: 'discard', card: game.players[0].hand[0] })).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(send(game, 1, { type: 'draw', from: 'stock' })).toBe(false); // 自分の番ではない
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.players[0].hand.length).toBe(11);
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(false);
    });

    it('捨て札の一番上を取れる。取った札は、その番には捨てられない（それしか残っていなければ捨てられる）', () => {
        const game = makeGame(2);
        const top = game.pile.at(-1);
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(game.pile.length).toBe(0);
        expect(game.players[0].hand).toContain(top);
        expect(send(game, 0, { type: 'discard', card: top })).toBe(false);
        expect(game.lastError).toContain('取った捨て札');
        const other = game.players[0].hand.find(c => c !== top);
        expect(send(game, 0, { type: 'discard', card: other })).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.phase).toBe('draw');
        expect(game.pile).toEqual([other]);
    });

    it('番は席の順に回る（3人）', () => {
        const game = makeGame(2, { count: 3 });
        const turns = [];
        for (let i = 0; i < 6; i++) {
            turns.push(game.turn);
            send(game, game.turn, { type: 'draw', from: 'stock' });
            send(game, game.turn, { type: 'discard', card: game.players[game.turn].hand[0] });
        }
        expect(turns).toEqual([0, 1, 2, 0, 1, 2]);
    });

    it('組を出す：持っている札だけ、組になる形だけ。出した札は手札から場へ移る', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '9H', 'KD', '2C', '7D', 'JH', 'QC', '8S', '6H']] });
        expect(send(game, 0, { type: 'meld', cards: ['3S', '4S', '9H'] })).toBe(false);
        expect(send(game, 0, { type: 'meld', cards: ['3S', '4S', '6S'] })).toBe(false);
        expect(send(game, 0, { type: 'meld', cards: ['3S', '4S'] })).toBe(false);
        expect(send(game, 0, { type: 'meld', cards: 'x' })).toBe(false);
        expect(game.table).toEqual([]);
        expect(send(game, 0, { type: 'meld', cards: ['5S', '3S', '4S'] })).toBe(true);
        expect(game.players[0].hand.length).toBe(8);
        expect(game.table).toHaveLength(1);
        expect(game.table[0]).toMatchObject({ id: 'm1', owner: 0, type: 'run', cards: ['3S', '4S', '5S'] });
        expect(game.turn).toBe(0);
        expect(game.commands.at(-1).command).toEqual({ type: 'meld', cards: ['5S', '3S', '4S'] });
    });

    it('場の組に足す：だれの組にも足せる。足せない札は断る（状態は変わらない）', () => {
        const game = makeGame(3);
        setup(game, {
            hands: [['6S', 'KD', '2C', '9H', '7D', 'JH', 'QC', '8S', '4H', '3H', 'AD'], ['5C', '5D', '9C', '4D', '4C', '2H', 'KH', '3C', 'JC', 'TC']],
            table: [{ id: 'm1', owner: 1, ...meldShape(['3S', '4S', '5S']) }]
        });
        const before = snapshot(game);
        expect(send(game, 0, { type: 'layoff', card: 'KD', meld: 'm1' })).toBe(false);
        expect(send(game, 0, { type: 'layoff', card: '6S', meld: 'zz' })).toBe(false);
        expect(send(game, 0, { type: 'layoff', card: '5C', meld: 'm1' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(send(game, 0, { type: 'layoff', card: '6S', meld: 'm1' })).toBe(true);
        expect(game.table[0]).toMatchObject({ low: 3, high: 6, cards: ['3S', '4S', '5S', '6S'] });
        expect(game.players[0].hand).not.toContain('6S');
    });
});

describe('上がりと次のラウンド', () => {
    it('組を出して手札がなくなったら、上がり：ほかの人の残りの点をもらい、次のラウンドになる', () => {
        const game = makeGame(4, { rounds: 3 });
        setup(game, { hands: [['3S', '4S', '5S'], ['KD', '2C', '9H', '7D', 'JH', 'QC', '8S'] ] });
        expect(send(game, 0, { type: 'meld', cards: ['3S', '4S', '5S'] })).toBe(true);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ kind: 'out', out: 0, winner: 0 });
        expect(end.points).toBe(handPoints(['KD', '2C', '9H', '7D', 'JH', 'QC', '8S']));
        expect(game.players[0].score).toBe(end.points);
        expect(game.round).toBe(2);
        expect(game.phase).toBe('draw');
        expect(game.players.every(p => p.hand.length === 10)).toBe(true);
        expect(game.turn).toBe(1); // 2ラウンド目は、席1から
    });

    it('最後の1枚を捨てて上がってもよい', () => {
        const game = makeGame(4);
        setup(game, { hands: [['9S'], ['KD', '2C', '5H', '7D', 'JH', 'QC', '8S']] });
        expect(send(game, 0, { type: 'discard', card: '9S' })).toBe(true);
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ kind: 'out', winner: 0 });
    });

    it('取った捨て札だけが残ったときは、捨てて上がれる', () => {
        const game = makeGame(4);
        setup(game, { hands: [['9S'], ['KD', '2C', '5H', '7D', 'JH', 'QC', '8S']], taken: '9S' });
        expect(send(game, 0, { type: 'discard', card: '9S' })).toBe(true);
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ kind: 'out' });
    });

    it('山札がなくなるまで捨てたら、そのラウンドは終わる（一番少ない人がもらう）', () => {
        const game = makeGame(5, { rounds: 3 });
        setup(game, {
            phase: 'draw', stock: ['2C'],
            hands: [['AS', 'KD', '9H', '7D', 'JH', 'QC', '8S', '5C', '4C', 'TD'], ['AH', '2D', '3S', '4H', '6S', 'KS', 'QS', 'JS', 'TS', '9S']]
        });
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.stock.length).toBe(0);
        const round = game.round;
        expect(send(game, 0, { type: 'discard', card: 'KD' })).toBe(true);
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ kind: 'stock' });
        expect(game.round).toBe(round + 1);
    });

    it('決めた回数を終えたら、点が一番多い人の勝ち。同点は全員の勝ち', () => {
        const game = makeGame(6, { rounds: 1 });
        setup(game, { hands: [['3S', '4S', '5S'], ['KD', '2C', '9H']] });
        send(game, 0, { type: 'meld', cards: ['3S', '4S', '5S'] });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.actors()).toEqual([]);
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(false);
        const tie = makeGame(6, { rounds: 1 });
        setup(tie, { hands: [['3S'], ['KD', '2C', '9H']], taken: null });
        tie.players[0].score = 21;
        send(tie, 0, { type: 'discard', card: '3S' });
        expect(tie.isOver()).toBe(true);
        expect(tie.winners).toEqual([0]);
    });
});

describe('記録からの再現', () => {
    it.each([[2, 11], [3, 12], [4, 13]])('%i人：操作の記録から、同じゲームを作り直せる（シード %i）', (count, seed) => {
        const game = new Game(players(count), { seed, rounds: 3 });
        const rng = (n) => Math.floor(Math.abs(Math.sin(n * 12.9898)) * 1000);
        for (let i = 0; i < 600 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const hand = game.players[seat].hand;
            const options = [];
            if (game.phase === 'draw') options.push({ type: 'draw', from: 'stock' }, { type: 'draw', from: 'discard' });
            else {
                const { melds } = bestArrangement(hand);
                if (melds.length > 0) options.push({ type: 'meld', cards: melds[0] });
                layoffMoves(game.table, hand).forEach(m => options.push({ type: 'layoff', ...m }));
                hand.filter(c => c !== game.taken || hand.length === 1).forEach(card => options.push({ type: 'discard', card }));
            }
            expect(send(game, seat, options[rng(i) % options.length]), game.lastError).toBe(true);
        }
        const replay = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(snapshot(replay)).toBe(snapshot(game));
        expect(JSON.stringify(game.persist())).not.toContain('hand');
    });

    it('同じシードなら同じ配り、シードが違えば違う配り', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('断った操作は記録に入らない', () => {
        const game = makeGame(5);
        send(game, 0, { type: 'discard', card: 'AS' });
        send(game, 1, { type: 'draw', from: 'stock' });
        expect(game.commands).toEqual([]);
    });
});

describe('札の並び', () => {
    it('数字順とマーク順', () => {
        expect(sortCards(['KS', '2H', 'AD', '2S'], 'rank')).toEqual(['AD', '2S', '2H', 'KS']);
        expect(sortCards(['KS', '2H', 'AD', '2S'], 'suit')).toEqual(['2S', 'KS', '2H', 'AD']);
        expect(DECK.length).toBe(52);
    });
});
