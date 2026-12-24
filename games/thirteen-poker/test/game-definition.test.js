import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';

const create = () => definition.create({
    players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: definition.settings.defaults(), random: () => 0.3
});

describe('オンライン対戦のゲームの定義', () => {
    it('ビューには自分の手札だけ。観戦者には手札もシードもない', () => {
        const game = create();
        expect(definition.view(game, 1).hand).toEqual(game.hands[1]);
        const text = JSON.stringify(definition.spectatorView(game));
        expect(text).not.toContain('seed');
        game.hands.flat().forEach(card => expect(text).not.toContain(`"${card}"`));
    });

    it('知らない操作は断る', () => {
        const game = create();
        let rejected = null;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'proxy' } }, reject: (r) => { rejected = r; } });
        expect(rejected).toBeTruthy();
        expect(game.commands).toEqual([]);
    });

    it('設定を読み替える', () => {
        const s = definition.settings.validate({ cpuLevel: 'hard', rounds: '99' }, definition.settings.defaults());
        expect(s).toEqual({ cpuLevel: 'strong', rounds: '3', bonus: 'on' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });
});
