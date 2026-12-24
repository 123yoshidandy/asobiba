import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { seatsOf } from './helpers.js';

const create = (count = 7) => definition.create({
    players: Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}` })), settings: definition.settings.defaults(), random: () => 0.3
});

describe('オンライン対戦のゲームの定義', () => {
    it('ビューには自分の役だけが入り、狼には仲間も入る。シードは入らない', () => {
        const game = create();
        for (const player of game.players) {
            const view = definition.view(game, player.id);
            const shown = view.players.filter(p => p.role !== null).map(p => p.id);
            expect(shown).toEqual(player.role === 'wolf' ? seatsOf(game, 'wolf') : [player.id]);
            expect(JSON.stringify(view)).not.toContain('seed');
        }
    });

    it('観戦者には、終わるまで役も占いの結果も入らない', () => {
        const game = create();
        game.actors().forEach(seat => game.applyCommand(seat, { type: 'night', target: game.targets(seat)[0] }));
        const view = definition.spectatorView(game);
        expect(view.players.every(p => p.role === null)).toBe(true);
        expect([view.role, view.seen, view.guards, view.myPick]).toEqual([null, [], [], null]);
    });

    it('そろう前の夜の選び先と票は、本人にしか見えない', () => {
        const game = create();
        game.applyCommand(0, { type: 'night', target: game.targets(0)[0] });
        expect(definition.view(game, 0).myPick).not.toBeNull();
        expect(definition.view(game, 1).myPick).toBeNull();
        expect(definition.view(game, 1).events).toEqual([]);
    });

    it('知らない操作は断る', () => {
        const game = create();
        let rejected = null;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'proxy' } }, reject: (r) => { rejected = r; } });
        expect(rejected).toBeTruthy();
        expect(game.commands).toEqual([]);
    });

    it('設定の強さを読み替える', () => {
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults()).cpuLevel).toBe('strong');
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });
});
