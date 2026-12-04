import { PlatformButton } from "../../presentation/platform-controls"
import type { CueId, ShowMediaCatalogItem } from "@razzia/extensions/core"
import { useEffect, useState } from "react"
import { AudioCuePlayer } from "../../presentation/audio-cue-player"
import { Video, Image as ImageIcon } from "lucide-react"
import {
  clsx,
  type MediaPickerRequestOptions,
  type PerQuestionExtras,
} from "./utils"

interface Props {
  mediaCatalog?: ShowMediaCatalogItem[]
  activeQuestionId?: string
  currentPerQuestion?: PerQuestionExtras
  updateCurrentQuestionItem: (
    _updater: (_item: PerQuestionExtras) => void,
  ) => void
  onOpenMediaPicker?: (_options?: MediaPickerRequestOptions) => void
  tr: (_key: string, _fallback: string) => string
}

export const InterludeSection = ({
  mediaCatalog = [],
  activeQuestionId,
  currentPerQuestion,
  updateCurrentQuestionItem,
  onOpenMediaPicker,
  tr,
}: Props) => {
  const interlude = currentPerQuestion?.interlude
  const [previewing, setPreviewing] = useState(false)
  const [previewFailed, setPreviewFailed] = useState(false)
  useEffect(() => {
    setPreviewing(false)
    setPreviewFailed(false)
  }, [interlude?.song])

  return (
    <div className="flex flex-col gap-6" data-testid="panel-interlude">
      <div>
        <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
          {tr("interludes.interludeTitle", "Interlude Slide")}
        </h3>
        <p className="text-xs text-neutral-500">
          {tr(
            "interludes.interludeDesc",
            "Present a dramatic title, media slide, or countdown before transitioning to the next question.",
          )}
        </p>
      </div>

      <div className="border-border bg-card/60 flex flex-col gap-4 rounded-xl border p-4">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={Boolean(interlude)}
            onChange={(e) => {
              const enabled = e.target.checked
              updateCurrentQuestionItem((item) => {
                if (enabled) {
                  item.interlude = {
                    ...item.interlude,
                    kind: item.interlude?.kind ?? "title",
                    title: item.interlude?.title ?? "",
                    durationMs: item.interlude?.durationMs ?? 5000,
                    advance: item.interlude?.advance ?? "auto",
                    url: item.interlude?.url,
                    audioCue: item.interlude?.audioCue,
                  }
                } else {
                  delete item.interlude
                }
              })
            }}
            className="accent-primary size-4 rounded"
            data-testid="toggle-interlude"
          />
          <span className="text-foreground text-sm font-bold">
            {tr(
              "interludes.enableInterlude",
              "Show Interlude After Question Results",
            )}
          </span>
        </label>

        {interlude && (
          <div className="border-border flex flex-col gap-4 border-t pt-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-foreground text-xs font-semibold">
                {tr("editor.effect", "Slide Kind")}
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    {
                      kind: "title",
                      label: tr("interludes.kindTitle", "Title Card"),
                    },
                    {
                      kind: "image",
                      label: tr("interludes.kindImage", "Image Slide"),
                    },
                    {
                      kind: "video",
                      label: tr("interludes.kindVideo", "Video Clip"),
                    },
                    {
                      kind: "countdown",
                      label: tr("interludes.kindCountdown", "Countdown Screen"),
                    },
                  ] as const
                ).map(({ kind, label }) => (
                  <PlatformButton
                    size="sm"
                    key={kind}
                    type="button"
                    onClick={() => {
                      updateCurrentQuestionItem((item) => {
                        if (item.interlude) {
                          item.interlude.kind = kind
                        }
                      })
                    }}
                    className={clsx(
                      "rounded-lg px-3 py-2 text-xs font-bold transition-colors",
                      interlude.kind === kind
                        ? "bg-primary ring-primary text-white shadow-sm ring-1"
                        : "border-accent bg-accent/40 text-foreground hover:bg-accent border",
                    )}
                    data-testid={`interlude-kind-${kind}`}
                  >
                    {label}
                  </PlatformButton>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-foreground text-xs font-semibold">
                {tr("interludes.slideHeading", "Slide Heading / Title")}
              </label>
              <input
                type="text"
                value={interlude.title ?? ""}
                onChange={(e) => {
                  const title = e.target.value
                  updateCurrentQuestionItem((item) => {
                    if (item.interlude) {
                      item.interlude.title = title
                    }
                  })
                }}
                placeholder={tr("interludes.slideHeading", "Slide Heading")}
                className="focus:ring-primary border-accent bg-background text-foreground rounded-lg border p-2 text-sm focus:ring-2 focus:outline-none"
                data-testid="interlude-title-input"
              />
            </div>

            {(interlude.kind === "image" || interlude.kind === "video") && (
              <div className="flex flex-col gap-1.5">
                <label className="text-foreground text-xs font-semibold">
                  {tr("interludes.mediaUrl", "Slide Media URL")}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={interlude.url ?? ""}
                    onChange={(e) => {
                      const url = e.target.value
                      updateCurrentQuestionItem((item) => {
                        if (item.interlude) {
                          item.interlude.url = url
                        }
                      })
                    }}
                    placeholder={
                      interlude.kind === "video"
                        ? "/media/video.mp4"
                        : "/media/slide.jpg"
                    }
                    className="focus:ring-primary border-accent bg-background text-foreground flex-1 rounded-lg border p-2 text-xs focus:ring-2 focus:outline-none"
                    data-testid="interlude-media-url-input"
                  />
                  {onOpenMediaPicker && (
                    <PlatformButton
                      size="sm"
                      type="button"
                      onClick={() => {
                        onOpenMediaPicker({
                          target: {
                            questionId: activeQuestionId ?? "",
                            kind: "interlude",
                          },
                          expectedType:
                            interlude.kind === "video" ? "video" : "image",
                        })
                      }}
                      className="hover:bg-accent border-primary/30 bg-primary/10 text-primary flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold shadow-sm transition-all"
                    >
                      {interlude.kind === "video" ? (
                        <Video className="size-3.5" />
                      ) : (
                        <ImageIcon className="size-3.5" />
                      )}
                      {tr("editor.select", "Select")}
                    </PlatformButton>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <div className="text-foreground flex justify-between text-xs font-semibold">
                <span>{tr("interludes.durationMs", "Duration")}</span>
                <span className="text-primary font-mono font-bold">
                  {Math.round(interlude.durationMs / 1000)}s
                </span>
              </div>
              <input
                type="range"
                min="1000"
                max="30000"
                step="1000"
                value={interlude.durationMs}
                onChange={(e) => {
                  const durationMs = Number(e.target.value)
                  updateCurrentQuestionItem((item) => {
                    if (item.interlude) {
                      item.interlude.durationMs = durationMs
                    }
                  })
                }}
                className="accent-primary w-full cursor-pointer"
                data-testid="interlude-duration-slider"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-foreground text-xs font-semibold">
                {tr("interludes.advanceMode", "Advance Behavior")}
              </label>
              <div className="flex gap-2">
                {(["auto", "manual", "onMediaEnd"] as const).map((mode) => (
                  <PlatformButton
                    size="sm"
                    key={mode}
                    type="button"
                    onClick={() => {
                      updateCurrentQuestionItem((item) => {
                        if (item.interlude) {
                          item.interlude.advance = mode
                        }
                      })
                    }}
                    className={clsx(
                      "flex-1 rounded-lg px-3 py-2 text-xs font-bold transition-colors",
                      interlude.advance === mode
                        ? "bg-primary ring-primary text-white shadow-sm ring-1"
                        : "border-accent bg-accent/40 text-foreground hover:bg-accent border",
                    )}
                    data-testid={`interlude-advance-${mode}`}
                  >
                    {
                      {
                        auto: tr("interludes.advanceAuto", "Automatic Advance"),
                        manual: tr(
                          "interludes.advanceManual",
                          "Manual Manager Advance",
                        ),
                        onMediaEnd: tr(
                          "studio.scene.advanceOnMediaEnd",
                          "When media finishes",
                        ),
                      }[mode]
                    }
                  </PlatformButton>
                ))}
              </div>
            </div>

            <div
              className="flex flex-col gap-2"
              data-testid="interlude-song-config"
            >
              <label
                className="text-foreground text-xs font-semibold"
                htmlFor="interlude-song-select"
              >
                {tr("audio.musicLabel", "Music")}
              </label>
              <select
                id="interlude-song-select"
                value={interlude.song?.url ?? ""}
                className="border-accent bg-background rounded-lg border p-2 text-sm"
                onChange={(event) =>
                  updateCurrentQuestionItem((item) => {
                    if (item.interlude) {
                      item.interlude.song = event.target.value
                        ? { url: event.target.value, loop: false, volume: 0.8 }
                        : undefined
                    }
                  })
                }
              >
                <option value="">
                  {tr("audio.none", "No background music")}
                </option>
                {interlude.song &&
                  !mediaCatalog.some(
                    (item) => item.url === interlude.song?.url,
                  ) && (
                    <option value={interlude.song.url}>
                      {interlude.song.url.split("/").at(-1)}
                    </option>
                  )}
                {mediaCatalog
                  .filter((item) => item.type === "audio")
                  .map((item) => (
                    <option key={item.url} value={item.url}>
                      {item.name}
                    </option>
                  ))}
              </select>
              {interlude.song && (
                <>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={interlude.song.loop ?? false}
                      onChange={(event) =>
                        updateCurrentQuestionItem((item) => {
                          if (item.interlude?.song) {
                            item.interlude.song.loop = event.target.checked
                          }
                        })
                      }
                    />
                    {tr("audio.loop", "Loop Music")}
                  </label>
                  <label className="text-xs">
                    {tr("audio.fade", "Fade ms")}
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={interlude.song.fadeMs ?? 400}
                      onChange={(event) =>
                        updateCurrentQuestionItem((item) => {
                          if (item.interlude?.song) {
                            item.interlude.song.fadeMs = Math.max(
                              0,
                              Math.min(5000, Number(event.target.value) || 0),
                            )
                          }
                        })
                      }
                      className="border-accent bg-background ml-2 w-24 rounded border p-1"
                    />
                  </label>
                  <label className="text-xs">
                    {tr("studio.scene.overlays.startSec", "Start Time (s)")}
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={interlude.song.startOffsetSeconds ?? 0}
                      onChange={(event) =>
                        updateCurrentQuestionItem((item) => {
                          if (item.interlude?.song) {
                            item.interlude.song.startOffsetSeconds = Math.max(
                              0,
                              Math.min(3600, Number(event.target.value) || 0),
                            )
                          }
                        })
                      }
                      className="border-accent bg-background ml-2 w-24 rounded border p-1"
                    />
                  </label>
                  <PlatformButton
                    size="sm"
                    type="button"
                    onClick={() => {
                      setPreviewFailed(false)
                      setPreviewing((value) => !value)
                    }}
                    data-testid="interlude-song-preview"
                  >
                    {previewing
                      ? tr("audio.testStop", "Stop")
                      : tr("audio.testPlay", "Play")}
                  </PlatformButton>
                  {previewing && (
                    <AudioCuePlayer
                      sceneAudio={{
                        mode: "custom",
                        loop: false,
                        ...interlude.song,
                      }}
                      gameId="interlude-editor-preview"
                      screenKey={activeQuestionId}
                      onEnded={() => setPreviewing(false)}
                      onError={() => {
                        setPreviewing(false)
                        setPreviewFailed(true)
                      }}
                    />
                  )}
                  {previewFailed && (
                    <p role="status" className="text-xs">
                      {tr(
                        "cardAudio.previewError",
                        "Audio preview could not start. Try again.",
                      )}
                    </p>
                  )}
                </>
              )}
              {interlude.advance === "onMediaEnd" && (
                <>
                  <label className="text-xs">
                    {tr(
                      "audio.mediaEndSafetySeconds",
                      "Safety timeout (5–600 seconds)",
                    )}
                    <input
                      type="number"
                      min={5}
                      max={600}
                      value={(interlude.mediaEndFallbackMs ?? 600000) / 1000}
                      onChange={(event) =>
                        updateCurrentQuestionItem((item) => {
                          if (item.interlude) {
                            item.interlude.mediaEndFallbackMs =
                              1000 *
                              Math.max(
                                5,
                                Math.min(600, Number(event.target.value) || 5),
                              )
                          }
                        })
                      }
                      className="border-accent bg-background ml-2 w-24 rounded border p-1"
                    />
                  </label>
                  <p className="text-muted-foreground text-xs">
                    {tr(
                      "audio.mediaEndSafetyHelp",
                      "If media cannot play, the safety timeout advances the show. Manual mode always waits for the host.",
                    )}
                  </p>
                  {interlude.song?.loop && (
                    <p className="text-muted-foreground text-xs">
                      {tr(
                        "audio.songLoopHelp",
                        "Looping media follows the fixed duration. Turn looping off to advance when the song ends.",
                      )}
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-foreground text-xs font-semibold">
                {tr("interludes.audioCue", "Accompanying Audio Cue")}
              </label>
              <select
                value={interlude.audioCue ?? ""}
                onChange={(e) => {
                  const val = e.target.value as CueId | ""

                  updateCurrentQuestionItem((item) => {
                    if (item.interlude) {
                      item.interlude.audioCue = val || undefined
                    }
                  })
                }}
                className="focus:ring-primary border-accent bg-background text-foreground rounded-lg border p-2 text-sm focus:ring-2 focus:outline-none"
                data-testid="interlude-audiocue-select"
              >
                <option value="">{tr("common:none", "None (Silent)")}</option>
                <option value="start">
                  {tr("audio.cueStart", "Game Start")}
                </option>
                <option value="showQuestion">
                  {tr("audio.cueShowQuestion", "Show Question")}
                </option>
                <option value="answersMusic">
                  {tr("audio.cueAnswersMusic", "Answering Music")}
                </option>
                <option value="leaderboard">
                  {tr("audio.cueLeaderboard", "Leaderboard Display")}
                </option>
                <option value="revealResults">
                  {tr("audio.cueRevealResults", "Reveal Results")}
                </option>
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
