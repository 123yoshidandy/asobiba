import { describe, it, expect } from 'vitest';
import Game, { cardValue, handTotal, isPair, isNatural, playerDraws, bankerDraws, betProblem, normalizeBets, defaultBetsFor, emptyBets, MAX_BET } from '../public/js/game.js';
import { makeGame, dealWith, stack } from './helpers.js';

describe('札の数え方', () => {
    it('A は 1、2〜9 はその数、10・J・Q・K は 0。点は合計の1の位', () => {
        expect(['AS', '2H', '9D', 'TC', 'JS', 'QH', 'KD'].map(cardValue)).toEqual([1, 2, 9, 0, 0, 0, 0]);
        expect(handTotal(['7H', '8C'])).toBe(5);
        expect(handTotal(['KH', 'QC'])).toBe(0);
        expect(handTotal(['9H', '9C', '9D'])).toBe(7);
    });

    it('ペアは同じランク。K と Q は違う。ナチュラルは 8 か 9', () => {
        expect(isPair(['KS', 'KH'])).toBe(true);
        expect(isPair(['KS', 'QH'])).toBe(false);
        expect(isNatural(7)).toBe(false);
        expect(isNatural(8)).toBe(true);
        expect(isNatural(9)).toBe(true);
    });
});

describe('第3カードの決まり', () => {
    it('プレイヤーは 0〜5 で引き、6・7 で止まる', () => {
        expect([0, 1, 2, 3, 4, 5, 6, 7].map(playerDraws)).toEqual([true, true, true, true, true, true, false, false]);
    });

    it('バンカーは、プレイヤーが引かなかったなら 0〜5 で引く', () => {
        expect([0, 1, 2, 3, 4, 5, 6, 7].map(t => bankerDraws(t, null))).toEqual([true, true, true, true, true, true, false, false]);
    });

    it('バンカーは、プレイヤーの3枚目で決まる（表のとおり）', () => {
        const expected = {
            0: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 1: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 2: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
            3: [0, 1, 2, 3, 4, 5, 6, 7, 9], 4: [2, 3, 4, 5, 6, 7], 5: [4, 5, 6, 7], 6: [6, 7], 7: []
        };
        for (const [total, draws] of Object.entries(expected)) {
            const actual = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(v => bankerDraws(Number(total), v));
            expect(actual, `バンカー ${total}`).toEqual(draws);
        }
    });
});

describe('ベット', () => {
    it('はじめは全員がベット待ち。形の違う・範囲の外・二重のベットは断り、状態を変えない', () => {
        const game = makeGame(1, {}, 2);
        expect(game.phase).toBe('bet');
        expect(game.actors()).toEqual([0, 1]);
        const before = JSON.stringify(game.persist());
        for (const bets of [undefined, null, [], { player: 1.5 }, { player: -10 }, { nobody: 10 }, { player: '10' }, {}, { player: 0 }, { player: 501 }, { player: 2000 }, { player: 100, banker: 100 }]) {
            expect(game.applyCommand(0, { type: 'bet', bets }), JSON.stringify(bets)).toBe(false);
            expect(game.lastError).toBeTruthy();
        }
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
        expect(game.applyCommand(0, { type: 'bet', bets: { banker: 50, tie: 10 } })).toBe(true);
        expect(game.applyCommand(0, { type: 'bet', bets: { banker: 50 } })).toBe(false);
        expect(game.players[0].chips).toBe(940);
        expect(game.commands).toHaveLength(1);
        expect(JSON.stringify(game.persist())).not.toBe(before);
    });

    it('1つの賭け先は 500 まで。合計は手持ちまで。賭けない先は省いてよい', () => {
        const game = makeGame(1, {}, 1);
        expect(game.applyCommand(0, { type: 'bet', bets: { player: MAX_BET + 1 } })).toBe(false);
        expect(game.applyCommand(0, { type: 'bet', bets: { tie: 500, playerPair: 500, bankerPair: 500 } })).toBe(false); // 合計 1500 > 1000
        expect(game.applyCommand(0, { type: 'bet', bets: { tie: 500, playerPair: 500 } })).toBe(true);
        expect(game.commands[0].command.bets).toEqual({ player: 0, banker: 0, tie: 500, playerPair: 500, bankerPair: 0 }); // 記録は全賭け先がそろう
    });

    it('チップが少ないときは、手持ちが上限。チップがなければベットできない', () => {
        const game = makeGame(2, { startChips: 30 }, 1);
        expect(betProblem(emptyBets(), 30)).toBeTruthy();
        expect(game.applyCommand(0, { type: 'bet', bets: { player: 31 } })).toBe(false);
        expect(game.legalFor(0).bet).toEqual({ min: 10, max: 30, spotMax: 30 });
    });

    it('時間切れの賭け：前回と同じ（払えるなら）。なければプレイヤーに最小額', () => {
        expect(defaultBetsFor(1000, { banker: 70, tie: 10 })).toEqual({ player: 0, banker: 70, tie: 10, playerPair: 0, bankerPair: 0 });
        expect(defaultBetsFor(1000, null)).toEqual({ ...emptyBets(), player: 10 });
        expect(defaultBetsFor(50, { banker: 300 })).toEqual({ ...emptyBets(), player: 10 });
        expect(normalizeBets({ player: 10 })).toEqual({ ...emptyBets(), player: 10 });
    });

    it('全員がベットしたら配る。札は全部表向きで、ビューに入る', () => {
        const game = makeGame(3, {}, 2);
        game.applyCommand(0, { type: 'bet', bets: { player: 50 } });
        expect(game.table.player).toHaveLength(0);
        game.applyCommand(1, { type: 'bet', bets: { banker: 50 } });
        expect(game.phase === 'result' || game.phase === 'end').toBe(true);
        expect(game.table.player.length).toBeGreaterThanOrEqual(2);
        expect(game.table.banker.length).toBeGreaterThanOrEqual(2);
    });
});

