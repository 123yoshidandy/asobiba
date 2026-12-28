import { describeResume } from 'test-kit/resume.js';
import LocalGameController, { loadSavedGame, peekSavedGame } from '../public/js/game-controller.js';
import { createDefinition } from '../server/src/game-definition.js';
import { DATA } from './fixtures.js';

class Controller extends LocalGameController {
    constructor(setup, listeners) {
        super(setup, listeners, DATA);
    }
}

describeResume({
    Controller,
    loadSaved: () => loadSavedGame(DATA),
    peekSaved: peekSavedGame,
    definition: createDefinition(DATA)
});
