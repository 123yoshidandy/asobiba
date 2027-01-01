import { describe, it, expect } from 'vitest';
import Game, { DECK, HAND_SIZE, trickWinner, legalCards, meldOptions, meldDefs, normalizeTarget, TARGETS, DEFAULT_TARGET, isBrisque } from '../public/js/game.js';
import { players, makeGame, setup, act, snapshot } from './helpers.js';
import { dealGoalText } from '../public/js/game-view.js';

const ids = (options) => options.map(o => o.id);

describe('札と配り', () => {
    it('64枚（32枚が2組）を、各自8枚ずつ配り、山札は48枚。最後の1枚が表向きの切り札', () => {
        expect(DECK.length).toBe(64);
        const game = makeGame(3);
        expect(game.players.map(p => p.hand.length)).toEqual([HAND_SIZE, HAND_SIZE]);
        expect(game.stock.length).toBe(48);
        expect(game.trump).toBe(game.stock.at(-1)[1]);
        const all = [...game.players[0].hand, ...game.players[1].hand, ...game.stock].sort();
        expect(all).toEqual([...DECK].sort());
        expect(game.turn).toBe(0); // 最初の親は席1。子の席0が先に出す
    });

    it('目標の点は500・1000・1500。知らない値は1000', () => {
        expect(TARGETS).toEqual([500, 1000, 1500]);
        expect(normalizeTarget(1500)).toBe(1500);
        expect(normalizeTarget(7)).toBe(DEFAULT_TARGET);
        expect(DEFAULT_TARGET).toBe(1000);
    });

    it('親は、表向きの切り札が7なら10点', () => {
        let found = null;
        for (let seed = 1; seed < 200 && !found; seed++) {
            const g = makeGame(seed);
            if (g.trumpFace[0] === '7') found = g;
        }
        expect(found.scores[found.dealer]).toBe(10);
        expect(found.scores[1 - found.dealer]).toBe(0);
    });
});

describe('トリック', () => {
    it('同じスートなら高いほう、切り札が出ていれば切り札。同じ札なら先に出した人', () => {
        expect(trickWinner([{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }], 'H')).toBe(1);
        expect(trickWinner([{ seat: 0, card: 'AS' }, { seat: 1, card: '7H' }], 'H')).toBe(1);
        expect(trickWinner([{ seat: 0, card: 'AS' }, { seat: 1, card: 'KD' }], 'H')).toBe(0);
        expect(trickWinner([{ seat: 0, card: 'TS' }, { seat: 1, card: 'TS' }], 'H')).toBe(0);
    });

    it('山札があるあいだは、どの札も出せる。山札がなくなったら、スートについて勝てる札を出す', () => {
        const hand = ['9S', 'KS', 'QD', '7H'];
        const trick = [{ seat: 1, card: 'JS' }];
        expect(legalCards(hand, trick, 'H', false).sort()).toEqual([...hand].sort());
        expect(legalCards(hand, trick, 'H', true)).toEqual(['KS']);
        expect(legalCards(['9S', '8S', 'QD'], trick, 'H', true).sort()).toEqual(['8S', '9S']);
        expect(legalCards(['QD', '7H', '8C'], trick, 'H', true)).toEqual(['7H']);
        expect(legalCards(['QD', '8C'], trick, 'H', true).sort()).toEqual(['8C', 'QD']);
    });

    it('取った人がメルドを選ぶ番になり、そのあと取った人が先に引き、先に出す', () => {
        const game = makeGame(1);
        setup(game, { hands: [['KS', 'QS', '7C', '8C', '9C', 'JC', '7D', '8D'], ['9S', '8S', '7S', 'JD', '9D', 'QC', 'KC', 'AC']], stock: ['7D', '8D', '9D', 'KH'], turn: 0 });
        act(game, '7C', '9S');
        expect(game.trick).toEqual([]);
        expect(game.phase).toBe('meld');
        expect(game.turn).toBe(0);
        expect(ids(game.meldFor(0))).toEqual(['marriage:S']);
        expect(game.players[0].hand.length).toBe(7); // まだ引いていない
        act(game, { type: 'skip' });
        expect(game.phase).toBe('play');
        expect(game.players[0].hand.length).toBe(8);
        expect(game.players[1].hand.length).toBe(8);
        expect(game.stock.length).toBe(2);
        expect(game.turn).toBe(0);
    });

    it('宣言できるメルドがなければ、すぐに引いて進む', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '7C', '8C', '9C', 'JC', '7D', '8D', '9D'], ['9S', '8S', '7S', 'JD', 'QC', 'KC', 'AC', 'TC']], stock: ['7D', '8D', '9D', 'KH'], turn: 0 });
        act(game, 'AS', '9S');
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(0);
        expect(game.players[0].hand.length).toBe(8);
        expect(game.players[0].brisques).toBe(1);
    });

    it('最後の2枚：取った人が1枚引き、負けた人が表向きの切り札を引く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '7C', '8C', '9C', 'JC', '7D', '8D'], ['9S', '8S', '7S', 'JD', 'QC', 'KC', 'AC']], stock: ['9D', 'KH'], turn: 0 });
        act(game, 'AS', '9S');
        expect(game.stock).toEqual([]);
        expect(game.players[0].hand).toContain('9D');
        expect(game.players[1].hand).toContain('KH');
        expect(game.trumpTakenBy).toBe(1);
        expect(game.isStrict()).toBe(true);
    });
});

