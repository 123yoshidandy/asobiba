import { describe, it, expect } from 'vitest';
import Game, {
    DECK, analyzePlay, beats, whyNot, legalPlays, usableCards, settleScore, shapeText, SMALL_JOKER, BIG_JOKER, MAX_REDEALS
} from '../public/js/game.js';
import { makeGame, setupPlay, play, pass, bid, snapshot, players } from './helpers.js';

const kind = (cards) => {
    const p = analyzePlay(cards);
    return p ? `${p.kind}:${p.key}:${p.len}` : null;
};

describe('出せる形', () => {
    it.each([
        [['7S'], 'single:4:1'],
        [[SMALL_JOKER], 'single:13:1'],
        [[BIG_JOKER], 'single:14:1'],
        [['9S', '9H'], 'pair:6:1'],
        [['2S', '2H', '2D'], 'triple:12:1'],
        [['3S', '3H', '3D', '5C'], 'triple1:0:1'],
        [['3S', '3H', '3D', SMALL_JOKER], 'triple1:0:1'],
        [['3S', '3H', '3D', '5C', '5D'], 'triple2:0:1'],
        [['6S', '6H', '6D', '6C'], 'bomb:3:1'],
        [[SMALL_JOKER, BIG_JOKER], 'rocket:14:1'],
        [['3S', '4H', '5D', '6C', '7S'], 'straight:0:5'],
        [['TS', 'JH', 'QD', 'KC', 'AS'], 'straight:7:5'],
        [['3S', '3H', '4S', '4H', '5S', '5H'], 'pairs:0:3'],
        [['3S', '3H', '3D', '4S', '4H', '4D'], 'plane:0:2'],
        [['3S', '3H', '3D', '4S', '4H', '4D', '6S', '9H'], 'plane1:0:2'],
        [['3S', '3H', '3D', '4S', '4H', '4D', '6S', '6H', '9S', '9H'], 'plane2:0:2'],
        [['3S', '3H', '3D', '4S', '4H', '4D', '5S', '5H', '5D', '9S', '9H', '9D'], 'plane1:0:3'],
        // 4組のそのままの飛行機として数える（3組＋翼ではなく）
        [['3S', '3H', '3D', '4S', '4H', '4D', '5S', '5H', '5D', '6S', '6H', '6D'], 'plane:0:4']
    ])('%j は %s', (cards, expected) => {
        expect(kind(cards)).toBe(expected);
    });

    it.each([
        [[]],
        [['3S', '4S']],
        [['3S', '3S']],
        [['3S', '3H', '3D', '3C', '5S', '5H']],           // 四つ札＋ペアは入れない
        [['3S', '4S', '5S', '6S']],                         // 4枚の順子はない
        [['JS', 'QS', 'KS', 'AS', '2S']],                   // 2 は順子に入らない
        [['QS', 'KS', 'AS', '2S', SMALL_JOKER]],
        [['3S', '3H', '4S', '4H']],                         // 連続ペアは3組から
        [['QS', 'QH', 'KS', 'KH', 'AS', 'AH', '2S', '2H']],
        [['3S', '3H', '3D', '5S', '5H', '6S']],
        [['3S', '3H', '3D', '4S', '4H', '4D', SMALL_JOKER, BIG_JOKER]], // ジョーカー2枚を翼にはできない
        [['3S', '3H', '3D', '5C', '6C']],                   // 3枚＋別々の2枚
        [['x9']],
        ['3S']
    ])('%j は出せない形', (cards) => {
        expect(analyzePlay(cards)).toBe(null);
    });

    it('マークは関係ない：同じ数字なら、マークが違ってもペア・3枚', () => {
        expect(kind(['9D', '9C'])).toBe('pair:6:1');
        expect(kind(['5C', '5D', '5H'])).toBe('triple:2:1');
    });
});

