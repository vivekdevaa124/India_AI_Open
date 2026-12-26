import { createApp } from '../server/dist/index.js';

let cachedApp = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(req, res) {
  return getApp()(req, res);
}
