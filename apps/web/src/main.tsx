/** Browser entry point: loads global styles, starts config fetch and app bundle in parallel. */
// Imported before the app, so the component stylesheets come later in the cascade.
import './assets/fonts/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/primitives.css';
import { applyCategoryColourTokens } from './blockly/category_colours.js';
import { fetchRawPlatformConfig } from './platform_config_fetch.js';

applyCategoryColourTokens();

// Kick off `/platforms.json` before `start_app` parses so both download in parallel.
void fetchRawPlatformConfig();

import('./start_app.js')
  .then(async ({ startApp }) => {
    await startApp();
  })
  .catch((error: unknown) => {
    console.error(error);
  });