describe('配り方と第3カード', () => {
    it('配る順は、プレイヤー・バンカー・プレイヤー・バンカー', () => {
        const game = makeGame(1, {}, 1);
        dealWith(game, ['KS', '4C', '9H', '3D']);
        expect(game.table.player).toEqual(['KS', '9H']);
        expect(game.table.banker).toEqual(['4C', '3D']);
        const deal = game.events.find(e => e.type === 'deal');
        expect(deal.order.map(o => o.to)).toEqual(['player', 'banker', 'player', 'banker']);
    });

    it('どちらかがナチュラル（8か9）なら、ほかは引かない', () => {
        const game = makeGame(1, {}, 1);
        dealWith(game, ['2S', '4C', '3H', '4D', '5S', '6S']);   // プレイヤー 5・バンカー 8
        expect(game.table.natural).toBe(true);
        expect(game.table.player).toHaveLength(2);
        expect(game.table.banker).toHaveLength(2);
        expect(game.table.outcome).toBe('banker');
    });

    it('プレイヤーが 6・7 で止まると、バンカーは 0〜5 で引く', () => {
        const game = makeGame(1, {}, 1);
        dealWith(game, ['KS', '2C', '6H', 'KD', '5S']);   // プレイヤー 6 で止まる・バンカー 2 が引いて 7
        expect(game.table.player).toHaveLength(2);
        expect(game.table.banker).toEqual(['2C', 'KD', '5S']);
        expect(game.table.outcome).toBe('banker');
        const stand = makeGame(1, {}, 1);
        dealWith(stand, ['KS', '3C', '6H', '3D', '9S']);  // プレイヤー 6・バンカー 6 は止まる
        expect(stand.table.banker).toHaveLength(2);
        expect(stand.table.outcome).toBe('tie');
    });

    it('プレイヤーが引いたら、バンカーは表で決める（3 は、プレイヤーの3枚目が 8 なら引かない）', () => {
        const stands = makeGame(1, {}, 1);
        dealWith(stands, ['2S', '3C', '2H', 'KD', '8D', '7S']);   // プレイヤー 4→2（8を引く）・バンカー 3 は止まる
        expect(stands.table.player).toEqual(['2S', '2H', '8D']);
        expect(stands.table.banker).toHaveLength(2);
        expect(stands.table.outcome).toBe('banker');
        const draws = makeGame(1, {}, 1);
        dealWith(draws, ['2S', '3C', '2H', 'KD', '7D', '2S']);    // 7 を引いたなら、バンカー 3 は引く
        expect(draws.table.banker).toHaveLength(3);
    });

    it('3枚目のイベントは、プレイヤー、バンカーの順', () => {
        const game = makeGame(1, {}, 1);
        dealWith(game, ['2S', '2C', '2H', 'KD', '4D', '5S']);   // プレイヤー 4 が引く・バンカー 2 が引く
        expect(game.events.map(e => e.type).filter(t => t.endsWith('Draw'))).toEqual(['playerDraw', 'bankerDraw']);
    });
});

