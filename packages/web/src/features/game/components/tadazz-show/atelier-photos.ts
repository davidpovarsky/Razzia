import { requestAuthHeaders } from "@razzia/web/lib/request-auth"

// One cache per mounted host and room. Never persist private media or send
// future choices to the sandbox. Two background requests leave room for film.
export function atelierPhotos() {
  const entries = new Map<string, Promise<string>>()
  let closed = false
  const controllers = new Set<AbortController>()
  async function load(url: string) {
    if (!/^\/media\/[a-zA-Z0-9_.-]+\.(webp|png|jpg|jpeg)$/iu.test(url))
      return ""
    for (let attempt = 0; attempt < 2 && !closed; attempt++) {
      const controller = new AbortController()
      controllers.add(controller)
      const timeout = setTimeout(() => controller.abort(), 6000)
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          headers: await requestAuthHeaders(),
          redirect: "error",
          cache: attempt ? "reload" : "force-cache",
        })
        if (!response.ok) continue
        const blob = await response.blob()
        if (
          blob.size > 5_000_000 ||
          !["image/webp", "image/png", "image/jpeg"].includes(blob.type)
        )
          return ""
        const data = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () =>
            resolve(typeof reader.result === "string" ? reader.result : "")
          reader.onerror = () => resolve("")
          reader.readAsDataURL(blob)
        })
        if (!data || closed) return ""
        const img = new Image()
        img.src = data
        await img.decode()
        return data
      } catch {
        // Retry a transient transfer once, without reusing a failed response.
      } finally {
        clearTimeout(timeout)
        controllers.delete(controller)
      }
    }
    return ""
  }
  function get(url: string) {
    const existing = entries.get(url)
    if (existing) return existing
    const pending = load(url).then((data) => {
      if (!data) entries.delete(url)
      return data
    })
    entries.set(url, pending)
    return pending
  }
  return {
    get,
    async warm(urls: string[]) {
      const queue = urls.slice(0, 60)
      async function worker() {
        while (queue.length && !closed) {
          const url = queue.shift()
          if (url) await get(url)
        }
      }
      await Promise.all([worker(), worker()])
    },
    close() {
      closed = true
      for (const c of controllers) c.abort()
      entries.clear()
    },
  }
}
