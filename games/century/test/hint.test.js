import { describeHint } from 'test-kit/hint.js';
import LocalGameController from '../public/js/game-controller.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// 画面が使うコントローラーの hint() と send() を通して確かめる
describeHint({
    makeGame: (seed) => new LocalGameController({ players: [{ name: 'あなた' }, { name: 'C1', isCPU: true }], options: { seed } }),
    suggest: (controller) => controller.hint(),
    step: (controller) => runCpuStep(controller.game),
    apply: (controller, seat, command) => controller.send(command),
    actors: (controller) => [controller.game.current],
    isOver: (controller) => controller.game.phase === 'end',
    snapshot: (controller) => JSON.stringify(controller.game.persist()),
    seeds: [5]
});
