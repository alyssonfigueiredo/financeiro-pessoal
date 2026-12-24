const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// A versão web só existe para conferir as telas em navegador durante o
// desenvolvimento. O SQLite na web precisa do .wasm e destes cabeçalhos.
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');
const anterior = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, servidor) => {
  const base = anterior ? anterior(middleware, servidor) : middleware;
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    return base(req, res, next);
  };
};

module.exports = config;
