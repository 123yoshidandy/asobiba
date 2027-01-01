import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZE, SEVEN_BONUS, analyzeMeld, attachCards, swapJoker, enumerateMelds, cardUsable, whyNotMeld, handPoints, cardPoints,
    jokerStandsFor, sortCards, normalizeRounds
} from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, send, snapshot } from './helpers.js';

describe('組の形', () => {
    it('グループ：同じ数字でマークが違う3〜4枚。マークが重なる・5枚・数字違いは組にならない', () => {
        expect(analyzeMeld(['7S', '7H', '7D'])).toMatchObject({ type: 'group', rank: 7 });
        expect(analyzeMeld(['7S', '7H', '7D', '7C'])).toMatchObject({ type: 'group' });
        expect(analyzeMeld(['7S', '7H', '8D'])).toBe(null);
        expect(analyzeMeld(['7S', '7H'])).toBe(null);
        expect(analyzeMeld(['7S', '7S', '7H'])).toBe(null);
        expect(analyzeMeld(['7S', '7H', '7D', '7C', 'JO1'])).toBe(null);
    });

    it('ラン：同じマークで続く3枚以上。A は両端に使えるが、K→A→2 とは回れない', () => {
        expect(analyzeMeld(['4D', '5D', '6D'])).toMatchObject({ type: 'run', suit: 'D', low: 4, high: 6 });
        expect(analyzeMeld(['AS', '2S', '3S'])).toMatchObject({ low: 1, high: 3 });
        expect(analyzeMeld(['QS', 'KS', 'AS'])).toMatchObject({ low: 12, high: 14, cards: ['QS', 'KS', 'AS'] });
        expect(analyzeMeld(['KS', 'AS', '2S'])).toBe(null);
        expect(analyzeMeld(['4D', '5H', '6D'])).toBe(null);
        expect(analyzeMeld(['4D', '6D', '7D'])).toBe(null);
        const all = [...'A23456789TJQK'].map(r => r + 'H');
        expect(analyzeMeld(all)).toMatchObject({ low: 1, high: 13 });
    });

    it('ジョーカー：どの札の代わりにもなるが、本物の札を2枚以上入れる', () => {
        const run = analyzeMeld(['7S', 'JO1', '9S']);
        expect(run).toMatchObject({ type: 'run', low: 7, high: 9, cards: ['7S', 'JO1', '9S'] });
        expect(jokerStandsFor(run, 'JO1')).toBe('8S');
        expect(analyzeMeld(['7H', '7C', 'JO1'])).toMatchObject({ type: 'group', rank: 7 });
        expect(analyzeMeld(['7S', 'JO1', 'JO2'])).toBe(null);
        expect(analyzeMeld(['7S', '8S', 'JO1', 'JO2'])).toMatchObject({ type: 'run', low: 7, high: 10 });
        // ジョーカーが端の代わりをする：上を先に、上が A までなら下
        expect(analyzeMeld(['QS', 'KS', 'JO1'])).toMatchObject({ low: 12, high: 14 });
        expect(analyzeMeld(['5S', '6S', 'JO1'])).toMatchObject({ low: 5, high: 7 });
        expect(whyNotMeld(['7S', 'JO1', 'JO2'])).toMatch('本物');
        expect(whyNotMeld(['7S', '7H'])).toMatch('3枚以上');
    });

    it('手札から作れる組を挙げる', () => {
        const melds = enumerateMelds(['5S', '6S', '7S', '7H', '7D', 'JO1']).map(m => m.join(' '));
        expect(melds).toContain('5S 6S 7S');
        expect(melds).toContain('7S 7H 7D');
        expect(melds).toContain('5S 6S JO1');
        expect(enumerateMelds(['5S', '9H', 'KD'])).toEqual([]);
    });
});

