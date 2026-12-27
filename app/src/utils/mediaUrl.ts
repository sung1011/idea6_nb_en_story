import manifestFile from 'virtual:media-manifest-url'

const hashes: Record<string, string> = {}
let loadPromise: Promise<void> | null = null

export function setMediaManifest(next: Record<string, string>): void {
  for (const key of Object.keys(hashes)) {
    delete hashes[key]
  }
  Object.assign(hashes, next)
}

export function resetMediaManifest(): void {
  setMediaManifest({})
  loadPromise = null
}

export function loadMediaManifest(): Promise<void> {
  if (loadPromise) return loadPromise
  const url = `${import.meta.env.BASE_URL}${manifestFile}`
  loadPromise = fetch(url)
    .then((res) => (res.ok ? (res.json() as Promise<Record<string, string>>) : null))
    .then((data) => {
      if (data && typeof data === 'object') {
        setMediaManifest(data)
      }
    })
    .catch(() => {
      // Non-fatal: fall back to unhashed URLs if manifest fetch fails.
    })
  return loadPromise
}

export function mediaRel(file: string | null | undefined): string {
  return String(file || '')
    .trim()
    .replace(/^\//, '')
}

export function hasMedia(file: string | null | undefined): boolean {
  const name = mediaRel(file)
  return Boolean(name && hashes[name])
}

export function mediaUrl(file: string | null | undefined): string {
  const name = mediaRel(file)
  if (!name) return ''
  const url = `${import.meta.env.BASE_URL}${name}`
  const hash = hashes[name]
  return hash ? `${url}?v=${hash}` : url
}

export function mediaUrlIfExists(file: string | null | undefined): string {
  return hasMedia(file) ? mediaUrl(file) : ''
}
