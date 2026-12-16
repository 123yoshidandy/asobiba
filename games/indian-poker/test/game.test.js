import { describe, it, expect } from 'vitest';
import Game, {
    DECK, ANTE_LEVELS, MIN_PLAYERS, MAX_PLAYERS, START_CHIPS, power, cardLabel, compareCards, anteFor, normalizeRounds, isCard
} from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';
import { makeGame, rig, order, act, passive, checkDown, readyAll, snapshot } from './helpers.js';

describe('札と強さ', () => {
    it('札は 1〜13 が4枚ずつの52枚。A（1）はいちばん強く、2 はいちばん弱い', () => {
        expect(DECK).toHaveLength(52);
        for (let r = 1; r <= 13; r++) expect(DECK.filter(c => c === r)).toHaveLength(4);
        expect(DECK.every(isCard)).toBe(true);
        expect(isCard(0)).toBe(false);
        expect(isCard('7')).toBe(false);
        const ranked = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 1];
        for (let i = 0; i < ranked.length - 1; i++) expect(compareCards(ranked[i], ranked[i + 1])).toBeLessThan(0);
        expect(compareCards(7, 7)).toBe(0);
        expect(power(1)).toBeGreaterThan(power(13));
        expect([1, 2, 10, 11, 12, 13].map(cardLabel)).toEqual(['A', '2', '10', 'J', 'Q', 'K']);
    });

    it('アンティは5ラウンドごとに上がり、最後の額で止まる', () => {
        expect([1, 5, 6, 10, 11, 16, 21, 26, 100].map(anteFor)).toEqual([5, 5, 10, 10, 15, 20, 30, 50, 50]);
        expect(ANTE_LEVELS).toEqual([5, 10, 15, 20, 30, 50]);
        expect(normalizeRounds(10)).toBe(10);
        expect(normalizeRounds('30')).toBe(30);
        expect(normalizeRounds(7)).toBe(20);
    });
});

describe('ラウンドの始まり', () => {
    it('人数は2〜4人。全員が同じチップで始め、アンティを出し、札が1枚ずつ配られる', () => {
        expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([2, 4]);
        expect(() => makeGame(1, 1)).toThrow();
        expect(() => makeGame(1, 5)).toThrow();
        const game = makeGame(1, 4);
        expect(game.round).toBe(1);
        expect(game.ante).toBe(5);
        game.players.forEach(p => {
            expect(DECK).toContain(p.card);
            expect(p.chips).toBe(START_CHIPS - 5);
            expect(p.total).toBe(5);
            expect(p.bet).toBe(0);
        });
        expect(game.potTotal()).toBe(20);
        expect(game.phase).toBe('bet');
    });

    it('最初に動くのは、ボタンの左の人。ボタンは、ラウンドごとに1つ左へ回る', () => {
        const game = makeGame(2, 3);
        expect(game.turn).toBe((game.dealer + 1) % 3);
        const first = game.dealer;
        for (let round = 2; round <= 4; round++) {
            checkDown(game);
            readyAll(game);
            expect(game.round).toBe(round);
            expect(game.dealer).toBe((first + round - 1) % 3);
            expect(game.turn).toBe((game.dealer + 1) % 3);
        }
    });

    it('同じシードなら同じ配り。違うシードなら違う配り', () => {
        const cardsOf = (seed) => makeGame(seed, 4).players.map(p => p.card);
        expect(cardsOf(5)).toEqual(cardsOf(5));
        expect([1, 2, 3, 4, 5, 6].map(cardsOf).map(a => a.join(',')).filter((v, i, all) => all.indexOf(v) === i).length).toBeGreaterThan(3);
    });
});

