import { describe, it, expect, vi, afterEach } from 'vitest';

// CPU の考えで例外が出る場合を作る（初期配置だけは本物の手で進める）
const real = await vi.importActual('../public/js/cpu-player.js');
let broken = false;
vi.mock('../public/js/cpu-player.js', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        runCpuStep: (game, ...rest) => {
            if (broken) throw new Error('CPU の考えで例外');
            return actual.runCpuStep(game, ...rest);
        }
    };
});

const { default: LocalGameController, simpleCommands, loadSavedGame, clearSavedGame } = await import('../public/js/game-controller.js');

afterEach(() => {
    broken = false;
    vi.useRealTimers();
});

describe('ローカル対戦のコントローラー', () => {
    it('CPU の手で例外が出ても止まらず、3回進まなければ「番を終える」で抜ける', () => {
        vi.useFakeTimers();
        const cpus = [0, 1, 2].map(i => ({ name: `CPU${i}`, isCPU: true }));
        const controller = new LocalGameController(cpus);
        controller.stop();
        const game = controller.game;
        while (game.phase === 'setup') real.runCpuStep(game);
        game.applyCommand(game.currentPlayerIndex, { type: 'roll' });
        game.pending = null;
        const current = game.currentPlayerIndex;

        broken = true;
        vi.spyOn(console, 'error').mockImplementation(() => {});
        controller.scheduleCpu();
        vi.advanceTimersByTime(700 * 2);
        expect(game.currentPlayerIndex).toBe(current);
        vi.advanceTimersByTime(700);
        expect(game.currentPlayerIndex).not.toBe(current);
        // 抜けたあとも、次の手が予約されている
        expect(vi.getTimerCount()).toBe(1);
        controller.stop();
    });

    it('リアルタイムモードの初期配置では、CPU は人間が置き終わってから、間を置いて1つずつ置く', () => {
        vi.useFakeTimers();
        const players = [{ name: '人', isCPU: false }, { name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }];
        const controller = new LocalGameController(players, {}, { mode: 'realtime' });
        const game = controller.game;
        const placedBy = (seat) => game.commands.filter(c => c.playerId === seat).length;
        const place = (piece) => controller.send({ type: 'build', piece, at: piece === 'road' ? game.roadSpots(0)[0] : game.settlementSpots(0)[0] });
        // 人間が置き終わるまでは、時間がたっても CPU は置かない（人間は順番を待たずに置ける）
        vi.advanceTimersByTime(10000);
        expect(placedBy(1) + placedBy(2)).toBe(0);
        expect(place('settlement')).toBe(true);
        vi.advanceTimersByTime(60000);
        expect(placedBy(1) + placedBy(2)).toBe(0);
        expect(place('road')).toBe(true);
        expect(place('settlement')).toBe(true);
        vi.advanceTimersByTime(60000);
        expect(placedBy(1) + placedBy(2)).toBe(0);
        // 人間が置き終わってから、開拓地は 4〜7秒で置き、道はその 1.5秒後
        expect(place('road')).toBe(true);
        expect(game.phase).toBe('setup');
        vi.advanceTimersByTime(3900);
        expect(placedBy(1) + placedBy(2)).toBe(0);
        vi.advanceTimersByTime(3200);
        expect([game.setupCounts[1], game.setupCounts[2]]).toEqual([1, 1]);
        vi.advanceTimersByTime(60000);
        expect(game.phase).toBe('play');
        expect([game.setupCounts[1], game.setupCounts[2]]).toEqual([2, 2]);
        controller.stop();
    });

    it('単純な手：交渉は断り、捨てるときは手札の先頭の資源から捨て、最後に「番を終える」', () => {
        const game = {
            trade: { id: 5, from: 0, responses: {} },
            players: [{}, { hand: { wood: 1, brick: 0, sheep: 3, wheat: 0, ore: 2 } }],
            pendingOf: () => ({ type: 'discard', remaining: { 1: 3 } })
        };
        expect(simpleCommands(game, 1)).toEqual([
            { type: 'respondTrade', id: 5, accept: false },
            { type: 'discard', cards: { wood: 1, brick: 0, sheep: 2, wheat: 0, ore: 0 } },
            { type: 'endTurn' }
        ]);
    });
});

describe('続きから', () => {
    function stubStorage() {
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: key => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        });
    }

    afterEach(() => vi.unstubAllGlobals());

    it('操作のたびに保存し、記録から同じ局面に戻る', () => {
        stubStorage();
        const players = [{ name: 'あなた', isCPU: false }, { name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }];
        const controller = new LocalGameController(players);
        controller.stop();
        const game = controller.game;
        for (let i = 0; i < 60 && game.phase !== 'end'; i++) real.runCpuStep(game, game.actors()[0]);
        controller.save();

        const saved = loadSavedGame();
        expect(saved.commands.length).toBe(game.commands.length);
        const resumed = new LocalGameController(null, {}, { saved });
        resumed.stop();
        expect(resumed.game.seed).toBe(game.seed);
        expect(resumed.game.buildings).toEqual(game.buildings);
        expect(resumed.game.roads).toEqual(game.roads);
        expect(resumed.game.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
    });

    it('終わったゲームは保存を消す', () => {
        stubStorage();
        const controller = new LocalGameController([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }]);
        controller.stop();
        expect(loadSavedGame()).not.toBeNull();
        controller.game.phase = 'end';
        controller.save();
        expect(loadSavedGame()).toBeNull();
        clearSavedGame();
    });

    it('保存がなければ null', () => {
        stubStorage();
        expect(loadSavedGame()).toBeNull();
    });
});
