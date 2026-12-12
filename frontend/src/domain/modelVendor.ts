// 模型供应商识别：从 provider / 模型名 / 模型 id 判断走哪家图标。
// 之前只做子串匹配（openai / claude / qwen…），像 "Cockpit-GPT" 这种本地代理名
// 匹配不到任何一家，就退成默认立方体图标。
export type Vendor = "openai" | "anthropic" | "google" | "deepseek" | "kimi" | "qwen" | "glm" | "minimax" | "hunyuan" | "meta" | "nvidia" | "perplexity";

export const vendorNames: Record<Vendor, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  deepseek: "DeepSeek",
  kimi: "Moonshot",
  qwen: "Qwen",
  glm: "智谱",
  minimax: "MiniMax",
  hunyuan: "腾讯混元",
  meta: "Meta",
  nvidia: "NVIDIA",
  perplexity: "Perplexity",
};

// PNG 兜底资源名（public/icons/providers/*.png）；没有内联 SVG 的厂家靠它。
const vendorArt: Record<Vendor, string> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "gemini",
  deepseek: "deepseek",
  kimi: "moonshot",
  qwen: "qwen",
  glm: "zhipu",
  minimax: "minimax",
  hunyuan: "hunyuan",
  meta: "meta",
  nvidia: "nvidia",
  perplexity: "perplexity",
};

// 顺序即优先级：先认自家名字，再认模型家族（gpt/o 系列、claude、gemini…）。
const rules: {vendor: Vendor; pattern: RegExp}[] = [
  {vendor: "anthropic", pattern: /anthropic|claude/},
  {vendor: "openai", pattern: /openai|azure|github-copilot|copilot|cockpit|\bgpt-|\bgpt\b|\bo[1-4](-mini)?\b|codex/},
  {vendor: "google", pattern: /google|gemini|vertex|\bbard\b/},
  {vendor: "deepseek", pattern: /deepseek/},
  {vendor: "kimi", pattern: /moonshot|kimi/},
  {vendor: "qwen", pattern: /qwen|tongyi|alibaba|bailian|百炼|通义/},
  {vendor: "glm", pattern: /zhipu|glm|chatglm|智谱/},
  {vendor: "minimax", pattern: /minimax|\babab\b/},
  {vendor: "hunyuan", pattern: /hunyuan|tencent|混元/},
  {vendor: "nvidia", pattern: /nvidia|nemotron/},
  {vendor: "perplexity", pattern: /perplexity|sonar/},
  {vendor: "meta", pattern: /\bmeta\b|llama|mixtral|mistral/},
];

// provider 单独先判（供应商名最可信），剩下的再拼上模型名与 id 一起判。
export function resolveVendor(provider: string, ...rest: string[]): Vendor | undefined {
  const providerText = provider.toLowerCase();
  for (const {vendor, pattern} of rules) if (pattern.test(providerText)) return vendor;
  const text = [provider, ...rest].join(" ").toLowerCase();
  for (const {vendor, pattern} of rules) if (pattern.test(text)) return vendor;
  return undefined;
}

export function vendorArtName(vendor: Vendor): string {
  return vendorArt[vendor];
}
