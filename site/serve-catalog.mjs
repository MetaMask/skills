#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STATIC_ASSET_FILES, buildCatalog } from './build-catalog.mjs';

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SITE_DIR, '..');
const DEFAULT_PORT = 4173;

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const ALLOWED_STATIC_FILES = new Set(STATIC_ASSET_FILES);

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function sendStaticFile(res, fileName) {
  if (!ALLOWED_STATIC_FILES.has(fileName)) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const fullPath = path.join(SITE_DIR, fileName);
  try {
    const content = readFileSync(fullPath);
    const ext = path.extname(fileName);
    const mime = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: 'Asset not found' });
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return statSync(entry).ino === statSync(fileURLToPath(import.meta.url)).ino;
  } catch {
    return false;
  }
}

export function createCatalogServer({ catalog, details }) {
  return http.createServer((req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(parsedUrl.pathname);

    if (pathname === '/' || pathname === '/index.html') {
      sendStaticFile(res, 'index.html');
      return;
    }

    if (pathname === '/catalog.json') {
      sendJson(res, 200, catalog);
      return;
    }

    const detailMatch = /^\/skills\/([^/]+)\/([^/]+)\.json$/u.exec(pathname);
    if (detailMatch) {
      const skillId = `${detailMatch[1]}/${detailMatch[2]}`;
      const detail = details.get(skillId);
      if (!detail) {
        sendJson(res, 404, { error: `Unknown skill ${skillId}` });
        return;
      }
      sendJson(res, 200, detail);
      return;
    }

    const assetName = pathname.replace(/^\/+/u, '');
    if (ALLOWED_STATIC_FILES.has(assetName)) {
      sendStaticFile(res, assetName);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });
}

if (invokedDirectly()) {
  const args = process.argv.slice(2);
  let requestedPort = Number(process.env.PORT) || DEFAULT_PORT;
  let fetchGitHub = true;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--port' && args[i + 1]) {
      requestedPort = Number(args[i + 1]) || DEFAULT_PORT;
      i += 1;
    } else if (args[i] === '--no-github') {
      fetchGitHub = false;
    }
  }

  const { catalog, details } = await buildCatalog({
    repoRoot: REPO_ROOT,
    includeEnvOverlays: true,
    fetchGitHub,
    allowGhCli: true,
  });

  const server = createCatalogServer({ catalog, details });

  const listenOnPort = (port) => {
    server.once('error', (err) => {
      if (err?.code === 'EADDRINUSE' && port !== 0) {
        listenOnPort(0);
        return;
      }
      throw err;
    });
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      const overlayNote = catalog.hasPrivateOverlay ? ' (with CONSENSYS_SKILLS_DIR overlay)' : '';
      process.stdout.write(
        `MetaMask Skills Marketplace (${catalog.stats.totalSkills} skills${overlayNote}) → http://127.0.0.1:${boundPort}\n`,
      );
    });
  };

  listenOnPort(requestedPort);
}
