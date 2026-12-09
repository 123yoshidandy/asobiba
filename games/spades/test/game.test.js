import { describe, it, expect } from 'vitest';
import Game, { DECK, MAX_ROUNDS, scoreRound, trickWinner, legalCards, teamOf, loseLine } from '../public/js/game.js';
import { players, makeGame, setup, playCards, bidAll, snapshot } from './helpers.js';

describe('配りとビッド', () => {
    it('52枚を13枚ずつ配り、親の左隣からビッドする', () => {
        const game = makeGame();
        expect(game.phase).toBe('bid');
        const all = game.players.flatMap(p => p.hand);
        expect(all.length).toBe(52);
        expect(new Set(all).size).toBe(52);
        game.players.forEach(p => expect(p.hand.length).toBe(13));
        expect(game.turn).toBe(1); // 第1ラウンドの親は席0
        expect(game.actors()).toEqual([1]);
    });

    it('時計回りに4人がビッドしたら、親の左隣が最初のトリックを始める', () => {
        const game = makeGame();
        bidAll(game, [3, 0, 4, 2]);
        expect(game.players.map(p => p.bid)).toEqual([2, 3, 0, 4]);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
        expect(game.trickNo).toBe(1);
    });

    it('ビッドは0〜13の整数。手番でない人・範囲外・小数は断り、状態を変えない', () => {
        const game = makeGame();
        const before = snapshot(game);
        [[0, 3], [1, -1], [1, 14], [1, 2.5], [1, '3'], [1, undefined]].forEach(([seat, bid]) => {
            expect(game.applyCommand(seat, { type: 'bid', bid })).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(game.applyCommand(1, { type: 'play', card: game.players[1].hand[0] })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('ラウンドごとに親が回る', () => {
        const game = makeGame();
        game.deal();
        expect(game.round).toBe(2);
        expect(game.turn).toBe(2);
        game.deal();
        expect(game.turn).toBe(3);
        game.deal();
        game.deal();
        expect(game.turn).toBe(1);
    });
});

describe('出せる札', () => {
    const base = () => makeGame(1);

    it('出されたスートがあれば、それを出す（マスト・フォロー）。なければ何を出してもよい', () => {
        const game = base();
        setup(game, { hands: [[], ['2C', '9C', 'AD'], [], []], turn: 1, trick: [{ seat: 0, card: '7C' }] });
        expect(game.legalFor(1).sort()).toEqual(['2C', '9C']);
        setup(game, { hands: [[], ['2H', '9D', 'AD'], [], []], turn: 1, trick: [{ seat: 0, card: '7C' }] });
        expect(game.legalFor(1).length).toBe(3);
    });

    it('スペードが割れるまで、スペードでは始められない。スペードだけなら始めてよい', () => {
        expect(legalCards(['2S', '5C', 'KD'], [], { broken: false }).sort()).toEqual(['5C', 'KD']);
        expect(legalCards(['2S', '5C', 'KD'], [], { broken: true }).length).toBe(3);
        expect(legalCards(['2S', 'AS'], [], { broken: false }).length).toBe(2);
    });

    it('スペードを切れる（持っていないスートが出たら、スペードを出してよい）。それで割れる', () => {
        const game = base();
        setup(game, { hands: [[], ['2S', 'KD'], [], []], turn: 1, trick: [{ seat: 0, card: '7C' }], trickNo: 1 });
        expect(game.broken).toBe(false);
        game.applyCommand(1, { type: 'play', card: '2S' });
        expect(game.broken).toBe(true);
        expect(game.events.at(-1).breaks).toBe(true);
    });

    it('通らない札は断り、状態を変えず、理由を伝える', () => {
        const game = base();
        setup(game, { hands: [['2S', '5C'], ['2C', '9H'], [], []], turn: 0, trickNo: 1 });
        let before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: '2S' })).toBe(false);
        expect(game.lastError).toContain('スペード');
        expect(game.applyCommand(0, { type: 'play', card: 'AH' })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: '2C' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        game.applyCommand(0, { type: 'play', card: '5C' });
        before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: '9H' })).toBe(false);
        expect(game.lastError).toContain('スート');
        expect(snapshot(game)).toBe(before);
    });
});

