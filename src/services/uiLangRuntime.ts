// The UI language, readable from modules that have no React context and still have to speak to a person: the backend client
// throws its errors from deep inside an await, and the dialog that shows the message may be rendered long after the throw.
//
// One writer: the App effect that also sets lang and dir on the document. Everything else reads it.
let current: string | undefined;

export function publishUiLang(lang: string | undefined): void {
  current = lang;
}

export function getUiLang(): string | undefined {
  return current;
}
