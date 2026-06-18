# 四个项目上下文处理方式对比分析

分析对象：`cc-haha` (Claude Code)、`codex` (OpenAI)、`gemini-cli` (Google)、`opencode`

---

## 总览对比

| 维度 | cc-haha (Claude Code) | codex (OpenAI) | gemini-cli (Google) | opencode |
|---|---|---|---|---|
| **核心数据结构** | 线性 `Message[]` 数组 | `ResponseItem` 线性列表 | **有向图** (ConcreteNode + Episodic Context Graph) | SQLite 表 (session/message/part) |
| **持久化存储** | JSONL 文件 (~/.claude/projects/) | JSONL + SQLite 双存储 | JSONL 序列化 + 文件系统 | **SQLite (Drizzle ORM)** ~/.opencode/opencode.db |
| **上下文溢出检测** | 模型窗口 - 20K 保留 - 13K buffer | `auto_compact_token_limit` 阈值 | `retainedTokens`(65K) / `maxTokens`(150K) | `usable = context - reserved(20K)`, `isOverflow()` |
| **主压缩策略** | **多层防御系统** (5层) | **远程/本地 inline** summarization | **Pipeline Processor** (8种) | **结构化摘要压缩** (Goal/Progress/Decisions) |
| **轻量修剪** | microCompact (清工具结果) | 无独立轻量修剪 | ToolMasking (保存到磁盘, 放占位符) | prune (清旧工具结果, 保护40K) |
| **摘要型压缩** | autoCompact (LLM 总结老消息) | inline/remote compact (LLM 总结) | NodeDistillation + StateSnapshot | compaction (生成结构化 Markdown 摘要) |
| **长时记忆** | SessionMemory + CLAUDE.md | **两阶段管线** (Phase1提取+Phase2合并) | GEMINI.md + Memory Tool | 无独立记忆系统 (依赖压缩) |
| **工具输出处理** | 标记可压缩工具, 替换为占位符 | 保留 tool_use/tool_result 配对, 压缩时丢弃 | **BlobDegradation** (大→小引用) + ToolDistillation | 截断至 2000 字符, 媒体文件替换为描述 |
| **Token 估算** | 实际 usage + 粗略估算 (4 char/token) | 字节启发式 + 特殊编码处理 | **AdaptiveTokenCalculator** (自动校准) | 简单估算 (字符数/4) |
| **系统提示构建** | 多层拼接 (CLI + 工具定义 + MCP + skills + 记忆 + ...) | 多段 developer 指令 (权限/模式/skills/环境) | ContextProfile (generalistProfile) | 按模型系列选择 (anthropic/gpt/gemini/...) |
| **压缩触发时机** | 每轮检查 + PTL 错误回退 | pre-sampling + mid-turn + 模型切换 | new_message / retained_exceeded / gc_backstop | 每步结束自动 + 手动 + 错误恢复 |
| **缓存机制** | Anthropic prompt caching (ephemeral/global) | 无特殊缓存 | 无特殊缓存 | Anthropic/Bedrock prompt caching |
| **会话记忆文件** | CLAUDE.md / MEMORY.md (多级发现) | `~/.codex/memories/` (git版本管理) | `GEMINI.md` (global/extension/project/user) | 无 |

---

## 各项目详细分析

### 1. cc-haha (Claude Code)

**入口**: `src/main.tsx` → `src/QueryEngine.ts`

#### 上下文流

```
User Input → QueryEngine.submitMessage() → query() → queryLoop()
  ├── snipCompact (HISTORY_SNIP, 删除旧消息)
  ├── microCompact (清工具结果内容)
  ├── context collapse projection
  ├── autocompact (阈值触发的 LLM 总结)
  └── API 调用 + 工具执行 + 恢复循环
```

#### 策略：多层防御系统 (5层)

