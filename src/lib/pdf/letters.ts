import type { Content } from "@/lib/types"

/** Letters outside the scripts that the PDF's font has: Latin, with every West African letter, Greek and Cyrillic. */
const OTHER_SCRIPTS = /[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]+/gu

/** Words in the proposal that would print as empty boxes, such as a name in Arabic or Chinese. */
export const cannotPrint = ({ intake, sections }: Content): string[] =>
  [...new Set([...Object.values(intake), ...Object.values(sections)].flatMap((text) => text.match(OTHER_SCRIPTS) ?? []))]
