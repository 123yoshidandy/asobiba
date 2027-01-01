import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, chooseCommand, imagine, roleGuesses, suspicions, hostilities, normalizeLevel, LEVELS } from '../public/js/cpu-player.js';
import { cpus, setupGame, cardOf, snapshot } from './helpers.js';

function playOut(game, levelOf = () => 'normal', limit = 3000) {
    let steps = 0;
    while (!game.isOver()) {
        const seat = game.actors().find(s => game.players[s].isCPU);
        expect(runCpuStep(game, levelOf(seat))).toBe(true);
        if (++steps > limit) throw new Error('終わらない');
    }
    return steps;
}

describe('CPU', () => {
    it('CPU だけの試合が、4〜6 人・両方のルール・強さを変えても最後まで進み、記録から再現できる', () => {
        for (const mode of ['basic', 'expert']) {
            for (let n = 4; n <= 6; n++) {
                for (let seed = 1; seed <= 6; seed++) {
                    const game = new Game(cpus(n), { seed: seed * 31 + n, mode });
                    // つよいは試し打ちで時間がかかるので、混ぜるのは1局だけ
                    const levels = seed === 1 ? ['easy', 'normal', 'strong'] : ['easy', 'normal', 'normal'];
                    playOut(game, seat => levels[(seat + seed) % 3]);
                    expect(['gym', 'challenger', 'rocket']).toContain(game.winnerSide);
                    expect(snapshot(Game.replay(cpus(n), game.options, game.commands))).toBe(snapshot(game));
                }
            }
        }
    });

    it('ほかの人の手札をのぞかない（ビューが同じなら、隠れた手札が違っても同じ手）', () => {
        const mons = ['rhydon', 'golduck', 'slowbro', 'starmie'];
        const a = setupGame({ mons, hands: ['kurae potion', 'yokete yokete', 'kurae', 'nugget'] });
        const b = setupGame({ mons, hands: ['kurae potion', 'kurae mewtwo', 'potion', 'yokete'] });
        expect(JSON.stringify(createGameView(a, 0))).toBe(JSON.stringify(createGameView(b, 0)));
        for (const level of ['normal', 'easy', 'strong']) expect(chooseCommand(createGameView(a, 0), level)).toEqual(chooseCommand(createGameView(b, 0), level));
    });

    it('つよいは、隠れた役割・手札・山札の並びを変えても同じ手を選ぶ。試し打ちの対局は、見えている枚数と合う', () => {
        const game = new Game(cpus(5), { seed: 12 });
        let checked = 0;
        for (let k = 0; k < 400 && !game.isOver() && checked < 8; k++) {
            const seat = game.actors()[0];
            if (game.phase === 'play' && !game.prompt) {
                checked++;
                const view = createGameView(game, seat);
                const other = Game.replay(cpus(5), game.options, game.commands);
                const hidden = other.players.filter(p => p.id !== seat && p.alive && p.role !== 'leader');
                const roles = hidden.map(p => p.role).reverse();
                hidden.forEach((p, i) => { p.role = roles[i]; });
                const rest = other.players.filter(p => p.id !== seat);
                const cards = [...other.deck, ...other.discard, ...rest.flatMap(p => p.hand)].reverse();
                rest.forEach(p => { p.hand = cards.splice(0, p.hand.length); });
                other.deck = cards.splice(0, other.deck.length);
                other.discard = cards;
                other.random = () => 0.5;
                expect(chooseCommand(createGameView(other, seat), 'strong')).toEqual(chooseCommand(view, 'strong'));
                const sim = imagine(view, roleGuesses(view, 'strong', 1), 1);
                expect([sim.deck.length, sim.discard.length]).toEqual([view.deckCount, view.discardCount]);
                expect(sim.players.map(p => p.hand.length)).toEqual(view.players.map(p => p.handCount));
                expect(sim.players.map(p => p.role).sort()).toEqual(game.players.map(p => p.role).sort());
            }
            expect(runCpuStep(game, 'normal')).toBe(true);
        }
        expect(checked).toBeGreaterThan(0);
    });

    it('眠っているときは「よけて！」を選ばず、フリーザーの守りで防ぐ（全体イベント）', () => {
        for (const level of ['normal', 'strong']) {
            const game = setupGame({ mons: ['rhydon', 'golduck', 'slowbro', 'starmie'], hands: ['mewtwo', 'yokete articuno', '', ''] });
            game.mon(1).status = 'sleep';
            game.applyCommand(0, { type: 'play', card: cardOf(game, 0, 'mewtwo') });
            expect(game.prompt).toMatchObject({ kind: 'dodge', seat: 1 });
            const command = chooseCommand(createGameView(game, 1), level, () => 0.99);
            expect(command).toEqual({ type: 'respond', choice: 'articuno' });
            expect(game.applyCommand(1, command)).toBe(true);
        }
    });

    it('無作為に選ぶときも、眠っていれば「よけて！」を選ばない（やさしい、ふつうの気まぐれな手）', () => {
        const game = setupGame({ mons: ['rhydon', 'golduck', 'slowbro', 'starmie'], hands: ['mewtwo', 'yokete articuno', '', ''] });
        game.mon(1).status = 'sleep';
        game.applyCommand(0, { type: 'play', card: cardOf(game, 0, 'mewtwo') });
        const view = createGameView(game, 1);
        // 1つ目の乱数は、無作為に選ぶかどうか（やさしいは大きい値、ふつうは小さい値で無作為になる）
        for (const [level, first] of [['easy', 0.99], ['normal', 0]]) {
            const choices = new Set();
            for (let i = 0; i < 12; i++) {
                const values = [first, i / 12];
                const command = chooseCommand(view, level, () => values.shift() ?? 0);
                expect(game.validate(1, command)).toBe(null);
                choices.add(command.choice);
            }
            expect([...choices].sort()).toEqual(['articuno', 'take']);
        }
    });

    it('ジムリーダーを攻撃した人を、敵らしいと推測する。リーダーを助けた人は味方らしい', () => {
        const mons = ['rhydon', 'golduck', 'slowbro', 'starmie'];
        const game = setupGame({ mons, seat: 2, hands: ['', '', 'kurae', 'potion'] });
        game.applyCommand(2, { type: 'play', card: cardOf(game, 2, 'kurae'), target: 0 });
        game.turn.seat = 3;
        game.applyCommand(3, { type: 'play', card: cardOf(game, 3, 'potion'), target: 0 });
        const view = createGameView(game, 1);
        const s = suspicions(view);
        expect(s[2]).toBeLessThan(0);
        expect(s[3]).toBeGreaterThan(0);
        // トレーナー（席 1）は、敵らしい席 2 をいちばん倒したい
        const host = hostilities(view);
        expect(host.indexOf(Math.max(...host))).toBe(2);
    });

    it('CPU の挑戦者は、序盤はリーダーを攻撃せずに潜む', () => {
        const mons = ['rhydon', 'golduck', 'slowbro', 'starmie'];
        const game = setupGame({ mons, seat: 2, hands: ['', '', 'kurae', ''] });
        expect(chooseCommand(createGameView(game, 2)).target).not.toBe(0);
        // リーダーの HP が少なければ、狙う
        game.players[0].pokemon[0].hp = 2;
        expect(chooseCommand(createGameView(game, 2))).toMatchObject({ type: 'play', target: 0 });
    });

    it('自分が攻撃を受けたら「よけて！」を出し、味方らしい人がひんしになったら助ける', () => {
        const mons = ['aerodactyl', 'golduck', 'slowbro', 'starmie'];
        const game = setupGame({ mons, seat: 2, hands: ['yokete potion', 'potion', 'kurae', ''] });
        game.players[2].pokemon[0].hp = 9;
        game.applyCommand(2, { type: 'play', card: cardOf(game, 2, 'kurae'), target: 0 });
        expect(chooseCommand(createGameView(game, 0))).toEqual({ type: 'respond', choice: 'yokete' });
        game.applyCommand(0, { type: 'respond', choice: 'take' });
        // リーダー（HP 0 にする）をトレーナーが助ける
        game.players[0].pokemon[0].hp = 1;
        game.turn.attacks = 0;
        game.players[2].hand.push(game.deck.find(id => game.cards[id].key === 'kurae'));
        game.applyCommand(2, { type: 'play', card: cardOf(game, 2, 'kurae'), target: 0 });
        game.applyCommand(0, { type: 'respond', choice: 'take' });
        expect(game.prompt).toMatchObject({ kind: 'rescue', seat: 0 });
        expect(chooseCommand(createGameView(game, 0))).toMatchObject({ type: 'respond', choice: cardOf(game, 0, 'potion') });
    });

    it('強さは3段階で、旧い id は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong', 'hard', 'expert', 'practice', 'novice', undefined, 'x'].map(normalizeLevel))
            .toEqual(['easy', 'normal', 'strong', 'strong', 'strong', 'easy', 'easy', 'normal', 'normal']);
        // 旧い id でも手を打てる
        const game = new Game(cpus(5), { seed: 3, level: 'hard' });
        expect(runCpuStep(game)).toBe(true);
    });

    it('やさしい < ふつう（固定シードの対戦で、同じ役割どうしの勝率の平均）', () => {
        // 5 人戦を、席ごとに2つの強さを交互にして回す。役割で勝ちやすさが違うので、役割ごとの勝率を同じ重みで平均する
        const average = (a, b, games) => {
            const by = {};
            for (let g = 0; g < games; g++) {
                const levels = Array.from({ length: 5 }, (_, i) => ((i + g) % 2 ? b : a));
                const game = new Game(cpus(5), { seed: 9000 + g });
                playOut(game, seat => levels[seat]);
                game.players.forEach(p => {
                    const row = (by[`${p.role}/${levels[p.id]}`] ??= { seats: 0, wins: 0 });
                    row.seats++;
                    if (game.winners.includes(p.id)) row.wins++;
                });
            }
            const mean = level => {
                const rows = Object.entries(by).filter(([k]) => k.endsWith(`/${level}`)).map(([, v]) => v.wins / v.seats);
                return rows.reduce((x, y) => x + y, 0) / rows.length;
            };
            return { a: mean(a), b: mean(b) };
        };
        const easy = average('normal', 'easy', 120);
        expect(easy.b).toBeLessThan(easy.a - 0.1);
    });

    it('5 人で1席だけつよい（席を回す）と、全員ふつうのときのその席より 1.2 倍以上勝つ', () => {
        const seatWins = (level) => {
            let won = 0;
            // つよいは試し打ちで時間がかかるので、局数は少なめ
            for (let g = 0; g < 15; g++) {
                const levels = Array.from({ length: 5 }, (_, s) => (s === g % 5 ? level : 'normal'));
                const game = new Game(cpus(5), { seed: 9000 + g });
                playOut(game, seat => levels[seat]);
                if (game.winners.includes(g % 5)) won++;
            }
            return won;
        };
        expect(seatWins('strong')).toBeGreaterThan(seatWins('normal') * 1.2);
    });
});