| 层 | 机制 | 触发 | 成本 |
|---|---|---|---|
| Snip | 丢弃旧消息 | 每轮 | 本地 (廉价) |
| Microcompact | 清工具结果 / cache-edit | 每轮 | 本地 (廉价) |
| Time-based MC | 空闲后清旧工具结果 | 每轮 | 本地 (廉价) |
| Context Collapse | 从提交日志投射压缩视图 | autocompact 阈值 | 本地 (中等) |
| Session Memory | 用持久记忆代替总结 | autocompact 阈值 | 已提取 (廉价) |
| Autocompact | LLM 总结旧消息 | ~87% 有效窗口 | 昂贵 (API) |
| Reactive Compact | PTL 错误时压缩 | API 413 | 昂贵 + 网络延迟 |
| Blocking Limit | 硬停止 ~97% | ~3K 到窗口上限 | 免费 |

#### 系统提示组装

多段拼接 (prompts.ts, 914行):
1. CLI 前缀
2. 默认系统提示 (OS/工具/MCP/skills/输出格式)
3. 用户上下文 (CLAUDE.md + 日期)
4. 系统上下文 (git 状态)
5. 自定义/附加提示
6. 记忆机制提示
7. 属性标头 + advisor 指令

#### 会话存储

- **JSONL 文件**: `~/.claude/projects/<sanitized-cwd>/<sessionId>.jsonl`
- 写队列 100ms 刷新间隔, UUID 去重
- 子代理对话独立存储: `<sessionId>/subagents/agent-<agentId>.jsonl`
- 会话恢复: 读回 JSONL 重建 Message[] 数组

---

### 2. codex (OpenAI)

**语言**: Rust (codex-rs/)

#### 上下文架构

```
User Input → ContextManager (内存 transcript)
  → build_initial_context() / build_settings_update_items()
  → for_prompt() (规范化历史)
  → [auto-compact 如果超限]
  → Model API 调用
  → 记录响应 → Rollout JSONL (thread-store)
  → 记录到 history.jsonl (message-history)
  → (后台) Phase 1: 提取记忆 → Phase 2: 合并记忆
```

#### ContextManager (`context_manager/history.rs`)

```rust
pub(crate) struct ContextManager {
    items: Vec<ResponseItem>,          // 最早 → 最新
    history_version: u64,               // 重写时递增
    token_info: Option<TokenUsageInfo>, // 上次 API 用量 + 上下文窗口
    reference_context_item: Option<TurnContextItem>, // 稳态 diff
}
```

#### 初始上下文组装 (`session/mod.rs:2634-2860`)

首次轮次注入完整上下文, 后续仅 emit diff:

| 段 | 角色 | 内容 |
|---|---|---|
| 模型切换消息 | developer | 模型变更指令 |
| 权限指令 | developer | 沙箱/审批/网络策略 |
| 开发者指令 | developer | 用户自定义指令 |
| 协作模式 | developer | 架构/代码/问答等模式 |
| 实时状态 | developer | 实时会话开始/结束 |
| 个性 | developer | 个性配置渲染 |
| Apps 指令 | developer | MCP 连接器/工具 |
| Skills 指令 | developer | 可用技能元数据 |
| 插件指令 | developer | 插件能力 |
| 扩展片段 | developer/user | 插件贡献的上下文 |
| 用户指令 | user | 临时用户指令 |
| 环境上下文 | user | CWD/shell/git/子代理状态 |

#### 压缩策略

- **Inline compact** (`compact.rs`): 发送完整历史给 LLM 做总结, 构建替换历史
- **Remote compact** (`compact_remote_v2.rs`): 仅保留 user/developer/system 消息, 期望服务端返回 Compaction 对象
- 保留最近用户消息最多 20K tokens
- 模型降级时使用旧模型的元数据触发预压缩

#### 长时记忆 - 两阶段管线

- **Phase1** (`memories/write/src/phase1.rs`): 后台扫描近期线程, 用便宜模型提取 `raw_memory` + `rollout_summary`, 存 SQLite
- **Phase2** (`memories/write/src/phase2.rs`): 按使用频率排序, 用强模型合并为 `memory_summary.md`, git 版本管理
- 注入方式: `build_memory_tool_developer_instructions()` 截断至 2500 tokens 嵌入 developer 指令

