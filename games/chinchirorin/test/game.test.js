import { describe, it, expect } from 'vitest';
import Game, { judge, handName, payoutFor, betChoices, betLimit, HANDS, MAX_BET, MIN_PLAYERS, MAX_PLAYERS, NONE_HAND, COMMAND_FIELDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, rig, betAll, snapshot } from './helpers.js';

describe('役の判定（judge）', () => {
    it('ピンゾロ・ゾロ目・シゴロ・出目・目なし・ヒフミを、出目の並びに関係なく判定する', () => {
        expect(judge([1, 1, 1])).toMatchObject({ kind: 'pinzoro', mult: 5 });
        expect(judge([6, 6, 6])).toMatchObject({ kind: 'zorome', eye: 6, mult: 3 });
        expect(judge([2, 2, 2])).toMatchObject({ kind: 'zorome', eye: 2 });
        ['456', '645', '564'].forEach(s => expect(judge([...s].map(Number))).toMatchObject({ kind: 'shigoro', mult: 2 }));
        ['123', '321', '213'].forEach(s => expect(judge([...s].map(Number)).kind).toBe('hifumi'));
        expect(judge([4, 4, 2])).toMatchObject({ kind: 'me', eye: 2, mult: 1 });
        expect(judge([2, 4, 4])).toMatchObject({ kind: 'me', eye: 2 });
        expect(judge([4, 2, 4])).toMatchObject({ kind: 'me', eye: 2 });
        expect(judge([1, 3, 6])).toMatchObject({ kind: 'none' });
        expect(judge([2, 3, 5]).kind).toBe('none');
    });

    it('216通りのすべてが、どれかの役になる（目なしは、ペアも連番もない出目）', () => {
        const count = {};
        for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) for (let c = 1; c <= 6; c++) {
            const kind = judge([a, b, c]).kind;
            count[kind] = (count[kind] ?? 0) + 1;
        }
        expect(count).toEqual({ pinzoro: 1, zorome: 5, shigoro: 6, hifumi: 6, me: 90, none: 108 });
    });

    it('強さの順：ピンゾロ ＞ ゾロ目（6〜2）＞ シゴロ ＞ 出目（6〜1）＞ 目なし ＞ ヒフミ', () => {
        const order = [[1, 1, 1], [6, 6, 6], [5, 5, 5], [2, 2, 2], [4, 5, 6], [1, 1, 6], [2, 2, 5], [3, 3, 1], [1, 3, 6], [1, 2, 3]].map(judge);
        for (let i = 0; i < order.length - 1; i++) expect(order[i].rank).toBeGreaterThan(order[i + 1].rank);
        expect(judge([2, 2, 3]).rank).toBe(judge([5, 5, 3]).rank); // 同じ目の出目は同じ強さ
        expect(HANDS.map(h => h.kind)).toEqual(['pinzoro', 'zorome', 'shigoro', 'me', 'none', 'hifumi']);
    });

    it('役の名前', () => {
        expect(handName(judge([1, 1, 1]))).toBe('ピンゾロ');
        expect(handName(judge([4, 4, 4]))).toBe('4のゾロ目');
        expect(handName(judge([5, 5, 2]))).toBe('2の目');
        expect(handName(judge([4, 5, 6]))).toBe('シゴロ');
        expect(handName(NONE_HAND)).toBe('目なし');
        expect(handName(judge([1, 2, 3]))).toBe('ヒフミ');
    });
});

describe('配当（payoutFor：子から見た倍率）', () => {
    const p = (dice) => judge(dice);
    it('親が出目のとき：子が強ければ子の役の倍率を受け取り、弱ければ親の役の倍率ぶん払う', () => {
        expect(payoutFor(p([3, 3, 5]), p([1, 1, 1]))).toBe(5);
        expect(payoutFor(p([3, 3, 5]), p([2, 2, 2]))).toBe(3);
        expect(payoutFor(p([3, 3, 5]), p([4, 5, 6]))).toBe(2);
        expect(payoutFor(p([3, 3, 5]), p([2, 2, 6]))).toBe(1);
        expect(payoutFor(p([3, 3, 5]), p([1, 1, 5]))).toBe(0); // 同じ強さは引き分け
        expect(payoutFor(p([3, 3, 5]), p([2, 2, 4]))).toBe(-1);
        expect(payoutFor(p([3, 3, 5]), NONE_HAND)).toBe(-1);
    });
    it('ヒフミで負けると、倍率がさらに2倍', () => {
        expect(payoutFor(p([3, 3, 5]), p([1, 2, 3]))).toBe(-2);
        expect(payoutFor(NONE_HAND, p([1, 2, 3]))).toBe(-2);
        expect(payoutFor(NONE_HAND, NONE_HAND)).toBe(0);
    });
    it('親の一発勝負：ピンゾロ5倍・ゾロ目3倍・シゴロ2倍を子が払い、ヒフミは子が2倍を受け取る', () => {
        expect(payoutFor(p([1, 1, 1]), null)).toBe(-5);
        expect(payoutFor(p([4, 4, 4]), null)).toBe(-3);
        expect(payoutFor(p([4, 5, 6]), null)).toBe(-2);
        expect(payoutFor(p([1, 2, 3]), null)).toBe(2);
    });
});

