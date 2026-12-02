import Input from "@razzia/web/components/Input"
import FieldError from "@razzia/web/components/forms/FieldError"
import type { Question } from "@razzia/common/types/game"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { useState } from "react"
import { useController, type FieldPathByValue } from "react-hook-form"

type NumberFieldPath = FieldPathByValue<QuizzFormValues, number | undefined>

interface Props {
  name: FieldPathByValue<Question, number | undefined>
  fallback?: number
  min?: number
  max?: number
  id?: string
  label?: string
}

const ConfigNumberInput = ({ name, fallback, min, max, id, label }: Props) => {
  const { questionPath } = useQuizzEditor()
  const { field, fieldState } = useController<QuizzFormValues, NumberFieldPath>(
    { name: questionPath(name) },
  )
  const value = field.value ?? fallback ?? 0
  const [draft, setDraft] = useState<{
    name: string
    value: number
    text: string
  } | null>(null)
  const input =
    draft?.name === field.name && draft.value === value
      ? draft.text
      : String(value)

  const handleChange = (raw: string) => {
    const num = Number(raw)

    if (raw === "" || isNaN(num)) {
      setDraft({ name: field.name, value, text: raw })

      return
    }

    const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, num))
    setDraft({ name: field.name, value: next, text: raw })
    field.onChange(next)
  }
  const handleBlur = () => {
    field.onBlur()
    setDraft(null)
  }

  return (
    <>
      <Input
        name={field.name}
        id={id}
        aria-label={label}
        variant="sm"
        type="number"
        min={min}
        max={max}
        value={input}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        aria-invalid={fieldState.invalid}
        aria-describedby={
          fieldState.invalid ? `${field.name}-error` : undefined
        }
        className={clsx("w-full", fieldState.invalid && "ring-2 ring-red-500")}
      />
      <FieldError id={`${field.name}-error`} errors={[fieldState.error]} />
    </>
  )
}

export default ConfigNumberInput
