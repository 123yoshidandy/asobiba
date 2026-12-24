import { describe } from 'vitest';
import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition, players: 4 });

describe('3人打ちの「続きから」', () => {
    describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition, players: 3 });
});
