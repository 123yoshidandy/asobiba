import { describe, expect, it } from 'vitest';
import { levelSettings } from '../server/level-settings.js';

const normalize = (id) => (['easy', 'normal', 'strong'].includes(id) ? id : 'normal');

describe('levelSettings', () => {
    it('既定は ふつう', () => {
        expect(levelSettings(normalize).defaults()).toEqual({ level: 'normal' });
    });

    it('選んだ強さを保ち、壊れた値は ふつう にする', () => {
        const { validate } = levelSettings(normalize);
        expect(validate({ level: 'strong' }, {})).toEqual({ level: 'strong' });
        expect(validate({}, { level: 'easy' })).toEqual({ level: 'easy' });
        for (const broken of [null, undefined, 3, {}, 'toString']) {
            expect(validate({ level: broken }, { level: 'easy' })).toEqual({ level: 'normal' });
        }
    });

    it('ほかの設定に足せる（base には強さを渡さない）', () => {
        const base = {
            defaults: () => ({ size: '8' }),
            validate: (patch, current) => {
                expect(patch).not.toHaveProperty('level');
                expect(current).not.toHaveProperty('level');
                return { size: patch.size ?? current.size };
            }
        };
        const settings = levelSettings(normalize, { base });
        expect(settings.defaults()).toEqual({ size: '8', level: 'normal' });
        expect(settings.validate({ level: 'easy' }, settings.defaults())).toEqual({ size: '8', level: 'easy' });
        expect(settings.validate({ size: '6' }, { size: '8', level: 'easy' })).toEqual({ size: '6', level: 'easy' });
    });

    it('設定が空（null・undefined）でも落ちず、今の値を保つ', () => {
        const base = { defaults: () => ({ size: '8' }), validate: (patch, current) => ({ size: patch.size ?? current.size ?? '8' }) };
        const settings = levelSettings(normalize, { base });
        for (const empty of [null, undefined, {}]) {
            expect(settings.validate(empty, { size: '6', level: 'easy' })).toEqual({ size: '6', level: 'easy' });
            expect(settings.validate({}, empty)).toEqual({ size: '8', level: 'normal' });
        }
    });

    it('強さのない部屋（前からある部屋）は ふつう', () => {
        const settings = levelSettings(normalize);
        expect(settings.of({})).toBe('normal');
        expect(settings.of(undefined)).toBe('normal');
        expect(settings.forLobby({})).toEqual({ level: 'normal' });
    });

    it('CPU の席だけに強さを付け、引き継いだ席にも付ける', () => {
        const settings = levelSettings(normalize);
        expect(settings.players([{ isCPU: false }, { isCPU: true }], { level: 'strong' }))
            .toEqual([{ isCPU: false, cpuLevel: null }, { isCPU: true, cpuLevel: 'strong' }]);
        const game = { players: [{ isCPU: false }], isOver: () => false };
        settings.takeover()({ game, settings: { level: 'easy' }, ignore: () => {} }, { seat: 0, reason: 'left' });
        expect(game.players[0]).toEqual({ isCPU: true, cpuLevel: 'easy' });
    });

    it('remember：強さを game.cpuLevel に持ち、保存して読み直しても残る。強さのない記録は undefined', () => {
        const definition = levelSettings(normalize).remember({
            create: () => ({ turn: 0 }),
            persist: ({ turn }) => ({ turn }),
            restore: ({ turn }) => ({ turn })
        });
        const game = definition.create({ settings: { level: 'strong' } });
        expect(definition.restore(definition.persist(game))).toEqual({ turn: 0, cpuLevel: 'strong' });
        expect(definition.restore({ turn: 1 })).toEqual({ turn: 1 });
    });
});
