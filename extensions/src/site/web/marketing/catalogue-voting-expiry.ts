interface VotingExpiry {
  lockVoting: () => Promise<void>
  reveal: () => Promise<void>
  isCurrent: () => boolean
}

/** Let the native lock finish, while a canceled question loses its reveal. */
export async function revealAfterVotingLock({
  lockVoting,
  reveal,
  isCurrent,
}: VotingExpiry): Promise<void> {
  if (!isCurrent()) {
    return
  }

  await lockVoting()

  if (isCurrent()) {
    await reveal()
  }
}