describe('勝ち負け', () => {
    const p = (cards) => analyzePlay(cards);
    it('同じ形・同じ枚数で、強い札が勝つ（順子などは、いちばん弱い所で比べる）', () => {
        expect(beats(p(['9S', '9H']), p(['7S', '7H']))).toBe(true);
        expect(beats(p(['5S', '5H']), p(['7S', '7H']))).toBe(false);
        expect(beats(p(['7D', '7C']), p(['7S', '7H']))).toBe(false); // 同じ強さは勝てない
        expect(beats(p(['2S']), p(['AS']))).toBe(true);
        expect(beats(p([SMALL_JOKER]), p(['2S']))).toBe(true);
        expect(beats(p([BIG_JOKER]), p([SMALL_JOKER]))).toBe(true);
        expect(beats(p(['4S', '5S', '6S', '7S', '8S']), p(['3S', '4S', '5S', '6S', '7S']))).toBe(true);
        expect(beats(p(['4S', '5S', '6S', '7S', '8S', '9S']), p(['3S', '4S', '5S', '6S', '7S']))).toBe(false); // 枚数が違う
        expect(beats(p(['9S', '9H', '9D', '4C']), p(['7S', '7H', '7D', '8C']))).toBe(true);
        expect(beats(p(['9S', '9H', '9D', '4C', '4D']), p(['7S', '7H', '7D', '8C']))).toBe(false); // 形が違う
    });

    it('爆弾はほかの形に勝ち、爆弾どうしは数字で比べ、ロケットはすべてに勝つ', () => {
        const bomb = p(['3S', '3H', '3D', '3C']);
        expect(beats(bomb, p([BIG_JOKER]))).toBe(true);
        expect(beats(bomb, p(['3S', '4S', '5S', '6S', '7S']))).toBe(true);
        expect(beats(p(['4S', '4H', '4D', '4C']), bomb)).toBe(true);
        expect(beats(bomb, p(['4S', '4H', '4D', '4C']))).toBe(false);
        expect(beats(p(['2S']), bomb)).toBe(false);
        const rocket = p([SMALL_JOKER, BIG_JOKER]);
        expect(beats(rocket, p(['2S', '2H', '2D', '2C']))).toBe(true);
        expect(beats(p(['2S', '2H', '2D', '2C']), rocket)).toBe(false);
    });

    it('場がないときは何でも出せる。出せない理由を返す', () => {
        expect(whyNot(p(['3S']), null)).toBe(null);
        expect(whyNot(null, null)).toMatch('組み合わせ');
        expect(whyNot(p(['9S']), p(['7S', '7H']))).toMatch('同じ形');
        expect(whyNot(p(['5S', '5H']), p(['7S', '7H']))).toMatch('強い札');
        expect(whyNot(p(['2S']), p([SMALL_JOKER, BIG_JOKER]))).toMatch('ロケット');
        expect(whyNot(p(['2S', '2H']), p(['3S', '3H', '3D', '3C']))).toMatch('爆弾');
    });

    it('形の名前', () => {
        expect(shapeText(p(['3S', '4S', '5S', '6S', '7S']))).toBe('順子（5枚）');
        expect(shapeText(p(['3S', '3H', '3D', '4S', '4H', '4D']))).toBe('飛行機（2組）');
        expect(shapeText(p([SMALL_JOKER, BIG_JOKER]))).toBe('ロケット');
    });
});

describe('出せる組み合わせの列挙', () => {
    const hand = ['3S', '3H', '4S', '4H', '5S', '5H', '6D', '7C', '7S', '7H', 'JD', '2S', SMALL_JOKER, BIG_JOKER];

    it('場に合わせて、同じ形で強いものと、爆弾・ロケットだけを挙げる', () => {
        const field = analyzePlay(['5D', '5C']);
        const plays = legalPlays(hand, field);
        expect(plays.every(pl => whyNot(pl, field) === null)).toBe(true);
        expect(plays.every(pl => pl.kind === 'pair' || pl.kind === 'rocket' || pl.kind === 'bomb')).toBe(true);
        // 5 より強いペア：7 のペア（6 はない）。ロケットも
        expect(plays.filter(pl => pl.kind === 'pair').map(pl => pl.key)).toEqual([4]);
        expect(plays.some(pl => pl.kind === 'rocket')).toBe(true);
        expect(legalPlays(hand, analyzePlay([SMALL_JOKER, BIG_JOKER]))).toEqual([]);
    });

    it('先手では、いろいろな形を挙げる（どれも出せる形）', () => {
        const plays = legalPlays(hand, null);
        const kinds = new Set(plays.map(pl => pl.kind));
        for (const k of ['single', 'pair', 'triple', 'triple1', 'triple2', 'pairs', 'rocket']) expect(kinds.has(k)).toBe(true);
        // 3〜7 が続いているので順子はあるが、3枚組が続かないので飛行機はない
        expect(kinds.has('straight')).toBe(true);
        expect(kinds.has('plane')).toBe(false);
        expect(plays.every(pl => analyzePlay(pl.cards) !== null)).toBe(true);
    });

    it('翼にできる札も、出せる札に数える', () => {
        const field = analyzePlay(['3S', '3H', '3D', '9C']);
        const usable = usableCards(['5S', '5H', '5D', 'KC', 'KD', '2S'], field);
        expect(usable.has('5S') && usable.has('KC') && usable.has('2S')).toBe(true);
    });

    it('列挙した形は、いつも出せる形で、勝てる（ランダムな配りと場で確かめる）', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed);
            const hand = game.players[0].hand;
            for (const field of [null, analyzePlay(['6S']), analyzePlay(['5S', '5H']), analyzePlay(['4S', '5S', '6S', '7S', '8S'])]) {
                const plays = legalPlays(hand, field);
                for (const pl of plays) {
                    expect(analyzePlay(pl.cards), pl.cards.join()).not.toBe(null);
                    expect(whyNot(analyzePlay(pl.cards), field)).toBe(null);
                    expect(pl.cards.every(c => hand.includes(c))).toBe(true);
                }
            }
        }
    });
});

