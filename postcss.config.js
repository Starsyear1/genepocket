// CommonJS on purpose: the package is not `type: module`, and this avoids ESM/CJS
// interop differences between PostCSS versions when Vite resolves the config.
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
