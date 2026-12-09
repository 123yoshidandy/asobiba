import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZE, KNOCK_MAX, GIN_BONUS, UNDERCUT_BONUS, meldShape, findMelds, bestArrangement, deadwoodOf, canLayoff, layoffInto,
    scoreKnock, cardPoints, handPoints, sortCards, normalizeTarget, knockerArrangement
} from '../public/js/game.js';
import { players, makeGame, setup, send, snapshot } from './helpers.js';

describe('組の形', () => {
    it('セット：同じ数字でマークが違う3〜4枚。マークが重なる・5枚・数字違いは組にならない', () => {
        expect(meldShape(['7S', '7H', '7D'])).toMatchObject({ type: 'set', rank: 7 });
        expect(meldShape(['7S', '7H', '7D', '7C'])).toMatchObject({ type: 'set' });
        expect(meldShape(['7S', '7H', '8D'])).toBe(null);
        expect(meldShape(['7S', '7H'])).toBe(null);
        expect(meldShape(['7S', '7S', '7H'])).toBe(null);
    });

    it('ラン：同じマークで続く3枚以上。A は1だけで、K→A とは続かない', () => {
        expect(meldShape(['4D', '5D', '6D'])).toMatchObject({ type: 'run', suit: 'D', low: 4, high: 6 });
        expect(meldShape(['AS', '2S', '3S'])).toMatchObject({ low: 1, high: 3 });
        expect(meldShape(['QS', 'KS', 'AS'])).toBe(null);
        expect(meldShape(['KS', 'AS', '2S'])).toBe(null);
        expect(meldShape(['4D', '5H', '6D'])).toBe(null);
        expect(meldShape(['4D', '6D', '7D'])).toBe(null);
        expect(meldShape([...'A23456789TJQK'].map(r => r + 'H'))).toMatchObject({ low: 1, high: 13 });
    });

    it('手札から作れる組を挙げる（4枚のセットは、3枚の組4通りと4枚の組）', () => {
        const melds = findMelds(['5S', '6S', '7S', '7H', '7D']).map(m => [...m].sort().join(' '));
        expect(melds).toContain('5S 6S 7S');
        expect(melds).toContain('7D 7H 7S');
        expect(findMelds(['5S', '9H', 'KD'])).toEqual([]);
        expect(findMelds(['7S', '7H', '7D', '7C']).length).toBe(5);
        expect(findMelds(['3H', '4H', '5H', '6H']).length).toBe(3);
    });
});

