import { describe, it, expect } from 'vitest';
import { playMatch } from '../scripts/cpu-match.mjs';
import { makeGame, setRooms, noWalls, placeGuard, place } from './helpers.js';
import { runCpuStep, isCpuTurn, suggest } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';
import { CELLS } from '../public/js/data.js';

describe('CPU', () => {
    it.each([1, 2, 3, 4])('%i人の CPU だけの試合が、階数とシードを変えても止まらずに終わる', (count) => {
        for (const floors of [1, 2, 3]) {
            for (let seed = 1; seed <= 3; seed++) {
                const game = playMatch({ count, floors, seed });
                expect(game.isOver(), `${floors}階 ${seed}`).toBe(true);
            }
        }
    });

    it('同じ状態なら同じ手を打つ（ゲームの乱数を使わない）', () => {
        const a = makeGame(3, { seed: 21, floors: 2 });
        const b = makeGame(3, { seed: 21, floors: 2 });
        a.players.forEach(p => { p.isCPU = true; });
        b.players.forEach(p => { p.isCPU = true; });
        for (let i = 0; i < 80; i++) {
            runCpuStep(a);
            runCpuStep(b);
        }
        expect(JSON.stringify(a.commands)).toBe(JSON.stringify(b.commands));
    });

    it('人の席だけなら、CPU は動かない', () => {
        const game = makeGame(2, { seed: 3 });
        expect(isCpuTurn(game)).toBe(false);
        expect(runCpuStep(game)).toBe(false);
    });

    it('1階建てなら、CPU だけでもよく勝つ', () => {
        let wins = 0;
        for (let seed = 1; seed <= 20; seed++) if (playMatch({ count: 2, floors: 1, seed }).result.won) wins++;
        expect(wins).toBeGreaterThanOrEqual(12);
    });

    it('見張りが仲間の部屋へ向かうときは、仕掛け屋が警報で引きつける', () => {
        const game = makeGame(2, { seed: 2, chars: ['juicer', 'hawk'] });
        setRooms(game, 0, Array(CELLS).fill('secret'), { revealed: true });
        noWalls(game);
        place(game, 0, 0, 0);
        place(game, 1, 0, 12);
        placeGuard(game, 0, 15, 12);
        game.floors[0].guard.speed = 3;
        const used = [];
        while (game.current === 0 && !game.isOver()) {
            const command = suggest(game, 0);
            used.push(command.type);
            expect(game.applyCommand(0, command), game.lastError).toBe(true);
        }
        expect(used).toContain('juice');
        expect(game.players[1].stealth).toBe(3);
    });

    it.each([1, 2, 3, 4])('%i人：巡回・道具・お宝の山の並びを入れ替えても、選ぶ手は変わらない', (count) => {
        const options = { seed: 30 + count, floors: 2 };
        const game = makeGame(count, options);
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = suggest(game, seat);
            const other = makeGame(count, options);
            game.commands.forEach(c => other.applyCommand(c.playerId, c.command));
            other.floors.forEach(fl => fl.guard.deck.reverse());
            other.toolDeck.reverse();
            other.lootDeck.reverse();
            other.random = () => 0.5;
            expect(suggest(other, seat)).toEqual(command);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
    });

    it('長引いても、同じ動きをくり返さずに終わる', () => {
        // 警報で見張りを同じ所へ呼び続けた対局と、階段の前で行き来し続けた対局
        for (const [count, floors, seed] of [[4, 2, 13], [4, 2, 108], [2, 3, 226]]) {
            const game = new Game(Array.from({ length: count }, (_, k) => ({ name: `C${k}`, isCPU: true })), { seed, floors });
            for (let i = 0; i < 3000 && !game.isOver(); i++) runCpuStep(game);
            expect(game.isOver(), `${count}人 ${floors}階 ${seed}`).toBe(true);
        }
    });
});
