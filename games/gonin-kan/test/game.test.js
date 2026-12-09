import { describe, it, expect } from 'vitest';
import Game, {
    PLAYERS, DECK, JOKER, SUITS, FACES_TOTAL, WIN_FACES, TRUMP_CYCLE, REMOVED,
    isFace, facesIn, legalCards, trickWinner, leadSuitOf, trumpOfRound, leaderOfRound, normalizeRules, normalizeRounds, sortCards
} from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, setupPlay, playCards, snapshot, players } from './helpers.js';

// 全員 CPU で最後まで進める
function finish(game, profile = PROFILES.normal) {
    for (let i = 0; i < 5000 && !game.isOver(); i++) {
        if (!runCpuStep(game, cpuActors({ ...game, actors: () => game.actors(), players: game.players.map(p => ({ ...p, isCPU: true })) })[0], profile)) break;
    }
    return game;
}

describe('札と配り方', () => {
    it('クラブ・ダイヤ・ハートの2を抜いた49枚に、ジョーカーを足した50枚', () => {
        expect(DECK.length).toBe(50);
        expect(new Set(DECK).size).toBe(50);
        REMOVED.forEach(c => expect(DECK).not.toContain(c));
        expect(DECK).toContain('2S');
        expect(DECK).toContain(JOKER);
    });

    it('点札は10・J・Q・K の16枚（A とジョーカーは数えない）', () => {
        expect(DECK.filter(isFace).length).toBe(FACES_TOTAL);
        expect(isFace('AS')).toBe(false);
        expect(isFace(JOKER)).toBe(false);
        expect(isFace('TD')).toBe(true);
        expect(facesIn(['TD', 'AS', JOKER, 'KC'])).toBe(2);
    });

    it('5人に10枚ずつ配り、残りの札はない', () => {
        const game = makeGame(1);
        expect(game.players.map(p => p.hand.length)).toEqual([10, 10, 10, 10, 10]);
        const all = game.players.flatMap(p => p.hand);
        expect(new Set(all).size).toBe(50);
    });

    it('人数が5人でなければ作れない', () => {
        expect(() => new Game(players().slice(0, 4))).toThrow();
    });

    it('関係は、切り札のエースの持ち主とジョーカーの持ち主（別の2人）', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = makeGame(seed);
            const ace = game.players.find(p => p.hand.includes(game.trumpAce)).id;
            const joker = game.players.find(p => p.hand.includes(JOKER)).id;
            expect(ace).not.toBe(joker);
            expect([...game.kankei].sort()).toEqual([ace, joker].sort());
        }
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(makeGame(7).players.map(p => p.hand)).toEqual(makeGame(7).players.map(p => p.hand));
    });

    it('切り札は、クラブ・ダイヤ・ハートの順に回り、始める席も回る', () => {
        expect(TRUMP_CYCLE).toEqual(['C', 'D', 'H']);
        expect([1, 2, 3, 4].map(trumpOfRound)).toEqual(['C', 'D', 'H', 'C']);
        expect([1, 2, 6].map(leaderOfRound)).toEqual([0, 1, 0]);
    });

    it('設定の正規化', () => {
        expect(normalizeRounds(6)).toBe(6);
        expect(normalizeRounds('6')).toBe(6);
        expect(normalizeRounds(5)).toBe(3);
        expect(normalizeRules({})).toEqual({ open: false });
        expect(normalizeRules({ open: 'on' })).toEqual({ open: true });
    });
});

describe('出せる札', () => {
    it('最初のマークを持っていれば、それを出す。なければ何でも出せる', () => {
        const hand = ['3D', 'KD', '9S', '5C', '4H'];
        expect(legalCards(hand, [{ seat: 0, card: '7D' }]).sort()).toEqual(['3D', 'KD']);
        expect(legalCards(['9S', '5C'], [{ seat: 0, card: '7D' }]).sort()).toEqual(['5C', '9S']);
    });

    it('ジョーカーは、最初のマークがあっても出せる', () => {
        expect(legalCards(['3D', JOKER, '9S', '5C', '4H', '2S', '6S'], [{ seat: 0, card: '7D' }])).toContain(JOKER);
    });

    it('最初のトリックは、ジョーカーで始められない（10枚の手札で始めるとき）', () => {
        const hand = [JOKER, '3D', 'KD', '9S', '5C', '4H', '2S', '6S', '8S', '7C'];
        expect(legalCards(hand, [])).not.toContain(JOKER);
        expect(legalCards(hand.slice(0, 9), [])).toContain(JOKER);
    });

    it('ジョーカーを持ったまま9回目（手札2枚）になったら、ジョーカーを出す', () => {
        expect(legalCards([JOKER, '3D'], [])).toEqual([JOKER]);
        expect(legalCards([JOKER, '3D'], [{ seat: 0, card: '7D' }])).toEqual([JOKER]);
    });
});

