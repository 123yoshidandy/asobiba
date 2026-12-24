import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZE, YANIV_MAX, ASSAF_PENALTY, groupShape, discardOptions, groupEnds, scoreRound, halveScore, cardPoints, handPoints, canYaniv,
    sortCards, normalizeTarget, yanivBlock
} from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, send, snapshot } from './helpers.js';

describe('札と点', () => {
    it('54枚（ジョーカー2枚）。点は A=1・2〜10=その数・J Q K=10・ジョーカー=0', () => {
        expect(DECK.length).toBe(54);
        expect(new Set(DECK).size).toBe(54);
        expect(['AS', '2S', 'TS', 'JS', 'QS', 'KS', 'X1', 'X2'].map(cardPoints)).toEqual([1, 2, 10, 10, 10, 10, 0, 0]);
        expect(handPoints(['AS', 'KD', '5C', 'X1'])).toBe(16);
    });

    it('7点以下ならヤニブできる', () => {
        expect(canYaniv(['AS', '2S', '3C', 'X1', 'AD'])).toBe(true);
        expect(canYaniv(['AS', '2S', '3C', '2D', 'AD'])).toBe(false); // 9点
        expect(YANIV_MAX).toBe(7);
        expect(canYaniv([])).toBe(false);
    });

    it('手札の並び：数字順・マーク順。ジョーカーは最後', () => {
        expect(sortCards(['KS', 'X1', '2H', '2S', 'AC'])).toEqual(['AC', '2S', '2H', 'KS', 'X1']);
        expect(sortCards(['2H', 'AH', '3S', 'X2', 'AS'], 'suit')).toEqual(['AS', '3S', 'AH', '2H', 'X2']);
    });

    it('目標の点は50・100・200（知らない値は100）', () => {
        expect([50, 100, 200].map(normalizeTarget)).toEqual([50, 100, 200]);
        expect(normalizeTarget(70)).toBe(100);
        expect(normalizeTarget(undefined)).toBe(100);
    });
});