describe('賭け点', () => {
    it('賭けられるのは持ち点か上限（100点）の小さいほう。選び方は10点刻み', () => {
        expect(MAX_BET).toBe(100);
        expect(betLimit(1000)).toBe(100);
        expect(betLimit(70)).toBe(70);
        expect(betChoices(1000)).toEqual([10, 20, 50, 100]);
        expect(betChoices(70)).toEqual([10, 20, 50, 70]);
        expect(betChoices(10)).toEqual([10]);
        expect(betChoices(0)).toEqual([]);
    });
});

describe('回の進み方', () => {
    it('人数は2〜5人。はじめは持ち点1000点で、席0が親、子が賭ける', () => {
        expect(() => new Game(players(MIN_PLAYERS - 1))).toThrow();
        expect(() => new Game(players(MAX_PLAYERS + 1))).toThrow();
        const game = makeGame(3);
        expect(game.players.map(p => p.points)).toEqual([1000, 1000, 1000]);
        expect(game.parent).toBe(0);
        expect(game.phase).toBe('bet');
        expect(game.actors()).toEqual([1, 2]);
        expect(game.round).toBe(1);
    });

    it('賭け点は、10点刻みで、持ち点と上限まで。親は賭けられず、2度は賭けられない。断るときは状態を変えない', () => {
        const game = makeGame(3);
        const before = snapshot(game);
        [[1, 5], [1, 15], [1, 0], [1, -10], [1, 110], [1, 1000], [1, 'x'], [1, 20.5], [0, 100]].forEach(([seat, amount]) => {
            expect(game.applyCommand(seat, { type: 'bet', amount }), `${seat}:${amount}`).toBe(false);
        });
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(1, { type: 'bet', amount: 50 })).toBe(true);
        expect(game.applyCommand(1, { type: 'bet', amount: 50 })).toBe(false);
        expect(game.actors()).toEqual([2]);
        expect(game.applyCommand(2, { type: 'bet', amount: 100 })).toBe(true);
        expect(game.phase).toBe('roll');
        expect(game.roller).toBe(0);
    });

    it('持ち点が少ない子は、持ち点までしか賭けられない', () => {
        const game = makeGame(2);
        game.players[1].points = 30;
        expect(game.applyCommand(1, { type: 'bet', amount: 40 })).toBe(false);
        expect(game.applyCommand(1, { type: 'bet', amount: 30 })).toBe(true);
    });

    it('同じシードなら同じ出目。手番でない人は操作できない', () => {
        const a = makeGame(2, 7);
        const b = makeGame(2, 7);
        [a, b].forEach(g => { betAll(g); g.applyCommand(0, { type: 'roll' }); });
        expect(a.last.dice).toEqual(b.last.dice);
        expect(a.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(a.lastError).toBe('あなたの番ではありません');
    });
});

