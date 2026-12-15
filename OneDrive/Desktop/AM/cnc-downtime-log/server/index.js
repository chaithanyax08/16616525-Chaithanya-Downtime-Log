import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createDatabase } from './database.js';
import { createApp } from './app.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDirectory = resolve(root, 'server', 'data');
fs.mkdirSync(dataDirectory, { recursive: true });
const db = createDatabase(resolve(dataDirectory, 'downtime.sqlite'));
const app = createApp(db);
const port = Number(process.env.PORT ?? 8080);

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(resolve(root, 'dist'), { index: false }));
  app.get('*path', (req, res) => res.sendFile(resolve(root, 'dist', 'index.html')));
}

app.listen(port, '0.0.0.0', () => {
  console.log(`Downtime Log API listening on http://localhost:${port}`);
});