describe('付け札と入れ替え', () => {
    it('ランには両端に続けて足せる。グループは4枚まで、まだないマークだけ', () => {
        const run = { id: 'a', owner: 0, ...analyzeMeld(['4D', '5D', '6D']) };
        expect(attachCards(run, ['7D']).cards).toEqual(['4D', '5D', '6D', '7D']);
        expect(attachCards(run, ['3D']).low).toBe(3);
        expect(attachCards(run, ['7D', '8D']).high).toBe(8);
        expect(attachCards(run, ['8D'])).toBe(null);
        expect(attachCards(run, ['7H'])).toBe(null);
        expect(attachCards(run, ['4D'])).toBe(null);
        const group = { id: 'b', owner: 0, ...analyzeMeld(['9S', '9H', '9D']) };
        expect(attachCards(group, ['9C']).cards.length).toBe(4);
        expect(attachCards(group, ['9S'])).toBe(null);
        expect(attachCards({ ...group, ...attachCards(group, ['9C']) }, ['JO1'])).toBe(null);
        // A は K の次にも付く
        const high = { id: 'c', owner: 0, ...analyzeMeld(['JS', 'QS', 'KS']) };
        expect(attachCards(high, ['AS'])).toMatchObject({ high: 14 });
        // ジョーカーは、上（なければ下）に足す。端を指定できる
        const run2 = { id: 'd', owner: 0, ...analyzeMeld(['4D', '5D', '6D']) };
        expect(attachCards(run2, ['JO1'])).toMatchObject({ low: 4, high: 7 });
        expect(attachCards(run2, ['JO1'], 'low')).toMatchObject({ low: 3, high: 6 });
    });

    it('ジョーカーを間にはさんで、まとめて付けられる', () => {
        const run = { id: 'a', owner: 0, ...analyzeMeld(['5S', '6S', '7S']) };
        expect(attachCards(run, ['JO1', '3S'])).toMatchObject({ low: 3, high: 7, cards: ['3S', 'JO1', '5S', '6S', '7S'] });
        expect(attachCards(run, ['9S', 'JO1'])).toMatchObject({ low: 5, high: 9, cards: ['5S', '6S', '7S', 'JO1', '9S'] });
        expect(attachCards(run, ['JO1', '2S'])).toBe(null);
        expect(attachCards(run, ['JO1', '2S', 'JO2']).cards).toEqual(['2S', 'JO1', 'JO2', '5S', '6S', '7S']);
        // 端に続く札があるときの並びは、ジョーカーを上に足す今までどおり
        expect(attachCards(run, ['JO1', '8S']).cards).toEqual(['5S', '6S', '7S', '8S', 'JO1']);
        // 余ったジョーカーは、指定した端に足す
        expect(attachCards(run, ['JO1', 'JO2', '3S'], 'low')).toMatchObject({ low: 2, high: 7 });
        expect(attachCards(run, ['JO1', 'JO2', '3S'], 'high')).toMatchObject({ low: 3, high: 8 });
    });

    it('A は、上にも下にもジョーカーをはさんで付く', () => {
        const upper = { id: 'a', owner: 0, ...analyzeMeld(['TS', 'JS', 'QS']) };
        expect(attachCards(upper, ['JO1', 'AS'])).toMatchObject({ low: 10, high: 14, cards: ['TS', 'JS', 'QS', 'JO1', 'AS'] });
        const lower = { id: 'b', owner: 0, ...analyzeMeld(['3S', '4S', '5S']) };
        expect(attachCards(lower, ['JO1', 'AS'])).toMatchObject({ low: 1, high: 5, cards: ['AS', 'JO1', '3S', '4S', '5S'] });
        const full = { id: 'c', owner: 0, ...analyzeMeld(['JS', 'QS', 'KS']) };
        expect(attachCards(full, ['JO1', '9S'], 'high')).toMatchObject({ low: 9, high: 13 });
        expect(attachCards(full, ['JO1', 'JO2', '9S'], 'high')).toMatchObject({ low: 9, high: 14 });
    });

    it('場のジョーカーは、代わりをしている札と入れ替えられる', () => {
        const run = { id: 'a', owner: 0, ...analyzeMeld(['5C', 'JO1', '7C']) };
        const result = swapJoker(run, '6C');
        expect(result.joker).toBe('JO1');
        expect(result.meld.cards).toEqual(['5C', '6C', '7C']);
        expect(swapJoker(run, '6H')).toBe(null);
        expect(swapJoker(run, '8C')).toBe(null);
        // グループは、足りないマークのどれでもよい
        const group = { id: 'b', owner: 0, ...analyzeMeld(['7S', '7H', 'JO2']) };
        expect(swapJoker(group, '7D').joker).toBe('JO2');
        expect(swapJoker(group, '7S')).toBe(null);
        expect(swapJoker(group, '8D')).toBe(null);
    });

    it('取った札を使えるか：組になる・付けられる・入れ替えられる、のどれか', () => {
        const run = { id: 'a', owner: 0, ...analyzeMeld(['4D', '5D', '6D']) };
        expect(cardUsable(['8S', '8H', '8D', '2C'], [], '8S')).toBe(true);
        expect(cardUsable(['8S', '3C', 'KD'], [], '8S')).toBe(false);
        expect(cardUsable(['7D', '2C'], [run], '7D')).toBe(true);
        expect(cardUsable(['8D', '7D'], [run], '8D')).toBe(true); // 7 を付けてから 8 が続く
        expect(cardUsable(['8D', '2C'], [run], '8D')).toBe(false);
        expect(cardUsable(['6C', '2C'], [{ id: 'z', owner: 0, ...analyzeMeld(['5C', 'JO1', '7C']) }], '6C')).toBe(true);
    });
});

