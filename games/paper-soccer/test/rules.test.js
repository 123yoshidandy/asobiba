import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { fieldOf, createState, legalCommands, step, bounces } from '../public/js/rules.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a' }, { name: 'b' }];
const field = fieldOf('standard');
const to = (state, dx, dy) => ({ type: 'line', to: field.at(field.xOf(state.ball) + dx, field.yOf(state.ball) + dy) });

describe('決まり', () => {
    it('中央からは8方向に引ける。まっさらな点に着くと相手の番', () => {
        const state = createState();
        expect(legalCommands(state).length).toBe(8);
        const next = step(state, to(state, 0, -1)).state;
        expect(next.turn).toBe(2);
        expect(legalCommands(next).length).toBe(7);
    });

    it('線のある点に着くと、続けて引ける', () => {
        let state = createState();
        state = step(state, to(state, 0, -1)).state;
        state = step(state, to(state, 1, 0)).state;
        expect(bounces(state, field.center)).toBe(true);
        const turn = state.turn;
        state = step(state, { to: field.center }).state;
        expect(state.turn).toBe(turn);
    });

    it('壁の線は通れず、上のゴールに入れば先手の勝ち', () => {
        const left = { ...createState(), ball: field.at(0, 5) };
        expect(legalCommands(left).some(c => c.to === field.at(0, 4))).toBe(false);
        const front = { ...createState(), ball: field.at(4, 0), turn: 2 };
        const done = step(front, { to: field.at(4, -1) }).state;
        expect(done.over).toBe(true);
        expect(done.winner).toBe(1);
    });

    it('引く番の人が引けなくなったら、その人の負け', () => {
        // 角の点には、線が1本しかない
        const state = { ...createState(), ball: field.at(1, 1) };
        const done = step(state, { to: field.at(0, 0) }).state;
        expect(done.over).toBe(true);
        expect(done.reason).toBe('stuck');
        expect(done.winner).toBe(2);
    });

    it('記録からの再現', () => {
        const { game } = playMatch({ levels: ['normal', 'easy'], seed: 5 });
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).state).toEqual(game.state);
    });

    it('断る操作は状態を変えない', () => {
        const game = new Game(players);
        const before = structuredClone(game.state);
        expect(game.applyCommand(0, { type: 'line', to: 0 })).toBe(false);
        expect(game.state).toEqual(before);
    });
});

describe('CPU と定義', () => {
    it('CPU だけの対局が最後まで進み、ふつうはやさしいに勝ち越す', () => {
        const r = runMatches({ games: 10, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('知らない盤の大きさは、ふつうの盤になる', () => {
        const game = definition.create({ players: [{ id: 0, name: 'a' }, { id: 1, name: 'b' }], settings: { board: 'x' }, firstSeat: 0 });
        expect(game.state.board).toBe('standard');
    });
});
