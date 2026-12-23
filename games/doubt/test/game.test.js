import { describe, it, expect } from 'vitest';
import Game, { DECK, JOKER, RANKS, cardOrder, MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { answerTime, isOwnTimeout } from '../public/js/game-view.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, doubt, pass, passAll, snapshot } from './helpers.js';

const total = (game) => game.players.reduce((sum, p) => sum + p.hand.length, 0) + game.pile.length;

describe('配る', () => {
    it.each([[3], [4], [5]])('%i人：全部のカードを配りきり、手札は数字の順に並ぶ', (count) => {
        const game = makeGame(count, count);
        expect(total(game)).toBe(54);
        const all = game.players.flatMap(p => p.hand);
        expect(all.filter(c => c === JOKER).length).toBe(2);
        expect([...new Set(all)].length).toBe(53);
        game.players.forEach(p => {
            expect(p.hand.map(cardOrder)).toEqual([...p.hand.map(cardOrder)].sort((a, b) => a - b));
            expect(Math.abs(p.hand.length - 54 / count)).toBeLessThan(1);
        });
        expect(game.rank).toBe(0);
        expect(game.phase).toBe('play');
    });

    it('ジョーカーなしは52枚', () => {
        const game = makeGame(1, 4, 'off');
        expect(total(game)).toBe(52);
        expect(game.players.flatMap(p => p.hand)).not.toContain(JOKER);
        expect(new Set(game.players.flatMap(p => p.hand))).toEqual(new Set(DECK));
        expect(game.options.joker).toBe('off');
    });

    it('人数は3〜5人', () => {
        expect(MIN_PLAYERS).toBe(3);
        expect(MAX_PLAYERS).toBe(5);
        expect(() => makeGame(1, 2)).toThrow();
        expect(() => makeGame(1, 6)).toThrow();
    });

    it('最初に出す人はシードで決まり、同じシードなら同じ配り', () => {
        const a = makeGame(7, 4);
        const b = makeGame(7, 4);
        expect(a.players.map(p => p.hand)).toEqual(b.players.map(p => p.hand));
        expect(a.turn).toBe(b.turn);
        expect(new Set(Array.from({ length: 40 }, (_, i) => makeGame(i + 1, 4).turn)).size).toBe(4);
    });
});

describe('出す・ダウトする', () => {
    const base = () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['AS', 'AH', '5C', '9D'], ['2S', '3S', '4S'], ['6S', '7S', '8S']], turn: 0, rank: 0 });
        return game;
    };

    it('本当を出して、だれもダウトしなければ、場に残って次の人へ（数字も1つ進む）', () => {
        const game = base();
        expect(playCards(game, ['AS', 'AH'])).toBe(true);
        expect(game.phase).toBe('challenge');
        expect(game.pile).toEqual(['AS', 'AH']);
        expect(game.pending).toMatchObject({ seat: 0, rank: 0, count: 2 });
        expect(game.undecided()).toEqual([1, 2]);
        expect(pass(game, 1)).toBe(true);
        expect(game.phase).toBe('challenge');
        expect(pass(game, 2)).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
        expect(game.rank).toBe(1);
        expect(game.pile).toEqual(['AS', 'AH']);
        expect(game.players[0].hand).toEqual(['5C', '9D']);
    });

    it('うそにダウトすると、出した人が場を引き取る（手札は数字の順に並ぶ）', () => {
        const game = base();
        playCards(game, ['5C']);
        expect(doubt(game, 2)).toBe(true);
        expect(game.pile).toEqual([]);
        expect(game.players[0].hand).toEqual(['AS', 'AH', '5C', '9D']);
        expect(game.lastReveal).toMatchObject({ seat: 0, doubter: 2, truth: false, taker: 0 });
        expect(game.turn).toBe(1);
        expect(game.rank).toBe(1);
        expect(game.shown[0]).toEqual({ truth: 0, lie: 1, multiLie: 0, multiTruth: 0 });
    });

    it('本当にダウトすると、ダウトした人が場を引き取る', () => {
        const game = base();
        playCards(game, ['AS']);
        passAll(game); // 場に1枚
        playCards(game, ['2S']);
        expect(doubt(game, 0)).toBe(true);
        expect(game.pile).toEqual([]);
        expect(game.players[0].hand).toEqual(['AS', 'AH', '2S', '5C', '9D']);
        expect(game.lastReveal).toMatchObject({ truth: true, taker: 0 });
        expect(game.shown[1].truth).toBe(1);
        // 開いたカードは、引き取った人の手札に入ったと全員が知る
        expect(game.exposed[0]).toEqual(['2S']);
    });

    it('ジョーカーは何の数字にもなる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [[JOKER, 'AS', '9D'], ['2S', '3S'], ['6S', '7S']], turn: 0, rank: 5 });
        playCards(game, [JOKER]);
        doubt(game, 1);
        expect(game.lastReveal.truth).toBe(true);
        expect(game.players[1].hand).toContain(JOKER);
    });

    it('1枚でも違えばうそ（ジョーカーが混じっていても）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [[JOKER, '5S', '9D'], ['2S', '3S'], ['6S', '7S']], turn: 0, rank: 4 });
        playCards(game, [JOKER, '5S', '9D']);
        doubt(game, 1);
        expect(game.lastReveal.truth).toBe(false);
        expect(game.lastReveal.taker).toBe(0);
        expect(game.exposed[0].sort()).toEqual(['5S', '9D', JOKER].sort());
    });

    it('先に宣言した人が有効：あとの人のダウトや、返事をした人のダウトは断る', () => {
        const game = base();
        playCards(game, ['5C']);
        pass(game, 1);
        expect(doubt(game, 1)).toBe(false);
        expect(game.lastError).toBe('もう返事をしています');
        expect(doubt(game, 0)).toBe(false);
        expect(game.lastError).toContain('自分が出した');
        expect(doubt(game, 2)).toBe(true);
        expect(doubt(game, 1)).toBe(false); // もう手番に移っている
        expect(game.phase).toBe('play');
    });

    it('数字は A から K まで進み、K の次は A に戻る', () => {
        const game = makeGame(3, 3);
        const seen = [];
        for (let i = 0; i < 14; i++) {
            seen.push(game.rank);
            const hand = game.players[game.turn].hand;
            playCards(game, [hand[0]]);
            passAll(game);
            if (game.isOver()) break;
        }
        expect(seen.slice(0, 14)).toEqual([...RANKS.keys(), 0].slice(0, seen.length));
    });

    it('不正な出し方は断り、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        [[0, []], [0, [0, 1, 2, 3, 0]], [0, [0, 0]], [0, [9]], [0, [-1]], [0, [1.5]], [0, 'x'], [1, [0]], [9, [0]]].forEach(([seat, indices]) => {
            expect(game.applyCommand(seat, { type: 'play', indices })).toBe(false);
        });
        expect(game.applyCommand(0, { type: 'doubt' })).toBe(false); // 出す前にダウトはできない
        expect(game.applyCommand(0, { type: 'timeout', seats: [1] })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
        // 4枚まで
        expect(game.applyCommand(0, { type: 'play', indices: [0, 1, 2, 3] })).toBe(true);
    });

    it('5枚は出せない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['AS', 'AH', 'AD', 'AC', JOKER, '9D'], ['2S'], ['3S']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', indices: [0, 1, 2, 3, 4] })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', indices: [0, 1, 2, 3] })).toBe(true);
    });

    it('出した人は、返事を待つあいだ次の操作ができない', () => {
        const game = base();
        playCards(game, ['5C']);
        expect(game.applyCommand(0, { type: 'play', indices: [0] })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', indices: [0] })).toBe(false);
    });
});