describe('札と点', () => {
    it('54枚（ジョーカー2枚）。札の点は A=1・2〜9=数字・10〜K=10・ジョーカー=15', () => {
        expect(DECK.length).toBe(54);
        expect(new Set(DECK).size).toBe(54);
        expect([cardPoints('AS'), cardPoints('5H'), cardPoints('TD'), cardPoints('KC'), cardPoints('JO2')]).toEqual([1, 5, 10, 10, 15]);
        expect(handPoints(['AS', '5H', 'JO1'])).toBe(21);
    });

    it('並べ替え：数字順・マーク順。ジョーカーは最後', () => {
        expect(sortCards(['3H', 'AS', 'JO1', '3S'])).toEqual(['AS', '3S', '3H', 'JO1']);
        expect(sortCards(['3H', 'AS', 'JO1', '3S', 'KS'], 'suit')).toEqual(['AS', '3S', 'KS', '3H', 'JO1']);
        expect(normalizeRounds('5')).toBe(5);
        expect(normalizeRounds(4)).toBe(3);
    });
});

describe('ゲームの進み方', () => {
    it('3〜5人で、各自7枚・捨て札1枚・残りが山札。ラウンドごとに先に出す人が回る', () => {
        expect(() => new Game(players(2))).toThrow();
        expect(() => new Game(players(6))).toThrow();
        for (const count of [3, 4, 5]) {
            const game = makeGame(count, { count });
            game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
            expect(game.pile.length).toBe(1);
            expect(game.stock.length).toBe(54 - count * HAND_SIZE - 1);
            expect(game.turn).toBe(0);
            expect(game.phase).toBe('draw');
        }
    });

    it('引く：山札から1枚。捨て札はすぐ使えるときだけ取れる', () => {
        const game = makeGame(1);
        setup(game, { phase: 'draw', hands: [['3S', '9H', 'KD', '2C', '5S', '6D', 'JC'], [], [], []], pile: ['8C'], stock: ['4H', '5H'] });
        expect(send(game, 0, { type: 'discard', card: '3S' })).toBe(false);          // まだ引いていない
        expect(send(game, 1, { type: 'draw', from: 'stock' })).toBe(false);          // 自分の番ではない
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(false);        // 使えない
        expect(game.lastError).toMatch('使えるときだけ');
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(true);
        expect(game.players[0].hand).toContain('5H');
        expect(game.phase).toBe('main');
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(false);          // 2回は引けない
        setup(game, { phase: 'draw', hands: [['8S', '8H', '2C', '5S', '6D', 'JC', 'KD'], [], [], []], pile: ['8D'] });
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(game.mustUse).toBe('8D');
        expect(game.known[0]).toEqual(['8D']);
        expect(game.pile).toEqual([]);
    });

    it('組を出す・付ける・入れ替える・捨てる', () => {
        const game = makeGame(2);
        setup(game, {
            hands: [['4S', '4H', '4D', '9C', 'JH', '6C', 'KS', '2D'], [], [], []],
            melds: [{ cards: ['5C', 'JO1', '7C'], owner: 1 }, { cards: ['8H', '9H', 'TH'], owner: 2 }]
        });
        const before = snapshot(game);
        expect(send(game, 0, { type: 'meld', cards: ['4S', '4H'] })).toBe(false);
        expect(send(game, 0, { type: 'meld', cards: ['4S', '4H', '5D'] })).toBe(false);   // 持っていない札
        expect(send(game, 0, { type: 'meld', cards: ['4S', '4H', '4D', '4S'] })).toBe(false);
        expect(send(game, 0, { type: 'attach', cards: ['KS'], meld: 'm2' })).toBe(false);
        expect(send(game, 0, { type: 'attach', cards: ['9C'], meld: 'm9' })).toBe(false);
        expect(send(game, 0, { type: 'swap', card: '9C', meld: 'm1' })).toBe(false);
        expect(send(game, 0, { type: 'proxy' })).toBe(false);
        expect(snapshot(game)).toBe(before); // 断った操作は状態を変えない
        expect(send(game, 0, { type: 'meld', cards: ['4S', '4H', '4D'] })).toBe(true);
        expect(game.melds.at(-1)).toMatchObject({ owner: 0, type: 'group', rank: 4 });
        expect(send(game, 0, { type: 'attach', cards: ['JH'], meld: 'm2' })).toBe(true);
        expect(game.meldById('m2').cards).toEqual(['8H', '9H', 'TH', 'JH']);
        expect(send(game, 0, { type: 'swap', card: '6C', meld: 'm1' })).toBe(true);
        expect(game.meldById('m1').cards).toEqual(['5C', '6C', '7C']);
        expect(game.players[0].hand).toContain('JO1');
        expect(send(game, 0, { type: 'discard', card: 'KS' })).toBe(true);
        expect(game.pile.at(-1)).toBe('KS');
        expect(game.turn).toBe(1);
        expect(game.phase).toBe('draw');
        expect(game.commands.map(c => c.command.type)).toEqual(['meld', 'attach', 'swap', 'discard']);
    });

    it('取った捨て札は、使うまで捨てられない。使えなくなったら捨ててよい', () => {
        const game = makeGame(3);
        setup(game, { phase: 'draw', hands: [['8S', '8H', 'KD', '2C', '5S', '6D', 'JC'], [], [], []], pile: ['8D'], stock: ['4H'] });
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(send(game, 0, { type: 'discard', card: 'KD' })).toBe(false);
        expect(game.lastError).toMatch('先に使います');
        expect(send(game, 0, { type: 'meld', cards: ['8S', '8H', '8D'] })).toBe(true);
        expect(game.mustUse).toBe(null);
        expect(send(game, 0, { type: 'discard', card: 'KD' })).toBe(true);
        // 使い道が消えたら捨てられる（組にできる札を別の組に使ってしまった場合）
        setup(game, { phase: 'draw', hands: [['8S', '8H', 'KD', '2C', '5S', '6D', 'JC'], [], [], []], pile: ['8D'] });
        game.melds = [];
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(true);
        game.players[0].hand = ['8D', '2C', 'KD'];
        expect(send(game, 0, { type: 'discard', card: '8D' })).toBe(true);
    });
});

