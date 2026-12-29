import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, chooseCpuCommand, suggestSetup, PROFILES, LEVELS, normalizeLevel } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';

describe('CPU', () => {
    it('2〜5人の CPU だけの試合が、どのシードでも最後まで進む', () => {
        for (let n = 2; n <= 5; n++) {
            for (let seed = 1; seed <= 4; seed++) {
                const game = playMatch({ profiles: Array(n).fill(seed % 2 ? 'normal' : 'easy'), seed: seed * 31 + n });
                expect(game.isOver(), `${n}人 シード${seed}`).toBe(true);
            }
        }
    });

    it('でたらめな CPU でも最後まで進む', () => {
        const r = runMatches({ games: 10, profiles: ['random', 'random', 'random'], seedBase: 700 });
        expect(r.stuck).toBe(0);
    });

    it('CPU の手は記録から同じ試合を再現でき、判断にゲームの乱数を使わない', () => {
        const game = playMatch({ profiles: ['normal', 'easy', 'normal'], seed: 42 });
        const replayed = Game.replay(players(3, true).map((p, i) => ({ ...p, name: `${['normal', 'easy', 'normal'][i]}${i}` })), game.options, game.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
        // 判断の前後で、ゲームの状態（乱数を含む）が変わらない
        const g = new Game(players(2, true), { seed: 3 });
        const before = snapshot(g);
        chooseCpuCommand(g, 0, PROFILES.normal);
        expect(snapshot(g)).toBe(before);
    });

    it('準備では、鳥と餌を合わせて5つ残し、ボーナスカードを1枚選ぶ', () => {
        const g = new Game(players(2, true), { seed: 9 });
        const s = suggestSetup(g.players[0].offer);
        expect(s.birds.length + s.food.length).toBe(5);
        expect(g.players[0].offer.bonus).toContain(s.bonus);
        expect(runCpuStep(g, 0)).toBe(true);
        expect(g.players[0].offer).toBe(null);
    });

    it('ふつうは、やさしい2人に多く勝つ', () => {
        const r = runMatches({ games: 24, profiles: ['normal', 'easy', 'easy'], seedBase: 300 });
        expect(r.finished).toBe(24);
        expect(r.wins[0] / r.finished).toBeGreaterThan(0.6);
    });

    it('やさしい < ふつう、つよいも、やさしいに勝ち越す。全レベルとも最後まで止まらない', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        const r = runMatches({ games: 15, profiles: ['easy', 'normal', 'strong'], seedBase: 300 });
        expect(r.finished).toBe(15);
        expect(r.wins[0]).toBeLessThan(r.wins[1]);
        expect(r.wins[0]).toBeLessThan(r.wins[2]);
    });

    it('ふつう < つよい：固定シードの2人戦（席を入れ替えて12試合ずつ）で、つよいが勝ち越す', () => {
        const a = runMatches({ games: 12, profiles: ['strong', 'normal'], seedBase: 1 });
        const b = runMatches({ games: 12, profiles: ['normal', 'strong'], seedBase: 1 });
        expect(a.stuck + b.stuck).toBe(0);
        expect((a.wins[0] + b.wins[1]) / 24).toBeGreaterThan(0.6);
    });

    it('つよいは、山札の並び・ゲームの乱数・ほかの人の手札とボーナスカードを変えても、同じ手を選ぶ', () => {
        const g = new Game(players(3, true), { seed: 21 });
        let turns = 0;
        while (!g.isOver() && turns < 12) {
            const seat = cpuActors(g)[0];
            if (g.decision?.kind === 'turn') {
                turns++;
                const other = g.clone();
                other.commands = [...g.commands]; // clone は記録を持たない（CPU の乱数の種に手数を使う）
                other.rng = (other.rng ^ 0x5a5a5a5a) >>> 0;
                const opps = other.players.filter(p => p.id !== seat);
                const cards = [...other.deck, ...other.discard, ...opps.flatMap(p => p.hand)].reverse();
                opps.forEach(p => { p.hand = cards.splice(0, p.hand.length); });
                other.deck = cards.splice(0, other.deck.length);
                other.discard = cards;
                const bonus = [...other.bonusDeck, ...other.bonusDiscard, ...opps.flatMap(p => p.bonus)].reverse();
                opps.forEach(p => { p.bonus = bonus.splice(0, p.bonus.length); });
                other.bonusDeck = bonus.splice(0, other.bonusDeck.length);
                other.bonusDiscard = bonus;
                other.onChange = () => {}; // 差し込まれた関数があっても写せる
                const before = snapshot(g);
                expect(chooseCpuCommand(other, seat, PROFILES.strong)).toEqual(chooseCpuCommand(g, seat, PROFILES.strong));
                expect(snapshot(g)).toBe(before);
            }
            runCpuStep(g, seat, PROFILES.normal);
        }
        expect(turns).toBe(12);
    });

    it('旧い強さの名前を3つに読み替える', () => {
        expect(['easy', 'practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy', 'easy']);
        expect(['strong', 'hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'strong']);
        expect(['normal', undefined, null, 'ほか'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });

    it('選択待ちがあれば、CPU は必ず受け付けられる手を返す', () => {
        const g = new Game(players(3, true), { seed: 77 });
        let steps = 0;
        while (!g.isOver() && steps++ < 3000) {
            const seat = cpuActors(g)[0];
            const cmd = chooseCpuCommand(g, seat, PROFILES.normal);
            expect(g.applyCommand(seat, cmd), `${JSON.stringify(cmd)} ${g.lastError}`).toBe(true);
        }
        expect(g.isOver()).toBe(true);
    });
});
