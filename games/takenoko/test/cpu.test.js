import { describe, it, expect } from 'vitest';
import Game, { key, edgeKey } from '../public/js/game.js';
import { chooseCommand, runCpuStep, isCpuTurn, CPU_STYLES, normalizeLevel } from '../public/js/cpu-player.js';
import { CARDS } from '../public/js/data.js';
import { progressOf } from '../public/js/progress.js';
import { snapshot, put, freshTurn } from './helpers.js';

const CPUS = n => Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, isCPU: true }));

describe('CPU', () => {
    for (const n of [2, 3, 4]) {
        for (const style of ['easy', 'normal', 'strong']) {
            it(`${n}人・${style}：CPU だけの試合が最後まで進み、記録から再現できる`, () => {
                // つよいは試し打ちで時間がかかるので、1局だけ
                for (let seed = 1; seed <= (style === 'strong' ? 1 : 8); seed++) {
                    const game = new Game(CPUS(n), { seed: seed * 31 });
                    let steps = 0;
                    while (isCpuTurn(game)) {
                        expect(runCpuStep(game, CPU_STYLES[style])).toBe(true);
                        expect(++steps).toBeLessThan(4000);
                    }
                    expect(game.isOver).toBe(true);
                    expect(game.players.some(p => p.emperor)).toBe(true);
                    const replayed = Game.replay(CPUS(n), { seed: game.seed }, game.commands);
                    expect(snapshot(replayed)).toBe(snapshot(game));
                }
            });
        }
    }

    it('旧い強さの名前を3つに読み替える', () => {
        expect(['easy', 'practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy', 'easy']);
        expect(['strong', 'hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'strong']);
        expect(['normal', undefined, null, 'ほか'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（2人戦の勝ち数。席を入れ替えて、決まったシードで）', () => {
        const wins = (a, b, games) => {
            let w = 0;
            for (let i = 0; i < games; i++) {
                const flip = i % 2;
                const styles = flip ? [CPU_STYLES[b], CPU_STYLES[a]] : [CPU_STYLES[a], CPU_STYLES[b]];
                const game = new Game(CPUS(2), { seed: 1000 + i * 7919 });
                let steps = 0;
                while (!game.isOver && steps++ < 4000) expect(game.applyCommand(game.current, chooseCommand(game, game.current, styles[game.current]))).toBe(true);
                expect(game.isOver).toBe(true);
                if (game.result.winners.includes(flip)) w += 1 / game.result.winners.length;
            }
            return w;
        };
        expect(wins('normal', 'easy', 120)).toBeGreaterThan(100); // ふつうが、やさしいに（120試合中）
        expect(wins('strong', 'normal', 8)).toBeGreaterThan(4); // つよいが、ふつうに（8試合で半分より多く）
    });

    it('つよいは、山の並び・ゲームの乱数・ほかの人の手札の目標を変えても、同じ命令を選ぶ', () => {
        const game = new Game(CPUS(3), { seed: 11 });
        for (let i = 0; i < 40; i++) {
            const seat = game.current;
            // 同じ記録の対局を作り直して、見えないところだけを変える
            const other = Game.replay(CPUS(3), { seed: game.seed }, game.commands);
            const rest = other.players.filter(p => p.seat !== seat);
            for (const type of ['plot', 'gardener', 'panda']) {
                const hidden = rest.flatMap(p => p.hand.filter(id => CARDS[id].type === type));
                const pool = [...other.decks[type], ...hidden].reverse();
                for (const p of rest) p.hand = p.hand.map(id => (CARDS[id].type === type ? pool.pop() : id));
                other.decks[type] = pool;
            }
            other.plotDeck.reverse();
            other.random = () => 0.5; // 差し込まれた関数があっても写せる
            const before = snapshot(game);
            expect(chooseCommand(other, seat, CPU_STYLES.strong)).toEqual(chooseCommand(game, seat, CPU_STYLES.strong));
            expect(snapshot(game)).toBe(before);
            expect(game.applyCommand(seat, chooseCommand(game, seat, CPU_STYLES.normal))).toBe(true);
        }
    });

    it('範囲外の座標の名前は、覚えてある別のマスの名前と混ざらない', () => {
        expect(key(1, 0)).toBe('1,0');
        expect(key(0, 1024)).toBe('0,1024');
        expect(key(0, -1024)).toBe('0,-1024');
        expect(key(-1, 0)).toBe('-1,0');
        expect(key('1', '0')).toBe('1,0');
        expect(edgeKey([0, 0], [1, 0])).toBe('0,0|1,0');
        expect(edgeKey([0, 0], [0, 1024])).toBe('0,0|0,1024');
    });

    it('同じ状態なら同じ命令。考えさせても、ゲームの乱数は進まない', () => {
        const a = new Game(CPUS(2), { seed: 5 });
        const b = new Game(CPUS(2), { seed: 5 });
        for (let i = 0; i < 80 && !a.isOver; i++) {
            chooseCommand(a);
            const m = chooseCommand(a);
            expect(chooseCommand(b)).toEqual(m);
            a.applyCommand(a.current, m);
            b.applyCommand(b.current, m);
        }
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('達成できる目標は、すぐ達成する', () => {
        const game = new Game(CPUS(2), { seed: 3 });
        const seat = game.current;
        game.players[seat].hand = ['D0'];
        game.players[seat].eaten.green = 2;
        expect(chooseCommand(game, seat)).toEqual({ type: 'complete', card: 'D0' });
    });

    it('パンダは、パンダの目標に要る色の竹を食べに行く', () => {
        const game = new Game(CPUS(2), { seed: 3 });
        const seat = game.current;
        put(game, 1, 0, 'green', { bamboo: 2 });
        put(game, -1, 0, 'pink', { bamboo: 2 });
        freshTurn(game, seat);
        game.players[seat].hand = ['D11']; // 桃2本
        // ほかの行動を取れなくして、パンダだけにする
        game.turnState.actions = ['gardener'];
        game.plotDeck = [];
        game.decks = { plot: [], gardener: [], panda: [] };
        const command = chooseCommand(game, seat, CPU_STYLES.strong);
        expect(command).toEqual({ type: 'panda', q: -1, r: 0 });
    });

    it('達成の見込み：パンダは食べた本数、区画は形に合う区画の数', () => {
        const game = new Game(CPUS(2), { seed: 3 });
        game.players[0].eaten = { green: 1, yellow: 0, pink: 0 };
        expect(progressOf(game, 0, 'D0')).toMatchObject({ ratio: 0.5, text: '1/2' });
        put(game, 1, 0, 'green');
        put(game, 1, -1, 'green');
        expect(progressOf(game, 0, 'P0').text).toBe('2/3枚');
        expect(game.tileAt(1, 0)).toBe(game.tiles[key(1, 0)]);
    });
});
