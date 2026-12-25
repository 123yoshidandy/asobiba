import { beforeEach, describe, expect, it, vi } from 'vitest';

// 縦持ちかどうかは portrait.matches で切り替える
const portrait = { matches: true, addEventListener: () => {} };

const fakeElement = (extra = {}) => {
    const listeners = {};
    return {
        addEventListener: (type, fn) => { listeners[type] = fn; },
        emit: (type, event = {}) => listeners[type]?.(event),
        ...extra
    };
};

const fakeMap = () => {
    const attrs = { viewBox: '0 0 1000 500' };
    const svg = { dataset: {}, getAttribute: (k) => attrs[k], setAttribute: (k, v) => { attrs[k] = v; } };
    const map = fakeElement({
        clientWidth: 390,
        querySelector: () => svg,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 })
    });
    return { map, width: () => Number(attrs.viewBox.split(' ')[2]), box: () => attrs.viewBox };
};

const press = (controls, zoom) => controls.emit('click', { target: { closest: () => ({ dataset: { zoom } }) } });

let zoom;
beforeEach(async () => {
    vi.resetModules();
    portrait.matches = true;
    vi.stubGlobal('window', { matchMedia: () => portrait });
    vi.stubGlobal('ResizeObserver', class { observe() {} });
    zoom = await import('../src/map-zoom.js');
});

describe('地図の拡大', () => {
    it('設定がなければ、最初は1.7倍で、4倍まで', () => {
        const { map, width } = fakeMap();
        const controls = fakeElement();
        zoom.initMapZoom(map, controls);
        zoom.applyMapZoom(map);
        expect(width()).toBeCloseTo(1000 / 1.7);
        for (let i = 0; i < 10; i++) press(controls, 'in');
        expect(width()).toBeCloseTo(250);
    });

    it('上限と最初の度合いを、ゲームごとに変えられる', () => {
        const { map, width } = fakeMap();
        const controls = fakeElement();
        zoom.initMapZoom(map, controls, { maxZoom: 5, defaultZoom: 1.9 });
        zoom.applyMapZoom(map);
        expect(width()).toBeCloseTo(1000 / 1.9);
        for (let i = 0; i < 10; i++) press(controls, 'in');
        expect(width()).toBeCloseTo(200);
    });

    it('全体を見るボタンのあと、resetMapZoom で最初の度合いに戻る', () => {
        const { map, width } = fakeMap();
        const controls = fakeElement();
        zoom.initMapZoom(map, controls, { defaultZoom: 2 });
        press(controls, 'fit');
        expect(width()).toBeCloseTo(1000);
        zoom.resetMapZoom();
        zoom.applyMapZoom(map);
        expect(width()).toBeCloseTo(500);
    });

    it('動かしたあとの click は、下の都市に届けない', () => {
        const { map } = fakeMap();
        zoom.initMapZoom(map, fakeElement());
        map.emit('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
        map.emit('pointermove', { pointerId: 1, clientX: 140, clientY: 100 });
        map.emit('pointerup', { pointerId: 1 });
        const click = { stopPropagation: vi.fn(), preventDefault: vi.fn() };
        map.emit('click', click);
        expect(click.stopPropagation).toHaveBeenCalled();
    });

    it('縦持ちで動かしたあと横持ちにしても、最初のタップは届く', () => {
        const { map } = fakeMap();
        zoom.initMapZoom(map, fakeElement());
        map.emit('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
        map.emit('pointermove', { pointerId: 1, clientX: 140, clientY: 100 });
        map.emit('pointerup', { pointerId: 1 });
        portrait.matches = false;
        map.emit('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 100 });
        map.emit('pointerup', { pointerId: 2 });
        const click = { stopPropagation: vi.fn(), preventDefault: vi.fn() };
        map.emit('click', click);
        expect(click.stopPropagation).not.toHaveBeenCalled();
    });

    it('横持ちでは、描いたままの全体を見せる', () => {
        portrait.matches = false;
        const { map, box } = fakeMap();
        const controls = fakeElement();
        zoom.initMapZoom(map, controls);
        press(controls, 'in');
        zoom.applyMapZoom(map);
        expect(box()).toBe('0 0 1000 500');
    });
});
