import { describe, it, expect } from 'vitest';
import Game, { blindsFor, normalizeHands, splitResult, endNote, MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { evaluate, describeHand, categoryOf, bestFive, startPercentile } from '../public/js/hand.js';
import { createRandom } from '../public/js/random.js';
import { makeGame, rig, seats, act, passive, checkDown, readyAll, snapshot } from './helpers.js';

const score = (text) => evaluate(text.split(' '));

describe('役の判定', () => {
    it('強い順に、役が並ぶ', () => {
        const hands = [
            'AS KS QS JS TS', '9H 8H 7H 6H 5H', '7S 7H 7D 7C KD', 'KS KH KD 2S 2H', 'AD JD 8D 6D 2D',
            'AS KD QC JH TD', '9S 9H 9D KC 2S', 'JS JH 4D 4C AH', 'JS JH 9D 4C 2H', 'AS KD 9C 4H 2S'
        ];
        const scores = hands.map(score);
        for (let i = 0; i < scores.length - 1; i++) expect(scores[i], `${hands[i]} > ${hands[i + 1]}`).toBeGreaterThan(scores[i + 1]);
        expect(scores.map(categoryOf)).toEqual([8, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
        expect(describeHand(scores[0])).toBe('ロイヤルフラッシュ');
        expect(describeHand(scores[1])).toBe('ストレートフラッシュ（9ハイ）');
        expect(describeHand(scores[3])).toBe('フルハウス（Kと2）');
        expect(describeHand(scores[9])).toBe('ハイカード（A）');
    });

    it('A は、ストレートの下でも上でも使える（ホイール）', () => {
        const wheel = score('AH 2D 3S 4C 5H');
        expect(categoryOf(wheel)).toBe(4);
        expect(describeHand(wheel)).toBe('ストレート（5ハイ）');
        expect(wheel).toBeLessThan(score('2H 3D 4S 5C 6H'));
        expect(score('TS JH QD KC AH')).toBeGreaterThan(score('9S TH JD QC KH'));
        expect(categoryOf(score('QH KD AS 2C 3D'))).toBe(0); // 角を回るのは、ストレートではない
    });

    it('7枚の中から、いちばん強い5枚で決める', () => {
        expect(describeHand(score('AS AH AD KS KH KD 2C'))).toBe('フルハウス（AとK）');
        expect(describeHand(score('AS AH KS KH QS QH 2C'))).toBe('ツーペア（AとK）');
        // 3組のペアは、上の2組と、残りの最高の札
        expect(score('AS AH KS KH QS QH JC')).toBe(score('AS AH KS KH QD 2H 3C'));
        expect(score('AS AH KS KH QS QH JC')).toBeGreaterThan(score('AS AH KS KH JD 2H 3C'));
        // フラッシュとストレートが両方あるなら、フラッシュ
        expect(categoryOf(score('2H 5H 9H JH KH 3S 4D'))).toBe(5);
        expect(categoryOf(score('2H 3H 4H 5H 9S 6D KC'))).toBe(4);
        // 5枚のフラッシュの中に、ストレートフラッシュがなければ、上の5枚
        expect(describeHand(score('AH KH 9H 6H 3H 2H 7H'))).toBe('フラッシュ（Aハイ）');
        expect(categoryOf(score('3H 4H 5H 6H 7H KH KS'))).toBe(8);
    });

    it('同じ役は、キッカーで決まる。完全に同じなら同点', () => {
        expect(score('AS AH KD 5C 2H')).toBeGreaterThan(score('AS AH QD JC 9H'));
        expect(score('AS AH KD 5C 2H')).toBeGreaterThan(score('AD AC KS 4C 3H'));
        expect(score('AS KS QS 9S 2D 3C 4H')).toBe(score('AD KD QD 9H 2C 3S 4D'));
        expect(score('KS KH 9D 9C 4H')).toBeGreaterThan(score('KD KC 8S 8H AH'));
    });

    it('役に使う5枚を選ぶ。最初の2枚の強さは、ペアと高い札が強い', () => {
        const five = bestFive('AS AH 2D 7C 9S KD 3H'.split(' '));
        expect(five).toHaveLength(5);
        expect(five.filter(c => c[0] === 'A')).toHaveLength(2);
        expect(startPercentile('AS', 'AH')).toBeGreaterThan(startPercentile('KS', 'QD'));
        expect(startPercentile('KS', 'QS')).toBeGreaterThan(startPercentile('7S', '2D'));
    });
});

describe('ブラインドと手番', () => {
    it('ブラインドは、ハンドが進むと上がる', () => {
        expect([1, 5, 6, 10, 11, 15, 16, 21, 26, 30].map(n => blindsFor(n))).toEqual([
            [10, 20], [10, 20], [15, 30], [15, 30], [25, 50], [25, 50], [50, 100], [75, 150], [100, 200], [100, 200]
        ]);
        expect([10, 20, 30, 15, 'x'].map(normalizeHands)).toEqual([10, 20, 30, 20, 20]);
    });

    it('人数は2〜6人', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(6);
        expect(() => makeGame(1, 1)).toThrow();
        expect(() => makeGame(1, 7)).toThrow();
    });

    it('3人以上：ボタンの左がスモール、その左がビッグ。最初に動くのはビッグの左', () => {
        const game = makeGame(3, 4);
        const { dealer, sb, bb } = seats(game);
        expect(sb).toBe((dealer + 1) % 4);
        expect(bb).toBe((dealer + 2) % 4);
        expect(game.players[sb].bet).toBe(10);
        expect(game.players[bb].bet).toBe(20);
        expect(game.players[sb].chips).toBe(990);
        expect(game.turn).toBe((dealer + 3) % 4);
        expect(game.currentBet).toBe(20);
        expect(game.potTotal()).toBe(30);
        game.players.forEach(p => expect(p.hole).toHaveLength(2));
    });

    it('二人のとき：ボタンがスモールで、プリフロップは先に動き、あとは相手が先', () => {
        const game = makeGame(3, 2);
        const { dealer, sb, bb } = seats(game);
        expect(sb).toBe(dealer);
        expect(game.turn).toBe(dealer);
        act(game, 'call');
        act(game, 'check'); // ビッグブラインドの人にも、チェックかレイズの番がある
        expect(game.street).toBe('flop');
        expect(game.turn).toBe(bb);
    });

    it('ボタンは、次のハンドで1つ回る。ブラインドも上がる', () => {
        const game = makeGame(4, 3, { hands: 10 });
        const dealers = [game.dealer];
        for (let hand = 1; hand < 7; hand++) {
            act(game, 'fold');
            act(game, 'fold');
            expect(game.phase).toBe('showdown');
            readyAll(game);
            dealers.push(game.dealer);
        }
        dealers.forEach((d, i) => { if (i > 0) expect(d).toBe((dealers[i - 1] + 1) % 3); });
        expect(game.handNo).toBe(7);
        expect(game.blinds).toEqual({ sb: 15, bb: 30 });
    });
});

describe('ベット', () => {
    it('順番でない人と、払うものがあるのにチェックは断り、状態を変えない', () => {
        const game = makeGame(5, 3);
        const before = snapshot(game);
        const other = (game.turn + 1) % 3;
        expect(act(game, 'check', undefined, other)).toBe(false);
        expect(game.lastError).toContain('番ではありません');
        expect(act(game, 'check')).toBe(false);
        expect(game.lastError).toContain('チェックできません');
        expect(act(game, 'raise', 30)).toBe(false); // ビッグブラインド 20 の最低の上げ幅は 20（合計 40）
        expect(game.lastError).toContain('最低 40');
        expect(act(game, 'raise', 20)).toBe(false);
        expect(act(game, 'raise', 5000)).toBe(false);
        expect(game.lastError).toContain('足りません');
        expect(act(game, 'raise', 'x')).toBe(false);
        expect(game.applyCommand(0, { type: 'timeout', seats: [0], at: 1 })).toBe(false);
        expect(game.applyCommand(0, { type: 'dance' })).toBe(false);
        expect(game.applyCommand(9, { type: 'fold' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('レイズは、直前の上げ幅以上。上げられると、全員にまた番が回る', () => {
        const game = makeGame(5, 3);
        const { dealer, sb, bb } = seats(game);
        expect(game.turn).toBe(dealer);
        expect(act(game, 'raise', 60)).toBe(true); // 上げ幅 40
        expect(game.minRaise).toBe(40);
        expect(game.turn).toBe(sb);
        expect(act(game, 'raise', 90)).toBe(false); // 最低 100
        expect(act(game, 'raise', 100)).toBe(true);
        expect(act(game, 'call')).toBe(true); // ビッグ
        expect(game.players[bb].bet).toBe(100);
        expect(game.turn).toBe(dealer); // ボタンは、再び上げられたので返事が要る
        expect(game.toCall(dealer)).toBe(40);
        expect(act(game, 'call')).toBe(true);
        expect(game.street).toBe('flop');
        expect(game.board).toHaveLength(3);
        expect(game.potTotal()).toBe(300);
    });

    it('ビッグブラインドは、全員が合わせたあとに、チェックかレイズができる', () => {
        const game = makeGame(5, 3);
        const { bb } = seats(game);
        act(game, 'call');
        act(game, 'call'); // スモールが合わせる
        expect(game.turn).toBe(bb);
        expect(game.street).toBe('preflop');
        expect(act(game, 'raise', 80)).toBe(true);
        expect(game.players[bb].bet).toBe(80);
    });

    it('場は、プリフロップ・フロップ（3枚）・ターン・リバーと開く。回の頭は、ボタンの左から', () => {
        const game = makeGame(7, 4);
        const { dealer } = seats(game);
        const lengths = [];
        const first = [];
        for (let i = 0; i < 60 && game.phase === 'bet'; i++) {
            if (game.street !== 'preflop' && game.currentBet === 0 && game.players.every(p => p.bet === 0) && first.length < 3 && lengths.at(-1) !== game.board.length) {
                lengths.push(game.board.length);
                first.push(game.turn);
            }
            passive(game);
        }
        expect(lengths).toEqual([3, 4, 5]);
        first.forEach(seat => expect(seat).toBe((dealer + 1) % 4));
        expect(game.phase).toBe('showdown');
        expect(game.result.uncontested).toBe(false);
    });

    it('全員がフォールドして残った1人は、手札を見せずにポットをもらう', () => {
        const game = makeGame(8, 4);
        const { sb, bb } = seats(game);
        act(game, 'fold');
        act(game, 'fold');
        act(game, 'fold');
        expect(game.phase).toBe('showdown');
        expect(game.result.uncontested).toBe(true);
        expect(game.result.winners).toEqual([bb]);
        expect(game.players[bb].chips).toBe(1000 + 10); // 自分のブラインドは戻り、スモールの 10 をもらう
        expect(game.players[sb].chips).toBe(990);
        expect(game.players.every(p => p.shown === null)).toBe(true);
        expect(game.publicState().result.hands.every(h => h === null)).toBe(true);
    });

    it('ショーダウンの結果で、強い手の人がポットをもらう。手札は全員に見せる', () => {
        const game = makeGame(9, 3);
        rig(game, { holes: ['AS AH', 'KS KH', '7D 2C'], board: '3C 8D JH 4S 9S' });
        checkDown(game);
        expect(game.phase).toBe('showdown');
        expect(game.result.winners).toEqual([0]);
        expect(game.players.map(p => p.chips)).toEqual([1040, 980, 980]);
        expect(game.players.map(p => p.shown)).toEqual([['AS', 'AH'], ['KS', 'KH'], ['7D', '2C']]);
        expect(game.result.hands[0].name).toBe('ワンペア（A）');
    });

    it('同じ強さなら、ポットを分ける。割り切れない分は、ボタンの左に近い人へ', () => {
        const game = makeGame(10, 3);
        const { dealer } = seats(game);
        // 場の5枚が同じ強さ：A と B が分け、C は降りた。ポット 75（C の分は 15 まで）は、37 ずつと、あまり 1
        rig(game, { holes: ['2C 3D', '4C 5D', '6C 7D'], board: 'AS KS QS JS TS' });
        game.board = 'AS KS QS JS TS'.split(' ');
        game.street = 'river';
        game.players.forEach((p, i) => Object.assign(p, { total: [30, 30, 15][i], bet: 0, chips: 970, folded: i === 2 }));
        game.players[2].chips = 985;
        game.showdown();
        const winners = [0, 1];
        const odd = [1, 2, 3].map(n => (dealer + n) % 3).find(seat => winners.includes(seat));
        expect(game.result.payouts[2]).toBe(0);
        expect(game.result.payouts[odd]).toBe(38);
        expect(game.result.payouts[winners.find(s => s !== odd)]).toBe(37);
        expect(game.result.pots).toHaveLength(2);
    });

    it('オールインで足りない人がいると、サイドポットに分ける。賭け金を超えた分は、その人に戻る', () => {
        const game = makeGame(11, 3);
        rig(game, { holes: ['AS AH', 'KS KH', '7D 2C'], board: '3C 8D JH 4S 9S', stacks: [100, 300, 1000] });
        for (let i = 0; i < 6 && game.phase === 'bet'; i++) act(game, 'allin');
        expect(game.phase).toBe('showdown');
        const { pots, payouts } = game.result;
        expect(pots.map(p => p.amount)).toEqual([300, 400, 700]);
        expect(pots.map(p => p.winners)).toEqual([[0], [1], [2]]);
        expect(payouts).toEqual([300, 400, 700]);
        expect(game.players.map(p => p.chips)).toEqual([300, 400, 700]);
        // 受ける人のいない分は、勝ちに数えず、返す分にする
        const split = splitResult(game.result, game.players);
        expect(split.refund).toEqual({ seat: 2, amount: 700 });
        expect(split.pots.map(p => p.amount)).toEqual([300, 400]);
        expect(split.winners).toEqual([0, 1]);
        expect(split.won).toEqual([300, 400, 0]);
        expect(game.logs.at(-1)).toBe('P3に 700 を返す（受ける人のいない分）');
    });

    it('降りた人の分が入ったポットは、返す分にしない', () => {
        const result = { uncontested: false, payouts: [300, 200], pots: [{ amount: 300, winners: [0] }, { amount: 200, winners: [1] }] };
        const players = [{ id: 0, total: 100 }, { id: 1, total: 200 }, { id: 2, total: 200 }];
        expect(splitResult(result, players).refund).toBe(null);
    });

    it('早く終わったときは、説明にわけを出す', () => {
        const view = (handNo, chips, you = 0) => ({ handNo, maxHands: 20, you, players: chips.map(c => ({ chips: c })) });
        expect(endNote(view(20, [10, 20]))).toContain('20ハンドを戦って');
        expect(endNote(view(5, [0, 500, 500]))).toContain('あなたのチップがなくなった');
        expect(endNote(view(5, [1000, 0]))).toContain('残っているのが1人');
        expect(endNote(view(5, [0, 500, 500], null))).toContain('人の参加者');
    });

    it('短いオールインにも、ほかの人はコールかフォールドで答える。相手がみんなオールインなら、場を開ききる', () => {
        const game = makeGame(12, 3);
        rig(game, { holes: ['AS AH', 'KS KH', '7D 2C'], board: '3C 8D JH 4S 9S', stacks: [1000, 1000, 50] });
        const short = 2;
        while (game.turn !== short) act(game, 'call');
        expect(act(game, 'allin')).toBe(true);
        expect(game.currentBet).toBeGreaterThanOrEqual(20);
        let guard = 0;
        while (game.phase === 'bet' && guard++ < 50) passive(game);
        expect(game.phase).toBe('showdown');
        expect(game.board).toHaveLength(5);
    });

    it('相手が全員オールインなら、自分は合わせるだけで、ベットを求められない', () => {
        const game = makeGame(13, 3);
        rig(game, { holes: ['AS AH', 'KS KH', '7D 2C'], board: '3C 8D JH 4S 9S', stacks: [100, 100, 1000] });
        const rich = 2;
        while (game.phase === 'bet') {
            if (game.turn === rich) act(game, game.toCall(rich) > 0 ? 'call' : 'check');
            else act(game, 'allin');
        }
        expect(game.phase).toBe('showdown');
        expect(game.board).toHaveLength(5);
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(1200);
    });
});

describe('ハンドの終わりとゲームの終わり', () => {
    it('全員が「次へ」を押すと、次のハンドが始まる。脱落した人は待たれない', () => {
        const game = makeGame(14, 3, { chips: 100 });
        rig(game, { holes: ['AS AH', 'KS KH', '7D 2C'], board: '3C 8D JH 4S 9S' });
        for (let i = 0; i < 6 && game.phase === 'bet'; i++) act(game, 'allin');
        expect(game.phase).toBe('showdown');
        expect(game.players.map(p => p.out)).toEqual([false, true, true]);
        expect(game.final).toBe(true); // 残りは1人
        expect(game.actors()).toEqual([0]);
        expect(game.applyCommand(1, { type: 'ready' })).toBe(false);
        expect(game.applyCommand(0, { type: 'ready' })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(0, { type: 'ready' })).toBe(false);
    });

    it('決めたハンド数で終わり、チップがいちばん多い人が勝つ', () => {
        const game = makeGame(15, 3, { hands: 10 });
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            if (game.phase === 'showdown') readyAll(game);
            else passive(game);
        }
        expect(game.isOver()).toBe(true);
        expect(game.handNo).toBe(10);
        const best = Math.max(...game.players.map(p => p.chips));
        expect(game.winners).toEqual(game.players.filter(p => p.chips === best).map(p => p.id));
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(3000);
    });

    it('人が全員脱落したら、そこで終わる', () => {
        const game = new Game([{ name: 'あなた', isCPU: false }, { name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 16, hands: 30, chips: 100 });
        rig(game, { holes: ['2S 3H', 'AS AH', 'KS KH'], board: '4C 8D JH 5S 9S' });
        for (let i = 0; i < 6 && game.phase === 'bet'; i++) act(game, 'allin');
        expect(game.players[0].out).toBe(true);
        expect(game.final).toBe(true);
        game.actors().forEach(seat => game.applyCommand(seat, { type: 'ready' }));
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([game.players.findIndex(p => p.chips === Math.max(...game.players.map(q => q.chips)))]);
    });
});

describe('時間切れ', () => {
    it('持ち時間は、操作の時刻から数える。時間切れは、チェックできればチェック、なければフォールド', () => {
        const game = makeGame(17, 3, { turnMs: 30000, startAt: 1000 });
        expect(game.deadline).toBe(31000);
        const seat = game.turn;
        expect(game.applyCommand(null, { type: 'timeout', seats: [(seat + 1) % 3], at: 40000 })).toBe(false);
        expect(game.applyCommand(null, { type: 'timeout', seats: [seat], at: 40000 })).toBe(true);
        expect(game.players[seat].folded).toBe(true); // ビッグブラインドを払う必要があった
        expect(game.deadline).toBe(70000);
        expect(game.commands.at(-1).command).toEqual({ type: 'timeout', seats: [seat], at: 40000 });
        // ビッグブラインドの人は、合わせるものがなければチェックになる
        const { bb } = seats(game);
        while (game.turn !== bb) act(game, 'call', undefined, game.turn);
        expect(game.applyCommand(null, { type: 'timeout', seats: [bb], at: 90000 })).toBe(true);
        expect(game.players[bb].folded).toBe(false);
        expect(game.events.some(e => e.type === 'action' && e.seat === bb && e.kind === 'check' && e.timeout)).toBe(true);
    });

    it('ハンドの結果で「次へ」を押していない人は、時間切れで押したことになる', () => {
        const game = makeGame(18, 3, { turnMs: 30000, readyMs: 12000, startAt: 0 });
        act(game, 'fold', undefined, game.turn);
        game.applyCommand(game.turn, { type: 'fold', at: 2000 });
        expect(game.phase).toBe('showdown');
        expect(game.deadline).toBe(14000);
        game.applyCommand(0, { type: 'ready', at: 3000 });
        expect(game.deadline).toBe(14000); // 1人が押しても、期限は延びない
        expect(game.waitingHumans()).toEqual([1, 2]);
        expect(game.applyCommand(null, { type: 'timeout', seats: [1, 2], at: 15000 })).toBe(true);
        expect(game.handNo).toBe(2);
        expect(game.phase).toBe('bet');
        expect(game.deadline).toBe(45000);
    });

    it('ローカル対戦（時刻なし）は、時間切れがない', () => {
        const game = makeGame(19, 3, { turnMs: 30000 });
        expect(game.deadline).toBe(null);
    });
});

describe('記録からの再現', () => {
    const rand = createRandom(99);
    const randomMove = (game) => {
        const seat = game.actors()[0];
        if (game.phase === 'showdown') return game.applyCommand(seat, { type: 'ready' });
        const lim = game.limits(seat);
        const x = rand();
        if (x < 0.15) return game.applyCommand(seat, { type: 'fold' });
        if (x < 0.6) return game.applyCommand(seat, { type: lim.toCall > 0 ? 'call' : 'check' });
        if (x < 0.9 && lim.canRaise) return game.applyCommand(seat, { type: 'raise', amount: Math.min(lim.maxTo, lim.minTo + Math.floor(rand() * 200)) });
        return game.applyCommand(seat, { type: 'allin' });
    };

    it.each([[1, 2], [2, 3], [3, 6], [4, 4]])('操作の記録から、同じゲームを作り直せる（シード %i・%i人）。チップの合計は変わらない', (seed, count) => {
        const game = makeGame(seed, count, { hands: 20 });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            expect(randomMove(game), game.lastError).toBe(true);
            if (game.phase === 'bet') expect(game.players.reduce((s, p) => s + p.chips + p.total, 0)).toBe(count * 1000);
        }
        expect(game.isOver()).toBe(true);
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(count * 1000);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現でき、続きを同じように打てる', () => {
        const game = makeGame(5, 3, { hands: 10 });
        for (let i = 0; i < 40 && !game.isOver(); i++) randomMove(game);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        const seat = game.actors()[0];
        const command = game.phase === 'showdown' ? { type: 'ready' } : { type: 'fold' };
        game.applyCommand(seat, command);
        again.applyCommand(seat, command);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('壊れた記録は、再現できないと教える', () => {
        const game = makeGame(6, 3);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'check' } }])).toThrow('再現できません');
    });
});
