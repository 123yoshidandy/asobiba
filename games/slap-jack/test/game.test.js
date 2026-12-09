import { describe, it, expect } from 'vitest';
import Game, { cardRank, cardSuit, cardLabel, slapReason, DECK_SIZE, SLAP_PAUSE_MS, WRONG_LOCK_MS, SPEEDS, TIME_LIMITS } from '../public/js/game.js';
import { versus, allCpu, setPile, giveTop, setDeck, card, totalCards, snapshot, JACK_S, JACK_H } from './helpers.js';
import { runUntil } from '../public/js/cpu-player.js';

describe('カード', () => {
    it('52枚で、4つのスートが 1〜13（A・2〜10・J・Q・K）を1枚ずつ。ジョーカーはなし', () => {
        expect(DECK_SIZE).toBe(52);
        for (let suit = 0; suit < 4; suit++) {
            const ranks = Array.from({ length: DECK_SIZE }, (_, i) => i).filter(c => cardSuit(c) === suit).map(cardRank);
            expect(ranks).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
        }
        expect(cardLabel(JACK_H)).toBe('ハートのJ');
    });

    it('押せる場：一番上がジャック。設定がONなら、1枚下と同じ数字でも押せる', () => {
        expect(slapReason(JACK_S, null)).toBe('jack');
        expect(slapReason(card(1, 7), card(2, 7))).toBe(null);
        expect(slapReason(card(1, 7), card(2, 7), true)).toBe('pair');
        expect(slapReason(card(1, 7), card(2, 8), true)).toBe(null);
        expect(slapReason(card(1, 7), null, true)).toBe(null);
        expect(slapReason(null, null, true)).toBe(null);
        expect(slapReason(JACK_S, JACK_H, true)).toBe('jack');
    });
});

