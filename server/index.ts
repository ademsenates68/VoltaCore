import { createGameServer } from './game-server';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const server = createGameServer();
const address = await server.listen();
console.log(`VoltaCore server listening on ${address.host}:${address.port}`);

const stop = (): void => {
  void server.close().then(() => process.exit(0));
};

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