describe('デッドウッドと分け方', () => {
    it('札の点：A=1・2〜10=その数・J Q K=10', () => {
        expect(['AS', '2S', 'TS', 'JS', 'QS', 'KS'].map(cardPoints)).toEqual([1, 2, 10, 10, 10, 10]);
        expect(handPoints(['AS', 'KD', '5C'])).toBe(16);
    });

    it('デッドウッドが最も少なくなる分け方を選ぶ', () => {
        const a = bestArrangement(['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'KD', 'AH', '2D']);
        expect(a.melds.map(m => [...m].sort().join(' ')).sort()).toEqual(['3S 4S 5S', '7C 7D 7H'].sort());
        expect(a.points).toBe(9 + 10 + 1 + 2);
        expect(deadwoodOf(['3S', '9H', 'KD'])).toBe(22);
    });

    it('同じ札が2つの組に入る形は、点の少ない方を選ぶ（7S は、セットかランのどちらかだけ）', () => {
        // 7S7H7D のセットと 5S6S7S のランは、7S が重なる。残りの点が少ない方
        const a = bestArrangement(['5S', '6S', '7S', '7H', '7D', 'KC', 'QC', '2D', '3D', '4D']);
        expect(a.points).toBe(deadwoodOf(['5S', '6S', '7S', '7H', '7D', 'KC', 'QC', '2D', '3D', '4D']));
        expect(a.melds.flat().length + a.deadwood.length).toBe(10);
        // 2-3-4D は必ず組になる
        expect(a.melds.some(m => m.includes('2D'))).toBe(true);
    });

    it('ジンの形（10枚がすべて組）は0点', () => {
        expect(deadwoodOf(['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', 'QC'])).toBe(0);
        expect(deadwoodOf(['3S', '4S', '5S', '6S', '7H', '7D', '7C', '9C', 'TC', 'JC'])).toBe(0);
    });
});

describe('レイオフ', () => {
    it('セットは4枚目に、ランは両端に続く札を足せる', () => {
        const set = meldShape(['7S', '7H', '7D']);
        expect(canLayoff(set, '7C')).toBe(true);
        expect(canLayoff(set, '8C')).toBe(false);
        expect(canLayoff(meldShape(['7S', '7H', '7D', '7C']), '7S')).toBe(false);
        const run = meldShape(['4D', '5D', '6D']);
        expect(layoffInto(run, '7D').cards).toEqual(['4D', '5D', '6D', '7D']);
        expect(layoffInto(run, '3D').low).toBe(3);
        expect(canLayoff(run, '8D')).toBe(false);
        expect(canLayoff(run, '7H')).toBe(false);
        // A はランの下にだけ続く（K の上には続かない）
        expect(canLayoff(meldShape(['2S', '3S', '4S']), 'AS')).toBe(true);
        expect(canLayoff(meldShape(['JS', 'QS', 'KS']), 'AS')).toBe(false);
    });

    it('ノックした人の組の分け方は、デッドウッドが同じなら相手がレイオフしにくい方', () => {
        // 7S7H7D7C を、セット4枚と、ランの7S＋セット3枚に分けられる形
        const a = knockerArrangement(['7S', '7H', '7D', '7C', '8S', '9S', 'TS', '2C', '3D', 'KH']);
        expect(a.points).toBe(2 + 3 + 10);
        expect(a.melds.length).toBe(2);
    });
});

describe('点の数え方', () => {
    it('ノック：ノックした人のデッドウッドが少なければ、その差', () => {
        expect(scoreKnock(4, 15)).toEqual({ kind: 'knock', winner: 'knocker', points: 11 });
    });
    it('ジン：相手のデッドウッド＋ボーナス', () => {
        expect(scoreKnock(0, 12)).toEqual({ kind: 'gin', winner: 'knocker', points: 12 + GIN_BONUS });
    });
    it('アンダーカット：相手のデッドウッドが同じか少ないとき、相手が差＋ボーナス', () => {
        expect(scoreKnock(6, 6)).toEqual({ kind: 'undercut', winner: 'defender', points: UNDERCUT_BONUS });
        expect(scoreKnock(8, 3)).toEqual({ kind: 'undercut', winner: 'defender', points: 5 + UNDERCUT_BONUS });
    });
});

describe('はじめの配り方', () => {
    it('10枚ずつ配り、1枚が捨て札、残り31枚が山札。上札を取るかパスして始まる', () => {
        const game = makeGame(3);
        expect(game.players.map(p => p.hand.length)).toEqual([HAND_SIZE, HAND_SIZE]);
        expect(game.pile.length).toBe(1);
        expect(game.stock.length).toBe(52 - 20 - 1);
        expect(new Set([...game.stock, ...game.pile, ...game.players.flatMap(p => p.hand)]).size).toBe(52);
        expect(game.dealer).toBe(1);
        expect(game.turn).toBe(0);
        expect(game.offer).toBe(1);
        expect(game.phase).toBe('draw');
    });

    it('2人ともパスしたら、配る人でない人が山札から引く（上札は取れない）', () => {
        const game = makeGame(3);
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(false);
        expect(send(game, 0, { type: 'pass' })).toBe(true);
        expect(game.turn).toBe(1);
        expect(send(game, 1, { type: 'pass' })).toBe(true);
        expect(game.turn).toBe(0);
        expect(game.offer).toBe(3);
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(false);
        expect(send(game, 0, { type: 'pass' })).toBe(false);
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.offer).toBe(0);
        expect(game.phase).toBe('discard');
    });

    it('上札を取った人は、取った札をその番には捨てられない', () => {
        const game = makeGame(3);
        const top = game.pile.at(-1);
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(game.players[0].hand.length).toBe(11);
        expect(send(game, 0, { type: 'discard', card: top })).toBe(false);
        expect(game.lastError).toMatch('取った捨て札');
        const other = game.players[0].hand.find(c => c !== top);
        expect(send(game, 0, { type: 'discard', card: other })).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.offer).toBe(0);
    });

    it('相手の番や、持っていない札は断る（状態を変えない）', () => {
        const game = makeGame(3);
        const before = snapshot(game);
        expect(send(game, 1, { type: 'pass' })).toBe(false);
        expect(send(game, 0, { type: 'discard', card: 'AS' })).toBe(false);
        expect(send(game, 0, { type: 'knock', card: 'AS' })).toBe(false);
        expect(send(game, 0, { type: 'nothing' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('ノックとジン', () => {
    // 席0が11枚持って捨てる段階。残りの10枚は 3S4S5S 7H7D7C 9C TC JC ＋ 1枚
    const ginHand = ['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', 'QC', 'KD'];

    it('デッドウッドが10点を超えるうちは、ノックできない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'KC', 'QD', '2H', 'AD'], ['2S', '2H', '9D', 'KS', 'AC', '5C', '6H', 'TH', 'JD', '4C']] });
        const before = snapshot(game);
        expect(send(game, 0, { type: 'knock', card: 'KC' })).toBe(false);
        expect(game.lastError).toMatch('10点');
        expect(snapshot(game)).toBe(before);
    });

    it('ジン（デッドウッド0）：相手のデッドウッド＋25点。レイオフはできない', () => {
        const game = makeGame(1);
        setup(game, { hands: [ginHand, ['2S', '2H', '9D', 'KS', 'AC', '5C', '6H', 'TH', 'JD', '4C']] });
        expect(send(game, 0, { type: 'knock', card: 'KD' })).toBe(true);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ kind: 'gin', winner: 0, knocker: 0 });
        expect(end.points).toBe(end.defDW + GIN_BONUS);
        expect(game.players[0].score).toBe(end.points);
        expect(game.round).toBe(2); // 次のハンドが配られた
        expect(game.players.map(p => p.hand.length)).toEqual([10, 10]);
    });

    it('ノック：相手がレイオフして、点を数える。レイオフは手札の札を足すだけ', () => {
        const game = makeGame(1);
        // 席0：3S4S5S 7H7D7C 9C TC JC ＋ 2D（デッドウッド2）。捨てる KD
        // 席1：6S を持っている（3S4S5S の隣）。ほかは組なし
        setup(game, { hands: [[...ginHand.slice(0, 9), '2D', 'KD'], ['6S', '2H', '9D', 'KS', 'AC', '5C', '8H', 'TH', 'QD', '4C']] });
        expect(send(game, 0, { type: 'knock', card: 'KD' })).toBe(true);
        expect(game.phase).toBe('layoff');
        expect(game.turn).toBe(1);
        expect(game.show.melds.length).toBe(3);
        expect(send(game, 1, { type: 'layoff', card: '9D', meld: 'k1' })).toBe(false);
        const run = game.show.melds.find(m => m.type === 'run' && m.suit === 'S');
        expect(send(game, 1, { type: 'layoff', card: '6S', meld: run.id })).toBe(true);
        // もう足せる札がないので、自動で点を数える（組が3S4S5S6Sになったまま）
        const layoff = game.events.find(e => e.type === 'layoff');
        expect(layoff.meld.cards).toEqual(['3S', '4S', '5S', '6S']);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.knockDW).toBe(2);
        expect(end.kind).toBe('knock');
        expect(end.defDW).toBe(deadwoodOf(['2H', '9D', 'KS', 'AC', '5C', '8H', 'TH', 'QD', '4C']));
        expect(end.points).toBe(end.defDW - 2);
        expect(end.reveal[1].deadwood.includes('6S')).toBe(false);
    });

    it('相手がレイオフできる札が1枚もなければ、すぐ点を数える', () => {
        const game = makeGame(1);
        setup(game, { hands: [[...ginHand.slice(0, 9), '2D', 'KD'], ['2H', '9D', 'KS', 'AC', '5C', '8H', 'TH', 'QD', '4C', 'JH']] });
        expect(send(game, 0, { type: 'knock', card: 'KD' })).toBe(true);
        expect(game.events.some(e => e.type === 'roundEnd')).toBe(true);
        expect(game.phase).toBe('draw');
    });

    it('アンダーカット：相手のデッドウッドが同じか少ないと、相手が差＋25点', () => {
        const game = makeGame(1);
        // 席0はデッドウッド 8 でノック。席1は組が多く、デッドウッド 3（6S をレイオフしても、数え直して 3 のまま）
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', 'AD', '8D'], ['2H', '3H', '4H', '6D', '6C', '6S', 'QC', 'QD', 'QH', '3D']] });
        expect(send(game, 0, { type: 'knock', card: 'AD' })).toBe(true);
        expect(game.phase).toBe('layoff');
        expect(send(game, 1, { type: 'done' })).toBe(true);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ kind: 'undercut', winner: 1, knockDW: 8, defDW: 3, points: 5 + UNDERCUT_BONUS });
        expect(game.players[1].score).toBe(5 + UNDERCUT_BONUS);
    });

    it('目標の点に着いたら、その人の勝ち', () => {
        const game = makeGame(1, { target: 50 });
        game.players[0].score = 40;
        setup(game, { hands: [ginHand, ['2S', '2H', '9D', 'KS', 'AC', '5C', '6H', 'TH', 'JD', '4C']] });
        expect(send(game, 0, { type: 'knock', card: 'KD' })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(send(game, 1, { type: 'draw', from: 'stock' })).toBe(false);
    });

    it('目標の点は 50・100・150（知らない値は100）', () => {
        expect([50, 100, 150, 70, undefined].map(normalizeTarget)).toEqual([50, 100, 150, 100, 100]);
    });
});

describe('山札が尽きたとき', () => {
    it('山札が2枚になって、引いた人がノックせずに捨てたら、そのハンドは流れる（点は動かない）', () => {
        const game = makeGame(2);
        const hand = game.players[0].hand;
        setup(game, { phase: 'draw', stock: ['2C', '3C', '4C'] });
        send(game, 0, { type: 'pass' }); // offer の状態を壊さないよう、いったん普通の番にする
        game.offer = 0;
        game.turn = 0;
        game.phase = 'draw';
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.stock.length).toBe(2);
        const card = game.players[0].hand.find(c => c !== game.taken && deadwoodOf(game.players[0].hand.filter(x => x !== c)) > KNOCK_MAX);
        const round = game.round;
        expect(send(game, 0, { type: 'discard', card })).toBe(true);
        expect(game.events.some(e => e.type === 'roundEnd' && e.kind === 'draw')).toBe(true);
        expect(game.round).toBe(round + 1);
        expect(game.players.map(p => p.score)).toEqual([0, 0]);
        expect(hand.length).toBe(10);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを作り直せる', () => {
        const game = new Game(players(), { seed: 11, target: 50 });
        const rng = (n) => Math.floor(Math.abs(Math.sin(n * 12.9898)) * 1000);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const options = [];
            if (game.phase === 'draw') options.push(game.offer === 1 || game.offer === 2 ? { type: 'pass' } : { type: 'draw', from: 'stock' });
            else if (game.phase === 'discard') game.players[seat].hand.filter(c => c !== game.taken).forEach(card => options.push({ type: 'discard', card }));
            else options.push({ type: 'done' });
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
});

describe('札の並び', () => {
    it('数字順とマーク順', () => {
        expect(sortCards(['KS', '2H', 'AD', '2S'], 'rank')).toEqual(['AD', '2S', '2H', 'KS']);
        expect(sortCards(['KS', '2H', 'AD', '2S'], 'suit')).toEqual(['2S', 'KS', '2H', 'AD']);
        expect(DECK.length).toBe(52);
    });
});