describe('ゲームの進み方', () => {
    it('全部を裏のまま、席の順に配り切る（2〜4人）', () => {
        for (let n = 2; n <= 4; n++) {
            const game = allCpu(n, n);
            const sizes = game.players.map(p => p.deck.length);
            expect(sizes.reduce((a, b) => a + b)).toBe(DECK_SIZE);
            expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
            expect(game.pile).toEqual([]);
        }
        expect(() => allCpu(1, 1)).toThrow();
        expect(() => allCpu(1, 5)).toThrow();
    });

    it('同じシードなら同じ配り方、違うシードなら違う配り方', () => {
        expect(versus(7).players[0].deck).toEqual(versus(7).players[0].deck);
        expect(versus(7).players[0].deck).not.toEqual(versus(8).players[0].deck);
    });

    it('手番の人だけがめくり、場の真ん中の山に表向きに重ね、次の人の番になる', () => {
        const game = versus(3);
        expect(game.applyCommand(1, { type: 'flip', t: 100 })).toBe(false);
        expect(game.lastError).toBe('あなたの番ではありません');
        const top = game.players[0].deck.at(-1);
        expect(game.applyCommand(0, { type: 'flip', t: 100 })).toBe(true);
        expect(game.pile).toEqual([top]);
        expect(game.turn).toBe(1);
        expect(game.turnStartedAt).toBe(100);
        expect(game.tableVersion).toBe(1);
        expect(game.events.at(-1)).toMatchObject({ type: 'flip', seat: 0, card: top, t: 100 });
        const second = game.players[1].deck.at(-1);
        game.applyCommand(1, { type: 'flip', t: 200 });
        expect(game.pile).toEqual([top, second]);
        expect(game.top()).toBe(second);
        expect(game.below()).toBe(top);
    });

    it('ジャックを押すと、場のカードを全部もらって山札の下に入れ、次はその人からめくる', () => {
        const game = versus(4);
        setPile(game, [card(1, 4), card(0, 12), JACK_S]);
        game.turn = 2;
        const before = totalCards(game);
        const bottom = game.players[1].deck.length;
        expect(game.applyCommand(1, { type: 'slap', t: 500 })).toBe(true);
        expect(game.players[1].slaps).toBe(1);
        expect(game.players[1].deck.length).toBe(bottom + 3);
        expect(game.players[1].deck.slice(0, 3)).toEqual([card(1, 4), card(0, 12), JACK_S]);
        expect(game.pile).toEqual([]);
        expect(totalCards(game)).toBe(before);
        expect(game.turn).toBe(1);
        expect(game.pauseUntil).toBe(500 + SLAP_PAUSE_MS);
        expect(game.events.at(-1)).toMatchObject({ type: 'slap', seat: 1, ok: true, reason: 'jack', gained: 3 });
    });

    it('同じ数字は、設定がOFFなら押せず（お手つき）、ONなら押せる', () => {
        const off = versus(4);
        setPile(off, [card(0, 7), card(2, 7)]);
        expect(off.slappable()).toBe(null);
        expect(off.applyCommand(1, { type: 'slap', t: 100 })).toBe(true);
        expect(off.players[1].misses).toBe(1);
        const on = versus(4, { sameRank: true });
        setPile(on, [card(0, 7), card(2, 7)]);
        expect(on.slappable()).toBe('pair');
        expect(on.applyCommand(1, { type: 'slap', t: 100 })).toBe(true);
        expect(on.players[1].slaps).toBe(1);
        expect(on.events.at(-1)).toMatchObject({ ok: true, reason: 'pair', gained: 2 });
    });

    it('お手つきは、ほかの全員に1枚ずつ払い、少しの間は押せない', () => {
        const game = versus(5, { cpus: 3 });
        setPile(game, [card(0, 4), card(1, 2)]);
        const decks = game.players.map(p => p.deck.length);
        expect(game.applyCommand(0, { type: 'slap', t: 300 })).toBe(true);
        expect(game.players.map(p => p.deck.length)).toEqual([decks[0] - 3, decks[1] + 1, decks[2] + 1, decks[3] + 1]);
        expect(game.players[0]).toMatchObject({ misses: 1, lockUntil: 300 + WRONG_LOCK_MS });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'slap', t: 300 + WRONG_LOCK_MS - 1 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.events.at(-1)).toMatchObject({ type: 'slap', seat: 0, ok: false, paid: 3 });
    });

    it('見ていた場から変わっていて今は押せない手は、払わずに断る。今も押せる場なら当たり', () => {
        const game = versus(6);
        setPile(game, [card(0, 4)]);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'slap', version: game.tableVersion + 3, t: 50 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(snapshot(game)).toBe(before);
        setPile(game, [card(0, 4), JACK_S]);
        expect(game.applyCommand(1, { type: 'slap', version: game.tableVersion + 3, t: 60 })).toBe(true);
        expect(game.players[1].slaps).toBe(1);
    });

    it('場が取られた直後に押し負けて押しても、払わずに断る。間が終われば通常のお手つき', () => {
        const game = versus(6);
        setPile(game, [card(0, 4), JACK_S]);
        expect(game.applyCommand(1, { type: 'slap', version: game.tableVersion, t: 100 })).toBe(true);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'slap', version: game.tableVersion, t: 200 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(snapshot(game)).toBe(before);
        expect(game.players[0].misses).toBe(0);
        const decks = game.players.map(p => p.deck.length);
        expect(game.applyCommand(0, { type: 'slap', version: game.tableVersion, t: 100 + SLAP_PAUSE_MS })).toBe(true);
        expect(game.players[0].misses).toBe(1);
        expect(game.players.map(p => p.deck.length)).toEqual([decks[0] - 2, decks[1] + 1, decks[2] + 1]);
    });

    it('時間切れは制限を過ぎてから。枚数の多い人の勝ちで、同じ枚数は同じ順位', () => {
        const game = versus(9, { cpus: 2, timeLimit: 'short' });
        expect(game.applyCommand(0, { type: 'timeup', t: TIME_LIMITS.short - 1 })).toBe(false);
        expect(game.applyCommand(1, { type: 'timeup', t: TIME_LIMITS.short })).toBe(true);
        expect(game.result.reason).toBe('time');
        const [first, second, third] = game.result.standings;
        expect(first.cards).toBeGreaterThanOrEqual(second.cards);
        // 52 枚を3人に配ると 18・17・17
        expect(game.result.winners).toEqual([0]);
        expect(first.rank).toBe(1);
        expect(second.rank).toBe(2);
        expect(third.rank).toBe(2);
    });

    it('自動でめくる時刻：手番が来てから間隔のあと。押したあとは少し待つ。人は自動にしなければ待つ', () => {
        const game = versus(10, { speed: 'fast' });
        expect(game.flipDue()).toBe(Infinity);
        game.applyCommand(0, { type: 'auto', on: true, t: 400 });
        expect(game.flipDue()).toBe(400 + SPEEDS.fast);
        game.applyCommand(0, { type: 'flip', t: 700 });
        expect(game.flipDue()).toBe(700 + SPEEDS.fast);
        setPile(game, [JACK_S]);
        game.applyCommand(2, { type: 'slap', t: 900 });
        expect(game.flipDue()).toBe(900 + Math.max(SPEEDS.fast, SLAP_PAUSE_MS));
        expect(game.applyCommand(0, { type: 'auto', on: true, t: 950 })).toBe(false);
    });

    it('通らない操作は断り、状態を変えない', () => {
        const game = versus(11);
        const before = snapshot(game);
        const bad = [
            [0, null], [0, 'flip'], [0, { type: 'proxy', t: 0 }], [9, { type: 'flip', t: 0 }], [-1, { type: 'flip', t: 0 }],
            [0, { type: 'flip', t: -1 }], [0, { type: 'flip', t: NaN }], [0, { type: 'flip' }], [1, { type: 'flip', t: 0 }],
            [1, { type: 'auto', on: true, t: 0 }], [0, { type: 'auto', on: 'yes', t: 0 }], [0, { type: 'timeup', t: 10 }]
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

    it('CPU だけの試合は、どの人数でも終わり、カードは 52 枚のまま', () => {
        for (let n = 2; n <= 4; n++) {
            const game = allCpu(100 + n, n, { timeLimit: 'short' });
            runUntil(game, Infinity, 100000);
            expect(game.isOver).toBe(true);
            expect(totalCards(game)).toBe(DECK_SIZE);
        }
    });
});

describe('ラストチャンスと脱落', () => {
    // 3人で、席1の山札を最後の1枚（ジャックでない）にして、席1の番にする
    function lastCard() {
        const game = versus(20, { cpus: 2 });
        setDeck(game, 1, [card(2, 5)]);
        game.turn = 1;
        return game;
    }

    it('最後の1枚をめくると、脱落せずラストチャンスになり、手番は飛ばされる', () => {
        const game = lastCard();
        expect(game.applyCommand(1, { type: 'flip', t: 100 })).toBe(true);
        expect(game.players[1]).toMatchObject({ out: false, lastChance: true, deck: [] });
        expect(game.turn).toBe(2);
        game.applyCommand(2, { type: 'flip', t: 200 });
        expect(game.turn).toBe(0);
        game.applyCommand(0, { type: 'flip', t: 300 });
        expect(game.turn).toBe(2);
        expect(game.events.some(e => e.type === 'lastChance' && e.seat === 1)).toBe(true);
    });

    it('次のジャックを押せたら復活して、場のカードをもらう', () => {
        const game = lastCard();
        game.applyCommand(1, { type: 'flip', t: 100 });
        giveTop(game, 2, JACK_S);
        game.applyCommand(2, { type: 'flip', t: 200 });
        expect(game.applyCommand(1, { type: 'slap', t: 400 })).toBe(true);
        expect(game.players[1]).toMatchObject({ out: false, lastChance: false });
        expect(game.players[1].deck).toHaveLength(2);
        expect(game.turn).toBe(1);
        expect(totalCards(game)).toBe(DECK_SIZE);
    });

    it('ジャックが出たのに押せず、次のカードがめくられたら脱落する（場が押せないうちは待てる）', () => {
        const game = lastCard();
        game.applyCommand(1, { type: 'flip', t: 100 });
        giveTop(game, 2, card(3, 9));
        game.applyCommand(2, { type: 'flip', t: 200 });
        expect(game.players[1].lastChance).toBe(true);
        giveTop(game, 0, JACK_S);
        game.applyCommand(0, { type: 'flip', t: 300 });
        expect(game.players[1].lastChance).toBe(true);
        game.applyCommand(2, { type: 'flip', t: 400 });
        expect(game.players[1]).toMatchObject({ out: true, lastChance: false });
        expect(game.result).toBe(null);
    });

    it('ほかの人がジャックを取ったときも脱落する', () => {
        const game = lastCard();
        game.applyCommand(1, { type: 'flip', t: 100 });
        giveTop(game, 2, JACK_S);
        game.applyCommand(2, { type: 'flip', t: 200 });
        expect(game.applyCommand(0, { type: 'slap', t: 300 })).toBe(true);
        expect(game.players[1].out).toBe(true);
        expect(game.players[1].outOrder).toBe(1);
    });

    it('ラストチャンスのお手つきは、払えないので脱落する', () => {
        const game = lastCard();
        game.applyCommand(1, { type: 'flip', t: 100 });
        expect(game.applyCommand(1, { type: 'slap', t: 300 })).toBe(true);
        expect(game.players[1]).toMatchObject({ out: true, misses: 1 });
        expect(game.events.at(-2)).toMatchObject({ type: 'slap', ok: false, paid: 0 });
    });

    it('お手つきで払い切った人もラストチャンスになり、払われた人は手番を引き継ぐ', () => {
        const game = versus(21, { cpus: 1 });
        setDeck(game, 0, [card(2, 5)]);
        setPile(game, [card(0, 3)]);
        const other = game.players[1].deck.length;
        expect(game.applyCommand(0, { type: 'slap', t: 100 })).toBe(true);
        expect(game.players[0]).toMatchObject({ out: false, lastChance: true, deck: [] });
        expect(game.players[1].deck).toHaveLength(other + 1);
        expect(game.turn).toBe(1);
    });

    it('全部のカードを集めたら勝ち。残りが1人になっても終わる', () => {
        const game = versus(22, { cpus: 1 });
        setDeck(game, 1, [card(2, 5)]);
        game.turn = 1;
        game.applyCommand(1, { type: 'flip', t: 100 });
        giveTop(game, 0, JACK_S);
        game.applyCommand(0, { type: 'flip', t: 200 });
        expect(game.applyCommand(0, { type: 'slap', t: 400 })).toBe(true);
        expect(game.isOver).toBe(true);
        expect(game.result).toMatchObject({ reason: 'all', winners: [0] });
        expect(game.result.standings.map(s => [s.seat, s.out])).toEqual([[0, false], [1, true]]);
    });

    it('人が脱落したら、ローカルの CPU 対戦は残りを待たずに終わる', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'C1', isCPU: true }, { name: 'C2', isCPU: true }], { seed: 23, stopWhenHumansOut: true });
        setDeck(game, 0, [card(2, 5)]);
        game.turn = 0;
        game.applyCommand(0, { type: 'flip', t: 100 });
        expect(game.players[0].lastChance).toBe(true);
        giveTop(game, 1, JACK_S);
        game.applyCommand(1, { type: 'flip', t: 200 });
        game.applyCommand(1, { type: 'slap', t: 300 });
        expect(game.players[0].out).toBe(true);
        expect(game.result).toMatchObject({ reason: 'humansOut' });
    });
});

