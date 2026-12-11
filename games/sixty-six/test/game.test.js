import { describe, it, expect } from 'vitest';
import Game, {
    DECK, RANKS, CARD_POINTS, trickWinner, legalCards, marriageCards, dealGain, normalizeTarget, sortCards, TARGETS
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, setup, act, snapshot, players } from './helpers.js';

describe('札と配り', () => {
    it('24枚で、札の点は合計120点。強さは 9・J・Q・K・10・A の順', () => {
        expect(DECK.length).toBe(24);
        expect(new Set(DECK).size).toBe(24);
        expect(DECK.reduce((sum, c) => sum + CARD_POINTS[c[0]], 0)).toBe(120);
        expect(RANKS).toEqual(['9', 'J', 'Q', 'K', 'T', 'A']);
    });

    it('6枚ずつ配り、山札は12枚。一番下の表向きの札のスートが切り札。子（親でない人）が先に出す', () => {
        const game = makeGame(3);
        expect(game.players.map(p => p.hand.length)).toEqual([6, 6]);
        expect(game.stock.length).toBe(12);
        expect(game.trump).toBe(game.stock.at(-1)[1]);
        expect(game.turn).toBe((game.dealer + 1) % 2);
        const all = [...game.players[0].hand, ...game.players[1].hand, ...game.stock];
        expect(new Set(all).size).toBe(24);
    });

    it('同じシードなら同じ配り。親は配りごとに交代する', () => {
        expect(snapshot(makeGame(5))).toBe(snapshot(makeGame(5)));
        expect(snapshot(makeGame(5))).not.toBe(snapshot(makeGame(6)));
        const game = makeGame(2, { target: 7 });
        const first = game.dealer;
        game.stock = [];
        setup(game, { hands: [['9C'], ['9D']], turn: 0, points: [64, 0], tricks: [1, 0] });
        act(game, '9C', '9D');
        expect(game.round).toBe(2);
        expect(game.dealer).toBe(1 - first);
    });

    it('目標のゲーム点は3・5・7点。知らない値は7点', () => {
        expect(TARGETS).toEqual([3, 5, 7]);
        expect(normalizeTarget(5)).toBe(5);
        expect(normalizeTarget(10)).toBe(7);
        expect(normalizeTarget(undefined)).toBe(7);
    });

    it('手札の並びは、切り札を左に、同じスートは強い順', () => {
        expect(sortCards(['9C', 'AH', 'KC', 'TH'], 'H')).toEqual(['AH', 'TH', 'KC', '9C']);
    });
});

