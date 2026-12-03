# GhostBoard — Kiroween 2026 实施计划（Kiro CLI 版）

**文档版本：** 1.0 \
**编制日期：** 2026-12-03 \
**目标赛道：** Resurrection \
**开发工具：** Kiro CLI（以 CLI 为主要、可审计的开发入口）
**项目形态：** Offline-first BBS / PWA + AI Community Digest

------------------------------------------------------------------------

## 0. 执行摘要

GhostBoard 将传统 Bulletin Board
System（BBS，电子公告板）重新设计为现代离线优先社区应用。它保留 BBS 的
Board、公告、主题分类和终端式信息组织方式，并增加 PWA
离线访问、本地发帖队列、网络恢复后的幂等同步，以及 AI 社区摘要。

**一句话产品定位：**

> GhostBoard revives the classic BBS as an offline-first community
> network, so people can keep reading and writing when connectivity
> disappears—and catch up with AI when it returns.

**参赛定位：** Resurrection。重点不是“做一个复古主题论坛”，而是重新利用
BBS
的轻量、文本优先、板块式信息组织方式，解决网络不稳定环境中的社区信息连续性问题。

**实施顺序：**

1.  先完成 BBS 主界面、离线缓存、离线发帖和 IndexedDB 持久化。
2.  再完成可靠同步：幂等写入、重试、同步状态和恢复网络后的自动同步。
3.  再完成 AI Digest。
4.  最后完成测试、部署、英文提交材料和演示视频。

**范围纪律：**
不把实时聊天、附件、私信、复杂账号系统、编辑冲突解决、推送通知列为首版目标。先交付一个可真实演示、可供评委测试的完整闭环。

------------------------------------------------------------------------

## 1. Kiroween 2026 赛题要求与项目匹配

### 1.1 官方时间

官方页面列出的 Submission Period 为：

- 开始：2026-10-30 09:00 Pacific Time
- 截止：2026-12-04 14:00 Pacific Time
- 不接受延期或迟交。

按 2026 年 12 月 Pacific Standard Time（UTC−8）换算，截止时间为：

**2026-12-05 06:00（UTC+8，中国标准时间）。**

本计划以 2026-12-03 22:02（UTC+8）为排期基准，距离截止约 **31 小时 58
分钟**。此前若按 41 小时估算，应以这里的换算为准。

### 1.2 赛道选择：Resurrection

官方赛道定义是：让已经过时的技术重新焕发生机，使用现代创新重新构想它，或让它解决未来的问题。

GhostBoard 的赛道论证：

| 传统 BBS 特征           | GhostBoard 的现代重构                  |
|-------------------------|----------------------------------------|
| 以 Board 为中心组织信息 | 以社区公告板、主题板块组织内容         |
| 文本优先、低带宽        | Ghost Mode、减少非必要资源加载         |
| 公告和帖子异步交流      | 离线阅读、离线发帖、本地持久化         |
| 终端式信息体验          | CRT / Terminal 风格 UI，但保留可访问性 |
| 中央服务器社区          | 网络恢复后将本地 Outbox 同步到服务端   |
| 人工浏览大量帖子        | AI Digest 汇总重点公告和讨论主题       |

**重要边界：** GhostBoard 的首版是 Offline-first PWA，不是 P2P Mesh
Network，也不承诺断网设备之间自动互联。离线期间的数据保存在当前设备；网络恢复后再同步到服务器。产品介绍和视频必须准确表达这一点。

### 1.3 官方提交硬性要求

提交前逐项核验：

- 使用 Kiro 构建可运行的软件应用；本项目以 Kiro CLI 为主要开发入口。
- GitHub 仓库必须公开，且包含源代码、资源文件和运行说明。
- GitHub 仓库根目录必须包含 `.kiro/`，展示 Specs、Steering、Hooks
  等使用证据；不能把 `.kiro/` 或其子目录加入 `.gitignore`。
- 仓库必须包含开源 License，并在 GitHub 仓库 About 区域配置可识别的
  License。
- 提供可正常运行的线上应用；如需登录，在 Devpost
  评委专用字段提供测试凭据和步骤。
- 提交公开 YouTube Demo，时长严格小于 3
  分钟，展示应用在目标设备上的真实运行。
- 提供项目功能描述。
- 提供 Kiro 使用说明，解释 CLI、Specs、Steering、Hooks、Custom
  Agents、MCP、PBT 等具体如何参与开发。
- 所有提交材料使用英文；如材料不是英文，必须提供英文翻译。
- 应用必须免费且不受限制地向评委开放，供其在评审期内测试。官方评审期结束时间为
  2027-01-29 13:00 Pacific Time；建议在此之前持续保持线上 Demo 可访问。

### 1.4 奖项与学生资格

如果申请 Best Student Project：

- 团队所有成员都必须是在认可学术机构就读的学生。
- 提交每位成员的 LinkedIn、学生邮箱、年级、学位和学校名称。
- 主办方可能要求提供在读证明。
- Resurrection 学生奖为 USD 1,500 和一年 Kiro Pro Max
  订阅，授予该赛道中符合资格且得分最高的学生项目。

一个参赛作品可以获得一个 Overall Prize 或一个 Category
Prize（二者不能同时获得），并可同时获得符合条件的 Bonus
Prize。是否符合资格以官方规则和主办方审核为准。

### 1.5 五项评审标准（各 20%）

| 评审项                       | 权重 | GhostBoard 对应证据                                       |
|------------------------------|-----:|-----------------------------------------------------------|
| Potential Impact             |  20% | 校园、社团、活动场地、低带宽社区的公告连续性              |
| Technological Implementation |  20% | Kiro CLI、Specs、Steering、Hooks、MCP、幂等同步、PBT      |
| Design                       |  20% | 完整的 BBS 产品体验、清晰状态提示、响应式与可访问性       |
| Innovation / Idea            |  20% | 传统 BBS + Offline-first PWA + AI Digest                  |
| Presentation                 |  20% | 真实断网、发帖、刷新、恢复网络、同步、AI 摘要的端到端演示 |

### 1.6 额外奖项策略

- Best Student Project:
  Resurrection：若所有团队成员均满足学生资格，优先申报。
- Bonus Blog
  Prize：若时间允许，在第三方平台发布公开英文开发文章，明确说明文章是
  Kiroween 2026 项目的一部分，并在 Devpost 提交文章 URL。
- Social Blitz Prize：如发布社交内容，帖子必须以 `#KiroweenHackathon26`
  开头，并链接到 Devpost 提交。
- 不要为了额外奖项牺牲主项目的可运行性和 Demo 质量。

------------------------------------------------------------------------

