function isAsciiControl(
  character: string,
  preserveWhitespace: boolean,
): boolean {
  const code = character.charCodeAt(0)

  return (
    code === 127 ||
    (code < 32 &&
      !(preserveWhitespace && (code === 9 || code === 10 || code === 13)))
  )
}

export function stripAsciiControls(
  value: string,
  preserveWhitespace = false,
): string {
  return Array.from(value)
    .filter((character) => !isAsciiControl(character, preserveWhitespace))
    .join("")
}

export function hasAsciiControls(value: string, includeSpace = false): boolean {
  return Array.from(value).some(
    (character) =>
      isAsciiControl(character, false) || (includeSpace && character === " "),
  )
}
