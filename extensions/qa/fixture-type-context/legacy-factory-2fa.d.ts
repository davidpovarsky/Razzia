import type { TadaShowV1 } from "../../src/core/show-authoring-schema"

export declare const celebrationGames: Array<
  | {
      id: string
      title: string
      occasion: string
      subtitle: string
      description: string
      headline: string
      scoreboard: string
      tribute: string
      wish: string
      rounds: string[][]
      polls: number[]
      photos: number[]
      privateKeys: number[]
      choices: {
        "1": string[]
        "2": string[]
        "3": string[]
        "4": string[]
        "5": string[]
        "6": string[]
        "7": string[]
        "8": string[]
        "9": string[]
        "10": string[]
        "11": string[]
        "12": string[]
        "13": string[]
        "14": string[]
        "15": string[]
        "16": string[]
        "17": string[]
        "18": string[]
        "19": string[]
        "20": string[]
      }
      theme: {
        background: string
        mid: string
        accent: string
        secondary: string
        musicFamily: string
      }
      questions: string[]
      verifiedAnswers?: undefined
    }
  | {
      id: string
      title: string
      occasion: string
      subtitle: string
      description: string
      headline: string
      scoreboard: string
      tribute: string
      wish: string
      rounds: string[][]
      polls: number[]
      photos: number[]
      privateKeys: number[]
      choices: {
        "1": string[]
        "2": string[]
        "3": string[]
        "4": string[]
        "5": string[]
        "6": string[]
        "7": string[]
        "8": string[]
        "9": string[]
        "10": string[]
        "11": string[]
        "12": string[]
        "13": string[]
        "14": string[]
        "15": string[]
        "16": string[]
        "17": string[]
        "18": string[]
        "19": string[]
        "20": string[]
      }
      theme: {
        background: string
        mid: string
        accent: string
        secondary: string
        musicFamily: string
      }
      questions: string[]
      verifiedAnswers: {
        "12": number
        "13": number
      }
    }
>

export declare function celebrationGame(id: string):
  | {
      id: string
      title: string
      occasion: string
      subtitle: string
      description: string
      headline: string
      scoreboard: string
      tribute: string
      wish: string
      rounds: string[][]
      polls: number[]
      photos: number[]
      privateKeys: number[]
      choices: {
        "1": string[]
        "2": string[]
        "3": string[]
        "4": string[]
        "5": string[]
        "6": string[]
        "7": string[]
        "8": string[]
        "9": string[]
        "10": string[]
        "11": string[]
        "12": string[]
        "13": string[]
        "14": string[]
        "15": string[]
        "16": string[]
        "17": string[]
        "18": string[]
        "19": string[]
        "20": string[]
      }
      theme: {
        background: string
        mid: string
        accent: string
        secondary: string
        musicFamily: string
      }
      questions: string[]
      verifiedAnswers?: undefined
    }
  | {
      id: string
      title: string
      occasion: string
      subtitle: string
      description: string
      headline: string
      scoreboard: string
      tribute: string
      wish: string
      rounds: string[][]
      polls: number[]
      photos: number[]
      privateKeys: number[]
      choices: {
        "1": string[]
        "2": string[]
        "3": string[]
        "4": string[]
        "5": string[]
        "6": string[]
        "7": string[]
        "8": string[]
        "9": string[]
        "10": string[]
        "11": string[]
        "12": string[]
        "13": string[]
        "14": string[]
        "15": string[]
        "16": string[]
        "17": string[]
        "18": string[]
        "19": string[]
        "20": string[]
      }
      theme: {
        background: string
        mid: string
        accent: string
        secondary: string
        musicFamily: string
      }
      questions: string[]
      verifiedAnswers: {
        "12": number
        "13": number
      }
    }
  | undefined

export declare function celebrationShow(
  game: (typeof celebrationGames)[number],
  {
    editable,
  }?: {
    editable?: boolean
  },
): TadaShowV1
