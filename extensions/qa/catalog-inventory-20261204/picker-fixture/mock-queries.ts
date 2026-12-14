export const mediaKeys = { all: ["media"] as const }

export const mediaListQuery = () => ({
  queryKey: mediaKeys.all,
  queryFn: () =>
    Promise.resolve({
      media: [
        { name: "calm.wav", url: "/media/calm.wav", type: "audio" },
        { name: "strike.wav", url: "/media/strike.wav", type: "audio" },
        { name: "unknown.wav", url: "/media/unknown.wav", type: "audio" },
        { name: "slow.wav", url: "/media/slow.wav", type: "audio" },
        { name: "broken.wav", url: "/media/broken.wav", type: "audio" },
        { name: "background.svg", url: "/media/background.svg", type: "image" },
      ],
    }),
})

export const deleteMedia = () => Promise.resolve(undefined)
