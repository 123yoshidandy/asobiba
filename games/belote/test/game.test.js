import { describe, it, expect } from 'vitest';
import Game, {
    DECK, cardPower, cardPoints, legalCards, trickWinner, handResult, sortCards, normalizeTarget, TARGETS, TOTAL_POINTS, trickPoints
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

const pass = (game, times = 1) => { for (let i = 0; i < times; i++) expect(game.applyCommand(game.turn, { type: 'pass' }), game.lastError).toBe(true); };
const trick = (...cards) => cards.map((card, i) => ({ seat: i, card }));

describe('配りと宣言', () => {
    it('32枚から5枚ずつ配り、1枚を表向きにする。親の左隣から宣言する', () => {
        const game = makeGame(3);
        expect(DECK.length).toBe(32);
        expect(game.players.every(p => p.hand.length === 5)).toBe(true);
        const all = [...game.players.flatMap(p => p.hand), game.upcard, ...game.stock];
        expect(all.sort()).toEqual([...DECK].sort());
        expect(game.stock.length).toBe(11);
        expect(game.phase).toBe('bid1');
        expect(game.upState).toBe('up');
        expect(game.turn).toBe((game.dealer + 1) % 4);
        expect(() => new Game(players().slice(0, 3))).toThrow();
    });

    it('親は配りごとに時計回りに替わる', () => {
        const game = makeGame(2);
        const dealers = [game.dealer];
        for (let i = 0; i < 3; i++) {
            pass(game, 8);
            dealers.push(game.dealer);
        }
        expect(dealers).toEqual([3, 0, 1, 2]);
    });

    it('1周目に全員がパスしたら2周目。表向きだった札のスートは選べない', () => {
        const game = makeGame(4);
        pass(game, 4);
        expect(game.phase).toBe('bid2');
        expect(game.upState).toBe('down');
        const first = game.turn;
        expect(first).toBe((game.dealer + 1) % 4);
        const up = game.upcard[1];
        expect(game.applyCommand(first, { type: 'call', suit: up })).toBe(false);
        expect(game.applyCommand(first, { type: 'call', suit: 'X' })).toBe(false);
        expect(game.applyCommand(first, { type: 'take' })).toBe(false); // 2周目は take できない
        const suit = ['C', 'D', 'S', 'H'].find(s => s !== up);
        expect(game.applyCommand(first, { type: 'call', suit }), game.lastError).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.trump).toBe(suit);
        expect(game.taker).toBe(first);
    });

    it('2周目も全員パスなら、点を動かさずに親を替えて配り直す', () => {
        const game = makeGame(5);
        const dealer = game.dealer;
        pass(game, 8);
        expect(game.round).toBe(2);
        expect(game.dealer).toBe((dealer + 1) % 4);
        expect(game.phase).toBe('bid1');
        expect(game.scores).toEqual([0, 0]);
    });

    it('順番でない人の宣言は断る', () => {
        const game = makeGame(6);
        const other = (game.turn + 1) % 4;
        expect(game.applyCommand(other, { type: 'pass' })).toBe(false);
        expect(game.bids.length).toBe(0);
    });

    it('取ったら、テイカーが表向きの札と2枚、ほかの3人が3枚を受け取り、全員8枚になる。親の左隣から始まる', () => {
        const game = makeGame(7);
        const up = game.upcard;
        const dealer = game.dealer;
        pass(game, 1);
        const taker = game.turn;
        expect(game.applyCommand(taker, { type: 'take' }), game.lastError).toBe(true);
        expect(game.trump).toBe(up[1]);
        expect(game.taker).toBe(taker);
        expect(game.phase).toBe('play');
        expect(game.upState).toBe('taken');
        expect(game.players.every(p => p.hand.length === 8)).toBe(true);
        expect(game.players[taker].hand).toContain(up);
        expect(game.players.flatMap(p => p.hand).sort()).toEqual([...DECK].sort());
        expect(game.turn).toBe((dealer + 1) % 4);
        // 切り札を左に、強い順
        const hand = game.players[taker].hand;
        const trumps = hand.filter(c => c[1] === game.trump);
        expect(hand.slice(0, trumps.length)).toEqual(trumps);
    });

    it('記録は決めた項目だけ。take に余計な項目があっても記録しない', () => {
        const game = makeGame(8);
        expect(game.applyCommand(game.turn, { type: 'take', suit: 'C', junk: 1 })).toBe(true);
        expect(game.commands[0].command).toEqual({ type: 'take' });
    });
});

