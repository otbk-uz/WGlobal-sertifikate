const { join } = require('path');

/**
 * @type {import("puppeteer").Configuration}
 */
module.exports = {
  // Brauzerni loyiha ichidagi .cache papkasiga o'rnatamiz
  // Bu Render-da build-dan keyin brauzer o'chib ketmasligini ta'minlaydi
  cacheDirectory: join(__dirname, '.cache', 'puppeteer'),
};