describe('上がりと点', () => {
    it('組と付け札で出し切って上がる。負けた人は、残った手札の点＋7のボーナスを払う', () => {
        const game = makeGame(4, { count: 3 });
        setup(game, { hands: [['6S', '6H', '6D', '7S'], ['TH', 'KD', 'JO2'], ['3C', 'AD']], turn: 0, melds: [{ cards: ['2S', '3S', '4S'], owner: 1 }] });
        expect(send(game, 0, { type: 'meld', cards: ['6S', '6H', '6D'] })).toBe(true);
        expect(game.round).toBe(1);
        expect(send(game, 0, { type: 'discard', card: '7S' })).toBe(true); // 最後の1枚を捨てて上がる
        const end = game.events.filter(e => e.type === 'roundEnd').at(-1);
        expect(end.winner).toBe(0);
        // 1 番の残り：10+10+15、2 番の残り：3+1
        expect(end.details.map(d => d.handPoints)).toEqual([0, 35, 4]);
        expect(end.deltas).toEqual([39, -35, -4]);
        expect(game.players.map(p => p.score)).toEqual([39, -35, -4]);
        expect(game.round).toBe(2); // 次のラウンドに進んだ
        expect(game.players.every(p => p.hand.length === 7)).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('7のボーナス：上がった人が手札から出した7が、1枚につき、負けた1人ずつ5点の上乗せ', () => {
        const game = makeGame(5, { count: 3 });
        setup(game, {
            hands: [['7S', '7H', '7D'], ['TH', 'KD', '2C'], ['3C', 'AD', '5S']], turn: 0,
            melds: [{ cards: ['4C', '5C', '6C'], owner: 1 }], sevens: [0, 0, 0]
        });
        expect(send(game, 0, { type: 'meld', cards: ['7S', '7H', '7D'] })).toBe(true);
        const end = game.events.filter(e => e.type === 'roundEnd').at(-1);
        expect(game.sevens).toEqual([0, 0, 0]); // 次のラウンドで数え直す
        expect(end.sevens).toBe(3);
        expect(end.details[1]).toMatchObject({ handPoints: 22, bonus: SEVEN_BONUS * 3 });
        expect(end.deltas).toEqual([22 + 15 + 9 + 15, -(22 + 15), -(9 + 15)]);
        expect(end.deltas.reduce((a, b) => a + b, 0)).toBe(0);
    });

    it('7を付け札や入れ替えで出したときも数える。ジョーカーが代わりをした7は数えない。上がらなかった人の7は点にならない', () => {
        const game = makeGame(6, { count: 3 });
        setup(game, {
            hands: [['7C', '2D', '9S', '9H'], ['TH', 'KD', '2C'], ['3C', 'AD', '5S']], turn: 0,
            melds: [{ cards: ['4C', '5C', '6C'], owner: 1 }, { cards: ['5H', 'JO1', '7D'], owner: 1 }]
        });
        expect(send(game, 0, { type: 'attach', cards: ['7C'], meld: 'm1' })).toBe(true);
        expect(game.sevens[0]).toBe(1);
        expect(send(game, 0, { type: 'discard', card: '2D' })).toBe(true);
        expect(game.sevens[0]).toBe(1); // 捨てた札は数えない
    });

    it('山札がなくなったら、捨て札（一番上を除く）を混ぜ直す。もう一度なくなったら、そのラウンドは流れる', () => {
        const game = makeGame(7, { count: 3 });
        setup(game, { phase: 'main', hands: [['3S', '9H', 'KD'], ['2D', '5H', '8C'], ['AC', '4D', 'TS']], turn: 2, pile: ['2S', '3C', '4C', '5C'], stock: [] });
        game.stock = [];
        expect(send(game, 2, { type: 'discard', card: 'TS' })).toBe(true);
        expect(game.turn).toBe(0);
        expect(game.reshuffles).toBe(1);
        expect(game.stock.length).toBe(4);   // 捨て札 5 枚のうち、一番上の TS を残した 4 枚
        expect(game.pile.length).toBe(1);
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
        // 2回目：混ぜ直せない
        const round = game.round;
        game.stock = [];
        game.pile = ['3D', '9C'];
        game.phase = 'main';
        game.turn = 1;
        game.players[1].hand = ['2D', '5H', '8C'];
        expect(send(game, 1, { type: 'discard', card: '2D' })).toBe(true);
        const end = game.events.filter(e => e.type === 'roundEnd').at(-1);
        expect(end.winner).toBe(null);
        expect(end.deltas).toEqual([0, 0, 0]);
        expect(game.round).toBe(round + 1);
    });

    it('決めたラウンドが終わったら、点の合計が一番多い人の勝ち（同点なら全員）', () => {
        const game = makeGame(8, { count: 3, rounds: 3 });
        for (let r = 1; r <= 3; r++) {
            setup(game, { hands: [['7S', '7H', '7D'], ['TH', 'KD', '2C'], ['3C', 'AD', '5S']], turn: 0 });
            expect(game.round).toBe(r);
            expect(send(game, 0, { type: 'meld', cards: ['7S', '7H', '7D'] })).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.players.map(p => p.score)).toEqual([183, -111, -72]); // 毎ラウンド：+61（残り22・9点に、7のボーナス15点ずつ）
        expect(send(game, 0, { type: 'draw', from: 'stock' })).toBe(false);
        const tie = makeGame(9, { count: 3 });
        tie.endGame();
        expect(tie.winners).toEqual([0, 1, 2]);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態を作り直せる（全員 CPU で最後まで）', async () => {
        const { runCpuStep, cpuActors, PROFILES } = await import('../public/js/cpu-player.js');
        const game = new Game(players(4, true), { seed: 11, rounds: 3 });
        for (let i = 0; i < 5000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('同じシードなら同じ配り、違うシードなら違う配り', () => {
        const a = makeGame(21);
        const b = makeGame(21);
        const c = makeGame(22);
        expect(a.players[0].hand).toEqual(b.players[0].hand);
        expect(a.players[0].hand).not.toEqual(c.players[0].hand);
    });

    it('再現できない記録は例外にする', () => {
        const game = makeGame(23);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'discard', card: '3S' } }])).toThrow();
    });
});