describe('勝ち', () => {
    const last = () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D'], ['2S', '3S'], ['6S', '7S']], turn: 0, rank: 8 });
        return game;
    };

    it('最後のカードをだれもダウトしなければ、勝ち', () => {
        const game = last();
        playCards(game, ['9D']);
        passAll(game);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.winners).toEqual([0]);
    });

    it('最後のカードへのダウトが外れたら（本当だったら）、勝ち。ダウトした人が引き取る', () => {
        const game = last();
        playCards(game, ['9D']);
        doubt(game, 1);
        expect(game.winner).toBe(0);
        expect(game.players[1].hand).toEqual(['2S', '3S', '9D']);
        expect(game.applyCommand(1, { type: 'doubt' })).toBe(false);
    });

    it('最後のカードがうそでダウトされたら、引き取って続く', () => {
        const game = last();
        game.rank = 0;
        playCards(game, ['9D']);
        doubt(game, 2);
        expect(game.isOver()).toBe(false);
        expect(game.players[0].hand).toEqual(['9D']);
        expect(game.phase).toBe('play');
    });

    it('終わったあとは操作できない', () => {
        const game = last();
        playCards(game, ['9D']);
        passAll(game);
        expect(game.applyCommand(1, { type: 'play', indices: [0] })).toBe(false);
        expect(game.lastError).toBe('ゲームは終わっています');
    });
});