#### 上下文片段 (`context/` 目录, 28种)

`ContextualUserFragment` trait: `EnvironmentContext`, `GoalContext`, `SkillInstructions`, `UserInstructions`, `SubagentNotification`, `PluginInstructions` 等

---

### 3. gemini-cli (Google)

**核心创新**: **有向图**结构而非线性消息列表

#### Episodic Context Graph

`ConcreteNode` (`context/graph/types.ts:37-53`) 包装单个 Gemini API `Part`:

| 节点类型 | 含义 |
|---|---|
| `USER_PROMPT` | 用户输入 |
| `AGENT_THOUGHT` | 模型思考/草稿 |
| `TOOL_EXECUTION` | 工具调用 + 响应 |
| `MASKED_TOOL` | 被屏蔽的工具输出 (已存盘) |
| `AGENT_YIELD` | 最终模型回复 |
| `SNAPSHOT` | 合成摘要节点 |
| `ROLLING_SUMMARY` | 另一种摘要类型 |

#### ContextManager (`context/contextManager.ts:26-482`)

1. 维护 `ContextWorkingBufferImpl` (节点活图)
2. `HistoryObserver` 订阅 AgentChatHistory 变更, 映射到图节点
3. 新历史到达时 `evaluateTriggers()`
4. `renderHistory()` 每次 API 请求前调用

#### Token 预算 (`context/config/profiles.ts:77-82`)

```typescript
budget = {
  retainedTokens: 65000,       // 超限触发合并
  maxTokens: 150000,            // 硬上限, 触发同步 GC
  coalescingThresholdTokens: 5000, // 防止逐轮 utility 模型抖动
}
```

#### Pipeline Processors (8种)

`generalistProfile.buildPipelines`:

| Pipeline | 触发 | 处理器 | 功能 |
|---|---|---|---|
| 即时消毒 | new_message | ToolMaskingProcessor | 大工具输出→磁盘, 放 `<tool_output_masked>` |
| | new_message | BlobDegradationProcessor | 内联图片/文件→文本引用 |
| | new_message | ImmediateNodeDistillation | >15K 节点的即时 LLM 总结 |
| 规范化 | retained_exceeded | NodeDistillationProcessor | >3K 节点 LLM 总结 |
| | retained_exceeded | NodeTruncationProcessor | 截断至 4K tokens/节点 |
| 紧急后援 | gc_backstop | StateSnapshotProcessor | 生成 `<state_snapshot>` 总结最老节点 |
| 异步 | (后台) | StateSnapshotAsyncProcessor | 后台积累状态快照 |

#### 压缩服务 (V1, `chatCompressionService.ts:237-481`)

- 阈值: 模型限制的 50%
- 拆分点: 保留 30% 最近历史
- 用便宜模型生成 `<state_snapshot>`, 再用探针 (Probe) 验证

#### 层次记忆系统

| 层级 | 位置 |
|---|---|
| Global | `~/.gemini/GEMINI.md` |
| Extension | 扩展加载 |
| Project | 从项目根向上遍历到 git 根 |
| User Project | `~/.gemini/tmp/<project>/memory/` |

Memory Tool 支持在对话中直接编辑记忆文件。

---

### 4. opencode

**数据库**: SQLite (`~/.opencode/opencode.db`), Drizzle ORM

#### 核心表 (`session/session.sql.ts:16-84`)

| 表 | 说明 |
|---|---|
| `session` | 会话元数据 (ID/项目/标题/Token 数/成本) |
| `message` | 用户或助手轮次 (`session_id`, `data` JSON) |
| `part` | 消息内原子块 (文本/文件/工具/推理/压缩标记) |

#### 上下文溢出检测 (`session/overflow.ts`)