describe('トリックと出せる札', () => {
    const t = (a, b) => [{ seat: 0, card: a }, { seat: 1, card: b }];
    it('同じスートなら高いほう、違うスートなら出した人（切り札が出ていれば切り札）', () => {
        expect(trickWinner(t('9S', 'AS'), 'H')).toBe(1);
        expect(trickWinner(t('TS', 'KS'), 'H')).toBe(0);
        expect(trickWinner(t('AS', 'KD'), 'H')).toBe(0);
        expect(trickWinner(t('AS', '9H'), 'H')).toBe(1);
        expect(trickWinner(t('9H', 'JH'), 'H')).toBe(1);
        expect(trickWinner(t('AH', '9S'), 'H')).toBe(0);
    });

    it('山札があって閉じていなければ、どの札でも出せる', () => {
        expect(legalCards(['AS', '9H', 'KD'], t('9S', '9S').slice(0, 1), 'H', false).length).toBe(3);
    });

    it('閉じたあと（山札がなくなったあと）：同じスートで勝てる札があれば勝てる札、なければ同じスート、それもなければ切り札、なければ何でも', () => {
        const led = [{ seat: 0, card: 'QS' }];
        expect(legalCards(['AS', 'KS', '9S', '9H'], led, 'H', true).sort()).toEqual(['AS', 'KS']);
        expect(legalCards(['JS', '9S', '9H'], led, 'H', true).sort()).toEqual(['9S', 'JS']);
        expect(legalCards(['9H', 'AH', 'KD'], led, 'H', true).sort()).toEqual(['9H', 'AH']);
        expect(legalCards(['KD', 'AC'], led, 'H', true).sort()).toEqual(['AC', 'KD']);
        // 先に出すときは何でもよい
        expect(legalCards(['KD', 'AC'], [], 'H', true).length).toBe(2);
    });

    it('取ったトリックの札の点が入り、取った人が次に出す。取った人が先に引き、負けた人が次を引く', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['AS', '9C', 'KD'], ['TS', 'QD', '9D']], stock: ['JC', 'QC', '9H'], turn: 0 });
        game.stock = ['JC', 'QC', 'AH'];
        game.trump = 'H';
        act(game, 'AS', 'TS');
        expect(game.players[0].points).toBe(21);
        expect(game.players[0].tricks).toBe(1);
        expect(game.turn).toBe(0);
        expect(game.players[0].hand).toContain('JC');
        expect(game.players[1].hand).toContain('QC');
        expect(game.stock).toEqual(['AH']);
    });

    it('山札の最後の2枚は、取った人が1枚、負けた人が表向きの切り札を引く', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['AS', '9C'], ['9S', 'QD']], stock: ['JC', 'KH'], turn: 0 });
        act(game, 'AS', '9S');
        expect(game.players[0].hand).toContain('JC');
        expect(game.players[1].hand).toContain('KH');
        expect(game.stock.length).toBe(0);
        expect(game.isStrict()).toBe(true);
    });

    it('閉じたあとは引かない。決まりに合わない札は断る（状態は変わらない）', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['QS', '9C', 'KD'], ['AS', 'KS', '9H']], stock: ['JC', 'QC', 'AH'], turn: 0 });
        act(game, { type: 'close' });
        expect(game.closedBy).toBe(0);
        act(game, 'QS');
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: '9H' })).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(snapshot(game)).toBe(before);
        act(game, 'KS');
        expect(game.stock.length).toBe(3);
        expect(game.players[0].hand.length).toBe(2);
    });
});

describe('マリッジ', () => {
    it('先に出すとき、K か Q を出しながら宣言できる。20点、切り札なら40点。すぐに点になる', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['KS', 'QS', '9C', 'KH', 'QH', '9D'], ['AD', 'TD', 'JC', 'JD', '9S', 'QC']], stock: ['AC', 'JH', 'TH'], turn: 0, tricks: [1, 0], points: [0, 0] });
        expect(game.marriageFor(0).sort()).toEqual(['KH', 'KS', 'QH', 'QS']);
        act(game, { type: 'play', card: 'KH', marry: true });
        expect(game.players[0].points).toBe(40);
        expect(game.melds).toEqual([{ seat: 0, suit: 'H', points: 40 }]);
        act(game, 'JD');
        // 席0が取る（K 4 + J 2）。次は切り札でないマリッジ
        expect(game.turn).toBe(0);
        expect(game.players[0].points).toBe(46);
        act(game, { type: 'play', card: 'QS', marry: true });
        expect(game.lastDeal.points[0]).toBe(66);
        expect(game.lastDeal.reason).toBe('sixtySix');
    });

    it('トリックをまだ取っていない・先に出すときでない・組がない札では、宣言できない（状態は変わらない）', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['KS', 'QS', '9C'], ['AD', 'KD', 'QD']], stock: ['AC', 'JH'], turn: 0, tricks: [0, 0] });
        let before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: 'KS', marry: true })).toBe(false);
        expect(snapshot(game)).toBe(before);
        game.players[0].tricks = 1;
        expect(game.applyCommand(0, { type: 'play', card: '9C', marry: true })).toBe(false);
        act(game, 'KS');
        game.players[1].tricks = 1;
        before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: 'KD', marry: true })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(marriageCards(['KS', 'QS', 'KD', '9D'])).toEqual(['KS', 'QS']);
    });

    it('マリッジで66点に着いたら、その場で配りが終わる', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['KH', 'QH', '9C'], ['AD', 'KD', 'QD']], stock: ['AC', 'JH'], turn: 0, tricks: [2, 1], points: [30, 20] });
        act(game, { type: 'play', card: 'KH', marry: true });
        expect(game.gamePoints[0]).toBe(2);
        expect(game.lastDeal.reason).toBe('sixtySix');
    });
});

