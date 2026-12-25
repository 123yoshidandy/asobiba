// Worker：記録から対局を作り直し、CPU の1手かヒントを返す。game.js と cpu-player.js はゲームのものなので、代わりを渡す
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(new URL('../src/cpu-worker.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '');

function ask(data, { canMove = true } = {}) {
    let listener;
    let sent;
    const self = { addEventListener: (type, run) => { listener = run; }, postMessage: (message) => { sent = message; } };
    const Game = { replay: (players, options, commands) => ({ commands: [...commands] }) };
    const runCpuStep = (game) => { if (canMove) game.commands.push('cpu'); };
    const suggest = (game, seat) => `hint ${seat}`;
    new Function('self', 'Game', 'runCpuStep', 'suggest', source)(self, Game, runCpuStep, suggest);
    listener({ data });
    return sent;
}

const saved = { players: [], options: {}, commands: ['a'] };

describe('CPU の Worker', () => {
    it('打った手を返し、打てなければ null', () => {
        expect(ask({ id: 1, saved })).toEqual({ id: 1, entry: 'cpu' });
        expect(ask({ id: 2, saved }, { canMove: false })).toEqual({ id: 2, entry: null });
    });

    it('ヒントは、その席のおすすめの手', () => {
        expect(ask({ id: 3, saved, hint: 0 })).toEqual({ id: 3, entry: 'hint 0' });
    });
});
