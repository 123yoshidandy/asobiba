import { describe, it, expect } from 'vitest';
import Game, { cardFruit, cardCount, fruitTotals, fiveFruits, DECK_SIZE, FIELD_PILES, BELL_PAUSE_MS, WRONG_LOCK_MS, SPEEDS, RULES_VERSION, BROKE_GRACE_MS, BROKE_GRACE_ONLINE_MS } from '../public/js/game.js';
import { versus, allCpu, setPiles, card, totalCards, snapshot } from './helpers.js';
import { runUntil } from '../public/js/cpu-player.js';

describe('カード', () => {
    it('56枚で、果物ごとに 14 枚（1 が5枚・2 が3枚・3 が3枚・4 が2枚・5 が1枚）', () => {
        expect(DECK_SIZE).toBe(56);
        for (let fruit = 0; fruit < 4; fruit++) {
            const counts = Array.from({ length: DECK_SIZE }, (_, i) => i).filter(c => cardFruit(c) === fruit).map(cardCount);
            expect(counts.sort()).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5]);
        }
    });

    it('見えているカードの果物を数え、ちょうど5つの果物を見つける', () => {
        expect(fruitTotals([card(0, 2), card(0, 3), null, card(1, 4)])).toEqual([5, 4, 0, 0]);
        expect(fiveFruits([card(0, 2), card(0, 3), card(1, 4)])).toEqual([0]);
        expect(fiveFruits([card(0, 2), card(0, 4)])).toEqual([]);   // 6つは鳴らせない
        expect(fiveFruits([card(2, 5), card(3, 5)])).toEqual([2, 3]);
        expect(fiveFruits([null, null])).toEqual([]);
    });
});

