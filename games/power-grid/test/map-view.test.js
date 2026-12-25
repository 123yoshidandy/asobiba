import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { MAPS } from '../public/js/maps.js';
import { newGame, players, ALL } from './helpers.js';
import { stubDom, FakeElement } from './fake-dom.js';

let UI;
let MapView;
beforeAll(async () => {
    stubDom();
    MapView = (await import('../public/js/map-view.js')).default;
    UI = (await import('../public/js/ui.js')).default;
});
afterAll(() => vi.unstubAllGlobals());

const copy = (game) => Object.assign(Object.create(Game.prototype), structuredClone({ ...game, random: undefined }), { random: game.random });
const create = (mapId, regions) => {
    const view = new MapView(new FakeElement());
    view.setMap(mapId, regions);
    return view;
};
const data = (layer, name) => layer.all().filter(n => n.attrs[`data-${name}`] !== undefined).map(n => n.attrs[`data-${name}`]);

describe('地図の描画', () => {
    for (const [mapId, map] of Object.entries(MAPS)) {
        it(`${map.name}：すべての都市と線を描き、使う地域の線に費用を出す`, () => {
            const regions = [...new Set(map.cities.map(c => c.region))].slice(0, 3);
            const { layers } = create(mapId, regions);
            expect(layers.cities.all().filter(n => n.attrs.class === 'name').map(n => n.textContent)).toEqual(map.cities.map(c => c.name));
            expect(layers.links.children).toHaveLength(map.links.length);
            const active = new Set(map.cities.filter(c => regions.includes(c.region)).map(c => c.id));
            const costs = map.links.filter(([a, b, cost]) => active.has(a) && active.has(b) && cost > 0).map(([, , cost]) => String(cost));
            expect(layers.costs.all().filter(n => n.tag === 'text').map(n => String(n.textContent))).toEqual(costs);
        });
    }

    it('建てる番：押せる都市は、お金を払って建てられる都市と一致する。家も全部描く', () => {
        const game = new Game(players(3, true), { seed: 5, map: 'germany', regions: ALL.slice(0, 3) });
        game.players.forEach(p => { p.isCPU = true; });
        const map = create(game.mapId, game.regions);
        let checked = 0;
        for (let step = 0; step < 600 && !game.isOver(); step++) {
            if (game.phase === 'build') {
                const [seat] = game.actors();
                const view = createGameView(game, seat);
                map.render({ houses: view.houses, pick: UI.prototype.buildPick.call({}, view) });
                const legal = MAPS[game.mapId].cities.filter(c => copy(game).applyCommand(seat, { type: 'build', city: c.id })).map(c => c.id);
                expect(data(map.layers.marks, 'city').sort()).toEqual(legal.sort());
                expect(data(map.layers.houses, 'house')).toHaveLength(Object.values(view.houses).flat().length);
                checked += legal.length;
            }
            runCpuStep(game);
        }
        expect(checked).toBeGreaterThan(0);
    });

    it('建てる番でなければ、押せる都市はない', () => {
        const game = newGame(3);
        const map = create(game.mapId, game.regions);
        map.render({ houses: createGameView(game, 0).houses });
        expect(data(map.layers.marks, 'city')).toEqual([]);
    });
});
