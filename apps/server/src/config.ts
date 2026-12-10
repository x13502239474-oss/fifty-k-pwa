export interface ServerConfig {
  port: number;
  host: string;
  dbPath: string;
  corsOrigin: string;
  publicUrl: string;
  turnTimeoutMs: number;
  disconnectGraceMs: number;
  serveStaticWeb: boolean;
}

export function loadServerConfig(
  overrides: Partial<ServerConfig> = {},
): ServerConfig {
  return {
    port: overrides.port ?? Number(process.env.PORT ?? 3001),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dbPath: overrides.dbPath ?? process.env.DB_PATH ?? './data/fifty-k.db',
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? '*',
    publicUrl:
      overrides.publicUrl ?? process.env.PUBLIC_URL ?? 'http://localhost:3001',
    turnTimeoutMs:
      overrides.turnTimeoutMs ?? Number(process.env.TURN_TIMEOUT_MS ?? 30000),
    disconnectGraceMs:
      overrides.disconnectGraceMs ??
      Number(process.env.DISCONNECT_GRACE_MS ?? 60000),
    serveStaticWeb: overrides.serveStaticWeb ?? true,
  };
}
