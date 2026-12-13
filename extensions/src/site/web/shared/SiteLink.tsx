import { buttonStyles } from "@razzia/extensions/platform-ui"
import {
  defaultParseSearch,
  Link,
  type AnyRouter,
} from "@tanstack/react-router"
import type { AnchorHTMLAttributes, MouseEvent } from "react"
import { noteCreateGameRequested } from "../activity/browser-telemetry"

/** Keep site navigation in the existing router/cache; native editor/show links reload. */
export function SiteLink({
  href = "/",
  exact,
  primary,
  className,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  exact?: boolean
  primary?: boolean
}) {
  if (typeof window === "undefined") {
    return (
      <a
        {...props}
        href={href}
        className={primary ? buttonStyles(className) : className}
        data-variant={primary ? "primary" : undefined}
      />
    )
  }

  const url = new URL(href, window.location.origin)
  const managed =
    url.origin === window.location.origin &&
    /^\/(?:$|site(?:\/(?:login|signup|studio))?\/?$|studio(?:\/[a-z-]+)?\/?$|(?:login|signup|verify|forgot|reset)\/?$)/u.test(
      url.pathname,
    )

  const linkProps = {
    ...props,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      props.onClick?.(event)

      if (
        !event.defaultPrevented &&
        url.origin === window.location.origin &&
        url.pathname === "/studio/create" &&
        !url.searchParams.has("import")
      ) {
        noteCreateGameRequested()
      }
    },
    className: primary ? buttonStyles(className) : className,
    "data-variant": primary ? "primary" : undefined,
  }

  if (!managed || props.download) {
    return <a href={href} {...linkProps} />
  }

  return (
    <Link<AnyRouter, string, string>
      {...linkProps}
      to={url.pathname}
      // Decode with the router before it serializes: numeric flags such as
      // faq=1 and import=1 must not become JSON-quoted strings.
      search={() => defaultParseSearch(url.search)}
      hash={url.hash.slice(1)}
      activeOptions={exact ? { exact: true, includeSearch: false } : undefined}
      preload="intent"
    />
  )
}