## 2. 产品需求与范围

### 2.1 目标用户

首版选择一个清晰的主要场景：**校园社团 / 学生活动社区**。

次级场景：

- 活动场馆或临时活动社区；
- 网络质量不稳定的社区公告板；
- 需要轻量、低带宽信息发布的组织。

不要在 Demo 中宣称 GhostBoard
是经过认证的灾害通信或生命安全系统。它是一个社区信息连续性原型，不替代官方应急渠道。

### 2.2 核心用户故事

1.  作为社区成员，我希望打开 GhostBoard 后能看到公告板和最近帖子。
2.  作为网络不稳定环境中的用户，我希望在断网后仍能浏览此前加载过的公告。
3.  作为离线用户，我希望创建的帖子在刷新页面后仍然存在。
4.  作为离线用户，我希望帖子在网络恢复后自动同步，而不是要求我重新输入。
5.  作为用户，我希望看到每条帖子的 Pending、Synced 或 Failed 状态。
6.  作为社区成员，我希望一键生成最近公告的 AI 摘要，快速了解重点信息。

### 2.3 MVP 功能优先级

| 优先级 | 功能                | 验收条件                                             |
|--------|---------------------|------------------------------------------------------|
| P0     | BBS Board 首页      | 可以查看板块、帖子列表和帖子详情                     |
| P0     | PWA App Shell       | 至少在线访问一次后，可离线重新打开应用               |
| P0     | 离线浏览            | 离线时能看到已缓存的板块和帖子                       |
| P0     | 离线发帖            | 离线创建帖子并持久化到 IndexedDB                     |
| P0     | Outbox              | 离线帖子进入待同步队列，刷新后仍存在                 |
| P0     | 幂等同步            | 相同 mutation_id 重试不会生成重复帖子                |
| P0     | 自动重试            | 应用启动、网络恢复、页面重新获得焦点时尝试同步       |
| P0     | 同步状态            | UI 显示 Online / Offline、Pending 数量和单条同步状态 |
| P0     | 线上部署            | 评委无需本地构建即可体验核心功能                     |
| P1     | AI Community Digest | 对最近帖子生成摘要、重要通知和主题列表               |
| P1     | Ghost Mode          | 降低装饰效果和非必要资源，突出文本内容               |
| P1     | Demo 数据           | 提供可一键恢复的公开演示数据                         |
| P2     | 实时订阅            | Supabase Realtime 更新其他用户新帖                   |
| P2     | 复杂认证            | 完整个人资料、角色和管理后台                         |
| P2     | 编辑 / 删除         | 离线编辑冲突和删除墓碑                               |
| P2     | 附件、私信、推送    | 首版不做                                             |

**冻结规则：** P0 未全部通过前，不开始 P2；若距离截止不足 8 小时，暂停
P1 的所有非必要美化工作。

### 2.4 MVP 非功能要求

- 离线创建的数据不能因为页面刷新或短暂断网而丢失。
- 同步接口必须具有幂等性。
- 不在前端暴露 Supabase Service Role Key 或 LLM API Key。
- 网络失败时保留 Outbox 记录，不能把“请求已发送”误报为“同步成功”。
- 文本内容做长度和空白校验。
- UI 状态清晰，不能只用颜色表示状态。
- 支持窄屏和桌面浏览器。
- `prefers-reduced-motion` 用户不应被强制播放强烈动画。

------------------------------------------------------------------------

## 3. 技术方案

### 3.1 推荐技术栈

| 层         | 技术                      | 选择理由                              |
|------------|---------------------------|---------------------------------------|
| 前端       | React + TypeScript + Vite | 快速构建、类型约束清晰                |
| UI         | Tailwind CSS + Lucide     | 快速完成统一终端风格                  |
| PWA        | `vite-plugin-pwa`         | 生成 Manifest 和 Service Worker       |
| 本地数据库 | Dexie.js / IndexedDB      | 离线数据和 Outbox 持久化              |
| 后端       | Supabase                  | 托管 PostgreSQL、Auth、Edge Functions |
| 数据校验   | Zod                       | 前后端边界输入校验                    |
| AI         | 服务端调用 LLM API        | 不把模型密钥暴露给浏览器              |
| 单元测试   | Vitest                    | 业务逻辑测试                          |
| 属性测试   | fast-check                | 验证同步不变量和随机输入              |
| E2E        | Playwright                | 验证断网、刷新和恢复网络              |
| 部署       | Vercel 或 Netlify         | 快速发布静态前端                      |

### 3.2 架构图

``` text
                    Browser / PWA
                          |
                 React + TypeScript
                          |
        +-----------------+------------------+
        |                 |                  |
      BBS UI          Dexie Local DB     Service Worker
        |                 |                  |
        |            Posts + Outbox       App Shell Cache
        |                 |
        +------------ Sync Engine
                          |
                 Supabase Client / API
                          |
                 PostgreSQL + RLS
                          |
                 Supabase Edge Function
                          |
                    LLM Provider
```

### 3.3 关键架构原则

1.  **Local-first 写入：** 用户提交帖子时，先写入 IndexedDB，再更新
    UI；不等待远端 API 才显示内容。
2.  **Outbox 模式：** 所有待上传操作写入持久化队列。
3.  **幂等写入：** 每个新帖子在客户端生成唯一
    `mutation_id`；所有重试必须复用同一个 ID。
4.  **服务端唯一约束：** PostgreSQL 对 `mutation_id`
    建立唯一约束，避免重复提交。
5.  **ACK 后删除队列项：** 只有服务端明确确认或客户端确认该 mutation
    已存在时，才删除 Outbox 项。
6.  **有限重试：** 指数退避并设置最大等待时间；保留最后一次错误供 UI
    展示。
7.  **不依赖单一 Online 事件：** `navigator.onLine`
    只是提示，实际请求成功与否才是最终判断。
8.  **Service Worker 只负责 App Shell：** 不要缓存 POST 请求，不要让旧
    API 响应覆盖最新数据。
9.  **首版 Append-only：**
    只支持新建帖子，不支持编辑和删除，以避免复杂冲突解决。

### 3.4 数据库设计（Supabase）

首版只需要 `boards` 和 `posts` 两张核心表。

``` sql
create extension if not exists pgcrypto;

create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  mutation_id uuid primary key,
  board_id uuid not null references public.boards(id),
  author_id uuid not null default auth.uid(),
  author_label text not null default 'GUEST',
  content text not null,
  client_created_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint posts_content_length
    check (char_length(content) between 1 and 2000)
);

create index if not exists posts_board_created_idx
  on public.posts (board_id, created_at desc);

alter table public.boards enable row level security;
alter table public.posts enable row level security;

create policy "boards are readable"
  on public.boards for select
  to anon, authenticated
  using (true);

create policy "posts are readable"
  on public.posts for select
  to anon, authenticated
  using (true);

create policy "authenticated guests can create posts"
  on public.posts for insert
  to authenticated
  with check (
    auth.uid() = author_id
    and char_length(content) between 1 and 2000
  );
```

