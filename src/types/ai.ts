export type AIProviderName =
  | "gemini"
  | "openrouter"
  | "deepseek"
  | "qwen"
  | "groq"
  | "claude"
  | "openai";

export interface AIRequest {
  system: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface AIResult {
  provider: AIProviderName | "template";
  text: string;
  model?: string;
  fallback: boolean;
}

export interface AIProviderStatus {
  name: AIProviderName;
  configured: boolean;
  model: string;
}
