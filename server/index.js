// Entry point: start the HTTP server. All setup lives in src/app.js.
import app from './src/app.js';
import { config } from './src/config.js';

app.listen(config.port, () => console.log(`API listening on http://localhost:${config.port}`));