describe('時間切れ（timeout）', () => {
    const waiting = () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D' }], { seed: 1 });
        setup(game, { hands: [['AS', '5C'], ['2S', '3S'], ['6S', '7S'], ['8S', '9S']], turn: 0 });
        playCards(game, ['AS'], 1000);
        return game;
    };

    it('出した時刻から、選べる時間の終わりが決まる', () => {
        const game = waiting();
        expect(game.challengeEndsAt).toBe(1000 + game.options.challengeMs);
        expect(playCards(makeGame(2, 3), ['AS'])).toBeDefined();
        const local = makeGame(1, 3);
        setup(local, { hands: [['AS'], ['2S'], ['3S']], turn: 0 });
        playCards(local, ['AS']);
        expect(local.challengeEndsAt).toBe(null);
    });

    it('返事をしていない人（CPU でない席）を「しない」にする。CPU は残る', () => {
        const game = waiting();
        expect(game.waitingHumans()).toEqual([1, 3]);
        pass(game, 3);
        expect(game.waitingHumans()).toEqual([1]);
        expect(game.applyCommand(null, { type: 'timeout', seats: [1] })).toBe(true);
        expect(game.phase).toBe('challenge');
        expect(game.undecided()).toEqual([2]); // CPU の返事がまだ
        expect(game.commands.at(-1)).toEqual({ playerId: null, command: { type: 'timeout', seats: [1] } });
    });

    it('全員が「しない」になれば、そのまま次へ', () => {
        const game = waiting();
        pass(game, 2);
        expect(game.applyCommand(null, { type: 'timeout', seats: [1, 3] })).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
    });

    it('返事をした人・出した人・席の指定の誤りは断る。参加者は送れない', () => {
        const game = waiting();
        pass(game, 1);
        const before = snapshot(game);
        [[null, { type: 'timeout', seats: [1] }], [null, { type: 'timeout', seats: [0] }], [null, { type: 'timeout', seats: [] }],
            [null, { type: 'timeout' }], [null, { type: 'timeout', seats: [3, 3] }], [0, { type: 'timeout', seats: [3] }]]
            .forEach(([seat, command]) => expect(game.applyCommand(seat, command)).toBe(false));
        expect(snapshot(game)).toBe(before);
    });

    it('出す番のときの timeout は断る', () => {
        const game = makeGame(1, 3);
        expect(game.applyCommand(null, { type: 'timeout', seats: [1] })).toBe(false);
    });
});