describe('払い', () => {
    const net = (cards, bets, options = {}) => {
        const game = makeGame(1, options, 1);
        dealWith(game, cards, bets);
        return { game, net: game.players[0].net, chips: game.players[0].chips };
    };
    const PLAYER_WINS = ['KS', '4C', '9H', '3D'];    // プレイヤー 9・バンカー 7
    const BANKER_WINS = ['4S', 'KC', '3H', '9D'];    // プレイヤー 7・バンカー 9
    const TIE = ['KS', '3C', '6H', '3D', '9S'];     // 6 対 6

    it('プレイヤーは1倍。外れれば賭け金を失う。タイのときは戻る', () => {
        expect(net(PLAYER_WINS, { player: 100 }).net).toBe(100);
        expect(net(BANKER_WINS, { player: 100 }).net).toBe(-100);
        const tie = net(TIE, { player: 100 });
        expect(tie.net).toBe(0);
        expect(tie.chips).toBe(1000);
    });

    it('バンカーは5%のコミッションを引く（端数は切り捨て）。タイのときは戻る', () => {
        expect(net(BANKER_WINS, { banker: 100 }).net).toBe(95);
        expect(net(BANKER_WINS, { banker: 15 }).net).toBe(14);
        expect(net(PLAYER_WINS, { banker: 100 }).net).toBe(-100);
        expect(net(TIE, { banker: 100 }).net).toBe(0);
        expect(net(BANKER_WINS, { banker: 100 }).chips).toBe(1095);
    });

    it('ノーコミッション：バンカーの勝ちは1倍。6 で勝つときだけ半額', () => {
        expect(net(BANKER_WINS, { banker: 100 }, { commission: 'none' }).net).toBe(100);
        const six = makeGame(1, { commission: 'none' }, 1);
        dealWith(six, ['2S', '3C', '3H', '3D', 'KS'], { banker: 100 });   // プレイヤー 5 が K を引いても 5・バンカー 6 は止まって勝つ
        expect(six.table.outcome).toBe('banker');
        expect(six.table.bankerSix).toBe(true);
        expect(six.players[0].net).toBe(50);
        const normal = makeGame(1, {}, 1);
        dealWith(normal, ['2S', '3C', '3H', '3D', 'KS'], { banker: 100 });
        expect(normal.players[0].net).toBe(95);   // コミッションありなら、6 でも同じ
    });

    it('タイは8倍。タイでなければ賭け金を失う', () => {
        expect(net(TIE, { tie: 10 }).net).toBe(80);
        expect(net(PLAYER_WINS, { tie: 10 }).net).toBe(-10);
    });

    it('ペアは11倍（プレイヤーとバンカーは別）。同じランクだけがペア', () => {
        const cards = ['8S', 'KC', '8H', '9D'];   // プレイヤーはペア（16→6）・バンカー 9（ナチュラル）
        expect(net(cards, { playerPair: 10 }).net).toBe(110);
        expect(net(cards, { bankerPair: 10 }).net).toBe(-10);
        expect(net(['KS', '5C', 'QH', '4D', 'KD'], { playerPair: 10 }).net).toBe(-10);   // K と Q は違う
        expect(net(['4S', '9C', '3H', '9D'], { bankerPair: 10 }).net).toBe(110);
    });

    it('賭け先を分けると、それぞれの増減が足される', () => {
        const result = net(BANKER_WINS, { banker: 100, tie: 10, bankerPair: 10 });
        expect(result.game.players[0].results).toEqual({ player: 0, banker: 95, tie: -10, playerPair: 0, bankerPair: -10 });
    });

    it('チップは、賭けた分と払った分で説明がつく（ラウンドごとの増減の合計が、最後のチップの差になる）', () => {
        const game = makeGame(9, { rounds: 10 }, 3);
        const nets = [0, 0, 0];
        let counted = 0;
        for (let i = 0; i < 100 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            game.applyCommand(seat, game.legalFor(seat).bet ? { type: 'bet', bets: { banker: 40, tie: 10 } } : { type: 'next' });
            if ((game.phase === 'result' || game.isOver()) && counted !== game.round) {
                counted = game.round;
                game.players.forEach((p, k) => { nets[k] += p.net; });
            }
        }
        game.players.forEach((p, k) => expect(p.chips).toBe(game.options.startChips + nets[k]));
    });
});

