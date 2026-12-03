import type { ShowImportIssue } from "@razzia/extensions/core"
import type { TFunction } from "i18next"

const workbookKeys: Record<string, string> = {
  formulaCellForbidden: "workbookFormula",
  xlsxTooLarge: "workbookTooLarge",
  sheetRowsExceeded: "workbookTooLarge",
  corruptXlsxFile: "workbookInvalid",
  missingSheet: "workbookMissingSheet",
  missingShowTitle: "workbookInvalid",
  invalidAnswerNumber: "workbookReference",
  nonConsecutiveAnswers: "workbookReference",
  unknownQuestionKey: "workbookReference",
  missingQuestion: "workbookReference",
}

/** Keep machine diagnostics available to the caller, while showing readable copy. */
export function describeShowImportIssue(issue: ShowImportIssue, t: TFunction) {
  const keyMatch = /^(errors:extensions\.([^:]+))(?::(.*))?$/u.exec(
    issue.messageKey,
  )
  const coordinate = issue.sheet
    ? issue.sheet +
      (issue.column && issue.row ? `!${issue.column}${issue.row}` : "")
    : undefined
  const location = issue.path ?? coordinate ?? keyMatch?.[3]
  let message = ""

  if (keyMatch) {
    const key = workbookKeys[keyMatch[2]]
    message = key
      ? t(`extensions:showImport.${key}`)
      : t(keyMatch[1], {
          defaultValue: t("extensions:showImport.workbookInvalid"),
        })
  } else {
    message = t(issue.messageKey, { defaultValue: issue.messageKey })
  }

  return { location, message }
}