describe('記録からの再現', () => {
    it('めくる・押す（当たり・お手つき・遅れ）・自動・時間切れの記録（時刻つき）から、同じ局面と結果になる', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const sameRank = seed % 2 === 0;
            const game = versus(seed, { cpus: 1 + seed % 3, timeLimit: 'short', sameRank });
            let t = 0;
            let n = 0;
            while (!game.isOver && n < 3000) {
                t += 150 + (n * 37) % 400;
                runUntil(game, t);
                if (game.isOver) break;
                if (n % 9 === 4) game.applyCommand(0, { type: 'slap', version: game.tableVersion, t });
                else if (n % 23 === 7) game.applyCommand(0, { type: 'slap', version: game.tableVersion - 1, t });
                else if (n % 31 === 3) game.applyCommand(0, { type: 'auto', on: !game.players[0].auto, t });
                else if (game.slappable() && n % 2 === 0) game.applyCommand(0, { type: 'slap', version: game.tableVersion, t });
                else if (game.turn === 0) game.applyCommand(0, { type: 'flip', t });
                n++;
            }
            runUntil(game, Infinity, 100000);
            expect(game.isOver).toBe(true);
            const copy = Game.replay(
                game.players.map((p, i) => ({ name: p.name, isCPU: p.isCPU, auto: i === 0 ? false : undefined })),
                { seed, mode: 'cpu', level: 'normal', timeLimit: 'short', sameRank },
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
        expect(() => Game.replay([{ name: 'A' }, { name: 'B' }], { seed: 1 }, [{ seat: 1, type: 'flip', t: 0 }])).toThrow();
    });
});