describe('ベット', () => {
    it('順番でない人と、払うものがあるのにチェックは断り、状態を変えない', () => {
        const game = makeGame(3, 3);
        const before = snapshot(game);
        const other = (game.turn + 1) % 3;
        expect(act(game, 'check', undefined, other)).toBe(false);
        expect(game.lastError).toMatch(/番/);
        expect(act(game, 'call')).toBe(false); // 払うものがない
        expect(act(game, 'raise', 3)).toBe(false); // ベットの最低はアンティ（5）
        expect(act(game, 'raise', 4000)).toBe(false);
        expect(act(game, 'raise', 5.5)).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'fold' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(act(game, 'raise', 20)).toBe(true);
        expect(act(game, 'check', undefined)).toBe(false); // 払うものがあるのに、チェックはできない
    });

    it('レイズは、直前の上げ幅以上。上げられると、全員にまた番が回る', () => {
        const game = makeGame(4, 3);
        const [a, b, c] = order(game);
        expect(act(game, 'raise', 20)).toBe(true); // a がベット 20
        expect(game.currentBet).toBe(20);
        expect(game.minRaise).toBe(20);
        expect(act(game, 'raise', 30)).toBe(false); // 上げ幅 10 は、直前の 20 に足りない
        expect(act(game, 'raise', 40)).toBe(true);
        expect(act(game, 'call')).toBe(true); // c
        expect(game.turn).toBe(a); // 上げ返されたので、a にまた番が回る
        expect(game.toCall(a)).toBe(20);
        expect(act(game, 'call')).toBe(true);
        expect(game.phase).toBe('showdown');
        expect(game.players[b].total).toBe(45);
    });

    it('全員がチェックなら、そのまま札を開く。アンティだけのポットを、いちばん強い札がもらう', () => {
        const game = makeGame(5, 3);
        rig(game, { cards: [7, 13, 4] });
        checkDown(game);
        expect(game.phase).toBe('showdown');
        expect(game.result.winners).toEqual([1]);
        expect(game.players.map(p => p.chips)).toEqual([95, 110, 95]);
        expect(game.potTotal()).toBe(15);
    });

    it('A は K に勝ち、2 は誰にも勝てない。同じ数字はポットを分け、割り切れない分はボタンの左に近い人へ', () => {
        const game = makeGame(6, 3);
        rig(game, { cards: [1, 13, 2] });
        checkDown(game);
        expect(game.result.winners).toEqual([0]);

        const tie = makeGame(6, 3);
        const [x, y, z] = order(tie);
        rig(tie, { cards: [], chips: [] });
        tie.players[x].card = 9;
        tie.players[y].card = 9;
        tie.players[z].card = 3;
        act(tie, 'raise', 10); // x
        act(tie, 'call'); // y
        act(tie, 'call'); // z
        // ポットは 15 + 30 = 45 を、x・y で分ける（22 ずつと、余りの 1 は、ボタンの左から数えて先の人）
        expect(tie.result.winners.sort()).toEqual([x, y].sort());
        expect(tie.potTotal()).toBe(45);
        const firstAfterDealer = [(tie.dealer + 1) % 3, (tie.dealer + 2) % 3, tie.dealer].find(id => id === x || id === y);
        expect(tie.result.payouts[firstAfterDealer]).toBe(23);
        expect(tie.result.payouts[firstAfterDealer === x ? y : x]).toBe(22);
        expect(tie.players.reduce((s, p) => s + p.chips, 0)).toBe(300);
    });

    it('全員がフォールドして残った1人は、ポットをもらう。このときも、札は開く（自分の札がわかる）', () => {
        const game = makeGame(7, 3);
        act(game, 'raise', 20);
        act(game, 'fold');
        act(game, 'fold');
        expect(game.phase).toBe('showdown');
        expect(game.result.uncontested).toBe(true);
        expect(game.revealed()).toBe(true);
        expect(game.result.payouts.reduce((a, b) => a + b, 0)).toBe(game.potTotal());
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(300);
    });

    it('降りた人は、ポットを争えない（札が最強でも）', () => {
        const game = makeGame(8, 3);
        const [a, b, c] = order(game);
        rig(game, { cards: [] });
        game.players[a].card = 1;
        game.players[b].card = 5;
        game.players[c].card = 4;
        act(game, 'raise', 20); // a
        act(game, 'fold'); // b
        act(game, 'call'); // c
        expect(game.result.winners).toEqual([a]);
        const g2 = makeGame(8, 3);
        const [a2, b2, c2] = order(g2);
        g2.players[a2].card = 1;
        g2.players[b2].card = 5;
        g2.players[c2].card = 4;
        act(g2, 'fold'); // a（A）が降りる
        act(g2, 'check');
        act(g2, 'check');
        expect(g2.result.winners).toEqual([b2]);
    });

    it('オールインで足りない人がいると、サイドポットに分ける。賭け金を超えた分は、その人に戻る', () => {
        const game = makeGame(9, 3);
        const [a, b, c] = order(game);
        rig(game, { cards: [], chips: [] });
        game.players[a].card = 13; game.players[b].card = 6; game.players[c].card = 2;
        game.players[a].chips = 25; game.players[b].chips = 95; game.players[c].chips = 195;
        act(game, 'allin'); // a：25 を出して、合計 30
        act(game, 'raise', 60); // b
        act(game, 'call'); // c
        expect(game.phase).toBe('showdown');
        expect(game.result.pots.map(p => p.amount)).toEqual([90, 70]);
        expect(game.result.pots[0].winners).toEqual([a]);
        expect(game.result.pots[1].winners).toEqual([b]);
        expect(game.result.payouts[a]).toBe(90);
        expect(game.result.payouts[b]).toBe(70);
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(25 + 95 + 195 + 15);
        // 賭け金を超えた分（大きく賭けた人だけが持つ分）は、その人に戻る
        const big = makeGame(9, 2);
        const [p, q] = order(big);
        big.players[p].card = 13; big.players[q].card = 9;
        big.players[p].chips = 15; big.players[q].chips = 95;
        act(big, 'check'); // p
        act(big, 'raise', 80); // q
        expect(act(big, 'call')).toBe(true); // p は、持っている 15 を全部出す（コール・オールイン）
        expect(big.result.pots.map(x => x.amount)).toEqual([40, 65]);
        expect(big.result.payouts[p]).toBe(40);
        expect(big.result.payouts[q]).toBe(65); // 超えた分は、q に戻る
    });

    it('相手が全員オールインなら、自分は合わせるだけで、ベットを求められない。みんなアンティでオールインなら、そのまま開く', () => {
        const game = makeGame(10, 2);
        const [a, b] = order(game);
        game.players[a].card = 3; game.players[b].card = 12;
        act(game, 'allin');
        expect(game.turn).toBe(b);
        expect(act(game, 'call')).toBe(true);
        expect(game.phase === 'showdown' || game.phase === 'end').toBe(true);

        const tiny = new Game([{ name: 'A' }, { name: 'B' }], { seed: 11, rounds: 10, chips: 5 });
        expect(tiny.phase).toBe('showdown'); // 2人ともアンティで全部出した
        expect(tiny.result.pots).toHaveLength(1);
    });

    it('アンティが払えない人は、持っているチップを全部出して、その額までのポットを争う', () => {
        const game = makeGame(12, 3);
        // 次のラウンドで、1人のチップがアンティに足りないようにする
        checkDown(game);
        game.players.forEach((p, i) => { p.chips = i === 0 ? 3 : 90; });
        readyAll(game);
        game.players[0].card = 13;
        expect(game.players[0].total).toBe(3);
        expect(game.players[0].allIn).toBe(true);
        expect(game.potTotal()).toBe(3 + 5 + 5);
    });
});