**部署说明：**

- 如果使用 Supabase Anonymous Auth，需在 Supabase
  项目中启用匿名登录；客户端首次在线时执行匿名登录，之后复用会话。
- 由于 `author_id` 默认使用 `auth.uid()`，客户端必须持有有效的 Supabase
  Auth 会话才能按上述策略发帖。
- `anon` Key 可以用于浏览器，但只能配合 RLS 使用；Service Role Key
  只能留在服务端。
- 对匿名公开写入仍要考虑滥用风险。正式公开长期运行时应加入速率限制、垃圾内容处理和管理机制。
- 上述 SQL 是 MVP 起点，执行前应在 Supabase SQL Editor
  中验证，并根据项目实际认证策略调整。

### 3.5 本地数据库设计

Dexie 至少维护三张表：

``` ts
type LocalPost = {
  mutationId: string;
  boardId: string;
  authorLabel: string;
  content: string;
  clientCreatedAt: string;
  syncStatus: "pending" | "synced" | "failed";
  lastError?: string;
};

type OutboxItem = {
  mutationId: string;
  queuedAt: number;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
};

type AppMeta = {
  key: string;
  value: string;
};
```

建议索引：

- `posts`: `&mutationId`, `boardId`, `clientCreatedAt`, `syncStatus`
- `outbox`: `&mutationId`, `queuedAt`, `nextAttemptAt`
- `meta`: `&key`

本地写入流程必须在一个 Dexie transaction 中完成：

1.  插入 LocalPost，状态设为 `pending`。
2.  插入 OutboxItem。
3.  提交事务。
4.  UI 立即展示帖子和 Pending 状态。

### 3.6 同步算法

``` text
createPost(content)
  -> validate content
  -> generate mutation_id once
  -> IndexedDB transaction:
       insert LocalPost(status = pending)
       insert OutboxItem
  -> render immediately
  -> if online: request sync

syncOutbox()
  -> if another sync is running: return
  -> acquire in-process lock
  -> load due Outbox items in queuedAt order
  -> for each item:
       send the SAME mutation_id to server
       if inserted successfully:
           mark local post synced
           delete outbox item
       else if server says duplicate:
           fetch/check existing mutation_id
           if it exists:
               mark local post synced
               delete outbox item
       else:
           increment attempts
           calculate exponential backoff
           keep outbox item
           store lastError
  -> release lock
```

建议退避间隔：5 秒、15 秒、45 秒、2 分钟、5 分钟；超过设定阈值后标记
`failed`，但仍保留可手动重试的数据。不要因为一次失败就删除帖子。

**注意：** 浏览器 Background Sync API
的支持并不完全一致。首版至少在应用启动、`online`
事件、`visibilitychange` 回到前台和手动 Retry 时执行同步；Background
Sync 只作为增强能力，不作为可靠性的唯一基础。

### 3.7 AI Digest

输入：

- 最近 30–50 条帖子；
- 仅传递摘要需要的文本和时间；
- 不传递不必要的用户身份信息。

输出结构：

``` json
{
  "headline": "Campus community daily digest",
  "importantAnnouncements": [
    {
      "title": "Network maintenance",
      "summary": "Campus Wi-Fi maintenance is scheduled tonight.",
      "priority": "high"
    }
  ],
  "topics": ["Campus", "Events", "Engineering"],
  "summary": "A concise summary of the latest community posts."
}
```

约束：

- LLM API Key 放在 Supabase Edge Function 的环境变量中。
- 限制单次输入帖子数量和文本总长度。
- AI 结果标注生成时间。
- AI
  不可用时，显示明确错误并允许重试；可用简单的本地规则摘要作为降级，但必须标注为
  Local fallback。
- AI 摘要不得伪造原帖中没有的时间、地点或事件；最好保留对应帖子链接或 ID
  供核对。

------------------------------------------------------------------------

## 4. 项目目录

建议目录结构：

``` text
ghostboard/
├── .kiro/
│   ├── steering/
│   │   ├── product.md
│   │   ├── architecture.md
│   │   ├── coding-standards.md
│   │   ├── testing.md
│   │   └── security.md
│   ├── specs/
│   │   ├── ghostboard-mvp/
│   │   ├── offline-first-posting/
│   │   ├── idempotent-sync/
│   │   ├── ai-digest/
│   │   └── release-hardening/
│   ├── hooks/
│   │   └── lint-on-save.json
│   ├── agents/
│   │   ├── sync-reviewer.md
│   │   └── test-engineer.md
│   └── settings/
│       └── mcp.json
├── public/
│   ├── icons/
│   └── manifest.webmanifest
├── src/
│   ├── app/
│   ├── components/
│   ├── features/
│   │   ├── boards/
│   │   ├── posts/
│   │   ├── sync/
│   │   └── digest/
│   ├── db/
│   │   ├── local-db.ts
│   │   └── repositories/
│   ├── lib/
│   │   ├── supabase.ts
│   │   └── validators.ts
│   ├── services/
│   │   ├── sync-engine.ts
│   │   └── digest-client.ts
│   ├── types/
│   └── main.tsx
├── supabase/
│   ├── migrations/
│   └── functions/
│       └── digest-posts/
├── tests/
│   ├── unit/
│   ├── properties/
│   └── e2e/
├── docs/
│   ├── architecture.md
│   └── demo-script.md
├── .env.example
├── .gitignore
├── LICENSE
├── README.md
└── package.json
```

不要把 `.kiro/` 加入
`.gitignore`。`.env`、服务端密钥和本地数据库文件必须忽略并且不能提交。

------------------------------------------------------------------------

## 5. Kiro CLI 环境与工作流

### 5.1 安装与启动

macOS / Linux：

``` bash
curl -fsSL https://cli.kiro.dev/install | bash
```

Windows 用户从 Kiro 官方安装文档选择对应安装方式，不要直接套用 macOS /
Linux 命令。

验证并启动：

``` bash
kiro-cli --version
mkdir ghostboard
cd ghostboard
git init
kiro-cli
```

Kiro CLI 3.x 默认使用 V3 Agent Harness。Specs、Steering、Custom
Agents、Hooks 和 MCP 都可通过项目级 `.kiro/` 配置使用。建议先确认 CLI
版本和当前 Agent Harness，再执行后续配置。

