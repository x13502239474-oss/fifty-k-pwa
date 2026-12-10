import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { Server as SocketIOServer } from 'socket.io';
import { loadServerConfig, type ServerConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { Repository } from './db/repository.js';
import { RoomManager } from './game/RoomManager.js';
import { registerApiRoutes } from './routes/api.js';
import { registerSocketHandlers } from './socket/handlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateServerOptions {
  config?: Partial<ServerConfig>;
  aiStepDelayMs?: number;
}

export async function createServer(options: CreateServerOptions = {}) {
  const config = loadServerConfig(options.config);
  const db = openDatabase(config.dbPath);
  const repo = new Repository(db);

  const app = Fastify({ logger: false });
  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    credentials: true,
  });

  const io = new SocketIOServer(app.server, {
    cors: {
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
      credentials: true,
    },
  });

  const roomManager = new RoomManager(
    io,
    repo,
    config,
    options.aiStepDelayMs ?? 420,
  );

  registerApiRoutes(app, repo, roomManager);
  registerSocketHandlers(io, repo, roomManager);

  // Serve built web app if present (for unified Docker/VPS deployment)
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (config.serveStaticWeb && fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io/')) {
        return reply.status(404).send({ message: 'Not Found' });
      }
      const indexHtml = fs.readFileSync(path.join(webDistDir, 'index.html'), 'utf8');
      return reply.type('text/html').send(indexHtml);
    });
  }

  const close = async () => {
    roomManager.disposeAll();
    io.close();
    await app.close();
    db.close();
  };

  return { app, io, db, repo, roomManager, config, close };
}

const isEntryPoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntryPoint) {
  const srv = await createServer();
  await srv.app.listen({ port: srv.config.port, host: srv.config.host });
  console.log(
    `[fifty-k-server] listening on http://${srv.config.host}:${srv.config.port}`,
  );
}
