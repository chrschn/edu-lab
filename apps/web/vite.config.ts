import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import react from '@vitejs/plugin-react';
import license from 'rollup-plugin-license';
import type { Dependency } from 'rollup-plugin-license';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

const fqdn = os.hostname();
const repoRoot = path.resolve(import.meta.dirname, '../..');
const outDir = path.resolve(import.meta.dirname, 'dist');
const platformsConfigPath =
  process.env.EDU_LAB_PLATFORMS_CONFIG || path.join(repoRoot, 'config/platforms.json');

/** Where a dependency's source can be found. */
function sourceOf(dependency: Dependency): string | null {
  const { repository, homepage } = dependency;
  if (typeof repository === 'string') return repository;
  return repository?.url ?? homepage;
}

/** Stands in for the license text that some packages (e.g. Blockly's) don't ship. */
function missingLicenseText(dependency: Dependency): string {
  return dependency.license === 'Apache-2.0'
    ? '(The package contains no license text. Its license, the Apache License 2.0, is at the end of this file.)'
    : '(The package contains no license text.)';
}

/** The text of `licenses.txt`: the licenses of the lab and of everything bundled with it. */
function licensesText(dependencies: Dependency[]): string {
  const read = (file: string): string => fs.readFileSync(path.join(repoRoot, file), 'utf-8').trim();
  const packages = dependencies
    // The workspace packages are the lab itself.
    .filter((dependency) => !dependency.name?.startsWith('@edulab/'))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
    .map((dependency) => {
      const source = sourceOf(dependency);
      return [
        `${dependency.name ?? '(unnamed)'} ${dependency.version ?? ''}`.trim(),
        `License: ${dependency.license ?? 'not stated'}`,
        ...(source ? [`Source: ${source}`] : []),
        '',
        dependency.licenseText?.trim() ?? missingLicenseText(dependency),
        ...(dependency.noticeText ? ['', dependency.noticeText.trim()] : []),
      ].join('\n');
    });
  return [
    'EDU Lab is licensed under the Apache License 2.0, whose text is at the end of this file.',
    read('NOTICE'),
    read('THIRD_PARTY_NOTICES.md'),
    `npm packages bundled into this app (${packages.length}):`,
    ...packages,
    `Roboto (fonts):\n\n${read('apps/web/src/assets/fonts/OFL-roboto.txt')}`,
    `Roboto Condensed (fonts):\n\n${read('apps/web/src/assets/fonts/OFL-roboto-condensed.txt')}`,
    // Last, as it applies to the lab, the Material Symbols, and the Blockly media.
    read('LICENSE'),
  ].join(`\n\n${'='.repeat(80)}\n\n`);
}

/** Serves the deployment's platform configuration to the app at `/platforms.json`. */
function platformsConfig(): Plugin {
  const read = (): string => fs.readFileSync(platformsConfigPath, 'utf-8');
  return {
    name: 'platforms-config',
    // Built into the bundle as the fallback if fetching `/platforms.json` fails.
    config: () => ({
      define: { EDU_BUILD_PLATFORMS_CONFIG: JSON.stringify(JSON.parse(read())) },
    }),
    // The dev server reads the file on each request.
    configureServer(server) {
      server.middlewares.use('/platforms.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(read());
      });
    },
    // Copied into `dist/`, where a deployment can replace it without rebuilding.
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'platforms.json', source: read() });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    platformsConfig(),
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
  },
  server: {
    host: true,
    allowedHosts: [fqdn],
    port: 1999,
    // The API compares the browser's `Origin` with `Host`, so the proxy keeps the host.
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
      '/rest': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
});