describe('トリックを取る人', () => {
    const ctx = { trump: 'H' };
    it('ジョーカーが一番強い', () => {
        expect(trickWinner([{ seat: 0, card: 'AH' }, { seat: 1, card: JOKER }, { seat: 2, card: 'KH' }], ctx)).toBe(1);
    });
    it('切り札が、最初のマークより強い（切り札同士は大きい方）', () => {
        expect(trickWinner([{ seat: 0, card: 'AD' }, { seat: 1, card: '3H' }, { seat: 2, card: '9H' }, { seat: 3, card: 'KD' }], ctx)).toBe(2);
    });
    it('切り札がなければ、最初のマークで一番大きい札（A が最強）。別のマークは負ける', () => {
        expect(trickWinner([{ seat: 0, card: '9D' }, { seat: 1, card: 'AS' }, { seat: 2, card: 'AD' }, { seat: 3, card: 'KD' }], ctx)).toBe(2);
    });
    it('ジョーカーで始めたときは、選んだマークが最初のマーク', () => {
        const trick = [{ seat: 0, card: JOKER, suit: 'S' }, { seat: 1, card: '5S' }];
        expect(leadSuitOf(trick)).toBe('S');
        expect(trickWinner(trick, ctx)).toBe(0);
    });
});

describe('操作の受け付け', () => {
    const hands = [
        ['AH', '3D', 'KD', '9S', '5C'], [JOKER, '4D', '8S', '7C', '6C'], ['2S', 'TD', 'JS', 'QC', '3C'], ['4H', '5D', 'QS', 'KC', '8C'], ['TH', '6D', '3S', 'JC', '9C']
    ];

    it('手番でない人・持っていない札・マークを守らない札は断り、状態を変えない', () => {
        const game = makeGame(1);
        setupPlay(game, { hands, turn: 0, trickNo: 6 });
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: JOKER })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: 'AS' })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
        game.applyCommand(0, { type: 'play', card: '3D' });
        const mid = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: '8S' })).toBe(false); // ダイヤがあるので出せない
        expect(game.lastError).toContain('ダイヤ');
        expect(snapshot(game)).toBe(mid);
    });

    it('最初のトリックでジョーカーは出せず、9回目まで持つと、ジョーカーしか出せない', () => {
        const game = makeGame(2);
        const seat = game.players.findIndex(p => p.hand.includes(JOKER));
        game.turn = seat;
        game.trick = [];
        expect(game.applyCommand(seat, { type: 'play', card: JOKER, suit: 'S' })).toBe(false);
        expect(game.lastError).toContain('最初のトリック');
        const g2 = makeGame(3);
        setupPlay(g2, { hands: [[JOKER, '3D'], ['4D'], ['5D'], ['6D'], ['7D']], turn: 0, trickNo: 9 });
        expect(g2.applyCommand(0, { type: 'play', card: '3D' })).toBe(false);
        expect(g2.lastError).toContain('9回目');
    });

    it('ジョーカーで始めるときは、出させるマークが要る。記録するのは、そのときだけ', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [[JOKER, '3D', 'KD'], ['4D'], ['5D'], ['6D'], ['7D']].map(h => h), turn: 0, trickNo: 8 });
        expect(game.applyCommand(0, { type: 'play', card: JOKER })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: JOKER, suit: 'X' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: JOKER, suit: 'D', extra: 'x' })).toBe(true);
        expect(game.commands.at(-1).command).toEqual({ type: 'play', card: JOKER, suit: 'D' });
        game.applyCommand(1, { type: 'play', card: '4D', suit: 'S' });
        expect(game.commands.at(-1).command).toEqual({ type: 'play', card: '4D' });
    });
});

describe('関係がわかる', () => {
    it('ジョーカーか切り札のエースを出した人が、関係だとわかる。ほかの札では、わからない', () => {
        const game = makeGame(1);
        const hands = [['AH', '3D', 'KD', '9S', '5C'], ['4D', '8S', '7C', '6C', 'JH'], [JOKER, 'TD', 'JS', 'QC', '3C'], ['5D', 'QS', 'KC', '8C', 'TH'], ['6D', '3S', 'JC', '9C', '2S']];
        setupPlay(game, { hands, kankei: [0, 2], turn: 0, trickNo: 6 });
        playCards(game, ['AH']); // 切り札 H のエース
        expect(game.revealed).toEqual([0]);
        playCards(game, ['JH']);
        expect(game.revealed).toEqual([0]);
        expect(game.events.filter(e => e.type === 'reveal').map(e => e.seat)).toEqual([0]);
    });

    it('「関係を公開」なら、配ったときから2人が見える', () => {
        const game = makeGame(1, { rules: { open: true } });
        expect([...game.revealed].sort()).toEqual([...game.kankei].sort());
        expect(makeGame(1).revealed).toEqual([]);
    });
});

