export function financeMonth(value?: string) {
  if (value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return new Date(`${value}-01T00:00:00Z`)
  }

  const today = new Date()
  return new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1))
}