describe('親の一発勝負', () => {
    it('親がシゴロ：子は振らずに親の勝ち。子は賭け点 × 2を払う', () => {
        const game = makeGame(3);
        betAll(game, { 1: 100, 2: 50 });
        rig(game, [[4, 5, 6]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('settled');
        expect(game.hands[1]).toBeUndefined();
        expect(game.players.map(p => p.points)).toEqual([1000 + 200 + 100, 800, 900]);
        expect(game.summary.entries.map(e => e.outcome)).toEqual(['lose', 'lose']);
    });

    it('親がピンゾロなら5倍、ゾロ目なら3倍', () => {
        const a = makeGame(2);
        betAll(a, { 1: 100 });
        rig(a, [[1, 1, 1]]);
        a.applyCommand(0, { type: 'roll' });
        expect(a.players.map(p => p.points)).toEqual([1500, 500]);
        const b = makeGame(2);
        betAll(b, { 1: 100 });
        rig(b, [[3, 3, 3]]);
        b.applyCommand(0, { type: 'roll' });
        expect(b.players.map(p => p.points)).toEqual([1300, 700]);
    });

    it('親がヒフミ：子は振らずに子の勝ち。親は全員に賭け点の2倍を払う', () => {
        const game = makeGame(3);
        betAll(game, { 1: 100, 2: 50 });
        rig(game, [[3, 1, 2]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('settled');
        expect(game.players.map(p => p.points)).toEqual([1000 - 300, 1200, 1100]);
    });
});

describe('出目と振り直し', () => {
    it('出目が出たら、そのままにするか振り直すかを選ぶ（回数が残っているとき）', () => {
        const game = makeGame(2);
        betAll(game);
        rig(game, [[4, 4, 2]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('choice');
        expect(game.current).toMatchObject({ kind: 'me', eye: 2 });
        expect(game.actors()).toEqual([0]);
        expect(game.applyCommand(0, { type: 'stay' })).toBe(true);
        expect(game.hands[0]).toMatchObject({ kind: 'me', eye: 2 });
        // 親の役が出目なので、子が倍賭けを選ぶ
        expect(game.phase).toBe('double');
    });

    it('振り直すと、前の出目は捨てて、新しい振りだけが残る（ヒフミになることもある）', () => {
        const game = makeGame(2);
        betAll(game);
        rig(game, [[4, 4, 6], [1, 2, 3]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('choice');
        game.applyCommand(0, { type: 'roll' });
        expect(game.rolls).toBe(0);
        expect(game.hands[0].kind).toBe('hifumi');
        expect(game.phase).toBe('settled'); // 親の一発（ヒフミ）
        expect(game.players.map(p => p.points)).toEqual([800, 1200]);
    });

    it('3回目に出た出目は、選べずにそのまま決まる。振り直せるのは3回まで', () => {
        const game = makeGame(2);
        betAll(game);
        rig(game, [[4, 4, 6], [3, 3, 1], [2, 2, 5]]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('choice');
        expect(game.rolls).toBe(2);
        game.applyCommand(0, { type: 'roll' });
        expect(game.hands[0]).toMatchObject({ kind: 'me', eye: 5 });
        expect(game.phase).toBe('double');
    });

    it('目なしなら、振り直す（選べない）。3回振っても役が出なければ目なし', () => {
        const game = makeGame(2);
        betAll(game);
        rig(game, [[1, 3, 6], [2, 4, 6]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('roll');
        expect(game.applyCommand(0, { type: 'stay' })).toBe(false);
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('roll');
        rig(game, [[2, 3, 5]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.hands[0].kind).toBe('none');
        expect(game.logs.some(l => l.includes('3回振って役が出なかった'))).toBe(true);
        expect(game.phase).toBe('double');
    });

    it('お椀から出た振りは無効（役なし）。1回分を使い、3回続けば目なし', () => {
        const game = makeGame(2);
        betAll(game);
        rig(game, [[4, 5, 6, 'out']]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.last).toMatchObject({ out: true, hand: null, attempt: 1 });
        expect(game.phase).toBe('roll'); // シゴロのはずが無効
        expect(game.hands[0]).toBeUndefined();
        rig(game, [[1, 1, 1, 'out'], [3, 3, 3, 'out']]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'roll' });
        expect(game.hands[0].kind).toBe('none');
        expect(game.events.filter(e => e.type === 'roll' && e.out)).toHaveLength(3);
    });
});

describe('倍賭け', () => {
    const setup = (parentDice, bets = { 1: 100, 2: 100 }) => {
        const game = makeGame(3);
        betAll(game, bets);
        rig(game, [parentDice]);
        game.applyCommand(0, { type: 'roll' });
        if (game.phase === 'choice') game.applyCommand(0, { type: 'stay' });
        return game;
    };

    it('親の役が出目か目なしのとき、子が倍賭けを選ぶ。選んだ子は賭け点が2倍になる', () => {
        const game = setup([3, 3, 2]);
        expect(game.phase).toBe('double');
        expect(game.actors()).toEqual([1, 2]);
        expect(game.applyCommand(1, { type: 'double', yes: true })).toBe(true);
        expect(game.bets[1]).toBe(200);
        expect(game.applyCommand(1, { type: 'double', yes: false })).toBe(false); // 2度は選べない
        expect(game.applyCommand(2, { type: 'double', yes: false })).toBe(true);
        expect(game.bets[2]).toBe(100);
        expect(game.phase).toBe('roll');
        expect(game.roller).toBe(1);
    });

    it('持ち点が賭け点の2倍に足りない子は、倍賭けできない（選ばなくても先へ進む）', () => {
        const game = makeGame(3);
        game.players[1].points = 150;
        betAll(game, { 1: 100, 2: 100 });
        rig(game, [[3, 3, 2]]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'stay' });
        expect(game.actors()).toEqual([2]);
        expect(game.canDouble(1)).toBe(false);
        expect(game.applyCommand(1, { type: 'double', yes: true })).toBe(false);
    });

    it('倍賭けできる子がいなければ、すぐ子が振る。yes は真偽で渡す', () => {
        const game = makeGame(2);
        game.players[1].points = 100;
        betAll(game, { 1: 100 });
        rig(game, [[3, 3, 2]]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'stay' });
        expect(game.phase).toBe('roll');
        expect(game.roller).toBe(1);
        const other = setup([3, 3, 2]);
        expect(other.applyCommand(1, { type: 'double', yes: 'yes' })).toBe(false);
        expect(other.applyCommand(1, { type: 'double' })).toBe(false);
    });

    it('親の一発勝負のときは、倍賭けはない', () => {
        const game = setup([6, 6, 6]);
        expect(game.phase).toBe('settled');
        expect(game.events.some(e => e.type === 'double')).toBe(false);
    });
});

describe('精算', () => {
    // 親が5の目（stay）→ 子が順に振る
    function playRound(childDice, bets = { 1: 100, 2: 100, 3: 100 }, doubles = {}) {
        const game = makeGame(4);
        betAll(game, bets);
        rig(game, [[3, 3, 5]]);
        game.applyCommand(0, { type: 'roll' });
        game.applyCommand(0, { type: 'stay' });
        [1, 2, 3].forEach(seat => game.applyCommand(seat, { type: 'double', yes: !!doubles[seat] }));
        rig(game, childDice);
        for (const seat of [1, 2, 3]) {
            let guard = 0;
            while (game.roller === seat && guard++ < 5) {
                if (game.phase === 'choice') game.applyCommand(seat, { type: 'stay' });
                else game.applyCommand(seat, { type: 'roll' });
            }
        }
        return game;
    }

    it('子が勝てば親が払い、負ければ子が払い、同じ強さなら引き分け', () => {
        const game = playRound([[2, 2, 6], [2, 2, 4], [1, 1, 5]]);
        expect(game.phase).toBe('settled');
        expect(game.summary.entries.map(e => e.outcome)).toEqual(['win', 'lose', 'draw']);
        expect(game.players.map(p => p.points)).toEqual([1000, 1100, 900, 1000]);
        expect(game.summary.net).toEqual({ 0: 0, 1: 100, 2: -100, 3: 0 });
    });

    it('ヒフミで負けると2倍、シゴロ・ゾロ目・ピンゾロで勝つと2・3・5倍', () => {
        const game = playRound([[4, 5, 6], [6, 6, 6], [1, 2, 3]]);
        expect(game.players.map(p => p.points)).toEqual([1000 - 200 - 300 + 200, 1200, 1300, 800]);
        // ピンゾロは5倍：親は1000点しか払えないので、席の順に払い、足りなくなったら払いきれない
        const pin = playRound([[1, 1, 1], [1, 1, 1], [1, 1, 1]]);
        expect(pin.players.map(p => p.points)).toEqual([0, 1500, 1500, 1000]);
        expect(pin.summary.entries.map(e => [e.amount, e.paid])).toEqual([[500, 500], [500, 500], [500, 0]]);
    });

    it('倍賭けした子は、勝っても負けても2倍', () => {
        const win = playRound([[2, 2, 6], [2, 2, 4], [1, 1, 5]], { 1: 100, 2: 100, 3: 100 }, { 1: true, 2: true });
        expect(win.players.map(p => p.points)).toEqual([1000, 1200, 800, 1000]);
    });

    it('払えるのは持ち点まで。払いきれずに持ち点が0になると脱落する', () => {
        const game = makeGame(3);
        game.players[1].points = 120;
        game.players[2].points = 500;
        betAll(game, { 1: 100, 2: 100 });
        rig(game, [[6, 6, 6]]); // 親のゾロ目：子1は 300点、子2も 300点を払うところ
        game.applyCommand(0, { type: 'roll' });
        expect(game.players.map(p => p.points)).toEqual([1000 + 120 + 300, 0, 200]);
        expect(game.players[1].out).toBe(true);
        expect(game.players[2].out).toBe(false);
        expect(game.summary.entries.map(e => [e.amount, e.paid])).toEqual([[300, 120], [300, 300]]);
        expect(game.events.filter(e => e.type === 'out').map(e => e.seat)).toEqual([1]);
    });

    it('親が払いきれないときは、席の順に払って、持ち点がなくなったら、それ以上は払えない', () => {
        const game = makeGame(3);
        game.players[0].points = 150;
        betAll(game, { 1: 100, 2: 100 });
        rig(game, [[2, 3, 1]]); // 親がヒフミ：子に 200点ずつ
        game.applyCommand(0, { type: 'roll' });
        expect(game.players.map(p => p.points)).toEqual([0, 1000 + 150, 1000]);
        expect(game.players[0].out).toBe(true);
    });
});

describe('親の交代と、ゲームの終わり', () => {
    const finishRound = (game) => {
        betAll(game);
        rig(game, [[6, 6, 6]]);
        game.applyCommand(game.parent, { type: 'roll' });
    };

    it('親は1回ごとに、次の席に交代する。脱落した人は飛ばす', () => {
        const game = makeGame(3);
        finishRound(game);
        game.applyCommand(0, { type: 'next' });
        expect(game.round).toBe(2);
        expect(game.parent).toBe(1);
        expect(game.order).toEqual([2, 0]);
        game.players[2].out = true;
        finishRound(game);
        game.applyCommand(1, { type: 'next' });
        expect(game.parent).toBe(0);
    });

    it('精算のあと、親が「次へ」を送るまで次の回に進まない', () => {
        const game = makeGame(2);
        finishRound(game);
        expect(game.phase).toBe('settled');
        expect(game.actors()).toEqual([0]);
        expect(game.applyCommand(1, { type: 'next' })).toBe(false);
        expect(game.applyCommand(0, { type: 'next' })).toBe(true);
        expect(game.phase).toBe('bet');
    });

    it('決めた回数が終わったら、持ち点が一番多い人の勝ち', () => {
        const game = makeGame(3, 1, { rounds: 2 });
        finishRound(game);
        game.applyCommand(0, { type: 'next' });
        finishRound(game);
        game.applyCommand(1, { type: 'next' });
        expect(game.isOver()).toBe(true);
        const totals = game.players.map(p => p.points);
        const best = Math.max(...totals);
        expect(game.winners).toEqual(totals.map((t, i) => (t === best ? i : -1)).filter(i => i >= 0));
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
    });

    it('1人だけ残ったら、回数が残っていてもその人の勝ち。同点なら勝ちを分け合う', () => {
        const game = makeGame(2, 1, { rounds: 10 });
        game.players[1].points = 100;
        betAll(game, { 1: 100 });
        rig(game, [[5, 5, 5]]);
        game.applyCommand(0, { type: 'roll' });
        expect(game.players[1].out).toBe(true);
        game.applyCommand(0, { type: 'next' });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        const tie = makeGame(2, 1, { rounds: 1 });
        betAll(tie);
        tie.phase = 'settled'; // 点が同じ（1000点ずつ）の状態で、決めた回数が終わる
        tie.next();
        expect(tie.winners).toEqual([0, 1]);
    });

    it('点の合計は、遊んでも変わらない（払いも受け取りも同じ額）', () => {
        const game = makeGame(4, 3, { rounds: 8 });
        let steps = 0;
        while (!game.isOver() && steps++ < 5000) {
            const seat = game.actors()[0];
            const phase = game.phase;
            const ok = phase === 'bet' ? game.applyCommand(seat, { type: 'bet', amount: 50 })
                : phase === 'double' ? game.applyCommand(seat, { type: 'double', yes: seat % 2 === 0 })
                    : phase === 'choice' ? game.applyCommand(seat, { type: seat % 2 ? 'stay' : 'roll' })
                        : phase === 'roll' ? game.applyCommand(seat, { type: 'roll' })
                            : game.applyCommand(seat, { type: 'next' });
            expect(ok, `${phase}: ${game.lastError}`).toBe(true);
            expect(game.players.reduce((s, p) => s + p.points, 0)).toBe(4000);
        }
        expect(game.isOver()).toBe(true);
    });
});

describe('操作の受け付け', () => {
    it('知らない操作・手番でない人・終わったあとの操作は断り、状態を変えない', () => {
        const game = makeGame(2);
        const before = snapshot(game);
        [[0, null], [0, 'bet'], [0, { type: 'fly' }], [0, { type: 'toString' }], [9, { type: 'roll' }], [1, { type: 'roll' }], [0, { type: 'next' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
        expect(Object.keys(COMMAND_FIELDS)).toEqual(['bet', 'double', 'roll', 'stay', 'next']);
    });

    it('脱落した人は操作できない', () => {
        const game = makeGame(3);
        game.players[2].out = true;
        game.order = [1];
        expect(game.actors()).toEqual([1]);
        expect(game.applyCommand(2, { type: 'bet', amount: 10 })).toBe(false);
    });
});

describe('記録からの再現', () => {
    const playOut = (game) => {
        let steps = 0;
        while (!game.isOver() && steps++ < 5000) {
            const seat = game.actors()[0];
            const p = game.phase;
            if (p === 'bet') game.applyCommand(seat, { type: 'bet', amount: 20 * (1 + (seat % 3)) });
            else if (p === 'double') game.applyCommand(seat, { type: 'double', yes: game.canDouble(seat) && seat % 2 === 1 });
            else if (p === 'choice') game.applyCommand(seat, { type: game.current.eye < 4 ? 'roll' : 'stay' });
            else if (p === 'roll') game.applyCommand(seat, { type: 'roll' });
            else game.applyCommand(seat, { type: 'next' });
        }
        return game;
    };

    it('操作の記録から、同じゲームを作り直せる（保存して読み込んでも同じ）', () => {
        for (let seed = 1; seed <= 6; seed++) {
            const game = playOut(makeGame(2 + (seed % 4), seed, { rounds: 7 }));
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
        }
    });

    it('途中までの記録からも再現でき、続きを同じように進められる', () => {
        const a = makeGame(3, 4, { rounds: 4 });
        let steps = 0;
        while (steps++ < 30) a.applyCommand(a.actors()[0], a.phase === 'bet' ? { type: 'bet', amount: 30 } : a.phase === 'double' ? { type: 'double', yes: false } : a.phase === 'choice' ? { type: 'stay' } : a.phase === 'roll' ? { type: 'roll' } : { type: 'next' });
        const b = Game.replay(a.persist().players, a.persist().options, a.persist().commands);
        expect(snapshot(b)).toBe(snapshot(a));
        expect(b.random()).toBe(a.random());
    });

    it('操作が合わない記録は、読み込みで例外になる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 1, command: { type: 'roll' } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('伏せる情報がないので、だれから見ても同じ中身（you だけが違う）。シードや乱数は入らない', () => {
        const game = makeGame(3, 5);
        betAll(game);
        game.applyCommand(0, { type: 'roll' });
        const a = createGameView(game, 0);
        const b = createGameView(game, 2);
        expect({ ...a, you: null, myLimit: 0, myChoices: [], canDouble: false }).toEqual({ ...b, you: null, myLimit: 0, myChoices: [], canDouble: false });
        expect(createGameView(game, null).you).toBe(null);
        expect(JSON.stringify(a)).not.toMatch(/seed|random/i);
        expect(a.actors).toEqual(game.actors());
        expect(a.maxRolls).toBe(3);
    });

    it('自分の賭けられる額と選び方を、持ち点から入れる', () => {
        const game = makeGame(2);
        game.players[1].points = 70;
        const view = createGameView(game, 1);
        expect(view.myLimit).toBe(70);
        expect(view.myChoices).toEqual([10, 20, 50, 70]);
    });

    it('since 以降のログだけを入れ、events:false なら出来事を入れない', () => {
        const game = makeGame(2);
        const all = createGameView(game, 0);
        expect(createGameView(game, 0, { since: all.logCount }).logs).toEqual([]);
        expect(createGameView(game, 0, { events: false }).events).toEqual([]);
    });
});