describe('捨てられる形', () => {
    it('1枚・同じ数字の2枚以上（セット）・同じマークで続く3枚以上（ラン）', () => {
        expect(groupShape(['7S'])).toMatchObject({ type: 'single', points: 7 });
        expect(groupShape(['7S', '7H'])).toMatchObject({ type: 'set', rank: 7, points: 14 });
        expect(groupShape(['7S', '7H', '7D', '7C'])).toMatchObject({ type: 'set' });
        expect(groupShape(['4D', '5D', '6D'])).toMatchObject({ type: 'run', suit: 'D', low: 4, high: 6, cards: ['4D', '5D', '6D'] });
        expect(groupShape(['6D', '4D', '5D']).cards).toEqual(['4D', '5D', '6D']);
        expect(groupShape([...'A23456789TJQK'].map(r => r + 'H'))).toBe(null); // 13枚は、一度には持てない
    });

    it('組にならない形：数字違いの2枚・2枚の連番・マーク違い・飛び・同じ札の重なり', () => {
        expect(groupShape(['7S', '8S'])).toBe(null);
        expect(groupShape(['7S', '9H'])).toBe(null);
        expect(groupShape(['4D', '5H', '6D'])).toBe(null);
        expect(groupShape(['4D', '6D', '7D'])).toBe(null);
        expect(groupShape(['7S', '7S'])).toBe(null);
        expect(groupShape([])).toBe(null);
        expect(groupShape(['ZZ'])).toBe(null);
        expect(groupShape('7S')).toBe(null);
    });

    it('A は1だけ：A-2-3 はラン、Q-K-A と K-A-2 はラン', () => {
        expect(groupShape(['AS', '2S', '3S'])).toMatchObject({ low: 1, high: 3 });
        expect(groupShape(['QS', 'KS', 'AS'])).toBe(null);
        expect(groupShape(['KS', 'AS', '2S'])).toBe(null);
    });

    it('ジョーカーは、どの札の代わりにもなる（セットにも、ランにも）', () => {
        expect(groupShape(['7S', 'X1'])).toMatchObject({ type: 'set', rank: 7, cards: ['7S', 'X1'] });
        expect(groupShape(['X1', 'X2'])).toMatchObject({ type: 'set', rank: 0, points: 0 });
        expect(groupShape(['7S', '7H', 'X1', 'X2']).cards.length).toBe(4);
        expect(groupShape(['5H', 'X1', '7H']).cards).toEqual(['5H', 'X1', '7H']);
        expect(groupShape(['5H', '7H', 'X1']).cards).toEqual(['5H', 'X1', '7H']);
        expect(groupShape(['5H', '8H', 'X1'])).toBe(null);            // 飛びが2つ
        expect(groupShape(['5H', '8H', 'X1', 'X2']).cards).toEqual(['5H', 'X1', 'X2', '8H']);
        expect(groupShape(['5H', '6H', 'X1'])).toMatchObject({ low: 5, high: 7, cards: ['5H', '6H', 'X1'] }); // 余ったジョーカーは大きい側
    });

    it('ランに余ったジョーカーは、K の次には付けず、小さい側に付く', () => {
        expect(groupShape(['QH', 'KH', 'X1'])).toMatchObject({ low: 11, high: 13, cards: ['X1', 'QH', 'KH'] });
        expect(groupShape(['KH', 'X1', 'X2'])).toMatchObject({ type: 'set', rank: 13 }); // セットとしても組める（セットを先に見る）
        expect(groupShape(['AH', '2H', 'X1'])).toMatchObject({ low: 1, high: 3 });
    });

    it('手札から捨てられる形を、すべて挙げる', () => {
        const options = discardOptions(['4D', '5D', '6D', '6H', 'KS']);
        const names = options.map(o => [...o.cards].sort().join(' '));
        expect(names).toContain('4D'); // 1枚
        expect(names).toContain('4D 5D 6D'); // ラン
        expect(names).toContain('6D 6H'); // セット
        expect(names).not.toContain('4D 5D'); // 2枚の連番は不可
        expect(options.length).toBe(5 + 2);
    });

    it('引ける端：1枚ならその札、2枚以上なら左右の端', () => {
        expect(groupEnds(['4D'])).toEqual(['4D']);
        expect(groupEnds(['4D', '5D', '6D'])).toEqual(['4D', '6D']);
        expect(groupEnds(['7S', '7H'])).toEqual(['7S', '7H']);
    });
});

describe('点の数え方', () => {
    it('ヤニブが通る：宣言した人は0点、ほかの人は手札の点', () => {
        expect(scoreRound([5, 11, 18], 0)).toEqual({ kind: 'yaniv', assafer: null, gains: [0, 11, 18] });
        expect(scoreRound([11, 5, 18], 1)).toEqual({ kind: 'yaniv', assafer: null, gains: [11, 0, 18] });
    });

    it('アサフ：ほかの人が同じか少ないと、宣言した人は手札＋30点。いちばん低い人は0点', () => {
        expect(scoreRound([6, 4, 9], 0)).toEqual({ kind: 'assaf', assafer: 1, gains: [6 + ASSAF_PENALTY, 0, 9] });
        // 同じ点でもアサフ
        expect(scoreRound([5, 5], 0)).toEqual({ kind: 'assaf', assafer: 1, gains: [5 + ASSAF_PENALTY, 0] });
    });

    it('アサフの0点は、いちばん低い人。同点なら、宣言した人の次から手番の順で早い人', () => {
        // 宣言が席2のとき、次の席3 → 席0 → 席1 の順。席1と席3が同点なら、席3が先
        expect(scoreRound([7, 3, 4, 3], 2).assafer).toBe(3);
        const r = scoreRound([4, 3, 3], 0);
        expect(r.assafer).toBe(1);
        expect(r.gains).toEqual([4 + ASSAF_PENALTY, 0, 3]);
        const wrap = scoreRound([3, 5, 2, 2], 1);
        expect(wrap.assafer).toBe(2);
        expect(wrap.gains).toEqual([3, 5 + ASSAF_PENALTY, 0, 2]);
    });

    it('点を足してちょうど50の倍数なら半分。ほかはそのまま', () => {
        expect(halveScore(50)).toBe(25);
        expect(halveScore(100)).toBe(50);
        expect(halveScore(150)).toBe(75);
        expect(halveScore(0)).toBe(0);
        expect(halveScore(49)).toBe(49);
        expect(halveScore(51)).toBe(51);
    });
});