### 5.2 CLI 常用命令

在 Kiro CLI 会话中使用：

``` text
/help
/guide
/context
/model
/agent
/spec
/spec new ghostboard-mvp
/spec analyze_requirements ghostboard-mvp
/spec view ghostboard-mvp requirements
/spec view ghostboard-mvp design
/spec view ghostboard-mvp tasks
/spec run ghostboard-mvp
```

说明：

- `/guide`：让 Kiro 使用其文档索引回答 CLI 功能和配置问题。
- `/spec new <name>`：创建一个新的 Feature Spec。
- `/spec analyze_requirements <name>`：检查需求歧义、遗漏和验收标准。
- `/spec view <name> <artifact>`：查看 requirements、design 或 tasks。
- `/spec run <name>`：执行 Spec 中的任务。

如果当前 CLI 版本或会话不支持某个命令，先运行 `/help` 或 `/guide`
查询当前安装版本的准确语法，不要自行猜测命令。

### 5.3 初始化仓库的 Shell 命令

``` bash
npm create vite@latest . -- --template react-ts
npm install
npm install dexie @supabase/supabase-js zod lucide-react
npm install -D vite-plugin-pwa vitest fast-check @playwright/test eslint prettier
mkdir -p .kiro/steering .kiro/specs .kiro/hooks .kiro/agents .kiro/settings
mkdir -p src/db src/services src/features tests/unit tests/properties tests/e2e
mkdir -p supabase/migrations supabase/functions docs
```

实际安装完成后，核对 Vite、Tailwind、PWA 插件的当前配置方式；不要让
Agent 根据旧版本教程生成不兼容配置。

### 5.4 第一个 Kiro CLI Prompt：项目初始化与规划

将下面内容作为 Kiro CLI 的第一条主要任务：

``` text
You are the lead engineer for GhostBoard, a Kiroween 2026
Resurrection-category project.

Read the official competition requirements summarized in
docs/ghostboard-kiroween-plan.md and follow the project plan.

First inspect the current repository, package.json, and
existing files. Do not overwrite existing work blindly.

Your first task is planning and project configuration only:
1. Create project-level steering files under .kiro/steering:
   product.md, architecture.md, coding-standards.md,
   testing.md, security.md.
2. Create a feature spec named ghostboard-mvp.
3. Write EARS-style requirements with testable acceptance criteria.
4. Write a design document with component boundaries,
   data flow, error handling, and security decisions.
5. Generate small, dependency-aware implementation tasks.
6. Keep the MVP scope limited to BBS boards, offline reading,
   offline post persistence, Outbox, idempotent sync,
   sync status, and a deployable PWA.
7. Treat AI Digest as P1, not a blocker for the offline core.
8. Do not implement code until the requirements, design,
   and tasks have been reviewed.
9. Do not add .kiro to .gitignore.
10. Never place secrets in source code or committed files.

Return a concise summary of the created artifacts and
any assumptions that need human approval.
```

建议先检查生成的
`requirements.md`、`design.md`、`tasks.md`，确认后再运行 Spec。

### 5.5 Steering 文件应该包含什么

| 文件                  | 必须写入的规则                                           |
|-----------------------|----------------------------------------------------------|
| `product.md`          | BBS 复兴定位、目标用户、MVP 边界、非目标                 |
| `architecture.md`     | React、Dexie、Supabase、Edge Function 的职责边界         |
| `coding-standards.md` | TypeScript strict、函数边界、错误处理、命名和组件规范    |
| `testing.md`          | Vitest、fast-check、Playwright；核心逻辑必须有测试       |
| `security.md`         | 不提交密钥、RLS、服务端密钥隔离、输入校验、AI 数据最小化 |

Steering
是持续上下文，不应写成一次性任务。所有规则应简短、可执行、无歧义。

### 5.6 推荐拆分的 Specs

不要把整个应用塞进一个超大 Spec。按依赖顺序拆分：

#### Spec A：`ghostboard-mvp`

目标：搭建应用骨架、BBS 页面、Board 和 Post 基础模型。

验收： - 首屏可显示至少 3 个 Board。 -
帖子列表能显示标题、正文、时间和作者标签。 -
空状态、加载状态和错误状态完整。 - 桌面和移动端均可使用。

#### Spec B：`offline-first-posting`

目标：Dexie、离线读取、离线发帖和 Service Worker。

验收： - 在线访问后关闭网络，应用仍可打开。 - 已加载帖子离线可见。 -
离线发帖写入 IndexedDB。 - 刷新后帖子仍存在。 - 新帖状态为 Pending。

#### Spec C：`idempotent-sync`

目标：Outbox、网络恢复同步、服务端幂等写入和重试。

验收： - 同一 mutation_id 重试多次只产生一条服务端记录。 -
断网请求失败不会删除 Outbox 项。 - 网络恢复后自动同步。 -
服务端确认后本地状态变为 Synced。 - 手动 Retry 可以恢复失败队列。

#### Spec D：`ai-digest`

目标：Edge Function、LLM 调用和 Digest UI。

验收： - 用户可主动生成最近帖子摘要。 - 返回结构符合 JSON Schema。 - AI
超时或失败时有明确错误提示。 - API Key 不出现在浏览器 Bundle 和 Git
历史中。

#### Spec E：`release-hardening`

目标：测试、响应式、可访问性、部署和提交材料。

验收： - lint、typecheck、unit、property、E2E 全部通过。 - 线上 URL
可用。 - README 可让评委独立运行项目。 - `.kiro/` 和 LICENSE 已提交。 -
YouTube 视频小于 3 分钟并公开。

### 5.7 离线同步 Spec Prompt

``` text
Create or update the offline-first-posting and
idempotent-sync specs.

Requirements:
- Every new post gets a client-generated UUID mutation_id.
- Persist the post and Outbox item in one IndexedDB transaction.
- Render the post immediately with Pending status.
- Preserve the same mutation_id across every retry.
- The server must enforce a unique constraint on mutation_id.
- A duplicate response must be reconciled by checking whether
  that mutation_id already exists on the server.
- Delete the Outbox item only after a confirmed server ACK
  or confirmed existing server record.
- Keep failed items and expose a manual retry action.
- Trigger sync on app startup, browser online event,
  visibility return, and manual retry.
- Prevent concurrent sync loops in one browser context.
- Use bounded exponential backoff.
- Do not implement edit/delete conflict resolution in MVP.

Produce:
1. EARS requirements
2. Sequence diagram
3. TypeScript interfaces
4. Failure-mode table
5. Unit and property-based test plan
6. Small implementation tasks

Do not generate the entire feature in one file.
```

### 5.8 AI Digest Spec Prompt

