import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition, seat: (controller) => controller.game.turn });
