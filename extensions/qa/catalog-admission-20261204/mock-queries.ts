export const mediaKeys = { all: ["media"] as const }

export const mediaListQuery = () => ({
  queryKey: mediaKeys.all,
  queryFn: () => Promise.resolve({ media: [] }),
})

export const deleteMedia = () => Promise.resolve(undefined)
