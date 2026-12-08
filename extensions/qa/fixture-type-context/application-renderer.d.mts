/** Source-backed virtual renderer contract; see the pinned artifact/source manifest. */
export declare function mount(
  element: HTMLElement,
  css: string,
  onUnavailable: () => void,
): {
  update(value: unknown): Promise<undefined>
  mediaElement(foreground?: boolean): HTMLMediaElement | null
  capturePoster(signal: AbortSignal): Promise<Blob>
  dispose(): void
}