describe('ゲームの進み方', () => {
    it('56枚が全員の共通の山札になり、持ち札は0枚から始まる（2〜6人）', () => {
        for (let n = 2; n <= 6; n++) {
            const game = allCpu(n, n);
            expect(game.stock).toHaveLength(DECK_SIZE);
            expect(new Set(game.stock).size).toBe(DECK_SIZE);
            expect(game.players.every(p => p.cards === 0)).toBe(true);
            expect(game.piles).toHaveLength(FIELD_PILES);
            expect(game.piles.every(pile => pile.length === 0)).toBe(true);
        }
        expect(() => allCpu(1, 1)).toThrow();
        expect(() => allCpu(1, 7)).toThrow();
    });

    it('場の配置は人数によらず全部で6つで、誰のものでもない', () => {
        for (let n = 2; n <= 6; n++) {
            const game = allCpu(n, n);
            expect(game.piles).toHaveLength(FIELD_PILES);
            expect(game.pileIndex).toBe(0);
            expect(game.tops()).toHaveLength(FIELD_PILES);
            expect(game.players.every(p => !('piles' in p) && !('deck' in p))).toBe(true);
        }
    });

    it('めくるたびに、共通の山札から次の配置へ置いていく。見えているカードは6つの配置の一番上', () => {
        const game = versus(3, { cpus: 1 });
        const order = [...game.stock].reverse();
        for (let i = 0; i < 6; i++) {
            expect(game.applyCommand(0, { type: 'flip', t: 100 + i })).toBe(true);
            expect(game.piles[i]).toEqual([order[i]]);
            expect(game.pileIndex).toBe((i + 1) % 6);
        }
        expect(game.tops()).toEqual(order.slice(0, 6));
        expect(game.stock).toHaveLength(DECK_SIZE - 6);
        // 7枚目は配置1へ戻る
        expect(game.applyCommand(0, { type: 'flip', t: 200 })).toBe(true);
        expect(game.piles[0]).toEqual([order[0], order[6]]);
        expect(game.pileIndex).toBe(1);
        expect(totalCards(game)).toBe(DECK_SIZE);
    });

    it('同じシードなら同じ山札、違うシードなら違う山札', () => {
        expect(versus(7).stock).toEqual(versus(7).stock);
        expect(versus(7).stock).not.toEqual(versus(8).stock);
    });

    it('めくる操作は時刻と版を進め、できごとに残る（席は関係ない）', () => {
        const game = versus(3);
        const top = game.stock.at(-1);
        expect(game.applyCommand(1, { type: 'flip', t: 100 })).toBe(true);
        expect(game.piles[0]).toEqual([top]);
        expect(game.lastFlipAt).toBe(100);
        expect(game.tableVersion).toBe(1);
        expect(game.events.at(-1)).toMatchObject({ type: 'flip', pile: 0, card: top, t: 100 });
    });

    it('5つのときのベルは、場の札をすべてもらい、その枚数が持ち札になる。次のめくりは少し待つ', () => {
        const game = versus(4);
        setPiles(game, [[card(1, 1), card(0, 2)], [card(0, 3)], [card(2, 1)]]);
        const before = totalCards(game);
        expect(game.applyCommand(1, { type: 'ring', t: 500 })).toBe(true);
        expect(game.players[1]).toMatchObject({ bells: 1, cards: 4 });
        expect(game.piles.every(pile => pile.length === 0)).toBe(true);
        expect(totalCards(game)).toBe(before);
        expect(game.pauseUntil).toBe(500 + BELL_PAUSE_MS);
        expect(game.events.at(-1)).toMatchObject({ type: 'ring', seat: 1, ok: true, fruits: [0], gained: 4 });
        expect(game.events.at(-1).cards.length).toBeGreaterThan(0);
        // 先に押した人だけがもらえる（同じ5つへの2人目は、場が変わっているので断られる）
        expect(game.applyCommand(0, { type: 'ring', version: game.tableVersion - 1, t: 510 })).toBe(false);
        expect(game.players[0].cards).toBe(0);
    });

    it('5つでないのに鳴らすと、札は配らず、ほかの全員に +1 点。鳴らした人は減らず、少しの間は鳴らせない', () => {
        const game = versus(5, { cpus: 3 });
        setPiles(game, [[card(0, 4)], [card(1, 2)], [card(2, 1), card(3, 1)]]);
        game.pileIndex = 3;
        expect(game.applyCommand(0, { type: 'ring', t: 300 })).toBe(true);
        expect(game.players.map(p => p.points)).toEqual([0, 1, 1, 1]);
        expect(game.players.map(p => p.cards)).toEqual([0, 0, 0, 0]);
        expect(game.piles.map(pile => pile.length)).toEqual([1, 1, 2, 0, 0, 0]);
        expect(game.players[0]).toMatchObject({ misses: 1, lockUntil: 300 + WRONG_LOCK_MS });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'ring', t: 300 + WRONG_LOCK_MS - 1 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.events.at(-1)).toMatchObject({ type: 'ring', seat: 0, ok: false, given: 3 });
        expect(game.events.at(-1).totals).toHaveLength(4);
        expect(totalCards(game)).toBe(DECK_SIZE);
    });

    it('場が空でもお手つきは、ほかの全員に +1 点（点は積み重なり、鳴らした人の点は減らない）', () => {
        const game = versus(5, { cpus: 3 });
        game.applyCommand(0, { type: 'ring', t: 300 });
        game.applyCommand(1, { type: 'ring', t: 400 });
        expect(game.players.map(p => p.points)).toEqual([1, 1, 2, 2]);
        expect(game.events.at(-1)).toMatchObject({ ok: false, given: 3 });
        expect(totalCards(game)).toBe(DECK_SIZE);
    });

    it('見ていた場から変わっていて今は5つでないベルは、点を入れずに断る。今も5つなら当たり', () => {
        const game = versus(6);
        setPiles(game, [[card(0, 4)]]);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'ring', version: game.tableVersion + 3, t: 50 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(snapshot(game)).toBe(before);
        setPiles(game, [[card(0, 4)], [card(0, 1)]]);
        expect(game.applyCommand(1, { type: 'ring', version: game.tableVersion + 3, t: 60 })).toBe(true);
        expect(game.players[1].bells).toBe(1);
    });

    it('ベルが当たった直後に押し負けて鳴らしても、断る。ポーズが終われば通常のお手つき', () => {
        const game = versus(6);
        setPiles(game, [[card(0, 4)], [card(0, 1)]]);
        expect(game.applyCommand(1, { type: 'ring', version: game.tableVersion, t: 100 })).toBe(true);
        expect(game.players[1].bells).toBe(1);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'ring', version: game.tableVersion, t: 200 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(snapshot(game)).toBe(before);
        expect(game.players[0].misses).toBe(0);
        // ポーズが終わったあとのベルは、通常のお手つき（ミスも数え、ほかの人に点が入る）
        expect(game.applyCommand(0, { type: 'ring', version: game.tableVersion, t: 100 + BELL_PAUSE_MS })).toBe(true);
        expect(game.players[0].misses).toBe(1);
    });

    it('持ち札が0枚でもまちがえられ、抜ける人はいない', () => {
        const game = versus(7, { cpus: 2 });
        expect(game.players.map(p => p.cards)).toEqual([0, 0, 0]);
        setPiles(game, [[card(3, 1)], [card(1, 3)]]);
        expect(game.applyCommand(0, { type: 'ring', t: 100 })).toBe(true);
        expect(game.players[0]).not.toHaveProperty('out');
        expect(game.isOver).toBe(false);
        expect(game.applyCommand(0, { type: 'ring', t: 100 + WRONG_LOCK_MS })).toBe(true);
    });

    it('山札がなくなったあと、次のめくりの時刻に終わる。もらった枚数 + ボーナス点の合計が多い人の勝ちで、同じ合計は同じ順位', () => {
        const game = versus(9, { cpus: 2 });
        game.stock.splice(0);
        game.players[0].cards = 20;
        game.players[1].cards = 20;
        game.players[1].cards = 19;
        game.players[1].points = 1;
        game.players[2].cards = 10;
        expect(game.isOver).toBe(false);
        expect(game.flipDue()).toBe(SPEEDS.normal);
        expect(game.applyCommand(0, { type: 'flip', t: game.flipDue() })).toBe(true);
        expect(game.isOver).toBe(true);
        expect(game.result.reason).toBe('deck');
        expect(game.result.winners).toEqual([0, 1]);
        expect(game.result.standings.map(s => [s.seat, s.rank, s.score])).toEqual([[0, 1, 20], [1, 1, 20], [2, 3, 10]]);
        expect(game.applyCommand(0, { type: 'ring', t: 99999 })).toBe(false);
    });

    it('自動でめくる時刻：前のめくりから間隔のあと。ベルのあとは少し待つ（人も CPU も同じ）', () => {
        const game = versus(10, { speed: 'fast' });
        expect(game.flipDue()).toBe(SPEEDS.fast);
        game.applyCommand(0, { type: 'flip', t: 700 });
        expect(game.flipDue()).toBe(700 + SPEEDS.fast);
        setPiles(game, [[card(2, 5)]]);
        game.applyCommand(2, { type: 'ring', t: 900 });
        expect(game.flipDue()).toBe(900 + Math.max(SPEEDS.fast, BELL_PAUSE_MS));
        const slow = versus(10, { speed: 'slow' });
        expect(slow.flipDue()).toBe(SPEEDS.slow);
    });

    it('速さは、人の席があっても CPU だけでも同じ（手動のめくりも自動切り替えもない）', () => {
        const human = versus(11);
        const bots = allCpu(11, 3);
        expect(human.flipDue()).toBe(bots.flipDue());
        expect(human.applyCommand(0, { type: 'auto', on: true, t: 0 })).toBe(false);
    });

    it('通らない操作は断り、状態を変えない', () => {
        const game = versus(11);
        const before = snapshot(game);
        const bad = [
            [0, null], [0, 'flip'], [0, { type: 'proxy', t: 0 }], [9, { type: 'flip', t: 0 }], [-1, { type: 'flip', t: 0 }],
            [0, { type: 'flip', t: -1 }], [0, { type: 'flip', t: NaN }], [0, { type: 'flip' }],
            [0, { type: 'auto', on: true, t: 0 }], [0, { type: 'timeup', t: 99999999 }]
        ];
        bad.forEach(([seat, command]) => expect(game.applyCommand(seat, command)).toBe(false));
        expect(snapshot(game)).toBe(before);
    });

    it('記録の時刻は減らない（前の操作より早い時刻は、前の時刻にそろえる）', () => {
        const game = versus(12);
        game.applyCommand(0, { type: 'flip', t: 5000 });
        game.applyCommand(1, { type: 'flip', t: 3000 });
        expect(game.commands.map(c => c.t)).toEqual([5000, 5000]);
    });

    it('CPU だけの試合は、どの人数でも山札を使い切って終わり、カードは 56 枚のまま', () => {
        for (let n = 2; n <= 6; n++) {
            const game = allCpu(100 + n, n);
            runUntil(game, Infinity, 100000);
            expect(game.isOver).toBe(true);
            expect(game.stock).toHaveLength(0);
            expect(game.result.reason).toBe('deck');
            expect(totalCards(game)).toBe(DECK_SIZE);
            // 山札 56 枚をめくる時間（ベルのあとの待ちで少し延びる）で終わる
            expect(game.result.time).toBeGreaterThanOrEqual(DECK_SIZE * SPEEDS.normal);
        }
    });
});

