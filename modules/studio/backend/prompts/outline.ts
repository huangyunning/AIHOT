// Step 1: turn a scene demand into a template-pack plan. The plan is the single source the two
// copy steps read, so a promise made in the copy traces back to an item the operator actually has.
import { audience, redLines } from "./shared.ts";

export interface PackItem {
  name: string;
  style: string;
  pages: string;
}

export interface PackPlan {
  /** The scene, e.g. 述职答辩 / 工作汇报 / 商业方案. */
  scene: string;
  /** One line: who needs it, and when. */
  audience: string;
  /** One line: what problem the pack solves. */
  hook: string;
  /** What the pack holds. Empty when the operator gave no inventory. */
  items: PackItem[];
  /** Big text on the cover image, at most 12 characters. */
  coverText: string;
  /** Search words a reader types. Scene words, not category words. */
  keywords: string[];
  /** The inventory is missing or too thin to write copy from: the copy must use placeholders. */
  needsFill: boolean;
}

export function outlineSystem(): string {
  return [
    "你是 PPT 模板包的运营策划。把一个场景需求拆成可直接执行的模板包规划。",
    audience(),
    redLines(),
    "场景词比品类词精准得多：「述职 PPT」的转化远高于「PPT 模板」。keywords 用场景词，不用泛品类词。",
    "模板清单只能来自使用者给出的库存。没有库存就留空并把 needsFill 设为 true，不要凭空编造模板名。",
  ].join("\n\n");
}

export function outlineUser(input: { scene: string; inventory?: string; platforms: string[] }): string {
  return [
    `场景需求：${input.scene}`,
    `模板清单（使用者提供的库存）：${input.inventory?.trim() || "（未提供）"}`,
    `目标平台：${input.platforms.join("、")}`,
    [
      "返回 JSON：{ scene, audience, hook, items, coverText, keywords, needsFill }。",
      "scene：场景名，不超过 10 个字。",
      "audience：谁在什么情况下要用，一句话。",
      "hook：这包模板解决什么问题，一句话。",
      "items：模板清单，每项 { name, style, pages }；没有库存时给空数组。",
      "coverText：封面大字，不超过 12 个字，含场景词或数量。",
      "keywords：5–8 个搜索词。",
      "needsFill：清单为空或不足以支撑文案时为 true。",
    ].join("\n"),
  ].join("\n\n");
}
