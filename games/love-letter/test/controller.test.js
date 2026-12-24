import { describeController } from '../../../packages/controller-kit/check.js';
import LocalGameController from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

describeController({ Controller: LocalGameController, definition });