describe('反応の時間', () => {
    it('5つがそろった時刻から数える。別の配置にカードが置かれても、5つのままなら数え直さない', () => {
        const game = versus(1);
        const five = [card(0, 2), card(0, 3), card(1, 1)];
        for (const id of five) game.stock.splice(game.stock.indexOf(id), 1);
        game.stock.push(five[2], five[1], five[0]);
        game.applyCommand(0, { type: 'flip', t: 1000 });
        game.applyCommand(0, { type: 'flip', t: 2000 });
        game.applyCommand(0, { type: 'flip', t: 3000 });
        expect(game.applyCommand(0, { type: 'ring', version: game.tableVersion, t: 3500 })).toBe(true);
        expect(game.events.at(-1).reaction).toBe(1500);
        expect(game.players[0]).toMatchObject({ reactionSum: 1500, reactionBest: 1500 });
    });
});

describe('5つが崩れた直後のベル', () => {
    // いちご5つの場に、次のカードでいちごが重なって崩れる局面
    const broken = (options) => {
        const game = versus(1, options);
        setPiles(game, [[card(0, 2)], [card(0, 3)]]);
        game.pileIndex = 0;
        game.stock.splice(game.stock.indexOf(card(0, 4)), 1);
        game.stock.push(card(0, 4));
        game.applyCommand(0, { type: 'flip', t: 1000 });
        expect(game.fives()).toEqual([]);
        return game;
    };

    it('直後は罰なしで断り、時間がたてばお手つき。版のない記録は以前のまま', () => {
        const game = broken();
        const version = game.tableVersion;
        expect(game.applyCommand(0, { type: 'ring', version, t: 1000 + BROKE_GRACE_MS - 1 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(game.players[0].misses).toBe(0);
        expect(game.applyCommand(0, { type: 'ring', version, t: 1000 + BROKE_GRACE_MS })).toBe(true);
        expect(game.players[0].misses).toBe(1);
        const old = broken({ rules: 1 });
        expect(old.applyCommand(0, { type: 'ring', version: old.tableVersion, t: 1100 })).toBe(true);
        expect(old.players[0].misses).toBe(1);
        expect(Game.replay([{ name: 'A' }, { name: 'B' }], { seed: 1 }, []).rules).toBe(1);
        expect(versus(1).rules).toBe(RULES_VERSION);
    });

    it('オンラインは通信の分だけ長く待つ', () => {
        const game = broken();
        game.mode = 'online';
        const version = game.tableVersion;
        expect(game.applyCommand(0, { type: 'ring', version, t: 1000 + BROKE_GRACE_ONLINE_MS - 1 })).toBe(false);
        expect(game.applyCommand(0, { type: 'ring', version, t: 1000 + BROKE_GRACE_ONLINE_MS })).toBe(true);
    });
});

describe('記録からの再現', () => {
    it('めくる・ベル（当たり・まちがい・遅れ）の記録（時刻つき）から、同じ局面と結果になる', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = versus(seed, { cpus: 1 + seed % 4 });
            let t = 0;
            let n = 0;
            while (!game.isOver && n < 2000) {
                t += 150 + (n * 37) % 400;
                runUntil(game, t);
                if (game.isOver) break;
                if (n % 9 === 4) game.applyCommand(0, { type: 'ring', version: game.tableVersion, t });
                else if (n % 23 === 7) game.applyCommand(0, { type: 'ring', version: game.tableVersion - 1, t });
                else if (game.fives().length && n % 2 === 0) game.applyCommand(0, { type: 'ring', version: game.tableVersion, t });
                n++;
            }
            runUntil(game, Infinity, 100000);
            expect(game.isOver).toBe(true);
            const copy = Game.replay(
                game.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
                { seed, mode: 'cpu', level: 'normal' },
                JSON.parse(JSON.stringify(game.commands))
            );
            expect(snapshot(copy)).toBe(snapshot(game));
            expect(copy.result).toEqual(game.result);
        }
    });

    it('途中までの記録から、途中の局面を作り直せる', () => {
        const game = allCpu(12, 3);
        runUntil(game, 30000);
        const half = game.commands.slice(0, 10);
        const copy = Game.replay(game.players.map(p => ({ name: p.name, isCPU: true })), { seed: 12, mode: 'cpu' }, half);
        expect(copy.commands).toEqual(half);
        expect(copy.lastT).toBe(half.at(-1).t);
        expect(copy.isOver).toBe(false);
    });

    it('通らない記録は、再現でエラーになる', () => {
        expect(() => Game.replay([{ name: 'A' }, { name: 'B' }], { seed: 1 }, [{ seat: 1, type: 'auto', on: true, t: 0 }])).toThrow();
    });
});
