import { describe, it, expect } from 'vitest';
import Game, {
    betNumbers, betMultiplier, betKind, betName, cleanBets, fitBets, isBetKey, colorOf, REDS, POCKETS, statsOf,
    START_CHIPS, MIN_BET, TIME_LIMITS
} from '../public/js/game.js';
import { makeGame, players, nextNumber, betAll } from './helpers.js';

// 盤の全部の賭けのキー
const allKeys = () => {
    const keys = [];
    for (let n = 0; n <= 36; n++) keys.push(`n:${n}`);
    for (let a = 0; a <= 36; a++) for (let b = a + 1; b <= 36; b++) if (isBetKey(`s:${a}-${b}`)) keys.push(`s:${a}-${b}`);
    for (let a = 1; a <= 34; a++) if (isBetKey(`t:${a}`)) keys.push(`t:${a}`);
    for (let a = 1; a <= 32; a++) if (isBetKey(`c:${a}`)) keys.push(`c:${a}`);
    for (let a = 1; a <= 31; a++) if (isBetKey(`l:${a}`)) keys.push(`l:${a}`);
    for (let k = 1; k <= 3; k++) keys.push(`col:${k}`, `doz:${k}`);
    keys.push('red', 'black', 'even', 'odd', 'low', 'high');
    return keys;
};

describe('賭けの種類', () => {
    it('場所の数：ストレート37・スプリット60・ストリート12・コーナー22・ライン11・コラム3・ダズン3・外側6', () => {
        const count = (kind) => allKeys().filter(key => betKind(key) === kind).length;
        expect(count('straight')).toBe(37);
        expect(count('split')).toBe(60);
        expect(count('street')).toBe(12);
        expect(count('corner')).toBe(22);
        expect(count('line')).toBe(11);
        expect(count('column')).toBe(3);
        expect(count('dozen')).toBe(3);
        expect(count('even-money')).toBe(6);
    });

    it('払い戻しの倍率：36 ÷ 数字の数。ストレート36・スプリット18・ストリート12・コーナー9・ライン6・コラムとダズン3・外側2', () => {
        const want = { straight: 36, split: 18, street: 12, corner: 9, line: 6, column: 3, dozen: 3, 'even-money': 2 };
        for (const key of allKeys()) expect(betMultiplier(key), key).toBe(want[betKind(key)]);
    });

    it('どの賭けも、37通りの目で払う合計は、賭け金の36倍（還元率 36/37）', () => {
        for (const key of allKeys()) {
            const nums = betNumbers(key);
            const total = Array.from({ length: 37 }, (_, n) => (nums.includes(n) ? betMultiplier(key) : 0)).reduce((a, b) => a + b, 0);
            expect(total, key).toBe(36);
        }
    });

    it('数字の範囲：コーナー・ライン・ストリート・コラム・ダズン・色・偶奇・ハイロー', () => {
        expect(betNumbers('c:1')).toEqual([1, 2, 4, 5]);
        expect(betNumbers('c:2')).toEqual([2, 3, 5, 6]);
        expect(betNumbers('c:32')).toEqual([32, 33, 35, 36]);
        expect(betNumbers('l:1')).toEqual([1, 2, 3, 4, 5, 6]);
        expect(betNumbers('t:34')).toEqual([34, 35, 36]);
        expect(betNumbers('col:1')).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
        expect(betNumbers('col:3')).toEqual([3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36]);
        expect(betNumbers('doz:2')).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
        expect(betNumbers('red')).toEqual(REDS);
        expect(betNumbers('black')).toHaveLength(18);
        expect(betNumbers('even')).toHaveLength(18);
        expect(betNumbers('low')).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
        expect(betNumbers('high')[0]).toBe(19);
        expect(betNumbers('s:0-2')).toEqual([0, 2]);
        expect(betNumbers('s:3-4')).toBe(null);   // 行をまたぐ組は、隣り合っていない
    });

    it('正しくないキーは、受け付けない', () => {
        for (const key of ['n:37', 'n:-1', 'n:01', 'n:1.5', 's:1-3', 's:2-1', 's:0-4', 't:2', 't:37', 'c:3', 'c:33', 'l:2', 'l:34', 'col:0', 'doz:4', 'green', '', 'n', 's:1', null, undefined, 5, {}]) {
            expect(isBetKey(key), String(key)).toBe(false);
        }
    });

    it('色：0 は緑。赤は 18 個、黒は 18 個。円盤は37マス', () => {
        expect(colorOf(0)).toBe('green');
        expect(colorOf(1)).toBe('red');
        expect(colorOf(2)).toBe('black');
        expect(REDS).toHaveLength(18);
        expect(POCKETS).toHaveLength(37);
        expect([...POCKETS].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i));
        expect(betName('s:1-2')).toBe('スプリット 1・2');
    });

    it('賭けの整理：同じ場所はまとめる。5の倍数でない額・多すぎる額・知らない場所は断る', () => {
        expect(cleanBets([{ key: 'red', amount: 10 }, { key: 'red', amount: 20 }, { key: 'n:5', amount: 5 }], 100).bets).toEqual([{ key: 'red', amount: 30 }, { key: 'n:5', amount: 5 }]);
        expect(cleanBets([{ key: 'red', amount: 7 }], 100).error).toBeTruthy();
        expect(cleanBets([{ key: 'red', amount: 0 }], 100).error).toBeTruthy();
        expect(cleanBets([{ key: 'red', amount: 60 }, { key: 'black', amount: 60 }], 100).error).toBeTruthy();
        expect(cleanBets([{ key: 'zzz', amount: 5 }], 100).error).toBeTruthy();
        expect(cleanBets('red', 100).error).toBeTruthy();
        expect(cleanBets([], 100).bets).toEqual([]);
    });

    it('前回の賭けを持ち点に収める：先に置いたものから', () => {
        expect(fitBets([{ key: 'red', amount: 50 }, { key: 'n:1', amount: 20 }], 60)).toEqual([{ key: 'red', amount: 50 }, { key: 'n:1', amount: 10 }]);
        expect(fitBets([{ key: 'red', amount: 50 }], 3)).toEqual([]);
        expect(fitBets([{ key: 'red', amount: 50 }], 1000)).toEqual([{ key: 'red', amount: 50 }]);
    });
});

