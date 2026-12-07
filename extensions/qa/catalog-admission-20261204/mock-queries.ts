export const mediaKeys = { all: ["media"] as const }

export const mediaListQuery = () => ({
  queryKey: mediaKeys.all,
  queryFn: async () => ({ media: [] }),
})

export const deleteMedia = async () => undefined
