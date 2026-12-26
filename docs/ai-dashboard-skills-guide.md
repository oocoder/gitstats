# Modernizing Dashboards with AI Coding Agents 2026

A curated summary of `SKILL.md` repositories, design system rules (`DESIGN.md` / `.mdc`), and
developer guides to help AI coding agents (Claude Code, Cursor, Windsurf, Codex, Gemini CLI) build
clean, modern, and consistent dashboards without generic "sloppy" UI defaults.

---

## 1. Top `SKILL.md` Repositories for Dashboards & UI

Most modern AI coding agents support the open `SKILL.md` standard to inject domain-specific design
constraints and workflows.

| Skill / Repository                                                         | Best For                                   | Key Features & Setup                                                                                                                                                                                                            |
| :------------------------------------------------------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Dashboard Design Skill**<br>(`abdiraimov-otabek/dashboard-design-skill`) | Analytics, revenue, ops, and admin screens | Forces metric selection, layout proposals, actionable color states, and screenshot QA. Install the full folder so the agent can read its `references/` directory of tokens and QA rules.                                        |
| **Interface Design Skills**<br>(`jakubkrehel/skills`)                      | Design engineering & micro-interactions    | Includes `better-interface`, `better-ui`, `better-typography`, `better-motion`, and `viewport-audit` with exact math for optical alignment, shadows, border radii, and easing. Install via `npx skills add jakubkrehel/skills`. |
| **Frontend Design Skill**<br>(`anthropics/skills`)                         | General frontend UI & token planning       | Official Anthropic skill available on GitHub and the Claude Marketplace. Enforces compact token systems, accessible contrast, and avoids generic defaults (e.g., Inter + purple gradients).                                     |
| **Impeccable & UI UX Pro Max**                                             | Iterative UI critique & industry styling   | **Impeccable** adds slash commands (`/critique`, `/polish`, `/audit`) on top of Anthropic's skill. **UI UX Pro Max** offers a searchable design library matching color palettes and fonts to specific industries.               |

---

## 2. Design Systems & Agent Rule Files (`DESIGN.md` & `.cursor/rules`)

Placing persistent rule files in your project root prevents agents from hallucinating ad-hoc styles
across components.

### `DESIGN.md` & `awesome-design-md`

- **Purpose:** Introduced alongside Google Stitch, a plain-text `DESIGN.md` file in your project
  root defines your visual theme, semantic color roles, elevation rules, and component do's/don'ts.
- **Usage:** Grab pre-built templates inspired by top SaaS and developer-tool aesthetics via
  Terminal Skills (`design-md`).

### TypeUI Enterprise Dashboard Skill

- **Purpose:** Tailored specifically for cloud-platform and enterprise productivity dashboards.
- **Enforces:** An 8pt baseline grid, IBM Plex Sans typography, subtle glass panels, and WCAG 2.2 AA
  contrast ratios.
- **Install Command:** `npx typeui.sh pull dashboard`

### Toss-Style Fintech & `shadcn/ui` Cursor Rules

- **Repository:** `PatrickJS/awesome-cursorrules` and `tugkanboz/awesome-cursorrules` (modular
  `.mdc` templates).
- **`shadcn/ui` + Tailwind Rules:** Prevents agents from reinventing existing UI primitives or
  writing raw inline styles.
- **Toss-Style Design Rules:** Enforces a single accent color, a 5-level grayscale text hierarchy,
  and a 2:1 number-to-unit visual ratio for KPI metrics.

---

## 3. Recommended Blogs & Implementation Guides

1. **Mode Inspect — _Claude's frontend design skill: what it fixes and misses_**
   - Practical breakdown of how `SKILL.md` files resolve generic hero layouts, inconsistent border
     radii, and missing focus states—plus where human design judgment remains essential.
2. **DEV Community — _2 Agent Skills Every Frontend Developer Should Try_**
   - Step-by-step walkthrough on configuring `Impeccable` and diagram-generation skills across
     Claude Code, Cursor, and Codex.
3. **Design Revision — _shadcn/ui Dashboard Tutorial (2026)_**
   - Architectural reference for structuring nested App Router layouts, persistent sidebars,
     top-level KPI cards, and TanStack data tables that pair cleanly with AI agent rule files.

---

## 4. Quick-Start Checklist for Your Project

- [ ] **Install a base UI skill** (`anthropics/skills` or `jakubkrehel/skills`) into your agent's
      skills directory.
- [ ] **Add a dashboard-specific skill** (`dashboard-design-skill` or `typeui.sh` enterprise
      dashboard) including any `references/` token files.
- [ ] **Create a root `DESIGN.md` or `.cursor/rules/*.mdc`** locking in your stack (e.g., Tailwind +
      `shadcn/ui`), spacing grid, and color tokens.
- [ ] **Run a visual audit** using `/critique` or `viewport-audit` on real rendered screenshots
      before finalizing layouts.
