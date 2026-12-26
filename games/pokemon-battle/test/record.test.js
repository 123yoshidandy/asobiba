import { describe, it, expect } from 'vitest';
import { saveWin, loadWins, GYM_TEAMS_KEY, isRuleOnly, loadRuleWins, saveRuleWin, RULE_WINS_KEY } from '../public/js/record.js';
import { recordHtml } from '../public/js/record-view.js';
import { listHtml, foeHtml } from '../public/js/gym-view.js';
import Game from '../public/js/game.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { RULES_VERSION } from '../public/js/data.js';
import { defaultTeam } from '../public/js/team.js';
import { GYMS } from '../public/js/gym.js';
import { PUZZLES } from '../public/js/puzzle-data.js';

const withStore = (run) => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    try {
        run(store);
    } finally {
        delete globalThis.localStorage;
    }
};
const commands = (team) => [{ seat: 0, command: { type: 'team', team } }];

describe('記録', () => {
    it('ジムごとに、最後に勝った編成を残す', () => withStore(() => {
        expect(loadWins()).toEqual({});
        saveWin('g1', commands(defaultTeam()));
        const other = defaultTeam().map(t => ({ ...t, item: null }));
        saveWin('g2', commands(other));
        saveWin('g2', commands(defaultTeam()));
        expect(loadWins()).toEqual({ g1: defaultTeam(), g2: defaultTeam() });
    }));

    it('壊れた値や、今はない技の編成があっても読める', () => withStore((store) => {
        for (const text of ['{', '[]', '3', 'null']) {
            store.set(GYM_TEAMS_KEY, text);
            expect(loadWins()).toEqual({});
        }
        const old = defaultTeam();
        old[0].moves = ['nothing', ...old[0].moves.slice(1)];
        store.set(GYM_TEAMS_KEY, JSON.stringify({ g1: old, g2: [null], g3: 'x', zzz: 1 }));
        expect(loadWins()).toEqual({ g1: false, g2: false, g3: false });
    }));

    it('おまかせ勝ちは、手で動かした手がないこと。おまかせは auto で残り、再開しても同じ', () => {
        const gym = GYMS[0];
        const game = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 5, first: 0, level: gym.level, rules: RULES_VERSION, map: gym.map, gym: gym.id });
        game.applyCommand(0, { type: 'team', team: defaultTeam() });
        game.applyCommand(1, { type: 'team', team: gym.team });
        for (let n = 0; n < 6; n++) {
            const seat = game.actors()[0];
            const unit = game.sides[0].units.findIndex(u => !u.fainted && !u.acted);
            expect(game.applyCommand(seat, seat === 0 ? { type: 'auto', unit } : chooseCommand(game, seat))).toBe(true);
        }
        const saved = game.persist();
        const resumed = Game.replay(saved.players, saved.options, saved.commands);
        expect(isRuleOnly(resumed.commands)).toBe(true);
        expect(isRuleOnly([...resumed.commands, { seat: 0, command: { type: 'end' } }])).toBe(true);
        expect(isRuleOnly([...resumed.commands, { seat: 0, command: { type: 'act' } }])).toBe(false);
    });

    it('おまかせ勝ちの印は、新しいキーに残し、一覧・紹介・記録に出る', () => withStore((store) => {
        for (const text of ['{', '3', '{"done":"g1"}']) {
            store.set(RULE_WINS_KEY, text);
            expect(loadRuleWins()).toEqual([]);
        }
        saveRuleWin('g2');
        saveRuleWin('g1');
        saveRuleWin('g1');
        expect(loadRuleWins()).toEqual(['g1', 'g2']);
        expect(listHtml({ g1: 1 }, ['g1']).includes('◎ おまかせ勝ち')).toBe(true);
        expect(listHtml({ g1: 1 }, ['g1']).includes(`◎おまかせ 1／${GYMS.length}`)).toBe(true);
        expect(listHtml({}, []).includes('◎')).toBe(false);
        expect(foeHtml('g1', {}, ['g1']).includes('取得ずみ')).toBe(true);
        const record = recordHtml({ progress: { g1: 1 }, solved: new Set(), best: 0, wins: {}, ruleWins: ['g1'] });
        expect(record.includes('・■しばり') && !record.includes('・◎おまかせ')).toBe(true);
    }));

    it('開いていない相手と問題は数だけ。編成がない突破ずみは、その旨を出す', () => {
        const html = recordHtml({ progress: { g1: 1 }, solved: new Set([1]), best: 3, wins: {} });
        expect(html.includes('data-gym="g2">')).toBe(true);
        expect(html.includes('data-gym="g3"')).toBe(false);
        expect(html.includes(`ほか${GYMS.length - 2}人`)).toBe(true);
        expect(html.includes('勝った編成は残っていません')).toBe(true);
        expect(html.includes('data-puzzle="1"')).toBe(false);
        expect(html.includes('data-puzzle="2"')).toBe(true);
        expect(html.includes(`data-puzzle="${PUZZLES.length}"`)).toBe(false);
        expect(/ほか\d+問/.test(html)).toBe(true);
        expect(html.includes('最高 3 連勝')).toBe(true);
        // 記録を更新している途中の挑戦は、手持ちがまだ残っていなくても、前の版の記録とは言わない
        expect(html.includes('前の版の記録')).toBe(true);
        const running = recordHtml({ progress: {}, solved: new Set(), best: 3, running: 3, wins: {} });
        expect(running.includes('前の版の記録')).toBe(false);
        expect(running.includes('今の挑戦で記録を更新')).toBe(true);
        const won = recordHtml({ progress: { g1: 7 }, solved: new Set(), best: 0, wins: { g1: defaultTeam() }, undo: 'g1' });
        expect(won.includes('data-use="g1"') && won.includes('data-undo') && won.includes('まだ：◎おまかせ・■しばり')).toBe(true);
        expect(won.includes('record-done')).toBe(false);
        const all = recordHtml({ progress: { g1: 7 }, solved: new Set(), best: 0, wins: { g1: defaultTeam() }, ruleWins: ['g1'], bindWins: ['g1'] });
        expect(all.includes('全部取った相手 1人') && all.includes('data-gym="g1"') && all.includes('data-use="g1"')).toBe(true);
        expect(won.includes(`星 3／${GYMS.length * 3}`)).toBe(true);
    });
});
