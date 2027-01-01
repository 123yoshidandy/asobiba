import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { presenceSources } from '../public/js/rules.js';
import { cpuSeatsToAct } from '../public/js/cpu-player.js';

const players = [{ name: 'A' }, { name: 'B', isCPU: true }];

// 大地（席1）は速い力がなく、稲妻（席0）のカードで使えるカードが増えることがある盤面
function fastStart(options = {}) {
    const game = new Game(players, { seed: 3, spirits: ['lightning', 'earth'], ...options });
    [0, 1].forEach(seat => game.applyCommand(seat, { type: 'growth', option: 2 }));
    return game;
}

// 成長の問いに先頭の選び方で答えて、速い力のフェイズまで進める
function toFast(game, plays) {
    let guard = 0;
    while (game.s.phase === 'spirit' && guard++ < 60) {
        const sp = game.s.spirits.find(x => x.prompt || x.step === 'play');
        const p = sp.prompt;
        let command;
        if (!p) command = { type: 'play', cards: plays[sp.seat] };
        else if (p.kind === 'presence') {
            const track = presenceSources(game.s, sp.seat)[0];
            const land = game.s.lands.find(L => game.applyCommand(sp.seat, { type: 'presence', track, land: L.id }));
            if (land) continue;
        } else if (p.kind === 'deck') command = { type: 'deck', deck: 'minor' };
        else if (p.kind === 'pick') command = { type: 'pick', card: p.cards[0] };
        expect(game.applyCommand(sp.seat, command)).toBe(true);
    }
    expect(game.s.phase).toBe('fast');
    return game;
}

describe('版2：使える力がない精霊', () => {
    it('「済み」にせず、操作も求めない。版のない対局は、これまでどおり「済み」になる', () => {
        const game = toFast(fastStart(), [['lboon'], []]);
        expect(game.s.spirits[1].done).toBe(false);
        expect(game.actors()).toEqual([0]);
        expect(cpuSeatsToAct(game)).toEqual([]);

        const old = toFast(fastStart({ rules: 1 }), [['lboon'], []]);
        expect(old.s.spirits[1].done).toBe(true);
        expect(old.options.rules).toBeUndefined();
    });

    it('力が残っていなければ、全員が「済み」にしなくても次のフェイズへ進む', () => {
        const game = toFast(fastStart(), [['lboon'], []]);
        expect(game.applyCommand(0, { type: 'done' })).toBe(true);
        expect(game.s.phase).not.toBe('fast');
    });
});

describe('版2：力のカードの山が尽きたとき', () => {
    it('ほかの精霊が選んでいる間は待ち、残らなければ問いを取り下げて進む', () => {
        const game = new Game(players, { seed: 3, spirits: ['lightning', 'earth'] });
        const [a, b] = game.s.spirits;
        a.step = 'grow';
        a.prompt = { kind: 'deck' };
        b.step = 'grow';
        b.prompt = { kind: 'pick', deck: 'minor', cards: [game.s.minor.deck[0]] };
        Object.assign(game.s.minor, { deck: [], discard: [] });
        Object.assign(game.s.major, { deck: [], discard: [] });
        expect(game.actors()).toEqual([1]);
        expect(game.applyCommand(1, { type: 'pick', card: b.prompt.cards[0] })).toBe(true);
        expect(a.prompt).toBe(null);
        expect(a.step).toBe('play');
    });
});

describe('版2：壊された存在', () => {
    it('成長では置き直せない（版のない対局では置き直せる）', () => {
        const sources = (options) => {
            const game = fastStart(options);
            game.s.spirits[0].destroyed = 1;
            return presenceSources(game.s, 0);
        };
        expect(sources()).not.toContain('destroyed');
        expect(sources({ rules: 1 })).toContain('destroyed');
    });

    it('版は記録に残り、版のない記録は版1で再現する', () => {
        const game = new Game(players, { seed: 3 });
        expect(game.persist().options.rules).toBe(2);
        expect(Game.replay(players, { seed: 3 }, []).s.rules).toBe(1);
    });
});
