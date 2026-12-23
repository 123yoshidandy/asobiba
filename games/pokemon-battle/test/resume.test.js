import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';
import { team } from './helpers.js';

describeResume({
    Controller: LocalGameController,
    loadSaved: loadSavedGame, peekSaved: peekSavedGame,
    definition,
    // 始める前に、人の手持ちを決めて渡す
    setup: () => ({ players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }], options: { seed: 1 }, team: team(), mode: 'team' })
});
