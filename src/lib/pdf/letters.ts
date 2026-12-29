import type { Content } from "@/lib/types"

/**
 * Letters that none of the PDF's fonts has. They do have Latin, with every West African letter, Greek, Cyrillic,
 * Arabic, Chinese and Japanese. Hebrew, Korean, Hindi, Amharic and others would need a font of their own.
 */
const OTHER_SCRIPTS = /[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hiragana}\p{Script=Katakana}\u4e00-\u9fef\p{Script=Common}\p{Script=Inherited}]+/gu

/** Words the PDF would leave out, such as a name in Korean. Only what is printed: the names, the timeline, the price and the sections. */
export const cannotPrint = ({ intake, sections }: Content): string[] => {
  const printed = [intake.company_name, intake.client_name, intake.salesperson_name, intake.proposed_timeline, intake.estimated_pricing, ...Object.values(sections)]
  return [...new Set(printed.flatMap((text) => text.match(OTHER_SCRIPTS) ?? []))]
}
