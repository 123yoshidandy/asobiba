import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import Playback, { POCKET_ANIM } from '../public/js/playback.js';
import { FRAME_RATE, POCKETS, R } from '../public/js/physics.js';

const potShot = () => {
    const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 });
    game.state.breakShot = false;
    game.state.current = 0;
    const target = { x: 24, y: 24 };
    const d = Math.hypot(24, 24);
    const ghost = { x: target.x + 24 / d * 2 * R, y: target.y + 24 / d * 2 * R };
    game.state.balls = Array.from({ length: 10 }, (_, id) => ({ id, x: 0, y: 0, out: true }));
    game.state.balls[0] = { id: 0, x: ghost.x + 36, y: ghost.y + 36, out: false };
    game.state.balls[1] = { id: 1, ...target, out: false };
    game.state.balls[9] = { id: 9, x: 100, y: 230, out: false };
    game.applyCommand(0, { type: 'shoot', dx: -0.7071068, dy: -0.7071068, power: 50, spin: 0 });
    return game;
};

describe('軌道の再生', () => {
    it('時刻0は打つ前の位置、終わりは止まった位置。動かなかったボールはそのまま', () => {
        const game = potShot();
        const shot = game.lastShot;
        const pb = new Playback(shot, game.state.balls);
        const start = pb.at(0);
        expect(start.find(b => b.id === 1).x).toBeCloseTo(24, 1);
        expect(start.find(b => b.id === 9)).toMatchObject({ x: 100, y: 230 });
        const end = pb.at(pb.duration);
        const cue = end.find(b => b.id === 0);
        expect(cue.x).toBeCloseTo(game.state.balls[0].x, 0);
        expect(cue.y).toBeCloseTo(game.state.balls[0].y, 0);
    });

    it('コマの間は直線でつなぐ。落ちたボールはポケットへ寄りながら縮んで、消える', () => {
        const game = potShot();
        const pb = new Playback(game.lastShot, game.state.balls);
        const track = game.lastShot.tracks.find(t => t.id === 1);
        const mid = track.out / 2 / FRAME_RATE;
        const a = pb.at(mid).find(b => b.id === 1);
        expect(a.scale).toBe(1);
        const sinking = pb.at((track.out + 2) / FRAME_RATE).find(b => b.id === 1);
        expect(sinking.scale).toBeLessThan(1);
        const P = POCKETS[track.pocket];
        const last = track.p.length / 2 - 1;
        const rest = { x: track.p[last * 2] / 10, y: track.p[last * 2 + 1] / 10 };
        expect(Math.hypot(sinking.x - P.x, sinking.y - P.y)).toBeLessThan(Math.hypot(rest.x - P.x, rest.y - P.y) + 0.01);
        expect(pb.at(track.out / FRAME_RATE + POCKET_ANIM + 0.05).find(b => b.id === 1)).toBeUndefined();
    });

    it('音の出来事を、時刻の区間で取り出せる（衝突・クッション・ポケット）', () => {
        const game = potShot();
        const pb = new Playback(game.lastShot, game.state.balls);
        const all = pb.eventsBetween(0, pb.duration);
        expect(all.length).toBe(game.lastShot.events.length);
        expect(all.some(e => e[1] === 0)).toBe(true);
        expect(all.some(e => e[1] === 2)).toBe(true);
        expect(pb.eventsBetween(0, 0)).toEqual([]);
    });
});
