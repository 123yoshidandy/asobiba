import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { renderMap } from '../public/js/map-view.js';
import { CITIES, ROMA, ROADS, PROVINCES } from '../public/js/map.js';
import { newGame, cardOf } from './helpers.js';
import { stubDom } from './fake-dom.js';

let UI;
beforeAll(async () => {
    stubDom();
    UI = (await import('../public/js/ui.js')).default;
});
afterAll(() => vi.unstubAllGlobals());

const marked = (svg, name) => new Set([...svg.matchAll(new RegExp(` data-${name}="([^"]+)"`, 'g'))].map(m => m[1]));
const copy = (game) => Object.assign(Object.create(Game.prototype), structuredClone({ ...game, random: undefined }), { random: game.random });
const accepts = (game, command) => copy(game).applyCommand(game.current, command);
// 画面と同じ判定（ui.js の関数）を、そのビューで呼ぶ
const screenOf = (game) => {
    const view = createGameView(game, game.current);
    const self = { view, me: view.players[view.you] };
    Object.setPrototypeOf(self, { buildCost: UI.prototype.buildCost, canBuild: UI.prototype.canBuild });
    return { view, self };
};

describe('地図の描画', () => {
    it('すべての都市と道を描く。押せるものを指定しなければ、押せる印はない', () => {
        const svg = renderMap(createGameView(newGame(3), 0));
        expect(marked(svg, 'city-id')).toEqual(new Set([ROMA, ...CITIES].map(c => c.id)));
        expect(svg.match(/<path class="road (land|sea)"/g)).toHaveLength(ROADS.length);
        PROVINCES.forEach(pr => expect(svg).toContain(`>${pr.ja}</text>`));
        for (const name of ['city', 'road', 'province', 'colonist']) expect(marked(svg, name).size).toBe(0);
    });

    it('建築家の番：光る道と都市は、移動と建築ができる先と一致する', () => {
        let roads = 0;
        let cities = 0;
        for (let seed = 1; seed <= 3; seed++) {
            const game = newGame(3, seed);
            game.players.forEach(p => { p.isCPU = true; });
            for (let step = 0; step < 150 && !game.isOver(); step++) {
                const seat = game.current;
                if (game.phase === 'turn' && cardOf(game, seat, 'architect') !== undefined) {
                    const trial = copy(game);
                    if (trial.applyCommand(seat, { type: 'play', card: cardOf(game, seat, 'architect') })) {
                        const { view, self } = screenOf(trial);
                        const colonist = view.colonists.find(c => c.owner === view.you && UI.prototype.reachableRoads.call(self, c).length > 0);
                        const glowRoads = colonist ? UI.prototype.reachableRoads.call(self, colonist) : [];
                        const glowCities = UI.prototype.buildableCities.call(self).filter(city => self.canBuild(city));
                        const svg = renderMap(view, { glowRoads, glowCities });
                        if (colonist) {
                            const legal = ROADS.filter(r => accepts(trial, { type: 'move', colonist: colonist.id, road: r.id })).map(r => String(r.id));
                            expect(marked(svg, 'road')).toEqual(new Set(legal));
                            roads += legal.length;
                        }
                        const legal = CITIES.filter(c => accepts(trial, { type: 'build', city: c.id })).map(c => c.id);
                        expect(marked(svg, 'city')).toEqual(new Set(legal));
                        cities += legal.length;
                    }
                }
                runCpuStep(game);
            }
        }
        expect(roads).toBeGreaterThan(0);
        expect(cities).toBeGreaterThan(0);
    });

    it('属州総督：押せる州は、生産できる州と一致する', () => {
        const game = newGame(3);
        game.bonus[PROVINCES[0].id].active = false;
        const seat = game.current;
        const card = cardOf(game, seat, 'prefect');
        const view = createGameView(game, seat);
        const svg = renderMap(view, { glowProvinces: PROVINCES.filter(pr => view.bonus[pr.id].active).map(pr => pr.id) });
        const legal = PROVINCES.filter(pr => accepts(game, { type: 'play', card, province: pr.id })).map(pr => String(pr.id));
        expect(legal).toHaveLength(PROVINCES.length - 1);
        expect(marked(svg, 'province')).toEqual(new Set(legal));
    });
});
