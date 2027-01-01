import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, chooseCpuCommand, isCpuTurn, simpleCommands, normalizeLevel, decide, PROFILES, SEARCH } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { players, snapshot, pick } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

function playAll(game, limit = 20000, search = undefined) {
    let steps = 0;
    while (!game.isOver() && steps++ < limit) {
        const before = game.commands.length;
        runCpuStep(game, game.current, undefined, search);
        if (game.commands.length === before) break;
    }
    return game;
}

describe('CPU', () => {
    it('CPU だけの試合が、人数とシードを変えても最後まで進む', () => {
        // 勝率は見ないので、つよいの試し打ちを減らして時間を抑える
        const light = { ...SEARCH, steps: 500 };
        for (let n = 2; n <= 4; n++) {
            for (let seed = 1; seed <= 12; seed++) {
                const level = ['easy', 'normal', 'strong'][seed % 3];
                const game = playAll(new Game(players(n, true).map(p => ({ ...p, cpuLevel: level })), { seed }), undefined, light);
                expect(game.isOver(), `${n}人・シード${seed}`).toBe(true);
                expect(game.winners.length).toBe(1);
                if (game.endReason === 'target') expect(Math.max(...game.players.map(p => p.score))).toBeGreaterThanOrEqual(game.target);
            }
        }
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal']);
    });

    it('やさしい < ふつう：固定シードの2人戦で、ふつうがやさしいに大きく勝ち越す', () => {
        const r = runMatches({ games: 40, count: 2, profiles: ['easy', 'normal'], seedBase: 50 });
        expect(r.stuck).toBe(0);
        expect(r.wins[1] / r.finished).toBeGreaterThan(0.9);
    });

    it('ふつう < つよい：固定シードの2人戦で、つよいがふつうに勝ち越す', () => {
        // つよいは1手に時間をかけるので、局数は少なめ（同じシードなら結果は同じ）
        const r = runMatches({ games: 8, count: 2, profiles: ['strong', 'normal'], seedBase: 300 });
        expect(r.stuck).toBe(0);
        expect(r.wins[0] / r.finished).toBeGreaterThan(0.6);
    });

    it('つよいは、ほかの人の手札・山札と捨て札の下の並び・ゲームの乱数が変わっても、同じ手を選ぶ', () => {
        const game = new Game(players(2, true).map(p => ({ ...p, cpuLevel: 'strong' })), { seed: 12 });
        for (let step = 0; step < 60 && !game.isOver(); step++) {
            const seat = game.current;
            const other = Game.replay(game.persist().players, game.options, game.persist().commands);
            const opp = other.players[1 - seat];
            const shown = other.protectedSeats().includes(1 - seat);
            if (!shown && opp.hand.length && other.deck.length) [opp.hand[0], other.deck[0]] = [other.deck[0], opp.hand[0]];
            other.deck.reverse();
            other.random = () => 0.5;
            const command = chooseCpuCommand(game, seat);
            expect(chooseCpuCommand(other, seat)).toEqual(command);
            runCpuStep(game, seat);
        }
    });

    it('同じ場面では同じ手を選び、記録から同じ試合を再現できる', () => {
        const a = playAll(new Game(players(3, true), { seed: 21 }));
        const b = playAll(new Game(players(3, true), { seed: 21 }));
        expect(snapshot(a)).toBe(snapshot(b));
        const saved = a.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(a));
    });

    it('人がいるときは、ラウンドの結果を CPU が進めない', () => {
        const game = new Game(players(2), { seed: 2 });
        game.phase = 'roundEnd';
        expect(isCpuTurn(game)).toBe(false);
        game.players[0].isCPU = true;
        expect(isCpuTurn(game)).toBe(true);
    });

    it('出せる2枚組は出し、7点以上で決めた点に届けばラウンドを終える', () => {
        const game = new Game(players(2, true), { seed: 4, startPlayer: 0 });
        game.phase = 'play';
        // 貝4枚とカニ2枚：カニの組を出してから、ストップかラストチャンス
        const hand = pick('shell', 'shell', 'shell', 'shell', 'crab', 'crab');
        game.players[0].hand = hand;
        game.deck = game.deck.filter(id => !hand.includes(id));
        game.discards = game.discards.map(p => p.filter(id => !hand.includes(id)));
        expect(chooseCpuCommand(game, 0)).toMatchObject({ type: 'duo', cards: hand.slice(4) });
        game.applyCommand(0, chooseCpuCommand(game, 0));
        if (game.phase === 'crab') {
            while (game.phase === 'crab') game.applyCommand(0, chooseCpuCommand(game, 0));
        }
        game.players[0].cpuLevel = 'strong';
        const call = chooseCpuCommand(game, 0);
        expect(['stop', 'lastChance', 'endTurn']).toContain(call.type);
    });

    it('ランダムな操作で長く回しても、カードの枚数が変わらない（ファズ）', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const random = createRandom(seed);
            const game = new Game(players(2 + (seed % 3)), { seed });
            for (let i = 0; i < 600 && !game.isOver(); i++) {
                const seat = game.phase === 'roundEnd' ? 0 : game.current;
                const options = [...simpleCommands(game, seat), { type: 'duo', cards: game.players[seat].hand.slice(0, 2) }];
                const command = options[Math.floor(random() * options.length)];
                if (!game.applyCommand(seat, command)) runCpuStep(game, seat);
                const total = game.deck.length + game.drawn.length + game.discards.flat().length
                    + game.players.reduce((s, p) => s + p.hand.length + p.duos.flat().length, 0);
                expect(total).toBe(58);
            }
        }
    });
});

describe('やさしい CPU の、残りを置く山', () => {
    it('片方の山が空なら、空の山に置く', () => {
        for (const [empty, roll] of [[0, 0.99], [1, 0.2]]) {
            const game = new Game([{ name: 'A', isCPU: true, cpuLevel: 'easy' }, { name: 'B', isCPU: true }], { seed: 1, startPlayer: 0 });
            game.applyCommand(0, { type: 'drawDeck' });
            game.discards[empty] = [];
            const command = decide(createGameView(game, 0), 0, () => roll, PROFILES.easy);
            expect(command.pile).toBe(empty);
            expect(game.applyCommand(0, command)).toBe(true);
        }
    });
});
