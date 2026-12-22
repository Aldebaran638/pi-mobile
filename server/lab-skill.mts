// Explicit Skill invocation for lab trials and parity checks over actual captured model requests.
// The Skill is declared in the system prompt, read from its file and expanded by /skill:<name>.
import { createHash } from "node:crypto";
import { verifyStart } from "./lab-start.mts";

const SKILL_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function labSkillCommand(name: string): string {
  if (!SKILL_NAME.test(name)) throw new Error("Skill 名称不合法");
  return `/skill:${name}`;
}

/** Check that the frozen start carries the Skill body, its relative resources and project constraints. */
export function assertLabSkillReady(directory: string, skillName: string) {
  labSkillCommand(skillName);
  const manifest = verifyStart(directory);
  const skill = manifest.skills.find((row) => row.name === skillName);
  if (!skill) throw new Error(`缺少关键 Skill，不能启动：${skillName}`);
  const body = skill.files.find((row) => row.path === "SKILL.md");
  if (!body || body.size === 0) throw new Error(`关键 Skill 缺少正文，不能启动：${skillName}`);
  if (!manifest.constraints.length) throw new Error("缺少项目约束，不能启动");
  return { manifest, skill, command: labSkillCommand(skillName), files: skill.files.map((row) => row.path), constraints: manifest.constraints.map((row) => row.name) };
}

export interface LabRequestSummary {
  model: string;
  tools: string[];
  systemPromptHash: string;
  systemPrompt: string;
  userText: string;
  userTextHash: string;
  declaredSkills: { name: string; description: string; location: string }[];
  thinking: Record<string, unknown>;
  permissionHints: string[];
  nudges: string[];
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") return (part as { text: string }).text;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

const THINKING_KEYS = ["enable_thinking", "enableThinking", "reasoning_effort", "reasoningEffort", "thinking_budget", "thinkingBudget", "temperature", "top_p", "max_tokens", "max_completion_tokens", "stream", "chat_template_kwargs"];

/** Summarise one raw request body as received by a mock provider. */
export function summarizeLabRequest(payload: unknown): LabRequestSummary {
  if (!payload || typeof payload !== "object") throw new Error("模型请求不是对象");
  const body = payload as Record<string, unknown>;
  const messages = Array.isArray(body.messages) ? (body.messages as Record<string, unknown>[]) : [];
  const systemPrompt = messages.filter((row) => row.role === "system" || row.role === "developer").map((row) => contentText(row.content)).join("\n\n");
  const users = messages.filter((row) => row.role === "user");
  const userText = contentText(users.at(-1)?.content);
  const tools = (Array.isArray(body.tools) ? (body.tools as Record<string, unknown>[]) : [])
    .map((tool) => {
      const fn = tool.function as Record<string, unknown> | undefined;
      return String((fn?.name ?? tool.name ?? "") as string);
    })
    .filter(Boolean)
    .sort();
  const declaredSkills: LabRequestSummary["declaredSkills"] = [];
  for (const match of systemPrompt.matchAll(/<skill>\s*<name>([^<]+)<\/name>\s*<description>([^<]*)<\/description>\s*<location>([^<]+)<\/location>\s*<\/skill>/g)) {
    declaredSkills.push({ name: match[1]!, description: match[2]!, location: match[3]! });
  }
  const thinking: Record<string, unknown> = {};
  for (const key of THINKING_KEYS) if (key in body) thinking[key] = body[key];
  const permissionHints = systemPrompt.split("\n").map((line) => line.trim()).filter((line) => /permission|approval|权限|审批/i.test(line));
  const nudges = messages.map((row) => contentText(row.content)).filter((text) => /任务模式 · 任务|最近几轮没有新增完成项/.test(text));
  return {
    model: String(body.model ?? ""),
    tools,
    systemPromptHash: createHash("sha256").update(systemPrompt).digest("hex"),
    systemPrompt,
    userText,
    userTextHash: createHash("sha256").update(userText).digest("hex"),
    declaredSkills,
    thinking,
    permissionHints,
    nudges,
  };
}

/** Verify the payload shows catalog declaration, explicit expansion and injected project rules. */
export function assertLabSkillEvidence(summary: LabRequestSummary, expected: { skill: string; bodyMarker: string; constraintMarker?: string }) {
  const declared = summary.declaredSkills.find((row) => row.name === expected.skill);
  if (!declared) throw new Error(`系统提示中没有声明 Skill：${expected.skill}`);
  if (!declared.description.trim()) throw new Error("Skill 声明缺少描述");
  if (summary.systemPrompt.includes(expected.bodyMarker)) throw new Error("Skill 正文不应出现在系统提示词中");
  if (expected.constraintMarker && !summary.systemPrompt.includes(expected.constraintMarker)) throw new Error("项目约束没有进入系统提示词");
  if (/\/skill:[a-z0-9._-]+/.test(summary.userText)) throw new Error("显式 Skill 命令没有被展开");
  if (!summary.userText.includes(`<skill name="${expected.skill}"`)) throw new Error("请求中没有展开后的 Skill 块");
  if (!summary.userText.includes(expected.bodyMarker)) throw new Error("展开的 Skill 缺少正文");
}

export interface ParityDifference { category: "tools" | "prompt" | "thinking" | "permission" | "nudge"; detail: string }
export interface ParityRow { category: ParityDifference["category"]; equal: boolean; ordinary: string; lab: string }

/** Compare the two captures by category; differences are returned for review, never silently dropped. */
export function compareLabCaptures(ordinary: LabRequestSummary, lab: LabRequestSummary): { rows: ParityRow[]; differences: ParityDifference[] } {
  const rows: ParityRow[] = [
    { category: "tools", equal: ordinary.tools.join(",") === lab.tools.join(","), ordinary: ordinary.tools.join(","), lab: lab.tools.join(",") },
    { category: "prompt", equal: ordinary.systemPromptHash === lab.systemPromptHash && ordinary.userTextHash === lab.userTextHash, ordinary: `${ordinary.systemPromptHash}/${ordinary.userTextHash}`, lab: `${lab.systemPromptHash}/${lab.userTextHash}` },
    { category: "thinking", equal: JSON.stringify(ordinary.thinking) === JSON.stringify(lab.thinking), ordinary: JSON.stringify(ordinary.thinking), lab: JSON.stringify(lab.thinking) },
    { category: "permission", equal: ordinary.permissionHints.join("\n") === lab.permissionHints.join("\n"), ordinary: ordinary.permissionHints.join("\n"), lab: lab.permissionHints.join("\n") },
    { category: "nudge", equal: ordinary.nudges.join("\n") === lab.nudges.join("\n"), ordinary: ordinary.nudges.join("\n"), lab: lab.nudges.join("\n") },
  ];
  const differences = rows.filter((row) => !row.equal).map((row) => ({ category: row.category, detail: `普通容器 ${row.ordinary} ≠ 实验容器 ${row.lab}` }));
  return { rows, differences };
}