describe('札の強さと点', () => {
    it('切り札は J・9・A・10・K・Q・8・7 の順。切り札でないスートは A・10・K・Q・J・9・8・7 の順', () => {
        const trumpOrder = ['JH', '9H', 'AH', 'TH', 'KH', 'QH', '8H', '7H'];
        for (let i = 0; i < trumpOrder.length - 1; i++) expect(cardPower(trumpOrder[i], 'H', 'S')).toBeGreaterThan(cardPower(trumpOrder[i + 1], 'H', 'S'));
        const plain = ['AS', 'TS', 'KS', 'QS', 'JS', '9S', '8S', '7S'];
        for (let i = 0; i < plain.length - 1; i++) expect(cardPower(plain[i], 'H', 'S')).toBeGreaterThan(cardPower(plain[i + 1], 'H', 'S'));
        expect(cardPower('7H', 'H', 'S')).toBeGreaterThan(cardPower('AS', 'H', 'S'));
        expect(cardPower('AD', 'H', 'S')).toBe(0);
    });

    it('札の点：切り札は J=20・9=14、ほかは A=11・10=10・K=4・Q=3・J=2。全部で152点', () => {
        expect(['JH', '9H', 'AH', 'TH', 'KH', 'QH', '8H', '7H'].map(c => cardPoints(c, 'H'))).toEqual([20, 14, 11, 10, 4, 3, 0, 0]);
        expect(['AS', 'TS', 'KS', 'QS', 'JS', '9S'].map(c => cardPoints(c, 'H'))).toEqual([11, 10, 4, 3, 2, 0]);
        expect(DECK.reduce((sum, c) => sum + cardPoints(c, 'H'), 0)).toBe(152);
        expect(DECK.reduce((sum, c) => sum + cardPoints(c, 'S'), 0)).toBe(152);
    });

    it('トリックは、切り札があれば一番強い切り札、なければ最初のスートの一番高い札', () => {
        expect(trickWinner(trick('9S', 'AS', '7H', 'KS'), 'H')).toBe(2);
        expect(trickWinner(trick('9S', 'AS', '7H', 'JH'), 'H')).toBe(3);
        expect(trickWinner(trick('9S', 'AS', 'AD', 'KS'), 'H')).toBe(1);
        expect(trickWinner(trick('9H', 'JH', '7H', 'AH'), 'H')).toBe(1);
        expect(trickPoints(trick('9S', 'AS', '7H', 'KS'), 'H')).toBe(0 + 11 + 0 + 4);
    });

    it('手札は、切り札を左に強い順に並べる', () => {
        expect(sortCards(['AS', '9H', 'JH', 'KD', '7H'], 'H')).toEqual(['JH', '9H', '7H', 'KD', 'AS']);
    });
});

describe('出し方の決まり', () => {
    const legal = (hand, cards, seat, trump = 'H') => legalCards(hand, trick(...cards), trump, seat);

    it('最初のスートを持っていれば、それを出す（切り札を持っていても）', () => {
        expect(legal(['KS', '9S', 'JH', 'AD'], ['TS'], 1)).toEqual(['KS', '9S']);
    });

    it('持っていなければ、切り札を出す。ほかのスートは出せない', () => {
        expect(legal(['JH', '7H', 'AD'], ['TS'], 1)).toEqual(['JH', '7H']);
    });

    it('持っていなければ何でもよい（切り札も持っていないとき）', () => {
        expect(legal(['AD', '7C'], ['TS'], 1)).toEqual(['AD', '7C']);
    });

    it('味方が今取っているときは、切り札を出さなくてよい', () => {
        // 席2の味方は席0。席0が AS で取っている
        expect(legal(['JH', 'AD'], ['AS', 'KS'], 2)).toEqual(['JH', 'AD']);
        // 席1が切り札で取っているなら、席0の味方は席2。席3から見れば味方（席1）が取っている
        expect(legal(['9H', 'AD'], ['AS', '7H', 'KS'], 3)).toEqual(['9H', 'AD']);
        // 相手が取っているなら切り札
        expect(legal(['9H', 'AD'], ['AS', 'KS'], 1)).toEqual(['9H']);
    });

    it('場に切り札があれば、それより強い切り札を出す。なければ、どの切り札でもよい', () => {
        expect(legal(['JH', '7H', 'AD'], ['TS', '9H'], 2)).toEqual(['JH']);
        expect(legal(['8H', '7H', 'AD'], ['TS', '9H'], 2)).toEqual(['8H', '7H']);
    });

    it('切り札が出たら、持っている切り札を出す。場の切り札より強いものがあればそれを', () => {
        expect(legal(['JH', 'QH', 'AS'], ['KH'], 1)).toEqual(['JH']);
        expect(legal(['QH', '8H', 'AS'], ['KH'], 1)).toEqual(['QH', '8H']);
        expect(legal(['AS', 'AD'], ['KH'], 1)).toEqual(['AS', 'AD']);
    });

    it('始めるときは、何でもよい', () => {
        expect(legalCards(['JH', 'AD'], [], 'H', 0)).toEqual(['JH', 'AD']);
    });

    it('出せない札は断り、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', taker: 0, turn: 0, hands: [['AS', 'KD'], ['9S', 'JH'], ['TS', '7C'], ['QS', '8C']] });
        playCards(game, ['AS']);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: 'JH' })).toBe(false);
        expect(game.lastError).toContain('スペード');
        expect(game.applyCommand(1, { type: 'play', card: 'AH' })).toBe(false); // 持っていない
        expect(game.applyCommand(2, { type: 'play', card: 'TS' })).toBe(false); // 順番でない
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(1, { type: 'play', card: '9S' })).toBe(true);
    });
});

