import { describe, it, expect } from 'vitest';
import { TRAVELERS } from '../public/js/data.js';
import { souvenirCost } from '../public/js/scoring.js';

describe('芸者の説明', () => {
    it('ただになる分のお金も要ることを書き、実際の条件も同じ', () => {
        expect(TRAVELERS.sasayakko.text).toContain('ただになる分のお金も持っていないと買えない');
        const { pay, need } = souvenirCost('sasayakko', ['koma', 'gofu']);
        expect([pay, need]).toEqual([1, 2]);
    });
});
