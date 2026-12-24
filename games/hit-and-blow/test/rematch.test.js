import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

const players = [{ name: 'あお' }, { name: 'みどり' }];

describe('「もう一度」の設定', () => {
    it('今の対局の人と難しさで作り、並びや記録は引き継がない', () => {
        const controller = new LocalGameController({ players, level: 'hard', seed: 5 });
        expect(controller.rematchSetup('easy')).toEqual({ players, level: 'hard' });
    });

    it('保存に難しさが無いときは、タイトルの難しさで補う', () => {
        const controller = new LocalGameController({ players, seed: 5, commands: [] });
        expect(controller.rematchSetup('easy')).toEqual({ players, level: 'easy' });
    });
});