``` text
Create the ai-digest feature spec.

The feature summarizes a bounded set of recent community posts.
Use a server-side Supabase Edge Function to call the LLM provider.

Requirements:
- Never expose provider API keys to the browser.
- Limit input to the latest 30-50 posts.
- Validate request and response with Zod or an equivalent schema.
- Return headline, summary, important announcements, topics,
  and source post identifiers.
- Do not invent facts not present in source posts.
- Handle timeout, rate limit, malformed JSON, and provider errors.
- Display generated-at time and allow retry.
- Keep AI Digest optional: posting and syncing must work
  when the AI provider is unavailable.

Produce requirements, design, tasks, and tests first.
```

### 5.9 Kiro CLI 的 Custom Agents

建议创建两个项目级 Agent：

**A. Sync Reviewer**

职责： - 检查 Outbox 是否可能丢数据； - 检查 mutation_id
是否在重试中保持不变； - 检查服务端唯一约束和重复提交处理； -
检查网络异常、并发同步和页面刷新场景； -
只提出有证据的缺陷，并给出对应测试。

可在 `.kiro/agents/sync-reviewer.md` 使用 Markdown Agent 配置：

``` markdown
---
name: sync-reviewer
description: Reviews GhostBoard offline persistence and sync correctness.
tools: ["read", "write", "shell"]
resources:
  - "file://.kiro/steering/**/*.md"
  - "file://src/db/**/*.ts"
  - "file://src/services/**/*.ts"
---

You are a senior engineer reviewing an offline-first sync system.

Focus on data loss, duplicate writes, mutation ID reuse,
race conditions, retry behavior, transaction boundaries,
and reconciliation after server acknowledgement.

Never claim a bug without pointing to the relevant code path.
For every finding, provide a reproducible scenario and a test.
Do not expand scope into unrelated refactoring.
```

**B. Test Engineer**

职责： - 为每个业务函数提出边界条件； - 为同步不变量生成 fast-check
属性测试； - 编写 Playwright 离线 E2E； -
不通过删除断言或跳过测试来制造绿色结果。

创建方式可使用 `kiro-cli agent create sync-reviewer`，或直接创建
Markdown 配置文件。完成后用 `/agent` 查看可用 Agent，并按当前 CLI 的
Agent 切换语法使用。

### 5.10 Hooks：把质量检查自动化

Kiro CLI V3 支持项目级 Hooks。建议先只添加一个确定性、低成本的
Hook：TypeScript 文件保存后执行 ESLint。

`.kiro/hooks/lint-on-save.json`：

``` json
{
  "version": "v1",
  "hooks": [
    {
      "name": "lint-typescript-on-save",
      "trigger": "PostFileSave",
      "matcher": "^src/.*\\.(ts|tsx)$",
      "action": {
        "type": "command",
        "command": "npm run lint"
      }
    }
  ]
}
```

在 `package.json` 中定义对应脚本：

``` json
{
  "scripts": {
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:properties": "vitest run tests/properties",
    "test:e2e": "playwright test",
    "check": "npm run typecheck && npm run lint && npm run test"
  }
}
```

如果项目使用的 CLI 版本不支持 `PostFileSave`，先确认当前 Harness 为
V3，再按该版本文档调整。不要复制 CLI 2.x 的旧 Hook 格式。

**Hook 设计原则：** - 确定性检查优先使用 Shell Command，避免无必要地消耗
Agent 调用。 - Agent Prompt Hook 只用于需要理解代码上下文的审查。 -
不要把每次文件保存都配置成运行完整 E2E。 - Hook
输出应短小，失败时给出可操作的错误信息。

### 5.11 MCP：让 Kiro CLI 能实际验证浏览器

优先考虑 Playwright MCP，用于真实浏览器交互；不要为了“用了
MCP”而接入无关服务。

工作区配置位置：`.kiro/settings/mcp.json`。

示例配置（使用前核对所安装 MCP 包的当前文档）：

``` json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["-y", "@playwright/mcp@latest"],
      "disabled": false
    }
  }
}
```

不建议默认把所有 MCP 工具加入
`autoApprove`。先检查工具列表和权限，再允许必要的只读浏览器操作。

可交给 Kiro CLI 的任务：

``` text
Use the configured Playwright MCP to validate the deployed
GhostBoard application.

Test this sequence:
1. Open the app online and wait for the BBS board to load.
2. Create one online post.
3. Confirm it appears in the board.
4. Switch the browser context to offline.
5. Reload the app.
6. Confirm the cached app shell and previous posts remain visible.
7. Create a new offline post.
8. Reload again and confirm the new post persists as Pending.
9. Restore network connectivity.
10. Confirm the post becomes Synced and appears exactly once.

Capture failures with the exact step, browser console error,
and relevant network request. Do not report success unless
the visible UI and persisted state both confirm it.
```

如果 MCP 安装或浏览器环境在截止前造成阻塞，保留 Playwright
自动化测试即可；不要为了 MCP 配置耽误核心功能。

### 5.12 PBT（属性测试）的 CLI 注意事项

Kiroween 官方规则特别询问是否使用 Property-Based Testing。

**关键版本边界：** Kiro 官方 Specs 文档当前将内置
Correctness（属性测试工作流）标记为 IDE 支持，而不是 CLI
支持。因此本项目若坚持以 Kiro CLI 开发，不应声称使用了 Kiro CLI 内置
Correctness 功能。

正确做法：

- 让 Kiro CLI 设计并生成 `fast-check` 属性测试；
- 在项目测试脚本中运行这些测试；
- 在 README / Devpost 中准确描述为“使用 Kiro CLI 辅助设计和实现
  fast-check property-based tests”。

优先验证三个属性：

1.  **Idempotency：** 任意重复提交同一个 mutation_id，服务端记录数量仍为
    1。
2.  **Persistence：** 任意有效离线帖子，在页面重载后仍可从 IndexedDB
    读取。
3.  **Eventual Sync：** 对一组有效 Outbox
    项，在网络最终恢复且服务端可用时，每个 mutation 最终进入
    Synced，且服务端无重复记录。

示例测试思路：

``` ts
import fc from "fast-check";
import { describe, expect, it } from "vitest";

describe("sync invariants", () => {
  it("keeps mutation IDs stable across retries", () => {
    fc.assert(
      fc.property(fc.uuid(), fc.integer({ min: 1, max: 10 }),
        (mutationId, retryCount) => {
          const attempts = Array.from(
            { length: retryCount },
            () => mutationId
          );
          expect(new Set(attempts).size).toBe(1);
        }
      )
    );
  });
});
```

