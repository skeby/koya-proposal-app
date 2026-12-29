/** Where the choice is kept on this device: "light", "dark" or "system". Without one, the app is dark. */
export const THEME_KEY = "koya-proposals-theme"

/** Runs in the head before the first paint, so a page never flashes in the wrong colours. It says the same as paint() in theme.ts. */
export const themeScript = `try{const t=localStorage.getItem("${THEME_KEY}");if(t==="light"||(t==="system"&&!matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.remove("dark");document.documentElement.style.colorScheme="light"}}catch{}`
