import { throughTheYearsVintageAnswerPhotos } from "../show-themes/through-the-years"

/** Public, first-party demonstration media. Never resolve account/customer files. */
interface Media {
  choices?: string[]
  question?: string
  imageOnly?: boolean
}
const gallery = "/tadazz-show/gallery/"
const examples = (id: string, slug: string, count = 4) =>
  Array.from(
    { length: count },
    (_, i) => `${gallery + id}-example-${slug ? `${slug}-` : ""}${i + 1}.webp`,
  )
const photos = (choices: string[]): Media => ({ choices, imageOnly: true })
const reference = (question: string): Media => ({ question })
const illustrated = (id: string, n: number): Media => ({
  choices: examples(id, `q${n}`),
})
const childPhotos = examples("the-big-12", "child")
const byGame: Record<string, Record<number, Media>> = {
  "perfect-pair": {
    1: photos(examples("perfect-pair", "")),
    7: reference(examples("perfect-pair", "family", 1)[0]),
    8: illustrated("perfect-pair", 8),
    12: illustrated("perfect-pair", 12),
    14: illustrated("perfect-pair", 14),
  },
  "birthday-spotlight": {
    1: photos(childPhotos),
    5: illustrated("birthday-spotlight", 5),
    7: photos(examples("birthday-spotlight", "family")),
    9: illustrated("birthday-spotlight", 9),
    13: illustrated("birthday-spotlight", 13),
  },
  "through-the-years": {
    2: photos(examples("through-the-years", "")),
    4: { choices: throughTheYearsVintageAnswerPhotos },
    6: illustrated("through-the-years", 6),
    8: reference(examples("through-the-years", "object", 1)[0]),
    9: photos(examples("through-the-years", "archive")),
    14: photos(examples("through-the-years", "gathering")),
  },
  "the-big-12": {
    1: photos(childPhotos),
    2: reference(examples("the-big-12", "age", 1)[0]),
    3: photos(examples("the-big-12", "costume")),
    5: illustrated("the-big-12", 5),
    7: illustrated("the-big-12", 7),
    8: photos(examples("the-big-12", "handwriting")),
    12: { choices: examples("the-big-12", "instrument") },
    18: illustrated("the-big-12", 18),
  },
}

export function celebrationMedia(
  id: string,
  number: number,
): Media | undefined {
  return byGame[id]?.[number]
}
