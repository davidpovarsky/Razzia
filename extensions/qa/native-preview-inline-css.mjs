import { readFile } from "node:fs/promises"
import path from "node:path"

/** @param {string} root @returns {import("esbuild").Plugin} */
export function nativeThemeInlineCss(root) {
  const nativeThemeStyles = new Set(
    [
      "extensions/src/presentation/original-themes/original-themes.css",
      "extensions/src/presentation/original-themes/approved-theme.css",
      "extensions/src/presentation/family-mixup/family-mixup.css",
      "extensions/src/presentation/tadazz-v4/celebration-stage.css",
      "extensions/src/presentation/tadazz-v4/native-portrait.css",
      "extensions/src/presentation/tadazz-v4/catalogue-stage-art.css",
      "extensions/src/presentation/celebrations/occasion-gameplay.css",
      "extensions/src/presentation/celebrations/big12-scene.css",
      "extensions/src/presentation/celebrations/big12-redesign.css",
      "extensions/src/presentation/celebrations/big12-star-list.css",
      "extensions/src/presentation/celebrations/through-the-years.css",
      "extensions/src/presentation/celebrations/around-the-world.css",
      "extensions/src/presentation/school-files/school-files.css",
    ].map((name) => path.join(root, name)),
  )

  return {
    name: "native-theme-inline-css",
    setup(bundler) {
      // Vite's inline query exports the CSS text. Unknown inline imports must
      // fail here instead of becoming an empty default CSS-module object.
      bundler.onResolve({ filter: /\.css\?inline$/ }, (resolveArgs) => {
        const filename = path.resolve(
          resolveArgs.resolveDir,
          resolveArgs.path.replace(/\?inline$/u, ""),
        )

        if (!nativeThemeStyles.has(filename)) {
          return {
            errors: [
              {
                text: `Unregistered native preview inline stylesheet: ${resolveArgs.path}`,
              },
            ],
          }
        }

        return { path: filename }
      })
      bundler.onLoad({ filter: /\.css$/ }, async (loadArgs) => {
        if (!nativeThemeStyles.has(loadArgs.path)) {
          return
        }

        return {
          contents: await readFile(loadArgs.path, "utf8"),
          loader: "text",
        }
      })
    },
  }
}