这个示例只验证 ID 重用的不变量；真正的端到端幂等性还必须通过 Repository
/ API 集成测试验证数据库最终只有一条记录。

------------------------------------------------------------------------

## 6. 分阶段实施计划

以 2026-12-03 22:02（UTC+8）为起点，按 2026-12-05
06:00（UTC+8）截止倒排。时间是冲刺窗口，不代表每个人必须连续工作；优先保证关键路径和提交缓冲。

| 阶段              | 时间窗口（UTC+8）       | 交付物                               | 退出条件                     |
|-------------------|-------------------------|--------------------------------------|------------------------------|
| 0\. 规则与仓库    | 12/03 22:02–23:30       | 仓库、目录、Kiro 配置、MVP Spec      | `.kiro/` 已创建并被 Git 跟踪 |
| 1\. UI + 本地模型 | 12/03 23:30–12/04 02:30 | BBS Board、帖子组件、Dexie Schema    | 在线可浏览，本地 DB 可写     |
| 2\. 离线核心      | 12/04 02:30–07:00       | PWA、离线缓存、离线发帖、Outbox      | 断网刷新后帖子仍存在         |
| 3\. 服务端同步    | 12/04 07:00–12:00       | Supabase Schema、RLS、同步 API、重试 | 离线发帖恢复网络后只同步一次 |
| 4\. AI + 视觉     | 12/04 12:00–15:00       | AI Digest、Ghost Mode、状态 UI       | AI 成功和失败路径都可演示    |
| 5\. 测试 + 部署   | 12/04 15:00–19:00       | Unit、PBT、E2E、线上 Demo            | 线上核心流程通过             |
| 6\. 提交材料      | 12/04 19:00–22:00       | README、License、Devpost 英文描述    | 所有强制字段准备完成         |
| 7\. 视频和回归    | 12/04 22:00–12/05 02:00 | YouTube Demo、最终回归               | 视频小于 3 分钟，功能可复现  |
| 8\. 提交缓冲      | 12/05 02:00–05:00       | 最终 Devpost 提交                    | 页面显示已提交               |
| 9\. 截止前保护    | 12/05 05:00–06:00       | 仅处理提交阻塞问题                   | 不再添加新功能               |

### 6.1 阶段 0：规则、仓库和 Spec

任务：

- 注册并加入 Kiroween；
- 创建全新 GhostBoard GitHub 仓库；
- 初始化 React + Vite + TypeScript；
- 创建 `.kiro/steering`、`.kiro/specs`、`.kiro/hooks`；
- 运行第一条项目规划 Prompt；
- 审核 MVP 需求、架构和任务。

交付物：

- GitHub 公开仓库；
- `.kiro/steering/*.md`；
- `.kiro/specs/ghostboard-mvp/requirements.md`；
- `.kiro/specs/ghostboard-mvp/design.md`；
- `.kiro/specs/ghostboard-mvp/tasks.md`。

### 6.2 阶段 1：BBS UI 与本地模型

任务：

- 做出 Board 列表、帖子列表和帖子详情；
- 加入 `New Post` 输入区域；
- 建立 Dexie 数据库；
- 定义统一 TypeScript 类型；
- 添加空状态、加载状态和错误提示。

退出条件：

- 页面可正常加载；
- 至少 3 个演示 Board；
- 新帖能写入本地数据库；
- 不依赖 Supabase 即可浏览演示数据。

### 6.3 阶段 2：离线核心

任务：

- 配置 Web App Manifest；
- 注册 Service Worker；
- 缓存 App Shell 和静态资源；
- 将帖子写入 Dexie；
- 创建 Outbox 队列；
- 添加 Online / Offline 指示器；
- 处理刷新和重新打开页面的持久化。

必须人工演示：

1.  在线打开页面；
2.  等待 Board 和帖子加载；
3.  关闭网络；
4.  刷新页面；
5.  确认页面和缓存内容仍可用；
6.  创建一条新帖子；
7.  再次刷新；
8.  确认新帖子仍显示为 Pending。

### 6.4 阶段 3：可靠同步

任务：

- 创建 Supabase 项目；
- 配置匿名 Auth（如采用匿名用户模式）；
- 执行数据库 Migration；
- 配置 RLS；
- 实现 `syncOutbox()`；
- 实现重复 mutation_id 对账；
- 实现有限重试和手动 Retry；
- 在页面重新获得焦点和网络恢复时触发同步。

必须测试：

- 第一次请求失败；
- 请求成功但客户端未收到响应；
- 客户端重试同一 mutation；
- 两个同步触发同时发生；
- 刷新时 Outbox 中仍有待同步项；
- 服务端已存在 mutation_id 时客户端正确标记 Synced。

### 6.5 阶段 4：AI 和视觉打磨

任务：

- 实现 Supabase Edge Function；
- 设置服务端 LLM Secret；
- 实现 Digest 请求和响应 Schema；
- 添加摘要卡片；
- 实现 Ghost Mode；
- 优化 CRT 效果、字体和移动端布局。

视觉原则：

- 主背景使用深色；
- 绿色作为主要终端色，琥珀色用于警告；
- 扫描线和闪烁效果保持低强度；
- 正文行高和对比度优先于复古效果；
- Online、Offline、Pending、Synced、Failed 必须同时有文字和图标提示。

### 6.6 阶段 5：测试和部署

执行：

``` bash
npm run typecheck
npm run lint
npm run test
npm run test:properties
npm run test:e2e
npm run build
```

任何一项失败都要明确记录，不得通过删除测试或降低断言标准来“修复”失败。

部署：

- 配置前端环境变量；
- 设置 Supabase URL 和 anon key；
- LLM Secret 只配置在 Edge Function 环境；
- 部署到 Vercel 或 Netlify；
- 在无痕窗口测试；
- 在手机和桌面各测试一次；
- 在浏览器开发者工具中模拟 Offline；
- 确认线上环境不是只在开发者本机可用。

### 6.7 阶段 6–8：提交与截止前保护

- README
  使用英文，包含项目定位、功能、架构、运行步骤、环境变量、测试、Kiro
  使用方式和 Demo URL。
- LICENSE 使用 MIT 或其他适当开源 License。
- GitHub About 区域选择正确 License。
- 检查 `.kiro/` 被提交。
- Devpost 分类选择 Resurrection。
- 如符合条件，申报 Best Student Project: Resurrection。
- YouTube 视频设为 Public。
- Devpost 页面完成所有字段并实际点击提交。
- 不要把“保存 Draft”当成“已提交”。

------------------------------------------------------------------------

## 7. 测试策略与验收矩阵

### 7.1 单元测试