describe('はじめの配り方', () => {
    it.each([2, 3, 4, 5])('%i人：5枚ずつ配り、1枚が捨て札、残りが山札。席0から始まる', (count) => {
        const game = makeGame(3, { count });
        expect(game.players.map(p => p.hand.length)).toEqual(Array(count).fill(HAND_SIZE));
        expect(game.pile.length).toBe(1);
        expect(game.pile[0].cards.length).toBe(1);
        expect(game.stock.length).toBe(54 - count * HAND_SIZE - 1);
        expect(new Set([...game.stock, ...game.pile.flatMap(g => g.cards), ...game.players.flatMap(p => p.hand)]).size).toBe(54);
        expect(game.dealer).toBe(count - 1);
        expect(game.turn).toBe(0);
        expect(game.phase).toBe('discard');
    });

    it('人数は2〜5人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(6))).toThrow();
    });

    it('配る人は1ラウンドごとに交代し、配る人の次の人から始める', () => {
        const game = makeGame(3, { count: 3 });
        expect([game.dealer, game.turn]).toEqual([2, 0]);
        setup(game, { hands: [['AS', '2S', 'X1', 'AD', 'AC'], ['9S', '9H', '9D', 'KS', 'KH'], ['8S', '8H', '8D', 'QS', 'QH']] });
        expect(send(game, 0, { type: 'yaniv' })).toBe(true);
        expect(game.round).toBe(2);
        expect([game.dealer, game.turn]).toEqual([0, 1]);
    });
});

