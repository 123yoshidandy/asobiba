import { describe, it, expect } from 'vitest';
import { DONE, openRecord, bindRecord, guideStep, hasPlayed } from '../public/js/first-steps.js';
import guide from '../public/js/first-steps-data.js';
import { chooseCommand, suggest } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';
import { players } from './helpers.js';

const storageOf = (items) => ({ getItem: (key) => items[key] ?? null });

describe('はじめの案内', () => {
    it('遊んだことのない端末にだけ出し、1局で終わる', () => {
        expect(openRecord(null, false)).toBeNull();
        expect(openRecord(null, true)).toBe(DONE);
        expect(openRecord(DONE, false)).toBe(DONE);
        const record = bindRecord(null, 7);
        expect(record).toEqual({ id: 7, step: 0 });
        expect(bindRecord(record, 7)).toBe(record);
        expect(bindRecord(record, 8)).toBe(DONE);
    });

    it('途中の保存か、最近遊んだ印があれば、遊んだことがある', () => {
        expect(hasPlayed(guide, storageOf({}))).toBe(false);
        expect(hasPlayed(guide, storageOf({ 'lords-of-waterdeep.save': '{}' }))).toBe(true);
        expect(hasPlayed(guide, storageOf({ 'portal.recent': JSON.stringify([{ game: 'lords-of-waterdeep', at: 1 }]) }))).toBe(true);
    });

    it('どの人数でも、最初の手はおすすめの打てる手で、押す所がある', () => {
        expect(guide.count).toBeGreaterThanOrEqual(3);
        expect(guide.count).toBeLessThanOrEqual(5);
        for (const n of [2, 3, 4, 5]) {
            for (const seed of [1, 2, 3]) {
                const game = new Game(players(n), { seed });
                let step = 0;
                for (let i = 0; i < 200 && step < guide.count; i++) {
                    const [seat] = game.actors();
                    const command = seat === 0 ? suggest(game, 0) : chooseCommand(game, seat, 'normal');
                    if (seat === 0) {
                        expect(guideStep(guide, step, command, {}).targets.length).toBeGreaterThan(0);
                        step++;
                    }
                    expect(game.applyCommand(seat, command)).toBe(true);
                }
                expect(step).toBe(guide.count);
                expect(guideStep(guide, step, null, null).done).toBe(true);
            }
        }
    });
});