describe('トリック', () => {
    it('スペードがあれば一番高いスペード、なければ最初のスートの一番高い札（A が最強）が取る', () => {
        expect(trickWinner([{ seat: 0, card: '7C' }, { seat: 1, card: 'KC' }, { seat: 2, card: '2S' }, { seat: 3, card: 'AD' }])).toBe(2);
        expect(trickWinner([{ seat: 0, card: '7C' }, { seat: 1, card: 'KC' }, { seat: 2, card: '2S' }, { seat: 3, card: '3S' }])).toBe(3);
        expect(trickWinner([{ seat: 0, card: '7C' }, { seat: 1, card: 'AD' }, { seat: 2, card: 'AH' }, { seat: 3, card: 'TC' }])).toBe(3);
        expect(trickWinner([{ seat: 2, card: '2C' }, { seat: 3, card: 'AC' }, { seat: 0, card: 'KC' }, { seat: 1, card: 'QS' }])).toBe(1);
    });

    it('取った人が次を始め、そのトリックを数える', () => {
        const game = makeGame();
        setup(game, { hands: [['AC', '2D'], ['2C', '3D'], ['3C', '4D'], ['4C', '5D']], turn: 0, trickNo: 1 });
        playCards(game, ['AC', '2C', '3C', '4C']);
        expect(game.turn).toBe(0);
        expect(game.players[0].tricks).toBe(1);
        expect(game.trickNo).toBe(2);
        expect(game.trick).toEqual([]);
        expect(game.events.some(e => e.type === 'trick' && e.winner === 0)).toBe(true);
    });
});

describe('得点', () => {
    it('目標以上は、目標×10点に、超えた1トリックにつき1点（バッグ）', () => {
        const [a] = scoreRound([5, 0, 2, 0], [4, 0, 4, 0]);
        expect(a.contract).toBe(7);
        expect(a.taken).toBe(8);
        expect(a.over).toBe(1);
        expect(a.points).toBe(71);
        expect(a.bags).toBe(1);
    });

    it('足りなければ目標×10点を引く。バッグは増えない', () => {
        const [a, b] = scoreRound([4, 3, 2, 3], [3, 3, 2, 3]);
        expect(a.points).toBe(-60);
        expect(a.made).toBe(false);
        expect(a.bags).toBe(0);
        expect(b.points).toBe(60);
    });

    it('ニルは、1つも取らなければ+100点、取れば−100点。組の目標には数えない', () => {
        const [a, b] = scoreRound([3, 0, 4, 2], [3, 0, 4, 2]);
        expect(a.contract).toBe(7);
        expect(a.points).toBe(70);
        expect(b.contract).toBe(2);
        expect(b.points).toBe(20 + 100);
        const [, c] = scoreRound([3, 0, 4, 0], [3, 1, 4, 0]);
        expect(c.contract).toBe(0);
        expect(c.nils).toEqual([{ seat: 1, ok: false }, { seat: 3, ok: true }]);
        expect(c.points).toBe(0); // 失敗 −100 と成功 +100。目標のない組は、目標の得点もバッグもない
        expect(c.bags).toBe(0);
    });

    it('ニルに失敗した人のトリックは、組のトリックに数える', () => {
        const [a] = scoreRound([4, 0, 0, 0], [2, 0, 2, 0]);
        expect(a.contract).toBe(4);
        expect(a.taken).toBe(4);
        expect(a.made).toBe(true);
        expect(a.nils[0].ok).toBe(false);
    });

    it('バッグが10たまるごとに−100点。バッグは10減る', () => {
        const [a] = scoreRound([2, 0, 2, 0], [4, 0, 5, 0], [8, 0]);
        // 目標4に9つ取る：40+5点、バッグは 8+5=13 → −100、残り3
        expect(a.points).toBe(40 + 5 - 100);
        expect(a.penalty).toBe(100);
        expect(a.bags).toBe(3);
    });

    it('ラウンドが終わると組ごとに点とバッグを足し、次のラウンドを配る', () => {
        const game = makeGame();
        setup(game, {
            hands: [['AC'], ['2C'], ['3C'], ['4C']], turn: 0, trickNo: 13,
            bids: [3, 2, 4, 0], tricks: [4, 3, 2, 0]
        });
        playCards(game, ['AC', '2C', '3C', '4C']);
        // 組0（席0・2）：目標7・取7＝70点。組1（席1・3）：目標2・取3＝21点＋ニル成功100点
        expect(game.teams.map(t => t.score)).toEqual([70, 121]);
        expect(game.teams.map(t => t.bags)).toEqual([0, 1]);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.results[1].nils).toEqual([{ seat: 3, ok: true }]);
        expect(game.round).toBe(2);
        expect(game.phase).toBe('bid');
        expect(game.players.every(p => p.bid === null && p.tricks === 0 && p.hand.length === 13)).toBe(true);
    });
});

