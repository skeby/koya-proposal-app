import { useSyncExternalStore } from "react"

const query = "(min-width: 1280px)"
const subscribe = (tell: () => void) => {
  const media = matchMedia(query)
  media.addEventListener("change", tell)
  return () => media.removeEventListener("change", tell)
}

/** True when there is room for a panel beside the form. */
export const useWide = () => useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => true)
