import { describeUndo } from 'test-kit/undo.js';
import LocalGameController from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeUndo({ Controller: LocalGameController, definition, setup: () => ({ players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true }], level: 'easy', seed: 1 }) });
