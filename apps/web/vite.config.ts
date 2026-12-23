import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import react from '@vitejs/plugin-react';
import license from 'rollup-plugin-license';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { licensesText } from './licenses_text.js';

const fqdn = os.hostname();
const repoRoot = path.resolve(import.meta.dirname, '../..');
const outDir = path.resolve(import.meta.dirname, 'dist');
const platformsConfigPath =
  process.env.EDU_LAB_PLATFORMS_CONFIG || path.join(repoRoot, 'config/platforms.json');
const featuresConfigPath =
  process.env.EDU_LAB_FEATURES_CONFIG || path.join(repoRoot, 'config/features.json');
const privacyFilePath =
  process.env.EDU_LAB_PRIVACY_FILE || path.join(repoRoot, 'config/privacy.md');
const imprintFilePath =
  process.env.EDU_LAB_IMPRINT_FILE || path.join(repoRoot, 'config/imprint.md');

/** Serves a deployment JSON config file to the app, with a build-time fallback. */
function deploymentJsonConfig(
  name: string,
  fileName: string,
  configPath: string,
  defineKey: string,
  defaultJson?: string,
): Plugin {
  const read = (): string => {
    if (defaultJson !== undefined && !fs.existsSync(configPath)) return defaultJson;
    return fs.readFileSync(configPath, 'utf-8');
  };
  return {
    name,
    // Built into the bundle as the fallback if fetching the file fails.
    config: () => ({
      define: { [defineKey]: JSON.stringify(JSON.parse(read())) },
    }),
    // The dev server reads the file on each request.
    configureServer(server) {
      server.middlewares.use(`/${fileName}`, (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(read());
      });
    },
    // Copied into `dist/`, where a deployment can replace it without rebuilding.
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: read() });
    },
  };
}

/** Serves `/licenses.txt` during `vite dev` (the full file is emitted by `rollup-plugin-license` on build). */
function devLicensesFile(): Plugin {
  const builtFile = path.join(outDir, 'licenses.txt');
  return {
    name: 'dev-licenses-file',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/licenses.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        if (fs.existsSync(builtFile)) {
          res.end(fs.readFileSync(builtFile, 'utf-8'));
          return;
        }
        res.end(
          `${licensesText([])}\n(Development server: run \`pnpm run build\` to include bundled npm package licenses.)\n`,
        );
      });
    },
  };
}

/** Serves an operator-provided legal markdown file during `vite dev`, or 404 when unconfigured. */
function devLegalFile(name: string, route: string, filePath: string): Plugin {
  return {
    name,
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(route, (_req, res) => {
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Not found');
          return;
        }
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(fs.readFileSync(filePath, 'utf-8'));
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    deploymentJsonConfig(
      'platforms-config',
      'platforms.json',
      platformsConfigPath,
      'EDU_BUILD_PLATFORMS_CONFIG',
    ),
    deploymentJsonConfig(
      'features-config',
      'features.json',
      featuresConfigPath,
      'EDU_BUILD_FEATURES_CONFIG',
      '{}',
    ),
    devLegalFile('dev-privacy-file', '/privacy.md', privacyFilePath),
    devLegalFile('dev-imprint-file', '/imprint.md', imprintFilePath),
    devLicensesFile(),
    {
      ...license({
        thirdParty: {
          includePrivate: false,
          output: { file: path.join(outDir, 'licenses.txt'), template: licensesText },
        },
      }),
      apply: 'build',
    },
    {
      name: 'fqdn-print-urls',
      configureServer(server) {
        if (process.env.DEBUG) {
          server.middlewares.use((req, res, next) => {
            res.on('finish', () => console.log(`${req.method} ${req.url} ${res.statusCode}`));
            next();
          });
        }
        const origPrintUrls = server.printUrls.bind(server);
        server.printUrls = () => {
          if (server.resolvedUrls) {
            const addr = server.httpServer?.address();
            const port =
              typeof addr === 'object' && addr ? addr.port : (server.config.server.port ?? 1999);
            server.resolvedUrls.network = [`http://${fqdn}:${port}/`];
          }
          origPrintUrls();
        };
      },
    },
  ],
  build: {
    outDir,
    // Matches `tsconfig.base.json` and allows top-level await for parallel config loading.
    target: 'es2022',
    rollupOptions: {
      output: {
        // Keep large, rarely changing libraries in separate chunks for better caching.
        manualChunks(id) {
          if (id.includes('/node_modules/blockly/msg/')) return undefined;
          if (id.includes('/node_modules/blockly/') || id.includes('/node_modules/@blockly/')) {
            return 'blockly';
          }
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'react';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: process.env.HOST || '127.0.0.1',
    allowedHosts: [fqdn],
    port: 1999,
    // The API compares the browser's `Origin` with `Host`, so the proxy keeps the host.
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
      '/rest': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
});