describe('配りと叫び', () => {
    it('54枚から、17枚ずつを配り、3枚を残す', () => {
        const game = makeGame(3);
        const all = [...game.players.flatMap(p => p.hand), ...game.bottom];
        expect(game.players.map(p => p.hand.length)).toEqual([17, 17, 17]);
        expect(game.bottom.length).toBe(3);
        expect([...all].sort()).toEqual([...DECK].sort());
        expect(game.phase).toBe('bid');
        expect(game.actors()).toEqual([game.starter]);
    });

    it('順に叫び、今より高い点だけを受け付ける。断る操作は状態を変えない', () => {
        const game = makeGame(3);
        const [a, b, c] = [game.starter, (game.starter + 1) % 3, (game.starter + 2) % 3];
        const before = snapshot(game);
        expect(bid(game, b, 1)).toBe(false);                 // 番ではない
        expect(bid(game, a, 4)).toBe(false);
        expect(bid(game, a, 1.5)).toBe(false);
        expect(bid(game, a, -1)).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(a, { type: 'play', cards: ['3S'] })).toBe(false);
        expect(bid(game, a, 2)).toBe(true);
        expect(bid(game, b, 2)).toBe(false);                 // 同じ点は叫べない
        expect(bid(game, b, 1)).toBe(false);
        expect(game.bidChoices()).toEqual([0, 3]);
        expect(bid(game, b, 0)).toBe(true);
        expect(bid(game, c, 0)).toBe(true);
        // 全員が叫び終えたので、いちばん高い人が地主
        expect(game.phase).toBe('play');
        expect(game.landlord).toBe(a);
        expect(game.base).toBe(2);
        expect(game.turn).toBe(a);
    });

    it('地主は伏せた3枚をもらって20枚になる。3点で、すぐ決まる', () => {
        const game = makeGame(5);
        const first = game.starter;
        const bottom = [...game.bottom];
        expect(bid(game, first, 0)).toBe(true);
        expect(bid(game, (first + 1) % 3, 3)).toBe(true);    // 3点ですぐ決まる（残りの人は叫ばない）
        expect(game.phase).toBe('play');
        expect(game.landlord).toBe((first + 1) % 3);
        expect(game.players[game.landlord].hand.length).toBe(20);
        expect(bottom.every(c => game.players[game.landlord].hand.includes(c))).toBe(true);
        expect(game.players.filter(p => p.id !== game.landlord).map(p => p.hand.length)).toEqual([17, 17]);
        // 地主札は、決まったあとだけ見える
        expect(game.publicState().bottom).toEqual(bottom);
    });

    it('地主札は、叫んでいる間は見えない', () => {
        const game = makeGame(5);
        expect(game.publicState().bottom).toBe(null);
    });

    it('全員がパスしたら、配り直す。続けて配り直したあとは、最初の人が1点で地主になる', () => {
        const game = makeGame(9);
        const hands0 = JSON.stringify(game.players.map(p => p.hand));
        const passAll = () => { for (let i = 0; i < 3; i++) expect(bid(game, game.bidTurn, 0)).toBe(true); };
        passAll();
        expect(game.phase).toBe('bid');
        expect(game.round).toBe(1);
        expect(game.redeals).toBe(1);
        expect(JSON.stringify(game.players.map(p => p.hand))).not.toBe(hands0);
        expect(game.players.map(p => p.hand.length)).toEqual([17, 17, 17]);
        for (let i = 1; i < MAX_REDEALS; i++) passAll();
        const starter = game.starter;
        passAll();
        expect(game.phase).toBe('play');
        expect(game.landlord).toBe(starter);
        expect(game.base).toBe(1);
    });
});