| 模块               | 测试重点                                 |
|--------------------|------------------------------------------|
| `validators.ts`    | 空字符串、超长文本、非法 Board ID        |
| `local-db.ts`      | 插入、读取、事务失败回滚                 |
| `sync-engine.ts`   | 成功、失败、重复、重试、并发触发         |
| `digest-client.ts` | 正常 JSON、错误响应、超时、Schema 不匹配 |
| UI 状态            | Pending / Synced / Failed 正确展示       |

### 7.2 属性测试

使用 fast-check 生成多种输入序列：

- 任意合法 mutation_id 在所有重试中保持不变；
- 重复提交不会增加服务端记录数量；
- Outbox 只有在收到 ACK 或确认远端已存在记录后才删除；
- 失败操作不会静默丢失；
- 网络恢复后所有可重试操作最终可被处理。

### 7.3 Playwright E2E

至少实现以下两个场景：

**场景 A：离线持久化**

``` text
Given the app was opened successfully online
When the browser goes offline
And the user creates a post
And the page reloads
Then the post remains visible
And its sync status is Pending
```

**场景 B：恢复网络后同步**

``` text
Given one post is Pending in the local Outbox
When network connectivity is restored
And the sync process completes
Then the post is marked Synced
And exactly one matching server record exists
And the Outbox item is removed
```

### 7.4 最终验收矩阵

| 检查项     | 通过标准                                         |
|------------|--------------------------------------------------|
| 初次访问   | 正常加载 Board                                   |
| 离线启动   | App Shell 可打开                                 |
| 离线浏览   | 已缓存内容可见                                   |
| 离线发帖   | 成功写入本地 DB                                  |
| 刷新持久化 | Pending 帖子仍在                                 |
| 网络恢复   | 自动开始同步                                     |
| 幂等性     | 服务端无重复帖子                                 |
| 失败恢复   | 保留队列并可重试                                 |
| AI Digest  | 返回合法结构化摘要                               |
| 安全       | 无服务端密钥泄漏                                 |
| 响应式     | 手机和桌面可用                                   |
| 部署       | 公开 URL 可访问                                  |
| Kiro 证据  | `.kiro/` 包含真实 Specs、Steering、Hooks、Agents |

------------------------------------------------------------------------

## 8. UI 页面与 Demo 交互

### 8.1 页面布局

``` text
+------------------------------------------------------+
| GHOSTBOARD                       ONLINE / GHOST MODE |
+------------------+-----------------------------------+
| BOARDS           | # CAMPUS-ANNOUNCEMENTS             |
|                  |                                   |
| > ANNOUNCEMENTS  | [10:42] NETWORK MAINTENANCE       |
|   CAMPUS         | Wi-Fi maintenance at 10 PM.       |
|   EVENTS         |                                   |
|   HELP           | [10:35] HACKATHON REGISTRATION    |
|                  | Registration closes Friday.      |
|                  |                                   |
|                  | [ NEW POST ]                      |
|                  | > Type your message...            |
|                  | [ TRANSMIT ]                      |
+------------------+-----------------------------------+
| OUTBOX: 2 PENDING | LAST SYNC: 10:42 | AI DIGEST      |
+------------------------------------------------------+
```

### 8.2 Demo 中必须出现的状态

- `ONLINE`：网络正常；
- `OFFLINE / GHOST MODE`：网络不可用；
- `PENDING`：本地保存，尚未同步；
- `SYNCING`：正在上传；
- `SYNCED`：服务端确认；
- `FAILED — RETRY`：同步失败但本地数据仍保留。

### 8.3 2 分 45 秒 Demo 脚本

| 时间      | 画面             | 旁白重点                                        |
|-----------|------------------|-------------------------------------------------|
| 0:00–0:20 | GhostBoard 首页  | 传统 BBS 的信息组织方式与现代社区的网络依赖问题 |
| 0:20–0:45 | Board 和公告     | 介绍板块、帖子和文本优先体验                    |
| 0:45–1:20 | 断网并刷新       | 展示离线 App Shell 和缓存内容                   |
| 1:20–1:45 | 离线发帖并刷新   | 证明帖子保存在 IndexedDB                        |
| 1:45–2:10 | 恢复网络         | 展示 Outbox 同步、状态变化和服务端记录          |
| 2:10–2:30 | AI Digest        | 展示公告摘要和主题提取                          |
| 2:30–2:45 | 代码 / Kiro 配置 | 展示 Specs、Steering、Hooks、Agent 和测试证据   |

视频必须展示真实应用运行过程。不要只播放设计稿、幻灯片或模拟动画。

------------------------------------------------------------------------

## 9. Devpost 英文提交材料草稿

### Project name

**GhostBoard — The BBS That Survives the Internet Going Dark**

### Tagline

**A resurrected Bulletin Board System with offline-first posting,
reliable sync, and AI-powered community digests.**

### Inspiration

Classic Bulletin Board Systems made online communities lightweight,
text-first, and organized around shared boards. Modern communities
depend on always-on connectivity, which makes even basic announcements
difficult to access when networks become unreliable.

GhostBoard brings the BBS model back with an offline-first architecture.
It lets community members keep reading and writing locally, then
synchronizes their posts when connectivity returns.

### What it does

- Organizes community information into classic BBS-style boards.
- Keeps the application shell and previously loaded posts available
  offline.
- Saves new posts locally in IndexedDB when the network is unavailable.
- Uses a persistent Outbox and idempotent mutation IDs to synchronize
  posts safely.
- Shows clear Pending, Syncing, Synced, and Failed states.
- Generates AI-powered digests of recent community posts.
- Offers a low-bandwidth Ghost Mode focused on text and essential
  interactions.

### How we built it

GhostBoard uses React, TypeScript, Vite, Dexie, Supabase, and a PWA
Service Worker. Kiro CLI was used as the primary AI development
interface. We used Specs to formalize requirements, architecture, and
implementation tasks; Steering to enforce project conventions; Hooks to
automate quality checks; Custom Agents to review sync correctness; MCP
to support browser validation; and fast-check to test synchronization
invariants.

Only describe Kiro features that were actually used and can be
demonstrated in the public repository.

### Challenges

The most important engineering challenge was ensuring that an offline
post would not disappear or be duplicated when the browser lost
connectivity, reloaded, or retried a request after an uncertain network
response.

We addressed this with a persistent Outbox, stable mutation IDs,
server-side uniqueness constraints, explicit acknowledgement, and
property-based tests.

### What we learned

We learned to treat offline support as a data consistency problem rather
than a caching feature. Spec-driven development helped separate product
requirements, synchronization invariants, implementation tasks, and
regression tests.

------------------------------------------------------------------------

## 10. 风险清单与应对

