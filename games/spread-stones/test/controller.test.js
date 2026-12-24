import { describeController } from '../../../packages/controller-kit/check.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeController({ Controller: LocalGameController, definition, loadSaved: loadSavedGame, peekSaved: peekSavedGame });