describe('ジョーカーで間を埋める付け札に使える捨て札', () => {
    const run = { cards: ['8H', '9H', 'TH'], owner: 1 };
    const prepared = (hand, { pile = ['QH'], melds = [run] } = {}) => {
        const game = makeGame(1, { count: 3 });
        setup(game, { hands: [hand, ['2C', '3D'], ['4C', '5D']], phase: 'draw', pile, melds });
        return game;
    };

    it('取れる。付けるまでは、ほかの札も取った札も捨てられない', () => {
        const game = prepared(['2D', 'JO1']);
        expect(send(game, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(send(game, 0, { type: 'discard', card: '2D' })).toBe(false);
        expect(send(game, 0, { type: 'discard', card: 'QH' })).toBe(false);
        expect(send(game, 0, { type: 'attach', meld: 'm1', cards: ['QH', 'JO1'] })).toBe(true);
        expect(send(game, 0, { type: 'discard', card: '2D' })).toBe(true);
    });

    it('ジョーカー2枚で間を埋める形と、付けると上がる形', () => {
        const two = prepared(['7S', 'JO1', 'JO2', '2C'], { pile: ['9S'], melds: [{ cards: ['3S', '4S', '5S'] }] });
        expect(send(two, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(send(two, 0, { type: 'attach', meld: 'm1', cards: ['9S', '7S', 'JO1', 'JO2'] })).toBe(true);
        const out = prepared(['JO1']);
        expect(send(out, 0, { type: 'draw', from: 'discard' })).toBe(true);
        expect(send(out, 0, { type: 'attach', meld: 'm1', cards: ['QH', 'JO1'] })).toBe(true);
        expect(out.lastRound.winner).toBe(0);
    });

    it('ジョーカーがなければ取れない', () => {
        expect(send(prepared(['2D', '3C']), 0, { type: 'draw', from: 'discard' })).toBe(false);
    });

    it('抜けた人の代わりの CPU は、その付け方で取った札を付けてから進める', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = prepared(['2D', '5C', 'JO1']);
            send(game, 0, { type: 'draw', from: 'discard' });
            runCpuStep(game, 0, PROFILES[level]);
            expect(game.melds[0].cards).toEqual(['8H', '9H', 'TH', 'JO1', 'QH']);
        }
    });
});
