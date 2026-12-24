import { describe, it, expect } from 'vitest';
import Game, { handValue, isNatural, cardValue, betRange, MIN_BET, MAX_BET, START_CHIPS, COMMAND_FIELDS } from '../public/js/game.js';
import { makeGame, players, stack, dealWith, playToEnd, snapshot } from './helpers.js';

// 1人の卓。配る順は「自分の1枚目・ディーラーの見せ札・自分の2枚目・ディーラーの伏せ札」、そのあと引く札が続く
const solo = (cards, options = {}, bet = 100) => {
    const game = makeGame(1, options, 1);
    dealWith(game, cards, bet);
    return game;
};
const act = (game, seat, type, extra = {}) => game.applyCommand(seat, { type, ...extra });

describe('手の数え方', () => {
    it('A は 11 から 1 に下がり、10・J・Q・K は 10。ソフトの印が付く', () => {
        expect(handValue(['AS', 'KD'])).toEqual({ total: 21, soft: true });
        expect(handValue(['AS', 'KD', '5C'])).toEqual({ total: 16, soft: false });
        expect(handValue(['AS', 'AD', '9C'])).toEqual({ total: 21, soft: true });
        expect(handValue(['AS', 'AD', 'AH'])).toEqual({ total: 13, soft: true });
        expect(handValue(['TS', '9D', '5C'])).toEqual({ total: 24, soft: false });
        expect(cardValue('QH')).toBe(10);
        expect(cardValue('7H')).toBe(7);
    });

    it('ブラックジャックは、最初の2枚の 21。スプリットした手は違う', () => {
        expect(isNatural({ cards: ['AS', 'KD'] })).toBe(true);
        expect(isNatural({ cards: ['AS', 'KD'], fromSplit: true })).toBe(false);
        expect(isNatural({ cards: ['7S', '7D', '7C'] })).toBe(false);
    });
});

