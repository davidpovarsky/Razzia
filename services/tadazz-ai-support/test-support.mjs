// Synthetic response fixture only; never imported by the service entry point.
export function mockSupportAnswer(text, { evidence, lang } = {}) {
  const cited = evidence.slice(0, 1)

  return {
    text:
      (lang === "he" ? "תשובה סינתטית לבדיקה: " : "Synthetic test response: ") +
      text.slice(0, 200),
    sourceIds: cited.map((entry) => entry.id),
    uncertain: cited.some((entry) => entry.verificationRequired),
    verificationRequired: cited.some((entry) => entry.verificationRequired),
    handoff: false,
    navigationTargetIds: cited
      .flatMap((entry) => entry.navigationTargetIds)
      .slice(0, 1),
  }
}