describe('ラウンドの進み方と払い', () => {
    it('はじめの持ち点は 1000。ベットの段階から始まる', () => {
        const game = makeGame(1, {}, 2);
        expect(game.phase).toBe('bet');
        expect(game.players.map(p => p.chips)).toEqual([START_CHIPS, START_CHIPS]);
        expect(game.legalFor(0).bet).toEqual({ min: MIN_BET, max: 1000 });
        expect(game.actors()).toEqual([0, 1]);
    });

    it('全員がベットすると、玉が回り、払って、結果の段階になる。持ち点が変わる', () => {
        const game = makeGame(1, {}, 2);
        nextNumber(game, 17);
        expect(game.applyCommand(0, { type: 'bet', bets: [{ key: 'n:17', amount: 10 }, { key: 'red', amount: 100 }] })).toBe(true);
        expect(game.phase).toBe('bet');
        expect(game.players[0].chips).toBe(890);                       // 賭けた分は先に引かれる
        expect(game.applyCommand(1, { type: 'bet', bets: [] })).toBe(true); // 見送り
        expect(game.phase).toBe('result');
        expect(game.lastNumber).toBe(17);
        // 17 は黒：ストレート 10 → 360。赤 100 は外れ
        expect(game.players[0].chips).toBe(890 + 360);
        expect(game.players[0].net).toBe(250);
        expect(game.players[1].chips).toBe(1000);
        expect(game.history).toEqual([17]);
    });

    it('スプリット・ストリート・コーナー・ライン・コラム・ダズン・外側の払い', () => {
        const bets = [
            { key: 's:16-17', amount: 10 },    // 18倍
            { key: 't:16', amount: 10 },       // 12倍
            { key: 'c:13', amount: 10 },       // 13・14・16・17：9倍
            { key: 'l:16', amount: 10 },       // 6倍
            { key: 'col:2', amount: 10 },      // 3倍（17 は 2 列目）
            { key: 'doz:2', amount: 10 },      // 3倍
            { key: 'black', amount: 10 },      // 2倍
            { key: 'odd', amount: 10 },        // 2倍
            { key: 'low', amount: 10 }         // 2倍
        ];
        const game = makeGame(1, {}, 1);
        nextNumber(game, 17);
        game.applyCommand(0, { type: 'bet', bets });
        const back = (18 + 12 + 9 + 6 + 3 + 3 + 2 + 2 + 2) * 10;
        expect(game.players[0].payout).toBe(back);
        expect(game.players[0].chips).toBe(1000 - 90 + back);
        expect(game.players[0].bets.every(b => b.hit)).toBe(true);
    });

    it('0 が出たとき：数字の賭け（ストレート・0 とのスプリット）だけ当たり、赤黒・偶奇・ハイロー・ダズン・コラムは外れ', () => {
        const game = makeGame(1, {}, 1);
        nextNumber(game, 0);
        game.applyCommand(0, { type: 'bet', bets: [
            { key: 'n:0', amount: 10 }, { key: 's:0-1', amount: 10 }, { key: 'red', amount: 10 }, { key: 'black', amount: 10 },
            { key: 'even', amount: 10 }, { key: 'low', amount: 10 }, { key: 'doz:1', amount: 10 }, { key: 'col:3', amount: 10 }
        ] });
        const hits = Object.fromEntries(game.players[0].bets.map(b => [b.key, b.hit]));
        expect(hits).toEqual({ 'n:0': true, 's:0-1': true, red: false, black: false, even: false, low: false, 'doz:1': false, 'col:3': false });
        expect(game.players[0].payout).toBe(10 * 36 + 10 * 18);
    });

    it('全員が次へ進めると、次のラウンドになり、賭けは空に戻る', () => {
        const game = makeGame(2, {}, 2);
        betAll(game, [{ key: 'red', amount: 10 }]);
        expect(game.phase).toBe('result');
        expect(game.applyCommand(0, { type: 'next' })).toBe(true);
        expect(game.phase).toBe('result');
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);   // もう進めている
        game.applyCommand(1, { type: 'next' });
        expect(game.phase).toBe('bet');
        expect(game.round).toBe(2);
        expect(game.players.every(p => p.bets.length === 0 && !p.betPlaced)).toBe(true);
        expect(game.players[0].lastBets).toEqual([{ key: 'red', amount: 10 }]);   // 前回の賭けは残る
    });

    it('断る操作は状態を変えない', () => {
        const game = makeGame(3, {}, 2);
        const before = JSON.stringify(game.persist());
        const bad = [
            [0, { type: 'bet', bets: [{ key: 'red', amount: 1005 }] }],
            [0, { type: 'bet', bets: [{ key: 'red', amount: 3 }] }],
            [0, { type: 'bet', bets: [{ key: 'nope', amount: 5 }] }],
            [0, { type: 'bet', bets: 'red' }],
            [0, { type: 'next' }],
            [0, { type: 'quit' }],
            [0, { type: 'timeup' }],
            [0, { type: 'cheat' }],
            [5, { type: 'bet', bets: [] }]
        ];
        for (const [seat, command] of bad) expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(game.applyCommand(0, { type: 'bet', bets: [] })).toBe(true);
        expect(game.applyCommand(0, { type: 'bet', bets: [] })).toBe(false);   // ベット済み
    });

    it('持ち点が 5 に満たなくなった席は休み、人間がすべて休むと終わる', () => {
        const game = makeGame(4, { rounds: 10 }, 2);
        game.players.forEach(p => { p.chips = 10; });
        nextNumber(game, 5);
        betAll(game, [{ key: 'n:20', amount: 10 }]);   // 5 が出る → 外れ
        expect(game.players.map(p => p.status)).toEqual(['broke', 'broke']);
        expect(game.isOver()).toBe(true);
    });

    it('決めたラウンドを終えると終わり、持ち点がいちばん多い席が勝ち（同点は共有）', () => {
        const game = makeGame(5, { rounds: 10 }, 3);
        for (let round = 1; round <= 10; round++) {
            nextNumber(game, 1);
            betAll(game, [[{ key: 'red', amount: 10 }], [{ key: 'black', amount: 10 }], []]);
            if (!game.isOver()) game.players.forEach((_, seat) => game.applyCommand(seat, { type: 'next' }));
        }
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.chips)).toEqual([1100, 900, 1000]);
        expect(game.winners).toEqual([0]);
        expect(game.ranking()).toEqual([{ seat: 0, rank: 1, chips: 1100 }, { seat: 2, rank: 2, chips: 1000 }, { seat: 1, rank: 3, chips: 900 }]);
        const tie = makeGame(5, { rounds: 10 }, 2);
        tie.endGame();
        expect(tie.winners).toEqual([0, 1]);
    });

    it('一人だけの席は、初めより増えていれば勝ち', () => {
        const up = makeGame(6, { rounds: 10 }, 1);
        up.players[0].chips = 1005;
        up.endGame();
        expect(up.winners).toEqual([0]);
        const flat = makeGame(6, { rounds: 10 }, 1);
        flat.endGame();
        expect(flat.winners).toEqual([]);
    });

    it('玉の目はシードで決まる（同じシードなら同じ目。乱数は選んだ席や賭けに左右されない）', () => {
        const spin = (seed, bets) => {
            const game = makeGame(seed, {}, 1);
            game.applyCommand(0, { type: 'bet', bets });
            return game.lastNumber;
        };
        expect(spin(11, [])).toBe(spin(11, [{ key: 'red', amount: 50 }]));
        expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => spin(seed, []))).size).toBeGreaterThan(3);
    });

    it('長く回すと、どの目もほぼ同じ割合で出る（偏りがない）', () => {
        const game = new Game(players(1), { seed: 99, mode: 'free', startChips: 1e9 });
        game.quiet = true;
        for (let i = 0; i < 37000; i++) {
            game.applyCommand(0, { type: 'bet', bets: [] });
            game.applyCommand(0, { type: 'next' });
        }
        expect(game.history).toHaveLength(37000);
        game.counts.forEach(c => expect(c).toBeGreaterThan(800));
        game.counts.forEach(c => expect(c).toBeLessThan(1200));
        expect(statsOf(game.counts).total).toBe(37000);
    });
});

