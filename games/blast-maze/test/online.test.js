import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { withFastForward } from 'test-kit/fast-forward.js';
import definition from '../server/src/game-definition.js';
import { suggest as hint } from '../public/js/cpu-player.js';
import OnlinePredictor from '../public/js/online.js';

// 時計を進めずに終局まで打つための手（advance で刻みを早送りする）
const suggest = (game, seat) => (game.players[seat].alive ? { type: 'move', dir: 0, advance: 600 } : null);

testOnline({ definition: withFastForward(definition), suggest });

describe('通し試験の打ち手（爆破迷路）', () => {
    it('両者の操作が通り、終局まで進む', () => {
        const fast = withFastForward(definition);
        let seed = 0;
        const game = definition.create({
            players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: false }], random: () => 0.5, settings: { level: 'normal' }, now: 0
        });
        while (game.phase !== 'over' && seed < 5000) {
            const seat = seed++ % 2;
            const command = hint(game, seat);
            if (command) fast.actions.command({ game, seat, message: { command }, reject: (m) => { throw new Error(m); }, ignore: () => {}, now: () => 0 });
        }
        expect(game.phase).toBe('over');
    });
});

describe('定義（爆破迷路）', () => {
    const make = () => definition.create({
        players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: false }], random: () => 0.5, settings: { level: 'normal' }, now: 1000
    });

    it('ビューにシード・壁の下の道具・操作の記録を入れない', () => {
        const view = definition.view(make(), 1);
        expect(view.you).toBe(1);
        for (const key of ['seed', 'hidden', 'log']) expect(view.snap).not.toHaveProperty(key);
    });

    it('保存して読み直しても、同じ状態', () => {
        const game = make();
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game))))).toEqual(game);
    });
});

describe('時刻の早送り', () => {
    it('端末から送っても、サーバーは時刻を飛ばさない', () => {
        const game = definition.create({
            players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: false }], random: () => 0.5, settings: definition.settings.defaults(), now: 0
        });
        const before = game.frame;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'move', dir: 0, advance: 600 } }, reject: () => {}, ignore: () => {}, now: () => 0 });
        expect(game.skew).toBe(0);
        expect(game.frame).toBe(before);
    });
});

describe('観戦（爆破迷路）', () => {
    it('観戦している人は、席0の人として扱わない', () => {
        const game = definition.create({
            players: [{ name: 'a', isCPU: false }, { name: 'b', isCPU: false }], random: () => 0.5, settings: { level: 'normal' }, now: 0
        });
        const view = definition.spectatorView(game);
        expect(new OnlinePredictor({ getView: () => view, seat: null }).seat).toBe(null);
    });
});
