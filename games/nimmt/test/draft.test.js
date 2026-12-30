import { describe, it, expect } from 'vitest';
import Game, { HAND_SIZE } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuTurn, PROFILES } from '../public/js/cpu-player.js';

// つよいは読みが重いので、試合を通すテストでは読む回数を減らす（CI は手元より遅い）
PROFILES.strong.budget = 3000;
const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: true }));

describe('選んで取る', () => {
    it.each(['easy', 'normal', 'strong'])('%s の CPU で最後まで進み、記録から再現できる', (level) => {
        const game = new Game(players(4), { seed: 2, draft: true });
        let steps = 0;
        while (!game.isOver() && steps++ < 3000) runCpuTurn(game, PROFILES[level]);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).players).toEqual(game.players);
    });

    it('1枚ずつ取って次の席へ渡し、10枚そろったら始める', () => {
        const game = new Game(players(3), { seed: 2, draft: true });
        const first = game.packets.map(p => [...p]);
        game.players.forEach((_, seat) => game.applyCommand(seat, { type: 'pick', card: first[seat][0] }));
        expect(game.packets[1]).toEqual(first[0].slice(1));
        while (game.phase === 'draft') runCpuTurn(game, PROFILES.normal);
        expect(game.phase).toBe('select');
        expect(game.players.map(p => p.hand.length)).toEqual([HAND_SIZE, HAND_SIZE, HAND_SIZE]);
    });

    it('渡される札と、ほかの人の取った札はビューに入らない', () => {
        const game = new Game(players(3), { seed: 2, draft: true });
        const view = createGameView(game, 0);
        expect(view.packet).toEqual(game.packets[0]);
        expect(view.hand).toEqual([]);
        expect(view.events.every(e => !e.hands)).toBe(true);
        expect(createGameView(game, null).packet).toEqual([]);
        while (game.phase === 'draft') runCpuTurn(game, PROFILES.normal);
        const drafted = createGameView(game, 0).events.find(e => e.type === 'drafted');
        expect(drafted.hand).toEqual(game.players[0].hand);
        expect(drafted.hands).toBeUndefined();
    });

    it('設定のない保存は、配られた10枚のまま', () => {
        const game = new Game(players(3), { seed: 2 });
        expect(game.options.draft).toBeUndefined();
        expect(game.phase).toBe('select');
        expect(createGameView(game, 0).draft).toBeUndefined();
    });
});
