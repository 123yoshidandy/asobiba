import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, peekSaved: peekSavedGame, definition, move: (controller, seat) => suggest(controller.game, seat) });
