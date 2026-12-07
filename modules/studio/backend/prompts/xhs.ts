// Step 2: the Xiaohongshu note. It is the traffic entry point, so the title and cover carry the
// click, and the comment guide carries the action (links in the body are limited by the platform).
import { audience, redLines } from "./shared.ts";
import type { PackPlan } from "./outline.ts";

export interface XhsCopy {
  /** At most 20 characters. */
  title: string;
  /** Big text on the cover, at most 12 characters. */
  cover: string;
  /** The note body: a short list, one point per line. */
  body: string;
  /** What the pinned comment says to get the reader to act. */
  commentGuide: string;
  /** Without the leading #. */
  tags: string[];
}

export function xhsSystem(): string {
  return [
    "你是小红书图文笔记作者。写一条把读者引向模板包的笔记。",
    audience(),
    redLines(),
    "平台规范：标题不超过 20 字，含场景词 + 数量 + 钩子；正文是清单，分点列，每点一行；封面必须让人看到模板的实际样子，所以 cover 写大字文案，不写描述。",
    "评论区是第二正文：commentGuide 放引导话术，不出现链接和明示引流词。",
  ].join("\n\n");
}

export function xhsUser(input: { plan: PackPlan }): string {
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
    `搜索词：${plan.keywords.join("、")}`,
    [
      "返回 JSON：{ title, cover, body, commentGuide, tags }。",
      "title：不超过 20 字。",
      "cover：封面大字，不超过 12 字。",
      "body：正文，3–6 个要点，每点一行，结尾一句引导。",
      "commentGuide：评论区引导话术，一句话。",
      "tags：5–8 个标签，不带 #。",
      plan.needsFill ? "模板清单为空：body 里涉及模板名称与数量的地方写「【待填：模板名】」「【待填：数量】」，不要编造。" : "模板名称与数量只用清单里的，不要增减。",
    ].join("\n"),
  ].join("\n\n");
}