describe('捨てる・引く', () => {
    const hands2 = [['4D', '5D', '6D', '6H', 'KS'], ['2S', '3H', '9D', 'KC', 'QH']];

    it('捨てると、引く段階になる。まとめて捨てられる。手札は減る', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2, pile: [['2C']], stock: ['9H'] });
        expect(send(game, 0, { type: 'discard', cards: ['6D', '4D', '5D'] })).toBe(true);
        expect(game.phase).toBe('draw');
        expect(game.turn).toBe(0);
        expect(game.players[0].hand).toEqual(sortCards(['6H', 'KS']));
        expect(game.pile.at(-1).cards).toEqual(['4D', '5D', '6D']);
        expect(game.thrown[0]).toEqual(['4D', '5D', '6D']);
    });

    it('形にならない札・持っていない札・空は断る（状態を変えない）', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2 });
        const before = snapshot(game);
        expect(send(game, 0, { type: 'discard', cards: ['4D', 'KS'] })).toBe(false);
        expect(game.lastError).toMatch('いっしょには');
        expect(send(game, 0, { type: 'discard', cards: ['4D', '5D'] })).toBe(false);
        expect(send(game, 0, { type: 'discard', cards: ['AS'] })).toBe(false);
        expect(game.lastError).toMatch('持っていない');
        expect(send(game, 0, { type: 'discard', cards: [] })).toBe(false);
        expect(send(game, 0, { type: 'discard' })).toBe(false);
        expect(send(game, 0, { type: 'discard', cards: '4D' })).toBe(false);
        expect(send(game, 1, { type: 'discard', cards: ['2S'] })).toBe(false); // 相手の番
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(false);    // まだ捨てていない
        expect(send(game, 0, { type: 'nothing' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('山札から引くと、次の人の番になる', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2, pile: [['2C']], stock: ['9H', '3C'] });
        send(game, 0, { type: 'discard', cards: ['KS'] });
        expect(send(game, 0, { type: 'discard', cards: ['6H'] })).toBe(false); // 続けて捨てられない
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.players[0].hand).toContain('3C');
        expect(game.players[0].hand.length).toBe(5);
        expect(game.turn).toBe(1);
        expect(game.phase).toBe('discard');
        expect(game.known[0]).toEqual([]);
    });

    it('直前の人が捨てた組の、端の札だけを引ける。引いた札は、みんなが知る', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2, pile: [['2C'], ['7S', '8S', '9S']], stock: ['9H', '3C'], turn: 1 });
        send(game, 1, { type: 'discard', cards: ['KC'] });
        expect(send(game, 1, { type: 'draw', from: 'discard', card: '8S' })).toBe(false); // 真ん中は引けない
        expect(game.lastError).toMatch('端');
        expect(send(game, 1, { type: 'draw', from: 'discard', card: 'KC' })).toBe(false); // いま捨てた札は引けない
        expect(send(game, 1, { type: 'draw', from: 'discard', card: '9S' })).toBe(true);
        expect(game.players[1].hand).toContain('9S');
        expect(game.known[1]).toEqual(['9S']);
        expect(game.pile.at(-2).cards).toEqual(['7S', '8S']);
        expect(game.turn).toBe(0);
    });

    it('引ける札は、次の人から見える（直前の人の組）。1枚の組は、そのまま引ける', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2, pile: [['2C'], ['QS']], turn: 1 });
        expect(game.publicState().pickable).toEqual(['QS']);
        send(game, 1, { type: 'discard', cards: ['9D'] });
        expect(game.publicState().pickable).toEqual(['QS']);
        expect(game.publicState().top).toEqual(['9D']);
        expect(send(game, 1, { type: 'draw', from: 'discard', card: 'QS' })).toBe(true);
        expect(game.pile.map(g => g.cards)).toEqual([['2C'], ['9D']]); // 空になった組は消える
        expect(game.publicState().pickable).toEqual(['9D']);
    });

    it('引く場所が正しくなければ断る', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2 });
        send(game, 0, { type: 'discard', cards: ['KS'] });
        const before = snapshot(game);
        expect(send(game, 0, { type: 'draw', from: 'pile' })).toBe(false);
        expect(send(game, 0, { type: 'draw' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('山札がなくなったら、いちばん新しい組を残して、ほかの捨て札を切り直す', () => {
        const game = makeGame(1);
        setup(game, { hands: hands2, pile: [['2C'], ['3C', '3D'], ['9C']], stock: ['AH'], turn: 1 });
        send(game, 1, { type: 'discard', cards: ['9D'] });
        expect(send(game, 1, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.stock.length).toBe(4);
        expect(new Set(game.stock)).toEqual(new Set(['2C', '3C', '3D', '9C']));
        expect(game.pile.map(g => g.cards)).toEqual([['9D']]);
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
    });
});

describe('ヤニブ', () => {
    const calm = ['AS', '2S', 'X1', 'AD', 'AC']; // 5点
    const other = ['9S', '9H', '9D', 'KS', 'KH'];

    it('手札が7点を超えるうちは、ヤニブできない。捨てたあとはできない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '2S', '3C', '2D', 'AD'], other] });
        const before = snapshot(game);
        expect(send(game, 0, { type: 'yaniv' })).toBe(false);
        expect(game.lastError).toMatch('7点');
        expect(snapshot(game)).toBe(before);
        const ok = makeGame(1);
        setup(ok, { hands: [calm, other] });
        send(ok, 0, { type: 'discard', cards: ['AS'] });
        expect(send(ok, 0, { type: 'yaniv' })).toBe(false);
        expect(ok.turn).toBe(0);
    });

    it('ヤニブが通る：宣言した人は0点、ほかの人は手札の点。次のラウンドが配られる', () => {
        const game = makeGame(1);
        setup(game, { hands: [calm, other] });
        expect(send(game, 0, { type: 'yaniv' })).toBe(true);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ kind: 'yaniv', caller: 0, assafer: null, totals: [5, 47], gains: [0, 47] });
        expect(end.reveal[1]).toEqual(sortCards(other));
        expect(game.players.map(p => p.score)).toEqual([0, 47]);
        expect(game.round).toBe(2);
        expect(game.players.map(p => p.hand.length)).toEqual([5, 5]);
    });

    it('アサフ：宣言した人は手札＋30点。いちばん低い人は0点', () => {
        const game = makeGame(1, { count: 3 });
        // 席0は7点、席1は 1+0+0+2+2 = 5点（少ない）なのでアサフ
        setup(game, { hands: [['AS', '2S', '2C', 'AD', 'AC'], ['AH', 'X1', 'X2', '2H', '2D'], other] });
        send(game, 0, { type: 'yaniv' });
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ kind: 'assaf', caller: 0, assafer: 1, totals: [7, 5, 47] });
        expect(end.gains).toEqual([7 + ASSAF_PENALTY, 0, 47]);
        expect(game.players.map(p => p.score)).toEqual([37, 0, 47]);
    });

    it('ちょうど50になったら半分（印が付く）', () => {
        const game = makeGame(1);
        game.players[1].score = 3;
        setup(game, { hands: [calm, other] });
        send(game, 0, { type: 'yaniv' });
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.halved).toEqual([false, true]);
        expect(game.players[1].score).toBe(25);
    });

    it('目標の点を超えたらゲームが終わり、いちばん点が低い人の勝ち。ちょうど目標は続く', () => {
        const game = makeGame(1, { target: 50 });
        game.players[1].score = 5;
        setup(game, { hands: [calm, ['9S', '9H', '9D', 'KS', 'KH']] }); // 47点：52点で超える
        send(game, 0, { type: 'yaniv' });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.actors()).toEqual([]);
        expect(send(game, 0, { type: 'yaniv' })).toBe(false);

        const stay = makeGame(1, { target: 50 });
        stay.players[1].score = 1;
        setup(stay, { hands: [calm, other] }); // 48 → 49 は超えない
        send(stay, 0, { type: 'yaniv' });
        expect(stay.isOver()).toBe(false);
    });

    it('同点なら、同時に勝ち', () => {
        const game = makeGame(1, { target: 50 });
        game.players[0].score = 10;
        game.players[1].score = 10;
        game.endGame();
        expect(game.winners).toEqual([0, 1]);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: [0, 1] });
    });
});

describe('記録からの再現', () => {
    it.each([1, 2, 3])('CPU で最後まで進めた記録から、同じ状態を作り直せる（人数 %i+1）', (n) => {
        const count = n + 1;
        const game = makeGame(n, { count, target: 50 });
        for (let i = 0; i < 20000 && !game.isOver(); i++) {
            runCpuStep(game, game.turn, PROFILES.normal);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現できる', () => {
        const game = makeGame(5, { count: 3 });
        for (let i = 0; i < 40; i++) runCpuStep(game, game.turn, PROFILES.strong);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.turn).toBe(game.turn);
    });

    it('通らない記録は、再現のときに例外にする', () => {
        const game = makeGame(5);
        expect(() => Game.replay(game.persist().players, game.persist().options, [{ playerId: 1, command: { type: 'yaniv' } }])).toThrow();
    });
});

describe('画面の「ヤニブ」', () => {
    it('捨てる札を選んでいる間は押せない', () => {
        const hand = ['AS', '2S', '3C'];
        expect(yanivBlock(hand, [])).toBeNull();
        expect(yanivBlock(hand, ['AS'])).toBe('picked');
        expect(yanivBlock(['KS'], [])).toBe('points');
    });
});
