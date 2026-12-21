'use client'
// Rich (components/stay-chat-ui) — **bold** and line breaks — typed out letter
// by letter when it is this line's turn to type (lib/typing). Used for what
// Sasani says in the guided chat on /stay: each new question, and her answers.
// While it types, a screen reader is given the whole line at once.
import React from 'react'
import { segments } from '@/lib/rich-text'
import { useTyping, typingBudget, type TypeToken } from '@/lib/typing'

export function TypedRich({ text, token }: { text: string; token: TypeToken }) {
  const limit = useTyping(text, token)
  const cut = typingBudget(limit)
  const body = text.split('\n').map((l, i) => (
    <React.Fragment key={i}>
      {i > 0 && <br />}
      {segments(l).map((sg, k) => sg.bold ? <b key={k}>{cut(sg.text)}</b> : <React.Fragment key={k}>{cut(sg.text)}</React.Fragment>)}
    </React.Fragment>
  ))
  if (limit === Infinity) return <>{body}</>
  return (
    <>
      <span className="sr-only">{text.replace(/\*\*/g, '')}</span>
      <span aria-hidden="true">{body}</span>
    </>
  )
}