describe('メルド', () => {
    const opts = (hand, table = [], trump = 'H') => meldOptions(hand, table.map(c => (typeof c === 'string' ? { card: c, kinds: [] } : c)), trump);

    it('マリッジ：20点。切り札のスートは40点', () => {
        const list = opts(['KS', 'QS', 'KH', 'QH', '7C']);
        expect(list.find(o => o.id === 'marriage:S').points).toBe(20);
        expect(list.find(o => o.id === 'marriage:H').points).toBe(40);
        expect(meldDefs('H').find(d => d.id === 'sequence').points).toBe(250);
    });

    it('ベジーク40点・ダブルベジーク500点（ダブルは2枚ずつそろったとき）', () => {
        expect(ids(opts(['QS', 'JD', '7C']))).toEqual(['bezique']);
        expect(ids(opts(['QS', 'JD', 'QS', '7C']))).toEqual(['bezique']);
        expect(ids(opts(['QS', 'JD', 'QS', 'JD']))).toEqual(['bezique', 'double']);
    });

    it('同じ数の4枚：A 100・K 80・Q 60・J 40。4つのスートが必要', () => {
        const four = (rank) => opts(SUITS_OF(rank)).find(o => o.id === `four:${rank}`);
        expect(four('A').points).toBe(100);
        expect(four('K').points).toBe(80);
        expect(four('Q').points).toBe(60);
        expect(four('J').points).toBe(40);
        expect(opts(['AC', 'AD', 'AS', 'AS']).find(o => o.id === 'four:A')).toBeUndefined();
    });

    it('シークエンス：切り札の A・10・K・Q・J で250点', () => {
        const list = opts(['AH', 'TH', 'KH', 'QH', 'JH']);
        expect(list.find(o => o.id === 'sequence').points).toBe(250);
        expect(opts(['AS', 'TS', 'KS', 'QS', 'JS']).find(o => o.id === 'sequence')).toBeUndefined();
    });

    it('宣言には、手札から1枚以上、新しく使う。場の札は、ほかの種類のメルドに使い回せる（同じ種類には使えない）', () => {
        // K・Q がマリッジで場にある。手札の A・10・J でシークエンスが宣言できる
        const table = [{ card: 'KH', kinds: ['marriage'] }, { card: 'QH', kinds: ['marriage'] }];
        expect(ids(opts(['AH', 'TH', 'JH', '7C'], table))).toContain('sequence');
        // 場の K・Q だけでは、マリッジを繰り返せない
        expect(ids(opts(['7C'], table))).toEqual([]);
        // 手札にもう1組の K・Q があれば、もう一度マリッジ
        expect(ids(opts(['KH', 'QH'], table))).toContain('marriage:H');
        // 全部が場の札で、手札に同じ札がなければ宣言できない
        const seq = [{ card: 'AH', kinds: [] }, { card: 'TH', kinds: [] }, { card: 'KH', kinds: [] }, { card: 'QH', kinds: [] }, { card: 'JH', kinds: [] }];
        expect(ids(opts(['7C'], seq))).toEqual([]);
        // 場にある K・Q が種類の違う（ベジークなど）なら、手札の1枚と合わせて宣言できる
        expect(ids(opts(['QS'], [{ card: 'JD', kinds: [] }]))).toEqual(['bezique']);
    });

    it('宣言すると、札が場に残り、点が入る。宣言は1回のトリックに1つ', () => {
        const game = makeGame(1);
        setup(game, { hands: [['KS', 'QS', 'KH', 'QH', '7C', '8C', '9C', 'JC'], ['9S', '8S', '7S', 'JD', '9D', 'QC', 'KC', 'AC']], stock: ['7D', '8D', '9D', 'KD'], turn: 0 });
        act(game, '7C', '9S');
        expect(game.phase).toBe('meld');
        expect(game.applyCommand(1, { type: 'meld', id: 'marriage:S' })).toBe(false); // 取った人だけ
        expect(game.applyCommand(0, { type: 'meld', id: 'sequence' })).toBe(false);
        act(game, { type: 'meld', id: 'marriage:S' });
        expect(game.scores[0]).toBe(20);
        expect(game.players[0].table.map(t => t.card)).toEqual(['KS', 'QS']);
        expect(game.players[0].hand.length).toBe(5 + 1); // 手札5枚（8-1-2）＋引いた1枚
        expect(game.phase).toBe('play');
        expect(game.applyCommand(0, { type: 'meld', id: 'marriage:H' })).toBe(false); // 1回のトリックに1つ
        // 場の札も出せる
        act(game, 'KS');
        expect(game.players[0].table.map(t => t.card)).toEqual(['QS']);
    });
});