describe('遊び放題（1人用）', () => {
    it('回数の決まりはなく、やめるで終わる。1人だけ', () => {
        expect(() => new Game(players(2), { seed: 1, mode: 'free' })).toThrow();
        const game = new Game(players(1), { seed: 1, mode: 'free' });
        expect(game.options.rounds).toBe(0);
        expect(game.legalFor(0).quit).toBe(true);
        for (let i = 0; i < 40; i++) {
            expect(game.applyCommand(0, { type: 'bet', bets: [{ key: 'red', amount: 5 }] })).toBe(true);
            if (game.isOver()) break;
            expect(game.applyCommand(0, { type: 'next' })).toBe(true);
        }
        expect(game.isOver() || game.round > 30).toBe(true);
        const quit = new Game(players(1), { seed: 2, mode: 'free' });
        expect(quit.applyCommand(0, { type: 'quit' })).toBe(true);
        expect(quit.isOver()).toBe(true);
    });

    it('持ち点が尽きると終わる。履歴と回数が残る', () => {
        const game = new Game(players(1), { seed: 3, mode: 'free', startChips: 10 });
        nextNumber(game, 5);
        game.applyCommand(0, { type: 'bet', bets: [{ key: 'n:7', amount: 10 }] });
        expect(game.isOver()).toBe(true);
        expect(game.history).toEqual([5]);
        expect(game.counts[5]).toBe(1);
    });

    it('対戦では、やめるは使えない', () => {
        const game = makeGame(1, {}, 2);
        expect(game.legalFor(0).quit).toBe(false);
        expect(game.applyCommand(0, { type: 'quit' })).toBe(false);
    });
});

