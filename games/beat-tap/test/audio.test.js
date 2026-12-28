import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ renders: new Map() }));

vi.mock('../public/js/music.js', () => ({
    music: { unlock() {}, onChange: () => () => {}, context: { state: 'running' } }
}));
// 曲の書き出しは、テストから好きな順に終わらせる
vi.mock('../public/js/sound/engine.mjs', () => ({
    default: {
        library: () => ({ songs: new Proxy({}, { get: (_, name) => name }) }),
        renderSong: (name) => new Promise((resolve) => {
            state.renders.set(name, () => resolve({ name, numberOfChannels: 0 }));
        })
    }
}));

const { SongClock } = await import('../public/js/audio.js');

describe('曲の準備', () => {
    it('前の曲の書き出しが遅れて終わっても、あとから選んだ曲のまま', async () => {
        const clock = new SongClock();
        const first = clock.prepare('dawn');
        await vi.waitFor(() => expect(state.renders.has('dawn')).toBe(true));
        const second = clock.prepare('rink');
        await vi.waitFor(() => expect(state.renders.has('rink')).toBe(true));
        state.renders.get('rink')();
        await second;
        state.renders.get('dawn')();
        await first;
        expect(clock.track.buffer.name).toBe('rink');
        expect(clock.silent).toBe(false);
    });
});