describe('終わり', () => {
    const decide = (scores, options = {}, round = 3) => {
        const game = makeGame(1, options);
        scores.forEach((s, team) => { game.teams[team].score = s; });
        game.round = round;
        return game.decideWinner();
    };

    it('目標の点に先に着いた組の勝ち。両方が着いたら点が高い組。同点なら続く', () => {
        expect(decide([500, 300])).toBe(0);
        expect(decide([120, 510])).toBe(1);
        expect(decide([520, 560])).toBe(1);
        expect(decide([520, 520])).toBe(null);
        expect(decide([499, 480])).toBe(null);
    });

    it('目標は250にもできる', () => {
        expect(decide([250, 100], { target: 250 })).toBe(0);
        expect(decide([249, 100], { target: 250 })).toBe(null);
        expect(decide([100, 100], { target: 999 })).toBe(null); // 知らない値は500
        expect(decide([500, 0], { target: 999 })).toBe(0);
    });

    it('点が下限（500点なら−200、250点なら−100）以下になった組は負け', () => {
        expect(loseLine(500)).toBe(-200);
        expect(loseLine(250)).toBe(-100);
        expect(decide([-200, 50])).toBe(1);
        expect(decide([40, -210])).toBe(0);
        expect(decide([-100, 30], { target: 250 })).toBe(1);
        expect(decide([-250, -210])).toBe(1);
        expect(decide([-210, -210])).toBe('draw');
    });

    it('50ラウンドで決まらなければ、点が高い組の勝ち。同点は引き分け（全員が勝ち）', () => {
        expect(decide([100, 90], {}, MAX_ROUNDS)).toBe(0);
        expect(decide([90, 100], {}, MAX_ROUNDS)).toBe(1);
        expect(decide([100, 100], {}, MAX_ROUNDS)).toBe('draw');
        const game = makeGame();
        game.endGame('draw');
        expect(game.winners).toEqual([0, 1, 2, 3]);
        const g2 = makeGame();
        g2.endGame(1);
        expect(g2.winners).toEqual([1, 3]);
        expect(g2.isOver()).toBe(true);
        expect(g2.applyCommand(0, { type: 'bid', bid: 1 })).toBe(false);
    });

    it('ラウンドの終わりに目標へ着けば、そこでゲームが終わり、勝った組の2人が勝ち', () => {
        const game = makeGame();
        setup(game, { hands: [['AC'], ['2C'], ['3C'], ['4C']], turn: 0, trickNo: 13, bids: [3, 2, 4, 2], tricks: [4, 3, 2, 0], scores: [480, 100] });
        playCards(game, ['AC', '2C', '3C', '4C']);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 2]);
        expect(game.teams[0].score).toBe(550);
        expect(teamOf(game.winners[0])).toBe(0);
    });
});

describe('記録からの再現', () => {
    // 出せる札からでたらめに選んで最後まで進める（判断の乱数はゲームと別）
    const randomPlay = (seed) => {
        const game = new Game(players(), { seed });
        let x = seed * 7919 + 1;
        const next = () => (x = (x * 1103515245 + 12345) % 2147483648);
        let steps = 0;
        while (!game.isOver() && steps++ < 20000) {
            const seat = game.actors()[0];
            if (game.phase === 'bid') {
                expect(game.applyCommand(seat, { type: 'bid', bid: next() % 6 })).toBe(true);
            } else {
                const legal = game.legalFor(seat);
                expect(legal.length).toBeGreaterThan(0);
                expect(game.applyCommand(seat, { type: 'play', card: legal[next() % legal.length] })).toBe(true);
            }
        }
        return game;
    };

    it('でたらめな試合が10シードとも最後まで進み、記録から同じ状態を再現できる', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = randomPlay(seed);
            expect(game.isOver()).toBe(true);
            expect(game.winners.length).toBeGreaterThan(0);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('同じシードなら同じ配り。違うシードなら違う配り', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('記録には決まった項目だけを残し、記録が壊れていれば再現で例外を投げる', () => {
        const game = makeGame();
        game.applyCommand(1, { type: 'bid', bid: 3, extra: 'x'.repeat(100) });
        expect(game.commands.at(-1).command).toEqual({ type: 'bid', bid: 3 });
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 2, command: { type: 'bid', bid: 99 } }])).toThrow();
    });

    it('目標の点も記録（options）に残る', () => {
        const game = makeGame(3, { target: 250 });
        expect(game.persist().options.target).toBe(250);
        expect(Game.replay(game.persist().players, game.persist().options, []).target).toBe(250);
    });
});

describe('ビュー', () => {
    it('ほかの人の手札は見せない。自分には手札と出せる札を見せる', async () => {
        const { createGameView } = await import('../public/js/game-view.js');
        const game = makeGame();
        bidAll(game, [3, 3, 3, 3]);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.legal.length).toBeGreaterThan(0);
        const text = JSON.stringify(view);
        [0, 2, 3].forEach(seat => game.players[seat].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false)));
        const spectator = createGameView(game, null);
        expect(spectator.hand).toEqual([]);
        expect(DECK.length).toBe(52);
    });
});
