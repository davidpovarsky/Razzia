const path = require("node:path")

/** The same pinned browser compiler is used by production and strict-CSP QA. */
module.exports = async function buildPackageCaptureBridge(esbuild, root) {
  if (esbuild.version !== "0.28.2") {
    throw new Error("COMPILER_PIN")
  }

  const result = await esbuild.build({
    entryPoints: [
      path.join(
        root,
        "extensions/src/presentation/package-runtime/capture-bridge-entry.ts",
      ),
    ],
    absWorkingDir: root,
    outfile: "capture-bridge.js",
    bundle: true,
    platform: "browser",
    format: "iife",
    target: ["chrome120", "safari17"],
    write: false,
    metafile: true,
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    legalComments: "inline",
    charset: "ascii",
  })
  const source = result.outputFiles.find((file) =>
    file.path.endsWith("capture-bridge.js"),
  )?.text

  if (
    result.warnings.length ||
    !source ||
    source.length > 300_000 ||
    /<\/script/iu.test(source)
  ) {
    throw new Error("CAPTURE_COMPILER_BOUNDARY")
  }

  return { source, metafile: result.metafile }
}