describe('記録からの再現', () => {
    const play = (game, steps) => {
        for (let i = 0; i < steps && !game.isOver(); i++) {
            if (game.phase === 'play') {
                const hand = game.players[game.turn].hand;
                const at = game.rank === 0 ? 5000 + i : null;
                game.applyCommand(game.turn, { type: 'play', indices: [(i * 7) % hand.length], at });
            } else if (i % 3 === 0) {
                game.applyCommand(game.undecided()[0], { type: 'doubt' });
            } else if (i % 5 === 0 && game.waitingHumans().length > 0) {
                game.applyCommand(null, { type: 'timeout', seats: game.waitingHumans() });
            } else {
                game.undecided().forEach(seat => game.applyCommand(seat, { type: 'pass' }));
            }
        }
    };

    it('同じ記録から、同じ状態に戻る（時間切れと、時刻付きの出し方を含む）', () => {
        const game = makeGame(11, 4);
        play(game, 120);
        expect(game.commands.some(c => c.command.type === 'timeout')).toBe(true);
        expect(game.commands.some(c => c.command.at !== null && c.command.type === 'play')).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('人が CPU に替わっていても、記録は再現できる', () => {
        const game = makeGame(11, 4);
        play(game, 80);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        saved.players[1].isCPU = true;
        saved.players[2].isCPU = true;
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.commands).toEqual(game.commands);
        expect(again.pile).toEqual(game.pile);
        expect(again.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
    });

    it('余計な項目は記録しない。at は数でなければ null', () => {
        const game = makeGame(3, 3);
        game.applyCommand(game.turn, { type: 'play', indices: [0], at: 'x', extra: 'y'.repeat(50) });
        expect(game.commands[0].command).toEqual({ type: 'play', indices: [0], at: null });
    });

    it('記録がおかしければ、再現で例外', () => {
        const game = makeGame(3, 3);
        expect(() => Game.replay(game.persist().players, game.persist().options, [{ playerId: 0, command: { type: 'doubt' } }])).toThrow();
    });
});

describe('ビュー（見えてよい情報だけ）', () => {
    const view = (game, seat) => createGameView(game, seat);

    it('出したカードの中身は、ダウトで開くまで、出した人以外のビューのどこにも入らない', () => {
        const game = makeGame(1, 3);
        const claimant = game.turn;
        const chosen = game.players[claimant].hand.filter(c => c !== JOKER).slice(0, 2);
        playCards(game, chosen);
        game.players.map(p => p.id).concat([null]).forEach(seat => {
            const text = JSON.stringify(view(game, seat));
            if (seat !== claimant) chosen.forEach(card => expect(text.includes(`"${card}"`), `${seat} に ${card}`).toBe(false));
            expect(text).not.toContain('seed');
            expect(JSON.parse(text).pileCount).toBe(2);
            expect(JSON.parse(text).pending).toEqual({ seat: claimant, rank: 0, count: 2 });
        });
        // 出した人にも、場の中身は入らない（手札から減った分のほかに、場の欄はない）
        expect(view(game, claimant).hand).not.toEqual(expect.arrayContaining(chosen));
        doubt(game, (claimant + 1) % 3);
        expect(JSON.stringify(view(game, (claimant + 2) % 3))).toContain(`"${chosen[0]}"`); // 開いたので全員に見える
    });

    it('手札は本人の分だけ。観戦者には入らない', () => {
        const game = makeGame(5, 4);
        game.players.forEach(p => {
            const mine = view(game, p.id);
            expect(mine.hand).toEqual(p.hand);
            expect(mine.you).toBe(p.id);
            const text = JSON.stringify(mine);
            game.players.filter(q => q.id !== p.id).flatMap(q => q.hand).filter(c => !p.hand.includes(c)).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        });
        const spectator = view(game, null);
        expect(spectator.hand).toEqual([]);
        expect(spectator.you).toBe(null);
        expect(spectator.events.every(e => e.hand.length === 0)).toBe(true);
    });

    it('イベントの手札も、本人の分だけ', () => {
        const game = makeGame(5, 3);
        const mine = view(game, 1).events[0];
        expect(mine.hand).toEqual(game.players[1].hand);
        expect(mine.hands).toBeUndefined();
    });

    it('JSON にしても変わらない', () => {
        const game = makeGame(5, 3);
        playCards(game, [game.players[game.turn].hand[0]]);
        const v = view(game, 0);
        expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    });
});

describe('ダウトを選ぶ残り時間と、時間切れの知らせ', () => {
    const view = { challengeMs: 6000, challengeEndsAt: 10000 };

    it('端末の中の対局は満額、オンラインはサーバーの締め切りの残り', () => {
        expect(answerTime(view)).toEqual({ ms: 6000, from: 1 });
        expect(answerTime(view, 5500)).toEqual({ ms: 4500, from: 0.75 });
        expect(answerTime(view, 12000)).toEqual({ ms: 0, from: 0 });
        expect(answerTime(view, 0)).toEqual({ ms: 6000, from: 1 });
        expect(answerTime({ challengeMs: 6000, challengeEndsAt: null }, 5000)).toEqual({ ms: 6000, from: 1 });
    });

    it('自分の時間切れだけを知らせる', () => {
        expect(isOwnTimeout({ type: 'answer', seat: 0, timeout: true }, 0)).toBe(true);
        expect(isOwnTimeout({ type: 'answer', seat: 1, timeout: true }, 0)).toBe(false);
        expect(isOwnTimeout({ type: 'answer', seat: 0 }, 0)).toBe(false);
    });
});