function SUITS_OF(rank) {
    return ['C', 'D', 'S', 'H'].map(s => rank + s);
}

describe('点', () => {
    it('切り札の7を出すと、すぐに10点（先に出しても受けても）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['7H', '8C', '9C', 'JC', '7D', '8D', '9D', 'JD'], ['9S', '8S', '7S', 'QC', 'KC', 'AC', 'TC', 'QD']], stock: ['7C', '8C', '9C', 'KD'], turn: 0, scores: [0, 0] });
        act(game, '7H');
        expect(game.scores[0]).toBe(10);
        act(game, '9S');
        expect(game.scores[1]).toBe(0);
    });

    it('メルドの宣言で点が入る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['KH', 'QH', '8C', '9C', 'JC', '7D', '8D', '9D'], ['9S', '8S', '7S', 'JD', 'QC', 'KC', 'AC', 'TC']], stock: ['7C', '8C', '9C', 'KD'], turn: 0, scores: [100, 0] });
        act(game, '8C', '9S', { type: 'meld', id: 'marriage:H' });
        expect(game.scores[0]).toBe(140);
    });

    it('配りの終わり：ブリスク（A・10）1枚10点と、最後のトリックの10点', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS'], ['9S']], stock: [], turn: 0, scores: [100, 100] });
        game.players[0].brisques = 3;
        game.players[1].brisques = 1;
        act(game, 'AS', '9S');
        expect(game.dealResult).toBe(null); // 次の配りが始まっている
        expect(game.lastDeal.gain).toEqual([3 * 10 + 10 + 10, 10]); // 取ったブリスク（AS で4枚目）＋最後のトリック
        expect(game.scores).toEqual([100 + 50, 110]);
        expect(game.round).toBe(2);
    });

    it('点が目標に着いた人の勝ち（メルドの宣言で着いたら、すぐに終わる）', () => {
        const game = makeGame(1, { target: 500 });
        setup(game, { hands: [['KH', 'QH', '8C', '9C', 'JC', '7D', '8D', '9D'], ['9S', '8S', '7S', 'JD', 'QC', 'KC', 'AC', 'TC']], stock: ['7C', '8C', '9C', 'KD'], turn: 0, scores: [470, 100] });
        act(game, '8C', '9S', { type: 'meld', id: 'marriage:H' });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('配りの終わりに2人とも目標に着いたら高いほうの勝ち。同点なら続ける', () => {
        const a = makeGame(1, { target: 500 });
        setup(a, { hands: [['AS'], ['9S']], stock: [], turn: 0, scores: [520, 510] });
        act(a, 'AS', '9S');
        expect(a.isOver()).toBe(true);
        expect(a.winners).toEqual([0]);
        const c = makeGame(1, { target: 500 });
        setup(c, { hands: [['AS'], ['9S']], stock: [], turn: 0, scores: [480, 500] });
        act(c, 'AS', '9S'); // 0 は 480+20＝500、1 は 500。同点なので続ける
        expect(c.isOver()).toBe(false);
        expect(c.round).toBe(2);
    });
});

