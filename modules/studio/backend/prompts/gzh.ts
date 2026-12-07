// Step 3: the WeChat Official Account list post. It is where the audience is kept, so it ends with
// the keyword the reader replies to get the pack.
import { audience, redLines } from "./shared.ts";
import type { PackPlan } from "./outline.ts";

export interface GzhCopy {
  /** At most 32 characters (the platform's limit). */
  title: string;
  /** The article: one h1, then the list. Inline HTML and code blocks are stripped by WeChat. */
  markdown: string;
  /** What the reader replies to get the pack. */
  keyword: string;
}

export function gzhSystem(): string {
  return [
    "你是公众号作者。写一篇把读者引向模板包的清单文。",
    audience(),
    redLines(),
    "平台规范：标题不超过 32 字，含场景 + 数量 + 关键词；开头两句说清这包是什么、适合谁；正文是模板清单，每条一行；结尾给获取方式（回复关键词），不放链接。",
    "输出 Markdown：一个一级标题开头，清单用「- 」列出，不要代码块和 HTML。",
  ].join("\n\n");
}

export function gzhUser(input: { plan: PackPlan }): string {
  const { plan } = input;
  const items = plan.items.length
    ? plan.items.map((i) => `- ${i.name}（${i.style}，${i.pages}）`).join("\n")
    : "（模板清单为空）";
  return [
    `场景：${plan.scene}`,
    `卖点：${plan.hook}`,
    `适合谁：${plan.audience}`,
    `模板清单：\n${items}`,
    `封面大字：${plan.coverText}`,
    [
      "返回 JSON：{ title, markdown, keyword }。",
      "title：不超过 32 字。",
      "markdown：完整文章，含一级标题、开头两句、模板清单、获取方式。",
      "keyword：读者回复的关键词，2–6 个字，与场景相关。",
      plan.needsFill ? "模板清单为空：markdown 里涉及模板名称与数量的地方写「【待填：模板名】」「【待填：数量】」，不要编造。" : "模板名称与数量只用清单里的，不要增减。",
    ].join("\n"),
  ].join("\n\n");
}
