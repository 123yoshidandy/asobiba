import { describe, it, expect } from 'vitest';
import Game, { placeMessage, fireMessage, resultText } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { FLEET, cellOf } from '../public/js/rules.js';

const ROWS = FLEET.map((_, i) => ({ x: 0, y: i, o: 'h' }));
const COLS = FLEET.map((_, i) => ({ x: i, y: 5, o: 'v' })); // 縦に並べる（上の5列、6行目から下）…長さ5の空母は y=5〜9
const humans = (opts) => new Game([{ name: 'あお' }, { name: 'あか' }], opts);
// 両方が置き終えた、撃ち合いの始まり。seat0 は横に、seat1 は縦に置く
const started = (opts = { seed: 3 }) => {
    const g = humans(opts);
    expect(g.applyCommand(0, { type: 'place', ships: ROWS }), g.lastError).toBe(true);
    expect(g.applyCommand(1, { type: 'place', ships: COLS }), g.lastError).toBe(true);
    return g;
};

describe('進行', () => {
    it('2人で遊ぶ。ほかの人数では作れない', () => {
        expect(() => new Game([{}])).toThrow();
        expect(() => new Game([{}, {}, {}])).toThrow();
    });

    it('先手はシードで決まり、同じシードなら同じ。どちらも出る', () => {
        expect(humans({ seed: 5 }).first).toBe(humans({ seed: 5 }).first);
        const firsts = new Set(Array.from({ length: 20 }, (_, seed) => humans({ seed }).first));
        expect(firsts).toEqual(new Set([0, 1]));
    });

    it('配置は両方が同時にでき、どちらが先でもよい。置いたあとは変えられない', () => {
        const g = humans({ seed: 1 });
        expect(g.actors()).toEqual([0, 1]);
        expect(g.current).toBe(null);
        expect(g.applyCommand(1, { type: 'place', ships: COLS })).toBe(true);
        expect(g.actors()).toEqual([0]);
        expect(g.applyCommand(1, { type: 'place', ships: COLS })).toBe(false);
        expect(g.lastError).toBe('もう配置しています');
        expect(g.applyCommand(0, { type: 'place', ships: ROWS })).toBe(true);
        expect(g.phase).toBe('battle');
        expect(g.current).toBe(g.first);
        expect(g.actors()).toEqual([g.first]);
        expect(g.applyCommand(0, { type: 'place', ships: ROWS })).toBe(false);
        expect(g.lastError).toBe('配置はもう終わっています');
    });

    it('正しくない配置は断り、状態を変えない', () => {
        const g = humans({ seed: 1 });
        const bad = [
            { type: 'place', ships: ROWS.slice(0, 3) },
            { type: 'place', ships: ROWS.map((s, i) => (i === 0 ? { x: 8, y: 0, o: 'h' } : s)) },
            { type: 'place', ships: ROWS.map((s, i) => (i === 1 ? { x: 0, y: 0, o: 'h' } : s)) },
            { type: 'place', ships: [null, null, null, null, null] },
            { type: 'place' },
            { type: 'proxy' }, null, 'fire'
        ];
        bad.forEach(command => expect(g.applyCommand(0, command)).toBe(false));
        expect(g.commands).toEqual([]);
        expect(g.state.fleets).toEqual([null, null]);
        expect(g.applyCommand(2, { type: 'place', ships: ROWS })).toBe(false);
    });

    it('配置の途中は撃てない。撃つのは手番の人だけ。撃ったマスと海の外は撃てない', () => {
        const g = humans({ seed: 2 });
        expect(g.applyCommand(0, { type: 'fire', x: 0, y: 0 })).toBe(false);
        expect(g.lastError).toBe('まだ配置の途中です');
        const s = started({ seed: 2 });
        const me = s.current;
        expect(s.applyCommand(1 - me, { type: 'fire', x: 0, y: 0 })).toBe(false);
        expect(s.lastError).toBe('あなたの番ではありません');
        expect(s.applyCommand(me, { type: 'fire', x: 10, y: 0 })).toBe(false);
        expect(s.applyCommand(me, { type: 'fire', x: 9, y: 9 })).toBe(true);
        expect(s.applyCommand(1 - me, { type: 'fire', x: 9, y: 9 })).toBe(true);
        expect(s.applyCommand(me, { type: 'fire', x: 9, y: 9 })).toBe(false);
        expect(s.lastError).toBe('そこはもう撃っています');
    });

    it('撃てる手は、まだ撃っていない相手の海のマスすべて', () => {
        const g = started();
        expect(g.legalActions()).toHaveLength(100);
        g.applyCommand(g.current, { type: 'fire', x: 4, y: 4 });
        g.applyCommand(g.current, { type: 'fire', x: 4, y: 4 });
        expect(g.legalActions()).toHaveLength(99);
    });

    it('撃つと、命中・はずれ・撃沈が出来事に残り、沈めた艦の位置が分かる', () => {
        const g = started({ seed: 3, chain: true });
        const me = g.current;
        // seat0 の艦は 1〜5 行目に横一列。seat1 の艦は、6〜10 行目に縦に置いた（列0 が空母）
        const target = me === 0 ? COLS : ROWS;
        const first = target[4]; // 駆逐艦（2）
        const cells = first.o === 'h' ? [[first.x, first.y], [first.x + 1, first.y]] : [[first.x, first.y], [first.x, first.y + 1]];
        g.applyCommand(me, { type: 'fire', x: cells[0][0], y: cells[0][1] });
        g.applyCommand(me, { type: 'fire', x: cells[1][0], y: cells[1][1] });
        const fires = g.events.filter(e => e.type === 'fire');
        expect(fires.map(e => e.result)).toEqual(['hit', 'sunk']);
        expect(fires[1].ship).toMatchObject({ id: 'destroyer', index: 4, len: 2 });
        expect(resultText(fires[1])).toContain('駆逐艦を撃沈');
        expect(g.current).toBe(me); // 命中したので続けて撃てる
    });

    it('全艦を沈めると終わり、勝った席が決まる。終わったら操作を受け付けない', () => {
        const g = started({ seed: 4, chain: true });
        const me = g.current;
        const target = me === 0 ? COLS : ROWS;
        target.forEach((ship, i) => {
            for (let k = 0; k < FLEET[i].len; k++) {
                expect(g.applyCommand(me, { type: 'fire', x: ship.x + (ship.o === 'h' ? k : 0), y: ship.y + (ship.o === 'v' ? k : 0) }), g.lastError).toBe(true);
            }
        });
        expect(g.isOver()).toBe(true);
        expect(g.winner).toBe(me);
        expect(g.events.at(-1)).toMatchObject({ type: 'end', winner: me });
        expect(g.applyCommand(1 - me, { type: 'fire', x: 9, y: 9 })).toBe(false);
        expect(g.lastError).toBe('ゲームは終わっています');
        expect(g.actors()).toEqual([]);
    });

    it('断る理由の文が出る', () => {
        expect(placeMessage({ code: 'overlap', index: 1 })).toContain('戦艦');
        expect(placeMessage({ code: 'range', index: 0 })).toContain('空母');
        expect(fireMessage({ code: 'repeat' })).toBe('そこはもう撃っています');
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態に再現できる（先手・設定も同じ）', () => {
        const g = started({ seed: 11, chain: true });
        for (let i = 0; i < 60 && !g.isOver(); i++) {
            const a = g.legalActions()[(i * 7) % g.legalActions().length];
            expect(g.applyCommand(g.current, a)).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(g.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(g.state));
        expect(again.first).toBe(g.first);
        expect(again.options.chain).toBe(true);
        expect(again.commands).toEqual(g.commands);
    });

    it('配置の記録の順（どちらが先か）が違っても、同じ状態になる', () => {
        const a = humans({ seed: 6 });
        a.applyCommand(0, { type: 'place', ships: ROWS });
        a.applyCommand(1, { type: 'place', ships: COLS });
        const b = humans({ seed: 6 });
        b.applyCommand(1, { type: 'place', ships: COLS });
        b.applyCommand(0, { type: 'place', ships: ROWS });
        expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    });

    it('通らない記録は、再現を止める', () => {
        const g = started();
        const saved = g.persist();
        saved.commands.push({ playerId: 0, command: { type: 'fire', x: 99, y: 0 } });
        expect(() => Game.replay(saved.players, saved.options, saved.commands)).toThrow();
    });

    it('余計な項目は記録しない', () => {
        const g = started();
        g.applyCommand(g.current, { type: 'fire', x: 1, y: 1, extra: 'x'.repeat(50) });
        expect(g.commands.at(-1).command).toEqual({ type: 'fire', x: 1, y: 1 });
        const place = humans({ seed: 1 });
        place.applyCommand(0, { type: 'place', ships: ROWS.map(s => ({ ...s, junk: 1 })) });
        expect(place.commands[0].command.ships).toEqual(ROWS);
    });
});

describe('見える範囲（ビュー）', () => {
    it('相手の艦の位置は、沈めるまでビューに入らない。シードも入らない', () => {
        const g = started({ seed: 8 });
        const me = g.current;
        const opp = 1 - me;
        // 相手の艦に1回当てる（沈めない）
        const target = opp === 0 ? ROWS : COLS;
        g.applyCommand(me, { type: 'fire', x: target[0].x, y: target[0].y });
        const view = createGameView(g, me);
        expect(view.theirs.fleet).toBe(null);
        expect(view.theirs.sunk).toEqual([]);
        expect(view.theirs.remaining).toEqual([5, 4, 3, 3, 2]);
        expect(view.theirs.shots.filter(v => v !== 0)).toHaveLength(1);
        const json = JSON.stringify(view);
        expect(json).not.toContain('seed');
        expect(json).not.toContain('"commands"');
        // 自分の艦の位置は見えるが、相手の海・出来事・人の欄に、沈めていない艦の位置（向き）は入らない
        expect(JSON.stringify([view.theirs, view.events, view.players])).not.toMatch(/"o":"[hv]"/);
        // 自分の艦は見える
        expect(view.mine.ships).toHaveLength(5);
        // 相手のビューには、自分の艦の位置が入らない
        const rival = createGameView(g, opp);
        expect(rival.theirs.fleet).toBe(null);
        expect(rival.mine.incoming[cellOf(target[0].x, target[0].y)]).toBe(2);
    });

    it('配置の途中は、相手が置いたかどうかだけが分かる', () => {
        const g = humans({ seed: 1 });
        g.applyCommand(1, { type: 'place', ships: COLS });
        const view = createGameView(g, 0);
        expect(view.phase).toBe('place');
        expect(view.players.map(p => p.placed)).toEqual([false, true]);
        expect(view.mine.ships).toBe(null);
        expect(JSON.stringify(view)).not.toMatch(/"o":"[hv]"/); // 艦の位置（向き）はどこにも入らない
        // 配置の出来事には、位置が入らない
        expect(view.events.find(e => e.type === 'place')).toEqual({ seq: 1, type: 'place', seat: 1 });
    });

    it('沈めた艦は位置つきで見える。終わったら、相手の残りの艦の位置も見える', () => {
        const g = started({ seed: 4, chain: true });
        const me = g.current;
        const target = me === 0 ? COLS : ROWS;
        const [ship] = target.slice(4);
        for (let k = 0; k < 2; k++) g.applyCommand(me, { type: 'fire', x: ship.x + (ship.o === 'h' ? k : 0), y: ship.y + (ship.o === 'v' ? k : 0) });
        const mid = createGameView(g, me);
        expect(mid.theirs.sunk).toHaveLength(1);
        expect(mid.theirs.sunk[0]).toMatchObject({ id: 'destroyer', x: ship.x, y: ship.y, o: ship.o });
        expect(mid.theirs.fleet).toBe(null);
        // 全部沈めて終わらせる
        target.slice(0, 4).forEach((s, i) => {
            for (let k = 0; k < FLEET[i].len; k++) g.applyCommand(me, { type: 'fire', x: s.x + (s.o === 'h' ? k : 0), y: s.y + (s.o === 'v' ? k : 0) });
        });
        expect(createGameView(g, me).over).toBe(true);
        expect(createGameView(g, me).theirs.fleet).toHaveLength(5);
        // 負けた側にも、相手の艦（勝った側の艦）が見える
        expect(createGameView(g, 1 - me).theirs.fleet).toHaveLength(5);
    });

    it('観戦者には、どちらの海も入らない。since より前の出来事は送らない', () => {
        const g = started();
        const view = createGameView(g, null, { since: g.eventSeq - 1 });
        expect(view.mine).toBe(null);
        expect(view.theirs).toBe(null);
        expect(view.events.every(e => e.seq > g.eventSeq - 1)).toBe(true);
    });

    it('ビューは JSON にしても変わらない', () => {
        const g = started();
        const view = createGameView(g, 0);
        expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    });
});