describe('断る操作は状態を変えない', () => {
    it('番でない人・持っていない札・今はできない操作・山札がなくなったあとの決まり違反', () => {
        const game = makeGame(2);
        const before = snapshot(game);
        const other = 1 - game.turn;
        expect(game.applyCommand(other, { type: 'play', card: game.players[other].hand[0] })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', card: '9X' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'meld', id: 'sequence' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'skip' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', card: game.players[game.turn].hand[0], table: 'yes' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'bogus' })).toBe(false);
        expect(snapshot(game)).toBe(before);

        const strict = makeGame(1);
        setup(strict, { hands: [['AS', '9H'], ['KS', '7C']], stock: [], turn: 0 });
        act(strict, 'AS');
        expect(strict.applyCommand(1, { type: 'play', card: '7C' })).toBe(false); // KS（同じスート）を出す
        expect(strict.lastError).toContain('スペード');
    });
});

describe('記録からの再現', () => {
    it('操作を記録し、同じシードから同じ状態を再現できる', () => {
        const game = makeGame(11, { target: 500 });
        let steps = 0;
        while (!game.isOver() && steps++ < 400) {
            const seat = game.actors()[0];
            const meld = game.meldFor(seat);
            const card = game.legalFor(seat)[0];
            act(game, meld.length > 0 ? { type: 'meld', id: meld[0].id } : { type: 'play', card });
        }
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('再現できない記録は例外', () => {
        expect(() => Game.replay(players(), { seed: 1 }, [{ playerId: 0, command: { type: 'play', card: '9X' } }])).toThrow();
    });

    it('A と 10 だけが、ブリスク', () => {
        expect(DECK.filter(isBrisque).length).toBe(2 * 4 * 2); // A と 10 を、4スート×2組
    });
});

describe('配りの点の内訳と記録', () => {
    it('メルドと切り札の7の点を、席ごとに配りの中で数える', () => {
        const game = makeGame(1);
        setup(game, { hands: [['KS', 'QS', '8C'], ['9C', '8D', '7C']], stock: ['AC', 'AD', '9H'], phase: 'meld', lastWinner: 0 });
        game.players.forEach(p => { p.meldPoints = 0; p.sevenPoints = 0; });
        act(game, { type: 'meld', id: 'marriage:S' });
        expect(game.publicState().players.map(p => p.meldPoints)).toEqual([20, 0]);
        expect(game.publicState().players.map(p => p.sevenPoints)).toEqual([0, 0]);
    });

    it('取ったトリックの札と席を記録に残す。引いた札は残さない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '8C'], ['KS', '8D']], stock: ['AC', 'AD', '9H'] });
        const before = game.logs.length;
        act(game, 'AS', 'KS');
        expect(game.logs.slice(before)).toEqual(['P1 スペードのA、P2 スペードのK → P1が取った']);
    });
});

describe('配りの結果に添える文', () => {
    it('2人とも目標以上の同点なら、次の配りへ進む理由を出す', () => {
        expect(dealGoalText([1010, 1010], 1000)).toBe('同点なので、次の配りへ進みます');
        expect(dealGoalText([400, 400], 1000)).toBe('先に 1000 点に着いた人の勝ちです');
        expect(dealGoalText([1020, 990], 1000)).toBe('先に 1000 点に着いた人の勝ちです');
    });
});