describe('札を出す', () => {
    const base = () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['3S', '3H', '9C', '2D'], ['4S', '4H', '5C', '6D', '8S'], ['KS', 'KH', 'AD', 'AC']], landlord: 0, turn: 0 });
        return game;
    };

    it('持っていない札・出せない形は断る。断っても状態は変わらない', () => {
        const game = base();
        const before = snapshot(game);
        expect(play(game, 1, ['4S'])).toBe(false);            // 番ではない
        expect(play(game, 0, ['4S'])).toBe(false);            // 持っていない
        expect(play(game, 0, ['3S', '9C'])).toBe(false);      // 形ではない
        expect(play(game, 0, ['3S', '3S'])).toBe(false);
        expect(play(game, 0, [])).toBe(false);
        expect(pass(game, 0)).toBe(false);                    // 場がないときはパスできない
        expect(snapshot(game)).toBe(before);
        expect(game.lastError).not.toBe(null);
    });

    it('出した札は場に出て、次の人の番になる。強い札でないと続けられない', () => {
        const game = base();
        expect(play(game, 0, ['3S', '3H'])).toBe(true);
        expect(game.field).toMatchObject({ seat: 0, kind: 'pair', key: 0 });
        expect(game.turn).toBe(1);
        expect(play(game, 1, ['4S'])).toBe(false);            // 単騎では、ペアに続けられない
        expect(play(game, 1, ['4S', '4H'])).toBe(true);
        expect(game.turn).toBe(2);
        expect(game.players[0].hand).toEqual(['9C', '2D']);
        expect(game.played).toEqual(['3S', '3H', '4S', '4H']);
    });

    it('続けて2人がパスしたら場を流し、最後に出した人が始める', () => {
        const game = base();
        play(game, 0, ['9C']);
        expect(pass(game, 1)).toBe(true);
        expect(game.field).not.toBe(null);
        expect(game.turn).toBe(2);
        expect(pass(game, 2)).toBe(true);
        expect(game.field).toBe(null);
        expect(game.turn).toBe(0);
        expect(game.events.at(-1)).toMatchObject({ type: 'flush', leader: 0 });
    });

    it('パスしたあとでも、番が回れば出せる。途中で出されれば、パスは数え直す', () => {
        const game = base();
        play(game, 0, ['3S']);
        pass(game, 1);
        expect(play(game, 2, ['KS'])).toBe(true);             // 2人目が出したので、パスは数え直し
        expect(game.passes).toBe(0);
        expect(game.turn).toBe(0);
        expect(play(game, 0, ['2D'])).toBe(true);
        expect(play(game, 1, ['4S'])).toBe(false);
    });
});

describe('得点', () => {
    it('settleScore：基本の点 × 倍率。地主は2倍、農民は1倍ずつ', () => {
        expect(settleScore({ base: 3, landlordWon: true })).toEqual({ multiplier: 1, unit: 3, landlord: 6, farmer: -3 });
        expect(settleScore({ base: 2, bombs: 2, landlordWon: false })).toEqual({ multiplier: 4, unit: 8, landlord: -16, farmer: 8 });
        expect(settleScore({ base: 1, bombs: 1, spring: true, landlordWon: true })).toEqual({ multiplier: 4, unit: 4, landlord: 8, farmer: -4 });
    });

    const finish = (landlordWon, { bombs = 0, plays, base = 2 } = {}) => {
        const game = makeGame(1);
        if (landlordWon) setupPlay(game, { hands: [['3S'], ['4S', '5S'], ['6S', '7S']], landlord: 0, base, bombs, plays: plays ?? [3, 2, 2] });
        else setupPlay(game, { hands: [['3S', '9S'], ['4S'], ['6S', '7S']], landlord: 0, base, bombs, plays: plays ?? [3, 2, 2], turn: 1 });
        if (landlordWon) expect(play(game, 0, ['3S'])).toBe(true);
        else expect(play(game, 1, ['4S'])).toBe(true);
        return game;
    };

    it('地主が出し切れば地主の勝ち：地主 +4（2点×2）、農民 −2 ずつ', () => {
        const game = finish(true);
        expect(game.players.map(p => p.score)).toEqual([4, -2, -2]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ landlordWon: true, multiplier: 1, spring: false });
    });

    it('農民のどちらかが出し切れば農民の勝ち：農民 +2 ずつ、地主 −4。2人とも勝ち', () => {
        const game = finish(false);
        expect(game.players.map(p => p.score)).toEqual([-4, 2, 2]);
        expect(game.winners).toEqual([1, 2]);
    });

    it('爆弾・ロケットが出るたびに、2倍になる（だれが出しても）', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['3S', '5D'], ['6S', '6H', '6D', '6C', '8S'], ['7S', '7H', '7D', '7C', 'AS', BIG_JOKER, SMALL_JOKER]], landlord: 0, base: 1, plays: [3, 2, 2], turn: 1 });
        expect(play(game, 1, ['6S', '6H', '6D', '6C'])).toBe(true);
        expect(game.bombs).toBe(1);
        expect(play(game, 2, ['7S', '7H', '7D', '7C'])).toBe(true);
        expect(game.bombs).toBe(2);
        expect(game.publicState().multiplier).toBe(4);
        pass(game, 0);
        pass(game, 1);
        expect(play(game, 2, [SMALL_JOKER, BIG_JOKER])).toBe(true);
        expect(game.bombs).toBe(3);
        pass(game, 0);
        pass(game, 1);
        expect(play(game, 2, ['AS'])).toBe(true);
        expect(game.isOver()).toBe(true);
        // 農民の勝ち：基本1点 × 8倍
        expect(game.players.map(p => p.score)).toEqual([-16, 8, 8]);
    });

    it('春：農民が1度も出さずに地主が勝つと、さらに2倍', () => {
        const game = finish(true, { plays: [3, 0, 0], base: 1 });
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ spring: true, multiplier: 2 });
        expect(game.players.map(p => p.score)).toEqual([4, -2, -2]);
    });

    it('反春：地主が最初の1回しか出せないまま農民が勝つと、さらに2倍', () => {
        const game = finish(false, { plays: [1, 2, 2], base: 1 });
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ spring: true, multiplier: 2 });
        expect(game.players.map(p => p.score)).toEqual([-4, 2, 2]);
    });
});