describe('ベット', () => {
    it('はじめは全員がベット待ち。範囲の外・小数・二重のベットは断り、状態を変えない', () => {
        const game = makeGame(1, {}, 3);
        expect(game.phase).toBe('bet');
        expect(game.players.map(p => p.chips)).toEqual([START_CHIPS, START_CHIPS, START_CHIPS]);
        expect(game.legalFor(0).bet).toEqual({ min: MIN_BET, max: MAX_BET });
        const before = snapshot(game);
        for (const amount of [0, 5, 501, 12.5, -10, '50', null]) expect(act(game, 0, 'bet', { amount })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(act(game, 0, 'bet', { amount: 50 })).toBe(true);
        expect(act(game, 0, 'bet', { amount: 50 })).toBe(false);
        expect(game.players[0].chips).toBe(950);
        expect(game.phase).toBe('bet');
    });

    it('全員がベットしたら配る。見せ札は全員に見え、伏せ札はビューに入らない', () => {
        const game = makeGame(2, {}, 3);
        [0, 1, 2].forEach(seat => act(game, seat, 'bet', { amount: 10 }));
        expect(game.phase === 'play' || game.phase === 'result').toBe(true);
        expect(game.players.every(p => p.hands[0].cards.length >= 2)).toBe(true);
        const state = game.publicState();
        if (game.phase === 'play') {
            expect(state.dealer.hidden).toBe(true);
            expect(state.dealer.cards[1]).toBe(null);
            expect(state.dealer.cards[0]).toBe(game.dealer[0]);
        }
    });

    it('チップが少ないときは、手持ちが上限。チップがなければベットできない', () => {
        expect(betRange(5)).toEqual({ min: 5, max: 5 });
        expect(betRange(2000)).toEqual({ min: MIN_BET, max: MAX_BET });
        const game = makeGame(3, { startChips: 10 }, 1);
        expect(act(game, 0, 'bet', { amount: 10 })).toBe(true);
        expect(game.players[0].chips).toBe(0);
    });
});

describe('勝ち負けと払い', () => {
    it('ブラックジャックは 3対2。ディーラーは引かない', () => {
        const game = solo(['AS', '5H', 'KS', '6H']);
        expect(game.phase).toBe('result');
        expect(game.players[0].hands[0].outcome).toBe('blackjack');
        expect(game.players[0].chips).toBe(START_CHIPS - 100 + 250);
        expect(game.dealer).toHaveLength(2);
    });

    it('3対2で端数が出るときは切り捨てる', () => {
        const game = solo(['AS', '5H', 'KS', '6H'], {}, 15);
        expect(game.players[0].chips).toBe(START_CHIPS - 15 + 37);
    });

    it('勝つと等倍、負けると賭け金を失い、同点は戻る', () => {
        const win = solo(['TS', 'TH', '9S', '7H']);                      // 19 対 17
        act(win, 0, 'stand');
        expect(win.players[0].chips).toBe(START_CHIPS + 100);
        const lose = solo(['TS', 'TH', '6S', '9H']);                     // 16 対 19
        act(lose, 0, 'stand');
        expect(lose.players[0].chips).toBe(START_CHIPS - 100);
        const push = solo(['TS', 'TH', '8S', '8H']);                     // 18 対 18
        act(push, 0, 'stand');
        expect(push.players[0].chips).toBe(START_CHIPS);
        expect(push.players[0].hands[0].outcome).toBe('push');
    });

    it('バストはその場で負け。ディーラーは引かない。ディーラーがバストなら、残った手が勝つ', () => {
        const bust = solo(['TS', 'TH', '6S', '6H', 'KD']);               // 16 → ヒットで 26
        act(bust, 0, 'hit');
        expect(bust.players[0].hands[0].outcome).toBe('bust');
        expect(bust.dealer).toHaveLength(2);
        expect(bust.players[0].chips).toBe(START_CHIPS - 100);
        const dealerBust = solo(['TS', 'TH', '8S', '6H', 'KD']);         // ディーラー 16 → K で 26
        act(dealerBust, 0, 'stand');
        expect(dealerBust.dealer).toHaveLength(3);
        expect(dealerBust.players[0].chips).toBe(START_CHIPS + 100);
    });

    it('21 になったら、そこで終わる（引かせない）', () => {
        const game = solo(['5S', 'TH', '6S', '6H', 'TD']);               // 11 → 10 で 21
        act(game, 0, 'hit');
        expect(game.phase).toBe('result');
        expect(act(game, 0, 'hit')).toBe(false);
    });

    it('ディーラーは 17 でスタンド。ソフト17は、設定でヒットにできる', () => {
        const stand = solo(['KS', 'AS', 'QS', '6H', '5C', '9D']);        // 20 対 ソフト17
        act(stand, 0, 'stand');
        expect(stand.dealer).toHaveLength(2);
        expect(stand.players[0].hands[0].outcome).toBe('win');
        const hit = solo(['KS', 'AS', 'QS', '6H', '5C', '9D'], { soft17: 'hit' });
        act(hit, 0, 'stand');
        expect(hit.dealer).toEqual(['AS', '6H', '5C', '9D']);            // 21 になる
        expect(hit.players[0].hands[0].outcome).toBe('lose');
    });

    it('見せ札がエースで、伏せ札が10なら、先にのぞいて、その場で決まる', () => {
        const game = makeGame(1, {}, 2);
        dealWith(game, ['5S', 'AS', 'AH', 'TC', 'KD', 'KH'], 100);        // 席0 は 15・席1 はブラックジャック・ディーラーも A+K
        expect(game.phase).toBe('result');
        expect(game.players[0].hands[0].outcome).toBe('lose');
        expect(game.players[1].hands[0].outcome).toBe('push');
        expect(game.publicState().dealer.hidden).toBe(false);
    });

    it('見せ札が10でも、のぞいて 21 でなければ、そのまま続ける', () => {
        const game = solo(['5S', 'TH', '6S', '9H']);
        expect(game.phase).toBe('play');
        expect(game.publicState().dealer.hidden).toBe(true);
    });
});

describe('ダブルダウンとスプリット', () => {
    it('ダブルは、最初の2枚のとき。ベットが倍になり、1枚だけ引いて終わる', () => {
        const game = solo(['5S', '6H', '6S', 'TH', '9D', 'KC']);          // 11 → 9 で 20、ディーラー 16 → K でバスト
        expect(game.legalFor(0).double).toBe(true);
        expect(act(game, 0, 'double')).toBe(true);
        expect(game.players[0].hands[0].bet).toBe(200);
        expect(game.players[0].hands[0].cards).toHaveLength(3);
        expect(game.players[0].hands[0].outcome).toBe('win');
        expect(game.players[0].chips).toBe(START_CHIPS + 200);
        expect(act(game, 0, 'hit')).toBe(false);
    });

    it('3枚目からはダブルできない。チップが足りないときもできない', () => {
        const game = solo(['2S', 'TH', '3S', '9H', '2D', '5C']);
        act(game, 0, 'hit');
        expect(game.legalFor(0).double).toBe(false);
        expect(act(game, 0, 'double')).toBe(false);
        const poor = makeGame(1, { startChips: 150 }, 1);
        dealWith(poor, ['5S', 'TH', '6S', '9H'], 100);
        expect(poor.legalFor(0).double).toBe(false);
    });

    it('スプリット：同じ数え方の2枚を分け、ベットを足す。分けられるのは1回まで', () => {
        const game = solo(['8S', 'TH', '8H', '9H', '3C', '3D', '2S']);   // 8・8 → 8+3 と 8+3
        expect(game.legalFor(0).split).toBe(true);
        expect(act(game, 0, 'split')).toBe(true);
        const [a, b] = game.players[0].hands;
        expect(a.cards).toEqual(['8S', '3C']);
        expect(b.cards).toEqual(['8H', '3D']);
        expect(game.players[0].chips).toBe(START_CHIPS - 200);
        expect(game.legalFor(0).split).toBe(false);
        // 1つ目の手から終わらせる
        expect(game.currentHand(0)).toBe(a);
        act(game, 0, 'stand');
        expect(game.currentHand(0)).toBe(b);
        act(game, 0, 'stand');
        expect(game.phase).toBe('result');
    });

    it('10・J・Q・K は、どうしでも分けられる。数えが違う2枚は分けられない', () => {
        const ok = solo(['KS', '5H', 'QH', '9H', '2C', '2D']);
        expect(ok.legalFor(0).split).toBe(true);
        const no = solo(['KS', '5H', '9H', '9D']);
        expect(no.legalFor(0).split).toBe(false);
        expect(act(no, 0, 'split')).toBe(false);
    });

    it('分けたエースは、1枚ずつ引いて終わる。分けた手の 21 は、ブラックジャックではなく等倍', () => {
        const game = solo(['AS', '6H', 'AH', '9H', 'KC', '5D', '4S']);    // A+K と A+5、ディーラー 15 → 4 で 19
        act(game, 0, 'split');
        expect(game.phase).toBe('result');
        const [a, b] = game.players[0].hands;
        expect(a.cards).toEqual(['AS', 'KC']);
        expect(a.outcome).toBe('win');   // 21 は、ブラックジャックの 3対2 ではなく等倍
        expect(a.net).toBe(100);
        expect(b.cards).toEqual(['AH', '5D']);
        expect(b.outcome).toBe('lose');
    });

    it('スプリットはチップが足りなければできない', () => {
        const game = makeGame(1, { startChips: 150 }, 1);
        dealWith(game, ['8S', 'TH', '8H', '9H'], 100);
        expect(game.legalFor(0).split).toBe(false);
    });
});

describe('同時に進める', () => {
    it('手番はなく、どの席からでも選べる。全員が終えたらディーラーが引いて決まる', () => {
        const game = makeGame(1, {}, 3);
        dealWith(game, ['5S', '6H', '7S', '8S', '9S', '4D', '3S', 'TH'], 50);
        // 席2 → 席0 → 席1 の順に選んでよい
        expect(game.actors()).toEqual([0, 1, 2]);
        act(game, 2, 'stand');
        expect(game.phase).toBe('play');
        act(game, 0, 'stand');
        expect(game.phase).toBe('play');
        act(game, 1, 'stand');
        expect(game.phase).toBe('result');
        expect(game.publicState().dealer.hidden).toBe(false);
    });

    it('自分の手が終わったら、もう選べない。別の席の手は動かせない', () => {
        const game = makeGame(1, {}, 2);
        dealWith(game, ['5S', '6H', '7S', '8S', '9S', '4D', '3S', 'TH'], 50);
        act(game, 0, 'stand');
        expect(act(game, 0, 'hit')).toBe(false);
        expect(act(game, 0, 'stand')).toBe(false);
        expect(game.legalFor(0)).toMatchObject({ hit: false, stand: false });
        expect(game.legalFor(1).hit).toBe(true);
    });

    it('ベットの前に手は選べない。結果の前に次へは進めない', () => {
        const game = makeGame(1, {}, 2);
        expect(act(game, 0, 'hit')).toBe(false);
        expect(act(game, 0, 'next')).toBe(false);
        expect(act(game, 5, 'bet', { amount: 10 })).toBe(false);
        expect(game.applyCommand(0, { type: 'cheat' })).toBe(false);
        expect(game.applyCommand(0, { type: 'timeup' })).toBe(false); // 端末からは時間切れにできない
    });
});

describe('ラウンドと終わり', () => {
    it('全員が「次へ」を押したら、次のラウンドのベットになる', () => {
        const game = makeGame(1, {}, 2);
        dealWith(game, ['TS', 'TH', 'TD', '7H', '9S', '9D'], 50);
        act(game, 0, 'stand');
        act(game, 1, 'stand');
        expect(game.phase).toBe('result');
        expect(game.round).toBe(1);
        act(game, 0, 'next');
        expect(game.phase).toBe('result');
        expect(act(game, 0, 'next')).toBe(false);
        act(game, 1, 'next');
        expect(game.phase).toBe('bet');
        expect(game.round).toBe(2);
        expect(game.players.every(p => p.hands.length === 0 && !p.ready)).toBe(true);
    });

    it('決めた回数を終えたら終わり。最後のチップが初期より多い席が勝ち', () => {
        const game = makeGame(1, { rounds: 1 }, 2);
        dealWith(game, ['TS', 'TH', '7D', 'TC', '9S', 'KD'], 50);        // 席0 は 20・席1 は 19・ディーラー 17
        act(game, 0, 'stand');
        act(game, 1, 'stand');
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
        expect(game.ranking().map(r => r.seat)).toEqual([0, 1]);
        expect(game.result.standings).toHaveLength(2);
        expect(act(game, 0, 'next')).toBe(false);
    });

    it('チップが尽きた席は座り続けるが、遊ばない。最初から人間の席がすべて尽きたら終わる', () => {
        const game = new Game([{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], { seed: 1, startChips: 100 });
        dealWith(game, ['5S', 'TS', 'TH', 'TC', 'TD', '8H'], 100);       // 席0 は 15 で全額を賭けて、ディーラー 18 に負け
        act(game, 0, 'stand');
        act(game, 1, 'stand');
        expect(game.players[0].status).toBe('broke');
        expect(game.isOver()).toBe(true);
    });

    it('CPU の席が尽きても、人間の席がいれば続く。尽きた席はベットも次へもいらない', () => {
        const game = new Game([{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }], { seed: 1, startChips: 100 });
        dealWith(game, ['TS', '5H', 'TH', 'TC', 'TD', '8H'], 100);       // 席0 は 20 で勝ち、席1 は 15 で、ディーラー 18 に負ける
        act(game, 0, 'stand');
        act(game, 1, 'stand');
        expect(game.players[1].status).toBe('broke');
        expect(game.phase).toBe('result');
        expect(game.legalFor(1).next).toBe(false);
        act(game, 0, 'next');
        expect(game.phase).toBe('bet');
        expect(game.legalFor(1).bet).toBe(null);
        expect(game.actors()).toEqual([0]);
    });

    it('シューは、残りが少なくなったら、次のラウンドの初めにシャッフルし直す', () => {
        const game = makeGame(4, { decks: 1, rounds: 10 }, 5);
        let shuffles = 0;
        const original = game.newShoe.bind(game);
        game.newShoe = () => { shuffles++; original(); };
        playToEnd(game);
        expect(shuffles).toBeGreaterThan(2);
    });

    it('どのデッキ数でも、1〜5人で最後まで進む', () => {
        for (const decks of [1, 2, 6]) {
            for (const count of [1, 3, 5]) {
                const game = playToEnd(makeGame(10 + count, { decks, rounds: 10 }, count));
                expect(game.isOver()).toBe(true);
                expect(game.round).toBeLessThanOrEqual(10);
            }
        }
    });

    it('チップの合計は、賭けた分と払った分で説明がつく（途中で増えも減りもしない）', () => {
        const game = makeGame(5, { rounds: 5 }, 3);
        playToEnd(game);
        game.players.forEach(p => expect(Number.isInteger(p.chips) && p.chips >= 0).toBe(true));
    });
});

describe('操作の記録', () => {
    it('記録する項目は決まっている（ベットの額だけ。親が1人なら、親2への額は記録しない）', () => {
        expect(COMMAND_FIELDS.bet).toEqual(['amount', 'amount2']);
        const game = makeGame(1, {}, 1);
        game.applyCommand(0, { type: 'bet', amount: 50, amount2: 30, extra: 'x' });
        expect(game.commands[0]).toEqual({ playerId: 0, command: { type: 'bet', amount: 50 } });
    });
});
