/**
 * Bundles the TUI entry with Bun + OpenTUI's own Solid JSX plugin. Everything the host
 * provides at runtime (plugin SDK, OpenTUI, Solid) stays external, exactly like opencode's
 * own TUI plugins: a second copy of Solid would not share reactivity with the host's.
 */
import solidPlugin from "@opentui/solid/bun-plugin";

const result = await Bun.build({
  entrypoints: ["src/tui.tsx"],
  outdir: "dist",
  target: "bun",
  format: "esm",
  naming: "[name].[ext]",
  minify: { whitespace: false, identifiers: false, syntax: true },
  external: ["@opencode/*", "@opentui/*", "solid-js*"],
  plugins: [solidPlugin],
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}
for (const output of result.outputs) {
  console.log(`built ${output.path}`);
}
