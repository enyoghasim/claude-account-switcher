const esbuild = require("esbuild");
const { solidPlugin } = require("esbuild-plugin-solid");

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

async function main() {
  const extensionCtx = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node18",
    external: ["vscode"],
    outfile: "dist/extension.js",
    sourcemap: !production,
    minify: production,
    logLevel: "info",
  });

  const webviewCtx = await esbuild.context({
    entryPoints: ["webview/panel.tsx"],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2020",
    outfile: "dist/webview/panel.js",
    sourcemap: !production,
    minify: production,
    logLevel: "info",
    plugins: [solidPlugin()],
  });

  if (watch) {
    await Promise.all([extensionCtx.watch(), webviewCtx.watch()]);
  } else {
    await Promise.all([extensionCtx.rebuild(), webviewCtx.rebuild()]);
    await Promise.all([extensionCtx.dispose(), webviewCtx.dispose()]);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