describe('時間切れ', () => {
    it('ベット：していない席は前回と同じ賭け（持ち点に収まる分）。前回がなければ見送り', () => {
        const game = makeGame(7, {}, 2);
        nextNumber(game, 0);
        betAll(game, [{ key: 'red', amount: 50 }]);
        game.players.forEach((_, seat) => game.applyCommand(seat, { type: 'next' }));
        game.players[1].chips = 30;
        expect(game.applyCommand(0, { type: 'bet', bets: [{ key: 'black', amount: 20 }] })).toBe(true);
        expect(game.applyCommand(null, { type: 'timeup' })).toBe(true);
        expect(game.players[1].bets).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'red', amount: 30 })]));
        const fresh = makeGame(7, {}, 2);
        expect(fresh.applyCommand(null, { type: 'timeup' })).toBe(true);
        expect(fresh.phase).toBe('result');
        expect(fresh.players.every(p => p.bets.length === 0)).toBe(true);
    });

    it('結果：次へを押していない席は進める。端末から時間切れは送れない', () => {
        const game = makeGame(8, {}, 2);
        betAll(game, []);
        expect(game.applyCommand(0, { type: 'timeup' })).toBe(false);
        expect(game.applyCommand(null, { type: 'timeup' })).toBe(true);
        expect(game.phase).toBe('bet');
        expect(TIME_LIMITS.bet).toBeGreaterThan(TIME_LIMITS.result - 1);
    });
});

describe('出た目の統計', () => {
    it('色・偶奇・ハイロー・ダズン・コラムの回数を数える', () => {
        const counts = Array(37).fill(0);
        [0, 1, 1, 2, 13, 36].forEach(n => { counts[n]++; });
        expect(statsOf(counts)).toMatchObject({ total: 6, zero: 1, red: 3, black: 2, odd: 3, even: 2, low: 4, high: 1, dozens: [3, 1, 1], columns: [3, 1, 1] });
    });
});