| 风险                       | 影响             | 应对                                           |
|----------------------------|------------------|------------------------------------------------|
| 离线页面能开但离线发帖失败 | 核心卖点不成立   | 先实现 IndexedDB，再接服务端                   |
| 重试产生重复记录           | 数据可信度下降   | mutation_id 唯一约束 + 重复对账                |
| Service Worker 缓存旧版本  | Demo 出现旧 UI   | 采用明确的缓存更新策略并在部署后清理旧缓存     |
| Supabase RLS 配置错误      | 无法读取或写入   | 提前在独立测试项目验证 SQL 和策略              |
| 匿名写入被滥用             | 公共 Demo 不稳定 | 限制文本长度、最小权限、必要时加速率限制       |
| AI API 不可用              | Digest Demo 失败 | 设置超时、错误提示和本地降级                   |
| Kiro CLI 版本不支持某 Hook | 自动化失败       | 使用 CLI V3，先运行最小 Hook 验证              |
| MCP 安装耗时               | 影响主线         | MCP 失败时改用 Playwright E2E，不阻塞发布      |
| UI 打磨过度                | 核心同步未完成   | P0 优先，最后再做动画                          |
| 截止时间误算               | 失去提交资格     | 按 12/05 06:00 UTC+8 倒排，提前 1 小时完成提交 |

------------------------------------------------------------------------

## 11. 最终提交检查表

### 代码仓库

- [ ] GitHub 仓库公开。
- [ ] 根目录有 `LICENSE`。
- [ ] GitHub About 区域识别到 License。
- [ ] 根目录有 `.kiro/`。
- [ ] `.gitignore` 未忽略 `.kiro/`。
- [ ] `.env`、LLM Key、Service Role Key 未提交。
- [ ] README 有安装、运行、部署、测试和架构说明。
- [ ] 所有依赖和第三方 API 使用符合其许可证和服务条款。

### 功能与部署

- [ ] 在线访问正常。
- [ ] 离线 App Shell 正常。
- [ ] 离线发帖正常。
- [ ] 刷新后本地帖子仍存在。
- [ ] 网络恢复后自动同步。
- [ ] 重复重试不产生重复记录。
- [ ] AI Digest 成功或失败路径均有合理 UI。
- [ ] 公开线上 URL 可供评委访问。
- [ ] 应用免费且在评审期内保持可测试。

### Kiro 证据

- [ ] `.kiro/steering/` 有实际项目规则。
- [ ] `.kiro/specs/` 有需求、设计和任务文件。
- [ ] `.kiro/hooks/` 有真实运行的 Hook。
- [ ] `.kiro/agents/` 有真实使用的 Custom Agent。
- [ ] `.kiro/settings/mcp.json` 仅包含实际使用的 MCP 配置（若使用）。
- [ ] README / Devpost 的 Kiro 使用说明与仓库证据一致。
- [ ] PBT 描述准确：CLI 生成 / 辅助 fast-check 测试，不冒称 CLI 内置
  Correctness。

### Devpost

- [ ] 选择 Resurrection。
- [ ] 填写项目名称和英文介绍。
- [ ] 填写公开 GitHub URL。
- [ ] 填写线上 Demo URL。
- [ ] 填写公开 YouTube 视频 URL。
- [ ] 视频小于 3 分钟。
- [ ] 说明 Kiro CLI 的实际使用方式。
- [ ] 如符合资格，填写学生奖资料。
- [ ] 添加符合条件的 Blog / Social URL（如有）。
- [ ] 最终点击 Submit，并确认提交状态，不只保存 Draft。

------------------------------------------------------------------------

## 12. Kiro CLI 最后一轮总审查 Prompt

在提交前，将以下任务交给 Kiro CLI：

``` text
Act as the release auditor for GhostBoard's Kiroween 2026
submission.

Inspect the actual repository and verify every item below.
Do not assume a requirement is satisfied without evidence.

1. The project builds successfully.
2. TypeScript typecheck passes.
3. Lint passes.
4. Unit tests pass.
5. Property-based tests pass.
6. E2E tests cover offline posting and recovery sync.
7. The same mutation_id cannot create duplicate server posts.
8. Offline posts survive reload.
9. Failed sync never silently deletes local data.
10. No server-side secrets are present in frontend code,
    committed files, or Git history.
11. Supabase RLS is enabled and matches the intended access model.
12. The root .kiro directory is tracked by Git.
13. .gitignore does not exclude .kiro.
14. LICENSE exists.
15. README contains setup, environment variables, architecture,
    test commands, deployment, and Kiro usage.
16. The deployed app can be tested without private credentials,
    or judge credentials and instructions are ready.
17. All Devpost claims are supported by the implementation.

For each item return:
- PASS / FAIL / NOT VERIFIED
- Evidence (file path, command output, or test name)
- Exact remediation steps for failures

Do not change product scope.
Do not remove failing tests.
Do not invent successful test results.
Do not commit or publish secrets.
```

------------------------------------------------------------------------

## 13. 官方参考链接

### Kiroween 2026

- Hackathon 页面：https://kiroween.devpost.com/
- Official Rules：https://kiroween.devpost.com/rules

### Kiro CLI 与开发能力

- Kiro CLI：https://kiro.dev/docs/cli/
- CLI Quick Start：https://kiro.dev/docs/cli/quick-start/
- CLI Slash
  Commands：https://kiro.dev/docs/cli/reference/slash-commands/
- Specs：https://kiro.dev/docs/specs/
- Steering：https://kiro.dev/docs/steering/
- Hooks：https://kiro.dev/docs/hooks/
- Hook Triggers：https://kiro.dev/docs/hooks/types/
- MCP Configuration：https://kiro.dev/docs/mcp/configuration/
- Custom Agents：https://kiro.dev/docs/custom-agents/

------------------------------------------------------------------------

## 14. 最终执行原则

1.  先跑通“离线发帖 → 刷新不丢 → 网络恢复 → 服务端只出现一条记录”。
2.  不要先做登录系统、实时聊天和附件上传。
3.  所有重要业务规则写进 Spec，并转化为测试。
4.  Kiro CLI 每完成一个阶段，都要运行相应测试并检查 Git diff。
5.  所有 Kiro 使用证据都应真实存在于仓库，不要只写在 Devpost 文案里。
6.  视频展示真实断网和真实恢复同步。
7.  截止前至少留出 1 小时处理 Devpost 提交问题。
8.  提交后保持线上应用可访问，直到官方评审期结束。

**成功标准不是代码量，而是一个评委可以在几分钟内理解、操作、验证，并且能从公开仓库中看见
Kiro 如何参与构建的完整产品。**
