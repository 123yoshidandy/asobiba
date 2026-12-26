/**
 * 詰め問題の盤：決まった盤・手持ち・残り HP から始める、自分の1フェイズだけの対戦
 * ルールは版3のまま。乱数はいつも真ん中の値（命中が50%より高い技は当たり、ダメージは中くらい）
 * フェイズが終わったときに相手が残っていれば失敗。普通の対戦の計算・記録・版は変えない
 * 問題：{ id, map: { blocks, grass, water, high }, own: [{ id, moves, x, y, hp?, item? }], foe: [{ id, moves?, x, y, hp?, item? }] }（moves を省くと、おすすめの4つ。おすすめを替えるときは、出てくる駒に前の4つを書いて固定する）
 */

import Game, { makeUnit } from './game.js';
import { SPECIES } from './data.js';

const cells = (list = []) => list.map(c => [...c]);

export function puzzleGame(def, commands = [], name = 'あなた') {
    const game = new Game([{ name }, { name: '相手', isCPU: true }], { seed: 1, rules: 3, map: 0, first: 0, puzzle: def.id });
    const map = def.map ?? {};
    game.map = { id: 0, name: '詰め', blocks: cells(map.blocks), grass: cells(map.grass), water: cells(map.water), high: cells(map.high) };
    game.phase = 'battle';
    game.teams = [def.own, def.foe];
    game.sides = [def.own, def.foe].map((list, seat) => ({
        units: list.map((e, i) => {
            const unit = makeUnit({ id: e.id, moves: e.moves ?? SPECIES[e.id].set, rules: [], item: e.item ?? null }, seat, i, 3);
            return Object.assign(unit, { x: e.x, y: e.y, hp: e.hp ?? unit.maxHp });
        })
    }));
    game.random = () => 0.5;
    game.endPhase = function () {
        if (!this.result) this.finish(1, 'time');
    };
    for (const command of commands) {
        if (!game.applyCommand(0, command)) throw new Error(game.lastError);
    }
    return game;
}
