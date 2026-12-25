import { describe, it, expect } from 'vitest';
import { nearestSpot, HEX_SIZE, TOUCH_RADIUS } from '../public/js/board-view.js';
import { GEOMETRY } from '../public/js/board.js';
import { spotTaken, collectNews, pointBreakdown } from '../public/js/game-view.js';

const pos = ({ x, y }) => ({ x: x * HEX_SIZE, y: y * HEX_SIZE });

describe('盤面の当たり', () => {
    const vertex = GEOMETRY.vertices[0];
    const next = vertex.neighbors[0];
    const between = (t) => {
        const a = pos(vertex);
        const b = pos(GEOMETRY.vertices[next]);
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    };

    it('隣の角と重なる所は、近いほうを選ぶ', () => {
        const spots = { vertices: [vertex.id, next] };
        expect(nearestSpot(between(0.4), spots)).toEqual({ kind: 'vertex', id: vertex.id });
        expect(nearestSpot(between(0.6), spots)).toEqual({ kind: 'vertex', id: next });
    });

    it('辺は中点に近いものを選び、届かない所では何も選ばない', () => {
        const edge = GEOMETRY.edges[vertex.edges[0]];
        const mid = pos(edge);
        expect(nearestSpot(mid, { edges: vertex.edges })).toEqual({ kind: 'edge', id: edge.id });
        expect(nearestSpot({ x: mid.x + TOUCH_RADIUS * 10, y: mid.y }, { edges: vertex.edges })).toBeNull();
    });
});

describe('下書きの場所が取られたか', () => {
    const view = () => ({ me: { id: 0 }, buildings: GEOMETRY.vertices.map(() => null), roads: GEOMETRY.edges.map(() => null) });

    it('開拓地は、その角か隣の角にほかの人が建てたら置けない', () => {
        const draft = { kind: 'vertex', id: 0, piece: 'settlement' };
        const state = view();
        expect(spotTaken(state, draft)).toBe(false);
        state.buildings[GEOMETRY.vertices[0].neighbors[0]] = { owner: 1, type: 'settlement' };
        expect(spotTaken(state, draft)).toBe(true);
    });

    it('道は、その辺にほかの人の道があれば取られている', () => {
        const state = view();
        state.roads[3] = 0;
        expect(spotTaken(state, { kind: 'edge', id: 3, piece: 'road' })).toBe(false);
        state.roads[3] = 2;
        expect(spotTaken(state, { kind: 'edge', id: 3, piece: 'road' })).toBe(true);
    });
});

describe('ほかの人がしたこと', () => {
    const events = [
        { type: 'build', player: 1, piece: 'road', at: 5 },
        { type: 'build', player: 0, piece: 'settlement', at: 7 },
        { type: 'robber', player: 1, from: 0, to: 3 },
        { type: 'steal', from: 0, to: 1, resource: null }
    ];

    it('自分のしたことを除いて、席ごとにためる', () => {
        const news = collectNews(new Map(), events, [0, 1]);
        expect([...news.get(0).edges]).toEqual([5]);
        expect([...news.get(0).vertices]).toEqual([]);
        expect(news.get(0).robber).toBe(true);
        expect(news.get(0).acts.get(1)).toEqual(['road', 'steal']);
        expect([...news.get(1).vertices]).toEqual([7]);
        expect(news.get(1).robber).toBe(false);
    });
});

describe('点の内訳', () => {
    it('建物・称号・勝利点カードに分ける', () => {
        const view = {
            board: {},
            buildings: [{ owner: 0, type: 'settlement' }, { owner: 0, type: 'city' }, { owner: 1, type: 'city' }],
            longestRoad: 0,
            largestArmy: 1,
            players: [{ devCards: [{ type: 'victoryPoint' }, { type: 'knight' }] }]
        };
        expect(pointBreakdown(view, 0)).toEqual({ settlement: 1, city: 2, longestRoad: 2, largestArmy: 0, victoryPoint: 1 });
    });
});
