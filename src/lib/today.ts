/** Today's date in Lagos, as yyyy-mm-dd. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date())