describe('切り札の9の交換と、山札を閉じる', () => {
    it('先に出す前、山札が3枚以上で閉じていなければ、切り札の9を表向きの切り札と取り替えられる', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['9H', 'AS', 'KD'], ['AD', 'TD', 'JC']], stock: ['JC', 'QC', 'AH'], turn: 0 });
        expect(game.canSwap(0)).toBe(true);
        act(game, { type: 'swap' });
        expect(game.players[0].hand).toContain('AH');
        expect(game.players[0].hand).not.toContain('9H');
        expect(game.trumpCard()).toBe('9H');
        expect(game.swaps).toEqual([{ seat: 0, took: 'AH', gave: '9H' }]);
        expect(game.turn).toBe(0);
        expect(game.canSwap(0)).toBe(false);
    });

    it('交換できない場合は断る：9がない・山札が少ない・閉じたあと・受ける側', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['9H', 'AS', 'KD'], ['AD', 'TD', '9H']], stock: ['JC', 'AH'], turn: 0 });
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false); // 山札が2枚
        game.stock = ['JC', 'QC', 'AH'];
        game.players[0].hand = ['AS', 'KD', 'QD'];
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false); // 9がない
        game.players[0].hand = ['9H', 'AS', 'KD'];
        game.closedBy = 1;
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false); // 閉じたあと
        game.closedBy = null;
        act(game, 'AS');
        expect(game.applyCommand(1, { type: 'swap' })).toBe(false); // 先に出すときではない
    });

    it('山札は、先に出す前に、2枚以上あれば閉じられる。閉じられるのは1回だけ', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['9H', 'AS', 'KD'], ['AD', 'TD', 'JC']], stock: ['AH'], turn: 0, tricks: [0, 2] });
        expect(game.canClose(0)).toBe(false);
        game.stock = ['JC', 'AH'];
        expect(game.canClose(0)).toBe(true);
        act(game, { type: 'close' });
        expect(game.closedBy).toBe(0);
        expect(game.closeOppTricks).toBe(2);
        expect(game.applyCommand(0, { type: 'close' })).toBe(false);
    });
});

describe('配りの終わりと勝ち点', () => {
    it('勝ち点：負けた人が33点以上なら1点、33点に満たなければ2点、トリックなしなら3点', () => {
        expect(dealGain(40, 3)).toBe(1);
        expect(dealGain(33, 3)).toBe(1);
        expect(dealGain(32, 3)).toBe(2);
        expect(dealGain(0, 0)).toBe(3);
    });

    const finishWith = (hands, opts) => {
        const game = makeGame(1, { target: 7 });
        setup(game, { trump: 'H', hands, stock: [], ...opts });
        return game;
    };

    it('トリックで66点に着いたら、そこで終わる（相手の点で勝ち点が変わる）', () => {
        let game = finishWith([['AS', '9C'], ['TS', '9D']], { turn: 0, tricks: [1, 1], points: [50, 40] });
        act(game, 'AS', 'TS');
        expect(game.lastDeal).toMatchObject({ winner: 0, gain: 1, reason: 'sixtySix' });
        game = finishWith([['AS', '9C'], ['TS', '9D']], { turn: 0, tricks: [1, 1], points: [50, 20] });
        act(game, 'AS', 'TS');
        expect(game.lastDeal).toMatchObject({ winner: 0, gain: 2, kind: 'schneider' });
        game = finishWith([['AS', '9C'], ['TS', '9D']], { turn: 0, tricks: [1, 0], points: [50, 0] });
        act(game, 'AS', 'TS');
        expect(game.lastDeal).toMatchObject({ winner: 0, gain: 3, kind: 'schwarz' });
        expect(game.gamePoints).toEqual([3, 0]);
    });

    it('だれも66点に着かずに最後まで出したら、最後のトリックを取った人に1点', () => {
        const game = finishWith([['9S'], ['JS']], { turn: 0, tricks: [3, 3], points: [30, 30] });
        act(game, '9S', 'JS');
        expect(game.lastDeal).toMatchObject({ winner: 1, gain: 1, reason: 'lastTrick' });
    });

    it('閉じた人が66点に着けなければ、相手に2点（閉じたとき相手がトリックなしなら3点）', () => {
        let game = finishWith([['9S'], ['JS']], { turn: 0, tricks: [3, 3], points: [30, 30], closedBy: 0, closeOppTricks: 2 });
        act(game, '9S', 'JS');
        expect(game.lastDeal).toMatchObject({ winner: 1, gain: 2, reason: 'closeFail' });
        game = finishWith([['AS'], ['JS']], { turn: 0, tricks: [3, 3], points: [30, 30], closedBy: 0, closeOppTricks: 0 });
        act(game, 'AS', 'JS');
        expect(game.lastDeal).toMatchObject({ winner: 1, gain: 3, reason: 'closeFail' });
    });

    it('閉じたあと、相手が先に66点に着いても、閉じた人の負け（相手に2点）。閉じた人が着けば通常の勝ち点', () => {
        let game = finishWith([['9S', '9C'], ['AS', '9D']], { turn: 0, tricks: [3, 3], points: [30, 60], closedBy: 0, closeOppTricks: 2 });
        act(game, '9S', 'AS');
        expect(game.lastDeal).toMatchObject({ winner: 1, gain: 2, reason: 'closeFail' });
        game = finishWith([['AS', '9C'], ['TS', '9D']], { turn: 0, tricks: [3, 3], points: [55, 30], closedBy: 0, closeOppTricks: 2 });
        act(game, 'AS', 'TS');
        expect(game.lastDeal).toMatchObject({ winner: 0, gain: 2, reason: 'sixtySix' });
    });

    it('目標のゲーム点に着いたら終わり。勝者が winners に入る', () => {
        const game = finishWith([['AS', '9C'], ['TS', '9D']], { turn: 0, tricks: [1, 1], points: [50, 20], gamePoints: [5, 1] });
        act(game, 'AS', 'TS');
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.gamePoints).toEqual([7, 1]);
        expect(game.applyCommand(0, { type: 'play', card: '9C' })).toBe(false);
    });

    it('目標に着かなければ、次の配りが始まる', () => {
        const game = finishWith([['AS', '9C'], ['TS', '9D']], { turn: 0, tricks: [1, 1], points: [50, 40], gamePoints: [1, 1] });
        act(game, 'AS', 'TS');
        expect(game.isOver()).toBe(false);
        expect(game.round).toBe(2);
        expect(game.players.map(p => p.hand.length)).toEqual([6, 6]);
        expect(game.players.map(p => p.points)).toEqual([0, 0]);
    });
});