describe('ラウンドの得点', () => {
    // 1トリックだけ残した状態を作る（関係が取る点札の数を決めるため、各人の faces を先に入れる）
    function lastTrick({ faces, kankei = [0, 1] }) {
        const game = makeGame(1, { rounds: 3 });
        const hands = [['3D'], ['4D'], ['5D'], ['6D'], ['7D']];
        setupPlay(game, { hands, kankei, turn: 0, trickNo: 10 });
        faces.forEach((f, seat) => { game.players[seat].faces = f; });
        return game;
    }

    it('関係が9枚以上で勝ち：関係 +3・無関係 −2', () => {
        const game = lastTrick({ faces: [5, 4, 3, 2, 2] });
        playCards(game, ['3D', '4D', '5D', '6D', '7D']); // 7D を出した席4が取る（2枚のまま）
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end.side).toBe(9);
        expect(end.win).toBe(true);
        expect(end.added).toEqual([3, 3, -2, -2, -2]);
    });

    it('関係が8枚以下で負け：関係 −3・無関係 +2', () => {
        const game = lastTrick({ faces: [4, 4, 4, 2, 2] });
        playCards(game, ['3D', '4D', '5D', '6D', '7D']);
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end.win).toBe(false);
        expect(end.added).toEqual([-3, -3, 2, 2, 2]);
    });

    it('スコンク（無関係が0枚）：関係 +6・無関係 −4', () => {
        const game = lastTrick({ faces: [8, 8, 0, 0, 0] });
        playCards(game, ['3D', '4D', '5D', '6D', '7D']);
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end.skunk).toBe(true);
        expect(end.added).toEqual([6, 6, -4, -4, -4]);
    });

    it('逆スコンク（関係が0枚）：関係 −12・無関係 +8', () => {
        const game = lastTrick({ faces: [0, 0, 6, 5, 5] });
        playCards(game, ['3D', '4D', '5D', '6D', '7D']);
        const end = game.events.findLast(e => e.type === 'roundEnd');
        expect(end.reverse).toBe(true);
        expect(end.added).toEqual([-12, -12, 8, 8, 8]);
    });

    it('点は、決めた回数のあいだ足され、最後に合計が一番多い人が勝つ', () => {
        const game = makeGame(11, { rounds: 3 });
        finish(game);
        expect(game.isOver()).toBe(true);
        const ends = game.events.filter(e => e.type === 'roundEnd');
        expect(ends.length).toBe(3);
        expect(ends.map(e => e.trump)).toEqual(['C', 'D', 'H']);
        const total = game.players.map((_, i) => ends.reduce((s, e) => s + e.added[i], 0));
        expect(game.players.map(p => p.score)).toEqual(total);
        expect(game.players.reduce((s, p) => s + p.score, 0)).toBe(0);
        const best = Math.max(...total);
        expect(game.winners).toEqual(total.map((t, i) => (t === best ? i : -1)).filter(i => i >= 0));
        expect(game.winners.length).toBeGreaterThan(0);
    });
});

describe('ゲームの通し', () => {
    it.each([1, 2, 3, 4, 5])('最後まで進み、50枚の点札を数え違えない（シード %i）', (seed) => {
        const game = finish(makeGame(seed, { rounds: 6 }), PROFILES.strong);
        expect(game.isOver()).toBe(true);
        game.events.filter(e => e.type === 'roundEnd').forEach(e => {
            expect(e.faces.reduce((s, v) => s + v, 0)).toBe(FACES_TOTAL);
            expect(e.faces[e.kankei[0]] + e.faces[e.kankei[1]]).toBe(e.side);
        });
        expect(game.commands.length).toBe(6 * 50);
    });

    it('終わったあとの操作は断る', () => {
        const game = finish(makeGame(1));
        expect(game.applyCommand(0, { type: 'play', card: 'AS' })).toBe(false);
    });

    it('sortCards はジョーカーが最初', () => {
        expect(sortCards(['2S', JOKER, 'AH'])[0]).toBe(JOKER);
        expect(SUITS.length).toBe(4);
        expect(PLAYERS).toBe(5);
        expect(WIN_FACES).toBe(9);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを作り直せる', () => {
        const game = makeGame(21, { rounds: 3 });
        for (let i = 0; i < 80 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            runCpuStep(game, seat, PROFILES.normal);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('通らない記録は、再現のときにエラーになる', () => {
        const game = makeGame(1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 3, command: { type: 'play', card: 'AS' } }])).toThrow();
    });
});