describe('ラウンドと終わり', () => {
    it('全員が「次へ」を押したら、次のラウンドのベットになる。履歴が増える', () => {
        const game = makeGame(4, {}, 2);
        dealWith(game, ['KS', '4C', '9H', '3D']);
        expect(game.phase).toBe('result');
        expect(game.history).toEqual(['P']);
        expect(game.actors()).toEqual([0, 1]);
        game.applyCommand(0, { type: 'next' });
        expect(game.phase).toBe('result');
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
        game.applyCommand(1, { type: 'next' });
        expect(game.phase).toBe('bet');
        expect(game.round).toBe(2);
        expect(game.players.every(p => p.bets === null)).toBe(true);
        expect(game.players[0].lastBets.player).toBe(100);
    });

    it('決めた回数を終えたら終わり。最後のチップが初期より多い席が勝ち', () => {
        const game = makeGame(5, { rounds: 1 }, 2);
        dealWith(game, ['KS', '4C', '9H', '3D'], [{ player: 100 }, { banker: 100 }]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.ranking().map(r => r.seat)).toEqual([0, 1]);
        expect(game.result.winners).toEqual([0]);
    });

    it('チップが尽きた席は遊ばない。最初から人間の席がすべて尽きたら終わる', () => {
        const game = makeGame(6, { startChips: 100 }, 1);
        dealWith(game, ['KS', '4C', '9H', '3D'], { banker: 100 });   // 全額が外れる
        expect(game.players[0].status).toBe('broke');
        expect(game.isOver()).toBe(true);
        const mixed = new Game([{ name: 'a', isCPU: false }, { name: 'b', isCPU: true }], { seed: 6, startChips: 100 });
        dealWith(mixed, ['KS', '4C', '9H', '3D'], [{ banker: 100 }, { player: 100 }]);
        expect(mixed.players.map(p => p.status)).toEqual(['broke', 'seated']);
        expect(mixed.isOver()).toBe(true);   // 人間が尽きたので終わり
        const cpuOut = new Game([{ name: 'a', isCPU: false }, { name: 'b', isCPU: true }], { seed: 6, startChips: 100 });
        dealWith(cpuOut, ['KS', '4C', '9H', '3D'], [{ player: 100 }, { banker: 100 }]);
        expect(cpuOut.isOver()).toBe(false);   // CPU が尽きても続く
        expect(cpuOut.actors()).toEqual([0]);
    });

    it('シューは、残りが少なくなったら、次のラウンドの初めにシャッフルし直す', () => {
        const game = makeGame(7, { decks: 1 }, 1);
        game.shoe.length = 10;
        stack(game, ['KS', '4C', '9H', '3D']);
        game.applyCommand(0, { type: 'bet', bets: { player: 10 } });
        game.applyCommand(0, { type: 'next' });
        expect(game.shoe.length).toBeGreaterThan(40);
    });

    it('どのデッキ数でも、1〜5人で最後まで進む', () => {
        for (const decks of [1, 6, 8]) {
            for (const count of [1, 3, 5]) {
                const game = makeGame(8, { decks, rounds: 10 }, count);
                for (let i = 0; i < 500 && !game.isOver(); i++) {
                    const seat = game.actors()[0];
                    game.applyCommand(seat, game.legalFor(seat).bet ? { type: 'bet', bets: { banker: 20 } } : { type: 'next' });
                }
                expect(game.isOver(), `${decks}デッキ・${count}人`).toBe(true);
            }
        }
    });
});

describe('操作の記録', () => {
    it('記録する項目は決まっている（賭けだけ）。余計な項目は入らない', () => {
        const game = makeGame(1, {}, 1);
        game.applyCommand(0, { type: 'bet', bets: { player: 10 }, extra: 1, amount: 5 });
        expect(Object.keys(game.commands[0].command).sort()).toEqual(['bets', 'type']);
    });

    it('timeup は席からは送れない', () => {
        const game = makeGame(1, {}, 1);
        expect(game.applyCommand(0, { type: 'timeup' })).toBe(false);
        expect(game.applyCommand(null, { type: 'timeup' })).toBe(true);   // サーバーだけ
        expect(game.players[0].bets).toEqual({ ...emptyBets(), player: 10 });
    });
});
