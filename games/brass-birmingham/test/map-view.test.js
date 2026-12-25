import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { LOCATIONS, MERCHANTS, LINKS } from '../public/js/data.js';
import { currentSeat, trial, buildOptions, networkOptions, sellOptions } from '../public/js/rules.js';
import { makeGame } from './helpers.js';
import { stubDom, FakeElement } from './fake-dom.js';

let UI;
let MapView;
beforeAll(async () => {
    stubDom();
    MapView = (await import('../public/js/map-view.js')).default;
    UI = (await import('../public/js/ui.js')).default;
});
afterAll(() => vi.unstubAllGlobals());

// 画面が押せるようにする対象（ui.js の mapPicks を、そのビューで呼ぶ）を描いて、押せる id を返す
const targets = (map, view, seat, mode) => {
    const { state } = view;
    const self = {
        view: { state, seat }, mode,
        options: { build: buildOptions(state, seat), network: networkOptions(state, seat), sell: sellOptions(state, seat) },
        networkChoices: UI.prototype.networkChoices, sellChoices: UI.prototype.sellChoices
    };
    map.render(state, UI.prototype.mapPicks.call(self));
    return map.targets.map(t => t.id).sort();
};

describe('地図の描画', () => {
    it('すべての町・商人・つながりを描く。選んでいなければ、押せる対象はない', () => {
        const map = new MapView(new FakeElement());
        const { state } = createGameView(makeGame(2), 0);
        map.setup(state);
        map.render(state);
        const names = (layer, cls) => layer.all().filter(n => n.attrs.class === cls).map(n => n.textContent);
        expect(names(map.layers.towns, 'town-name')).toEqual(Object.values(LOCATIONS).map(l => l.name));
        expect(names(map.layers.merchants, 'merchant-name')).toEqual(Object.values(MERCHANTS).map(m => m.name));
        // 3つの町にまたがるつながりは、線が2本
        expect(map.layers.links.children).toHaveLength(LINKS.reduce((sum, l) => sum + l.ends.length - 1, 0));
        expect(map.targets).toEqual([]);
    });

    it('建てる・ネットワーク・売る：押せる対象は、合法手と一致する', () => {
        const found = { build: 0, network: 0, sell: 0 };
        for (let seed = 1; seed <= 2; seed++) {
            const game = makeGame(3, seed);
            game.players.forEach(p => { p.isCPU = true; });
            const map = new MapView(new FakeElement());
            map.setup(game.state);
            for (let step = 0; step < 200 && cpuActors(game).length > 0; step++) {
                const seat = currentSeat(game.state);
                if (seat !== null && step % 7 === 0) {
                    const { state } = game;
                    const { hand } = state.players[seat];
                    const view = createGameView(game, seat);
                    const ok = (command) => trial(state, seat, command).ok;

                    const slots = Object.entries(LOCATIONS).flatMap(([loc, def]) => def.slots.map((allowed, i) => ({ slot: `${loc}:${i}`, allowed })))
                        .filter(({ slot, allowed }) => allowed.some(industry => hand.some(card => ok({ type: 'build', card: card.id, slot, industry }))))
                        .map(s => s.slot).sort();
                    expect(targets(map, view, seat, { type: 'build' })).toEqual(slots);
                    found.build += slots.length;

                    const links = LINKS.filter(l => ok({ type: 'network', card: hand[0]?.id, links: [l.id] })).map(l => l.id).sort();
                    expect(targets(map, view, seat, { type: 'network', links: [] })).toEqual(links);
                    found.network += links.length;

                    const sales = Object.keys(state.board)
                        .filter(slot => Object.keys(state.merchants).some(merchant => ok({ type: 'sell', card: hand[0]?.id, sales: [{ slot, merchant }] })))
                        .sort();
                    expect(targets(map, view, seat, { type: 'sell', sales: [] })).toEqual(sales);
                    found.sell += sales.length;
                }
                runCpuStep(game, cpuActors(game)[0]);
            }
        }
        expect(found.build).toBeGreaterThan(0);
        expect(found.network).toBeGreaterThan(0);
        expect(found.sell).toBeGreaterThan(0);
    });
});