```typescript
const COMPACTION_BUFFER = 20_000

function usable(input) {
  const context = input.model.limit.context
  const reserved = input.cfg.compaction?.reserved ??
    Math.min(COMPACTION_BUFFER, ProviderTransform.maxOutputTokens(...))
  return input.model.limit.input
    ? Math.max(0, input.model.limit.input - reserved)
    : Math.max(0, context - maxOutputTokens - reserved)
}

function isOverflow(input) {
  if (input.cfg.compaction?.auto === false) return false
  const count = tokens.total || tokens.input + tokens.output + cache...
  return count >= usable(input)
}
```

#### 压缩机制 (`session/compaction.ts`)

**选择要压缩的内容** (`select()`, 行245-294):

- `DEFAULT_TAIL_TURNS = 2` (默认保留 2 轮)
- `preserveRecentBudget()`: 保留窗口 25%, 范围 [2000, 8000]
- 从最新轮次向后, 累积到预算; 可**分割**轮次

**提示构建** (`buildPrompt()`, 行123-134):

```
Update the anchored summary below...
<previous-summary>...</previous-summary>

## Goal
## Constraints & Preferences
## Progress (Done / In Progress / Blocked)
## Key Decisions
## Next Steps
## Critical Context
## Relevant Files
```

**消息重排序** (`filterCompacted()`, message-v2.ts:1013-1064):

```
[compaction-user, summary, ...retained tail..., continue-user]
```

**工具输出修剪** (`compaction.ts:298-342`):

```typescript
const PRUNE_MINIMUM = 20_000
const PRUNE_PROTECT = 40_000
const PRUNE_PROTECTED_TOOLS = ["skill"]
```

- 保护最后 1 个用户轮次和压缩边界
- 保护 40K 后, 旧工具输出被清空 (`time.compacted` 标记)

**序列化截断** (message-v2.ts:281-285):

- `TOOL_OUTPUT_MAX_CHARS = 2000`
- 超限替换为 `[Tool output truncated for compaction: omitted X chars]`
- 媒体文件替换为 `[Attached ${mime}: ${filename}]`

#### 系统提示管理 (`session/system.ts`)

| 模型系列 | 提示文件 |
|---|---|
| Claude | `prompt/anthropic.txt` |
| GPT-4/o1/o3 | `prompt/beast.txt` |
| GPT (其他) | `prompt/gpt.txt` |
| Gemini | `prompt/gemini.txt` |
| Kimi | `prompt/kimi.txt` |
| Codex | `prompt/codex.txt` |
| Trinity | `prompt/trinity.txt` |
| 其他 | `prompt/default.txt` |

在 `llm.ts:112-124` 中构建, 组合: 代理提示 + 提供商提示 + 自定义系统 + 最后用户系统文本。

---

## 关键差异总结

1. **cc-haha** — **层数最多**的防御系统 (5层)。最擅长在压缩前先做低成本修剪 (microcompact 清理工具结果不碰 API)。

2. **codex** — 拥有**唯一的两阶段长时记忆管线** (Phase1 便宜模型提取 → Phase2 强模型合并), 记忆跨 session 持久化。用 Rust 实现, 性能最优。

3. **gemini-cli** — **唯一使用有向图结构**而非线性消息列表。通过 Pipeline Orchestrator 串行执行 8 种处理器渐进式压缩。支持 AdaptiveTokenCalculator 自动校准 Token 计数。节点类型最丰富 (7种)。

4. **opencode** — **唯一使用 SQLite 数据库**做结构化存储。压缩生成**结构化 Markdown 摘要** (Goal/Progress/Decisions 等字段)。工具输出截断最激进 (2000 字符)。系统提示按模型系列差异化。

## 共同模式

- 全部采用**保留尾部 + 压缩头部**策略
- 都使用 **LLM 自身生成总结** (而非简单截断)
- 都对历史工具输出进行**修剪**以节省 Token
- 都支持**会话恢复** (resume)
- 都支持**记忆文件**提供跨会话上下文 (opencode 除外)
