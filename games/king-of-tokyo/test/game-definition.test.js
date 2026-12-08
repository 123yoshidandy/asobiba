import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { snapshot, defaultAnswer } from './helpers.js';

const players = [{ name: 'A' }, { name: 'B', isCPU: true }, { name: 'C' }, { name: 'D', isCPU: true }];

function newMatch(seed = 9) {
    const settings = definition.settings.validate({ cpuLevel: 'easy' }, definition.settings.defaults());
    return definition.create({ players, settings, random: createRandom(seed) });
}

function act(game, seat, command) {
    let rejected = null;
    definition.actions.command.handle({ game, seat, message: { command }, reject: reason => { rejected = reason; } });
    return rejected;
}

describe('オンライン対戦用のゲームの定義', () => {
    it('人間の操作と CPU の手で最後まで進み、保存した記録から同じ状態に戻せる', () => {
        const game = newMatch();
        let steps = 0;
        while (!definition.isOver(game)) {
            while (definition.cpu.needsStep(game)) expect(definition.cpu.step(game)).toBe(true);
            if (definition.isOver(game)) break;
            const d = game.decision;
            const command = d.kind === 'roll' ? { type: 'resolve' } : defaultAnswer(d);
            expect(act(game, d.seat, command)).toBeNull();
            if (++steps > 2000) throw new Error('終わらない');
        }
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.options.cpuLevel).toBe('easy');
    });

    it('断る操作は理由を返し、状態を変えない', () => {
        const game = newMatch();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const seat = game.decision.seat;
        const other = (seat + 1) % 4;
        const before = snapshot(game);
        expect(act(game, other, { type: 'resolve' })).toBeTruthy();
        expect(act(game, seat, { type: 'reroll', dice: [0, 9] })).toBeTruthy();
        expect(act(game, seat, { type: 'reroll', dice: 'all' })).toBeTruthy();
        expect(act(game, seat, { type: 'buy', card: 'acidAttack' })).toBeTruthy();
        expect(act(game, seat, { type: 'hack' })).toBeTruthy();
        expect(act(game, seat, null)).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('操作の余分な項目は記録に残さない', () => {
        const game = newMatch();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        expect(act(game, game.decision.seat, { type: 'resolve', extra: 'x'.repeat(1000) })).toBeNull();
        expect(JSON.stringify(game.commands.at(-1))).not.toContain('extra');
    });

    it('観戦者のビューには、判断の中身が入らない', () => {
        const game = newMatch();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const view = definition.spectatorView(game, { since: null });
        expect(Object.keys(view.decision).sort()).toEqual(['kind', 'seat']);
        expect(view.options).toBeNull();
        expect(view.topCard).toBeNull();
    });

    it('設定は決まった値だけを受け付ける', () => {
        expect(() => definition.settings.validate({ cpuLevel: 'bogus' }, definition.settings.defaults())).toThrow();
        expect(definition.settings.validate({ cpuLevel: 'strong' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        // 古い名前は、3段階に読み替える
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(definition.settings.validate({ cpuLevel: 'easy', extra: 1 }, definition.settings.defaults())).toEqual({ cpuLevel: 'easy' });
    });
});