describe('ラウンドの終わりとゲームの終わり', () => {
    it('全員が「次へ」を押すと、次のラウンドが始まる。脱落した人は待たれない', () => {
        const game = makeGame(14, 3, { chips: 20 });
        rig(game, { cards: [13, 2, 3] });
        for (let i = 0; i < 6 && game.phase === 'bet'; i++) act(game, 'allin');
        expect(game.phase).toBe('showdown');
        expect(game.players.filter(p => p.out)).toHaveLength(2);
        expect(game.final).toBe(true); // 残りは1人
        expect(game.actors()).toHaveLength(1);
        const survivor = game.actors()[0];
        const out = game.players.find(p => p.out).id;
        expect(game.applyCommand(out, { type: 'ready' })).toBe(false);
        expect(game.applyCommand(survivor, { type: 'ready' })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([survivor]);
        expect(game.applyCommand(survivor, { type: 'ready' })).toBe(false);
    });

    it('決めたラウンド数で終わり、チップがいちばん多い人が勝つ。チップの合計は変わらない', () => {
        const game = makeGame(15, 3, { rounds: 10 });
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            if (game.phase === 'showdown') readyAll(game);
            else passive(game);
        }
        expect(game.isOver()).toBe(true);
        expect(game.round).toBe(10);
        const best = Math.max(...game.players.map(p => p.chips));
        expect(game.winners).toEqual(game.players.filter(p => p.chips === best).map(p => p.id));
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(3 * START_CHIPS);
    });

    it('人が全員脱落したら、そこで終わる', () => {
        const game = new Game([{ name: 'あなた', isCPU: false }, { name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 16, rounds: 30, chips: 20 });
        rig(game, { cards: [2, 13, 12] });
        for (let i = 0; i < 6 && game.phase === 'bet'; i++) act(game, 'allin');
        expect(game.players[0].out).toBe(true);
        expect(game.final).toBe(true);
        game.actors().forEach(seat => game.applyCommand(seat, { type: 'ready' }));
        expect(game.isOver()).toBe(true);
    });

    it('最後は、チップが同じなら引き分け', () => {
        const game = makeGame(17, 2, { rounds: 10 });
        game.round = 10;
        rig(game, { cards: [5, 5] });
        checkDown(game);
        expect(game.final).toBe(true);
        readyAll(game);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });
});

describe('時間切れ', () => {
    it('持ち時間は、操作の時刻から数える。時間切れは、チェックできればチェック、なければフォールド', () => {
        const game = makeGame(18, 3, { turnMs: 25000, startAt: 1000 });
        expect(game.deadline).toBe(26000);
        const seat = game.turn;
        expect(game.applyCommand(null, { type: 'timeout', seats: [(seat + 1) % 3], at: 40000 })).toBe(false);
        expect(game.applyCommand(null, { type: 'timeout', seats: [seat], at: 40000 })).toBe(true); // 払うものがないので、チェック
        expect(game.players[seat].folded).toBe(false);
        expect(game.events.some(e => e.type === 'action' && e.seat === seat && e.kind === 'check' && e.timeout)).toBe(true);
        expect(game.deadline).toBe(65000);
        expect(game.commands.at(-1).command).toEqual({ type: 'timeout', seats: [seat], at: 40000 });
        // ベットを受けている人は、フォールド
        const next = game.turn;
        act(game, 'raise', 20);
        const victim = game.turn;
        expect(game.applyCommand(null, { type: 'timeout', seats: [victim], at: 90000 })).toBe(true);
        expect(game.players[victim].folded).toBe(true);
        expect(next).not.toBe(victim);
    });

    it('ラウンドの結果で「次へ」を押していない人は、時間切れで押したことになる', () => {
        const game = makeGame(19, 3, { turnMs: 25000, readyMs: 10000, startAt: 0 });
        act(game, 'raise', 20);
        game.applyCommand(game.turn, { type: 'fold', at: 2000 });
        game.applyCommand(game.turn, { type: 'fold', at: 2000 });
        expect(game.phase).toBe('showdown');
        expect(game.deadline).toBe(12000);
        const [first] = game.actors();
        game.applyCommand(first, { type: 'ready', at: 3000 });
        expect(game.deadline).toBe(12000); // 1人が押しても、期限は延びない
        const rest = game.actors();
        expect(game.applyCommand(null, { type: 'timeout', seats: rest, at: 15000 })).toBe(true);
        expect(game.round).toBe(2);
        expect(game.phase).toBe('bet');
        expect(game.deadline).toBe(40000);
    });

    it('ローカル対戦（時刻なし）は、時間切れがない', () => {
        const game = makeGame(20, 3, { turnMs: 25000 });
        expect(game.deadline).toBe(null);
    });
});

describe('自分の札は、開くまでビューにも記録にも見えない', () => {
    it('observe：自分の札は入らず、ほかの人の札は入る', () => {
        const game = makeGame(21, 4);
        game.players.forEach(me => {
            const obs = game.observe(me.id);
            expect(obs.cards[me.id]).toBe(null);
            game.players.filter(p => p.id !== me.id).forEach(p => expect(obs.cards[p.id]).toBe(p.card));
        });
    });

    it('動きの記録（history）には、誰がどう動いたかだけが入り、札は入らない', () => {
        const game = makeGame(22, 3);
        act(game, 'raise', 20);
        act(game, 'call');
        expect(game.history).toHaveLength(2);
        expect(Object.keys(game.history[0]).sort()).toEqual(['alive', 'facing', 'kind', 'pot', 'seat', 'toCall']);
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
        if (x < 0.9 && lim.canRaise) return game.applyCommand(seat, { type: 'raise', amount: Math.min(lim.maxTo, lim.minTo + Math.floor(rand() * 40)) });
        return game.applyCommand(seat, { type: 'allin' });
    };

    it.each([[1, 2], [2, 3], [3, 4], [4, 4]])('操作の記録から、同じゲームを作り直せる（シード %i・%i人）。チップの合計は変わらない', (seed, count) => {
        const game = makeGame(seed, count, { rounds: 20 });
        for (let i = 0; i < 5000 && !game.isOver(); i++) {
            expect(randomMove(game), game.lastError).toBe(true);
            if (game.phase === 'bet') expect(game.players.reduce((s, p) => s + p.chips + p.total, 0)).toBe(count * START_CHIPS);
        }
        expect(game.isOver()).toBe(true);
        expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(count * START_CHIPS);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現でき、続きを同じように打てる', () => {
        const game = makeGame(5, 3, { rounds: 10 });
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
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'call' } }])).toThrow('再現できません');
    });
});
