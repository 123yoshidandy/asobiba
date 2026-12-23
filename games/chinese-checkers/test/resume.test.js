import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeResume({ Controller: LocalGameController, loadSaved: loadSavedGame, definition, level: 'normal' });
