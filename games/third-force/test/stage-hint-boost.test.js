import { describe, it, expect } from 'vitest';
import { stageById } from '../public/js/stages.js';

describe('相手の説明と強化', () => {
    it('精鋭部隊の説明は、強化していない攻撃機を「鍛えた」と言わない', () => {
        const stage = stageById('zenith');
        expect(Object.keys(stage.tactic.boost).sort()).toEqual(['fighter', 'tank']);
        expect(stage.hint).toContain('鍛えた戦車と戦闘機を、攻撃機と一緒に');
    });
});
