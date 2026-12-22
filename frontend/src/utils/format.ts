/** First word of a full name, for friendly greetings. */
export const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? fullName
