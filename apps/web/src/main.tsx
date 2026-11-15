/** Browser entry point: loads the global styles and the platform configuration, then the app. */
// Imported before the app, so the component stylesheets come later in the cascade.
import './assets/fonts/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/primitives.css';
import { setPlatformAvailability } from '@edulab/platforms';
import { applyCategoryColourTokens } from './blockly/category_colours.js';
import { loadPlatformConfig } from './platform_config.js';

applyCategoryColourTokens();

loadPlatformConfig()
  .then(async (config) => {
    setPlatformAvailability(config);
    // Imported only now, as the store picks the initial robot when its module loads.
    const { startApp } = await import('./start_app.js');
    await startApp();
  })
  .catch((error: unknown) => {
    console.error(error);
  });