describe('局と勝敗', () => {
    it('局数が終わるまで続き、点の合計がいちばん多い人が勝つ。局ごとに叫び始めが回る', () => {
        const game = makeGame(4, { rounds: 3 });
        const starters = [game.starter];
        for (let round = 1; round <= 3; round++) {
            expect(game.round).toBe(round);
            // 叫び始めの人が1点で地主になり、すぐ出し切れる状態にする
            const first = game.starter;
            bid(game, first, 1);
            bid(game, game.bidTurn, 0);
            bid(game, game.bidTurn, 0);
            expect(game.landlord).toBe(first);
            const hands = game.players.map(p => p.hand);
            setupPlay(game, { hands: [0, 1, 2].map(s => (s === first ? ['3S'] : hands[s].slice(0, 2))), landlord: first, base: 1, plays: [2, 1, 1] });
            expect(play(game, first, ['3S'])).toBe(true);
            if (round < 3) starters.push(game.starter);
        }
        expect(game.isOver()).toBe(true);
        expect(new Set(starters).size).toBe(3);                // 局ごとに叫び始めが回る
        const best = Math.max(...game.players.map(p => p.score));
        expect(game.winners).toEqual(game.players.filter(p => p.score === best).map(p => p.id));
    });

    it('人数は3人だけ', () => {
        expect(() => new Game(players().slice(0, 2), { seed: 1 })).toThrow();
        expect(() => new Game([...players(), { name: 'X' }], { seed: 1 })).toThrow();
    });
});

describe('記録からの再現', () => {
    it('同じシードは同じ配り、操作の記録から同じ状態に戻せる', () => {
        const a = makeGame(42, { rounds: 3, cpu: true });
        const b = makeGame(42, { rounds: 3, cpu: true });
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('ランダムに出した対戦を、記録から再現すると、同じ状態になる', () => {
        for (let seed = 1; seed <= 8; seed++) {
            const game = makeGame(seed, { rounds: 3 });
            let rng = seed;
            const next = () => { rng = (rng * 48271) % 2147483647; return rng / 2147483647; };
            for (let i = 0; i < 4000 && !game.isOver(); i++) {
                const seat = game.actors()[0];
                if (game.phase === 'bid') {
                    const choices = game.bidChoices();
                    expect(bid(game, seat, choices[Math.floor(next() * choices.length)])).toBe(true);
                    continue;
                }
                const plays = game.legalFor(seat);
                if (plays.length === 0 || (game.field && next() < 0.3)) expect(pass(game, seat), game.lastError).toBe(true);
                else expect(play(game, seat, plays[Math.floor(next() * plays.length)].cards), game.lastError).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            const copy = Game.replay(saved.players, saved.options, JSON.parse(JSON.stringify(saved.commands)));
            expect(snapshot(copy)).toBe(snapshot(game));
        }
    });

    it('通らない操作が混ざった記録は、再現できない（エラーにする）', () => {
        const game = makeGame(2);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 1, command: { type: 'bid', points: 1 } }])).toThrow();
    });
});