describe('操作の記録と再現・ビュー', () => {
    const playRandom = (seed) => {
        const game = new Game(players(), { seed, target: 3 });
        let steps = 0;
        while (!game.isOver() && steps++ < 2000) {
            const seat = game.turn;
            const cards = game.legalFor(seat);
            const marriage = game.marriageFor(seat).filter(c => cards.includes(c));
            let command = { type: 'play', card: cards[steps % cards.length] };
            if (game.canSwap(seat)) command = { type: 'swap' };
            else if (marriage.length && steps % 2) command = { type: 'play', card: marriage[0], marry: true };
            else if (game.canClose(seat) && steps % 7 === 0) command = { type: 'close' };
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        return game;
    };

    it('最後まで遊べ、記録から同じ状態を再現できる', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = playRandom(seed);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('断られた操作は状態を変えない', () => {
        const game = makeGame(4);
        const before = snapshot(game);
        const other = 1 - game.turn;
        const card = game.players[game.turn].hand[0];
        [[other, { type: 'play', card: game.players[other].hand[0] }], [game.turn, { type: 'play', card: '9X' }], [game.turn, { type: 'proxy' }],
            [game.turn, null], [game.turn, { type: 'play', card, marry: 'yes' }], [5, { type: 'close' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ビューは、自分の手札だけを見せる。相手の手札と山札の中身は送らない（表向きの切り札は見える）', () => {
        const game = makeGame(9);
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        game.players[1].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        game.stock.slice(0, -1).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.trumpCard).toBe(game.stock.at(-1));
        expect(view.stockCount).toBe(12);
        expect(createGameView(game, null).hand).toEqual([]);
        expect(view.events.at(0).hand).toEqual(game.players[0].hand);
    });

    it('引いたカードは、引いた本人のイベントにだけ入る（表向きの切り札を取るときは全員に見える）', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['AS', '9C'], ['9S', 'QD']], stock: ['JC', 'KH'], turn: 0 });
        act(game, 'AS', '9S');
        const draws = game.events.filter(e => e.type === 'draw');
        expect(draws.map(e => e.card)).toEqual([null, 'KH']);
    });
});