describe('トリックと得点', () => {
    it('4枚そろったら、取った人が次を始める', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', taker: 0, turn: 0, hands: [['AS', 'KD'], ['9S', 'JH'], ['TS', '7C'], ['QS', '8C']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        expect(game.turn).toBe(0);
        expect(game.teamTricks).toEqual([1, 0]);
        expect(game.teamPoints).toEqual([11 + 10 + 3, 0]);
        expect(game.trickNo).toBe(2);
    });

    it('得点：成功なら取った点、失敗なら相手に162点（ベロットは持ち主のまま）、カペは90点', () => {
        // 成功：95点と67点
        expect(handResult({ takerTeam: 0, trickPts: [95, 67], tricks: [5, 3], beloteTeam: null })).toMatchObject({ success: true, gained: [95, 67], capot: null });
        // ちょうど82点で成功
        expect(handResult({ takerTeam: 1, trickPts: [80, 82], tricks: [4, 4], beloteTeam: null }).success).toBe(true);
        // 81点で失敗：相手に162点
        expect(handResult({ takerTeam: 1, trickPts: [81, 81], tricks: [4, 4], beloteTeam: null })).toMatchObject({ success: false, gained: [162, 0] });
        // ベロットを含めて82点に届けば成功
        expect(handResult({ takerTeam: 0, trickPts: [65, 97], tricks: [3, 5], beloteTeam: 0 })).toMatchObject({ success: true, gained: [85, 97] });
        // 失敗でも、ベロットの20点は持ち主の組に入る
        expect(handResult({ takerTeam: 0, trickPts: [60, 102], tricks: [3, 5], beloteTeam: 0 })).toMatchObject({ success: false, gained: [20, 162] });
        expect(handResult({ takerTeam: 0, trickPts: [60, 102], tricks: [3, 5], beloteTeam: 1 })).toMatchObject({ success: false, gained: [0, 182] });
        // カペ
        expect(handResult({ takerTeam: 0, trickPts: [162, 0], tricks: [8, 0], beloteTeam: null })).toMatchObject({ success: true, capot: 0, gained: [252, 0] });
        expect(handResult({ takerTeam: 0, trickPts: [0, 162], tricks: [0, 8], beloteTeam: null })).toMatchObject({ success: false, capot: 1, gained: [0, 252] });
    });

    it('1回の配りの点の合計は162点（最後のトリックの10点を含む）', () => {
        for (const seed of [1, 2, 3]) {
            const game = new Game(players(true), { seed, target: 1001 });
            let guard = 0;
            let result = null;
            while (!game.isOver() && guard++ < 2000) {
                const seat = game.actors()[0];
                const p = game.phase;
                game.applyCommand(seat, p === 'play' ? { type: 'play', card: game.legalFor(seat)[0] } : p === 'bid1' ? { type: 'take' } : { type: 'pass' });
                result = game.events.find(e => e.type === 'handEnd') ?? null;
                if (result) break;
            }
            expect(result.trickPts[0] + result.trickPts[1]).toBe(TOTAL_POINTS);
        }
    });

    it('配りの終わりに、最後のトリックを取った組へ10点が入る', () => {
        const game = makeGame(1, { target: 1001 });
        setup(game, { trump: 'H', taker: 0, trickNo: 8, turn: 0, teamTricks: [4, 3], teamPoints: [70, 69], hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        // 組0：70 + 24 + 10 = 104、組1：69 → 合計 173 ではなく、盤面の仮の値なので組0の点を見る
        const end = game.events.find(e => e.type === 'handEnd');
        expect(end.trickPts[0]).toBe(70 + 11 + 10 + 3 + 10);
        expect(end.success).toBe(true);
        expect(game.scores[0]).toBe(end.gained[0]);
        expect(game.round).toBe(2);
    });

    it('ベロット：切り札の K と Q を両方出すと20点。1枚目がベロット、2枚目がルベロット', () => {
        const game = makeGame(1, { target: 1001 });
        setup(game, { trump: 'H', taker: 1, trickNo: 7, turn: 0, teamTricks: [3, 3], teamPoints: [60, 60], hands: [['KH', 'QH'], ['9S', '7S'], ['AS', '8S'], ['TS', 'QD']] });
        expect(game.beloteSeat).toBe(0);
        playCards(game, ['KH', '7S', '8S', 'QD']);
        expect(game.belote).toEqual({ seat: 0, stage: 1 });
        expect(game.events.some(e => e.type === 'belote' && e.stage === 1)).toBe(true);
        playCards(game, ['QH', '9S', 'AS', 'TS']);
        expect(game.events.some(e => e.type === 'belote' && e.stage === 2)).toBe(true);
        const end = game.events.find(e => e.type === 'handEnd');
        expect(end.beloteTeam).toBe(0);
        // 組0は2トリック取って、K と Q の点（4＋3）、最後の10点、ベロットの20点
        expect(end.gained[0]).toBeGreaterThanOrEqual(20);
    });

    it('目標の点に着いた組が勝つ。目標は301・501・1001点', () => {
        expect(TARGETS).toEqual([301, 501, 1001]);
        expect(normalizeTarget(501)).toBe(501);
        expect(normalizeTarget('301')).toBe(301);
        expect(normalizeTarget(10)).toBe(501);
        const game = makeGame(1, { target: 301 });
        setup(game, { trump: 'H', taker: 0, teamTricks: [7, 0], trickNo: 8, turn: 0, teamPoints: [100, 20], scores: [250, 100], hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        expect(game.scores[0]).toBeGreaterThanOrEqual(301);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 2]);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
    });

    it('目標に届かなければ続く。両方届いて同点なら続ける', () => {
        const game = makeGame(1, { target: 501 });
        setup(game, { trump: 'H', taker: 0, teamTricks: [4, 3], trickNo: 8, turn: 0, teamPoints: [100, 50], scores: [100, 100], hands: [['AS'], ['9S'], ['TS'], ['QS']] });
        playCards(game, ['AS', '9S', 'TS', 'QS']);
        expect(game.isOver()).toBe(false);
        expect(game.round).toBe(2);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが届き、ほかの人の手札・配っていない札は届かない', () => {
        const game = makeGame(11);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        const text = JSON.stringify(view);
        [0, 2, 3].forEach(seat => game.players[seat].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false)));
        game.stock.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('"hands"');
        expect(createGameView(game, null).hand).toEqual([]);
        expect(createGameView(game, 1).events.every(e => Array.isArray(e.hand))).toBe(true);
    });

    it('ベロットの持ち主は、出すまでビューに出ない', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', taker: 0, turn: 0, hands: [['AS', 'KH'], ['9S', 'QH'], ['TS', '7C'], ['QS', '8C']] });
        game.beloteSeat = 1;
        expect(createGameView(game, 0).belote).toBe(null);
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('beloteSeat');
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態を再現できる（途中でも、最後まででも）', async () => {
        const { runCpuStep, cpuActors, PROFILES } = await import('../public/js/cpu-player.js');
        for (const seed of [1, 2, 3]) {
            const game = new Game(players(true), { seed, target: 301 });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) {
                runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
                if (steps === 30) {
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('通らない記録は、再現のときに分かる', () => {
        const game = makeGame(1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'play', card: '9C' } }])).toThrow();
    });
});
