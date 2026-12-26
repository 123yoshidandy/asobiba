/**
 * 詰め問題の盤：決まった盤・手持ち・残り HP から始める対戦
 * ルールは版3のまま。乱数はいつも真ん中の値（命中が50%より高い技は当たり、ダメージは中くらい）
 * 1手詰めは自分の1フェイズ、2手詰め（turns: 2）は 自分 → 相手 → 自分。最後の自分のフェイズが終わったときに相手が残っていれば失敗
 * 相手は問題に書いた戦術ルールどおりに、番号順に1体ずつ動く。普通の対戦の計算・記録・版は変えない
 * 問題：{ id, turns?, map: { blocks, grass, water, high }, own: [{ id, moves, x, y, hp?, item? }], foe: [{ id, moves?, rules?, x, y, hp?, item? }] }（moves を省くと、おすすめの4つ。おすすめを替えるときは、出てくる駒に前の4つを書いて固定する）
 */

import Game, { makeUnit } from './game.js';
import { SPECIES } from './data.js';
import { planTactics } from './rules.js';

const cells = (list = []) => list.map(c => [...c]);

export function puzzleGame(def, commands = [], name = 'あなた') {
    const game = new Game([{ name }, { name: '相手', isCPU: true }], { seed: 1, rules: 3, map: 0, first: 0, puzzle: def.id });
    const map = def.map ?? {};
    game.map = { id: 0, name: '詰め', blocks: cells(map.blocks), grass: cells(map.grass), water: cells(map.water), high: cells(map.high) };
    game.phase = 'battle';
    game.teams = [def.own, def.foe];
    game.sides = [def.own, def.foe].map((list, seat) => ({
        units: list.map((e, i) => {
            const unit = makeUnit({ id: e.id, moves: e.moves ?? SPECIES[e.id].set, rules: e.rules ?? [], item: e.item ?? null }, seat, i, 3);
            return Object.assign(unit, { x: e.x, y: e.y, hp: e.hp ?? unit.maxHp });
        })
    }));
    game.random = () => 0.5;
    game.endPhase = function () {
        if (this.result) return;
        if (this.current === 0 && this.round >= (def.turns ?? 1)) this.finish(1, 'time');
        else Game.prototype.endPhase.call(this);
    };
    for (const command of commands) {
        if (!game.applyCommand(0, command)) throw new Error(game.lastError);
        while (foeStep(game));
    }
    return game;
}

// 相手の番なら、次の1体を戦術ルールのとおりに動かして true。相手の手は commands に残さない（自分の手から打ち直せる）
export function foeStep(game) {
    if (game.result || game.current !== 1) return false;
    const i = game.sides[1].units.findIndex(u => !u.fainted && !u.acted);
    game.events = [];
    if (i < 0) game.endPhase();
    else {
        const plan = planTactics(game, 1, i);
        game.resolve(1, i, plan.to, plan.move, plan.target, plan.rule);
    }
    return true;
}
