/**
 * ローカル対戦（人1人と CPU）のゲームコントローラー。本体は packages/controller-kit の写し（table-game-controller.js）で、ここはこのゲームの部品と設定だけ
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import * as cpu from './cpu-player.js';
import { createTableController } from './table-game-controller.js';

const controller = createTableController({ Game, createGameView, cpu, saveKey: 'deep-treasure.save' });

export const { loadSavedGame, peekSavedGame, clearSavedGame } = controller;
export default controller.LocalGameController;
