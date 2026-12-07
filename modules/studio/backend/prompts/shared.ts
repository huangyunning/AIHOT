// Shared prompt rules for the PPT track: who reads these posts and what must never be written.
// The source of truth is docs/account-positioning.md; a change there is a change here.
// Every string is versioned by PROMPT_VERSION in receipts, so a wording change is traceable.
export const PROMPT_VERSION = "studio-ppt-2026-12-07-v1";

/** Who reads these posts, in the words the prompts need. */
export function audience(): string {
  return [
    "读者是 25–35 岁的职场人，做汇报、做方案、做述职。",
    "他们的需求是「明天就要用」：不求最好，只求够用且不难看。",
    "痛点：不会设计、没时间设计、公司给的模板太丑。",
    "行为路径：搜场景词 → 看封面 → 转存 → 改改就用。",
  ].join("\n");
}

/** What must never appear in generated copy. */
export function redLines(): string {
  return [
    "不写「全网最全」「史上最全」「包过」「保过」「一键升职」。",
    "不编造模板名称与数量：只用「模板清单」里给出的条目，清单为空就留占位符。",
    "不用「赋能」「闭环」「抓手」「颗粒度」这类词。",
    "不写教程腔：不教人怎么做 PPT，只告诉人这里有什么。",
    "不在正文放链接，不用「加微信」「加群」这类明示引流词。",
  ].join("\n");
}
