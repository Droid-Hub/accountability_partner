# SMART Goals — Reference & Validation Rules

The Accountability Partner app models every goal against the **SMART**
framework. A goal is only marked `smart_valid = true` (and the LLM assistant
will only treat it as "ready") when **all five** criteria pass the validation
rules below.

This document is the single source of truth: the client, the Edge Function,
and the LLM tool-calling layer all enforce the same rules described here.

---

## What SMART means

| Letter | Criterion   | Question it answers                                  |
|--------|-------------|------------------------------------------------------|
| **S**  | Specific    | What exactly will be accomplished?                   |
| **M**  | Measurable  | How will progress and success be measured?           |
| **A**  | Achievable  | Is it realistic given time, skills, and resources?   |
| **R**  | Relevant    | Why does it matter / how does it align with bigger goals? |
| **T**  | Time-bound  | By when will it be done?                              |

In the data model (`goals` table) these map to the columns `specific`,
`measurable`, `achievable`, `relevant`, and `time_bound` (a `date`), plus the
optional numeric `metric_target` used by the Measurable rule.

---

## Validation rules (exactly what the app enforces)

A goal passes validation only if **every** rule below holds.

### S — Specific
- `specific` is **non-empty** after trimming whitespace.
- Length is **>= 10 characters**.
- It is **not purely vague words**. If, after removing the vague words below,
  nothing meaningful remains, the goal fails.
  Vague words (case-insensitive): `stuff`, `things`, `thing`, `better`,
  `more`, `some`, `good`, `nice`, `etc`, `various`, `general`.

### M — Measurable
Passes if **either** holds:
- `measurable` contains **non-empty** measurable text (after trimming), **or**
- `metric_target` is **numeric and > 0**.

### A — Achievable
- `achievable` rationale is **non-empty** after trimming.
- Length is **>= 5 characters**.

### R — Relevant
- `relevant` is **non-empty** after trimming.
- Length is **>= 5 characters**.

### T — Time-bound
- `time_bound` is a **valid calendar date**.
- The date is **today or in the future** (past dates fail).

> If any single rule fails, `smart_valid` is `false` and the UI highlights the
> offending criterion. The assistant will suggest a concrete rewrite rather
> than silently saving a weak goal.

---

## Examples

### Example 1 — Fitness

**Bad**
```
Specific   : "get more fit"              ← fails: < 10 chars after vague-word removal ("more" is vague)
Measurable : ""                          ← fails: no text and no metric_target
Achievable : "yes"                       ← fails: < 5 chars
Relevant   : "ok"                        ← fails: < 5 chars
Time-bound : 2020-01-01                  ← fails: in the past
```

**Good**
```
Specific   : "Run a 5K without stopping"
Measurable : "Finish 5.0 km in one continuous run"   (or metric_target = 5)
Achievable : "I already run 3K twice a week and will add 0.5K weekly"
Relevant   : "Improves my cardiovascular health and daily energy"
Time-bound : 2026-03-31
```

### Example 2 — Learning

**Bad**
```
Specific   : "learn things"              ← fails: vague-only, < 10 meaningful chars
Measurable : "do better"                 ← technically non-empty, but pair it with a real target
Achievable : "sure"                      ← fails: < 5 chars
Relevant   : "good"                      ← fails: < 5 chars + vague
Time-bound : (empty)                     ← fails: not a valid date
```

**Good**
```
Specific   : "Complete the 'Postgres for Developers' course"
Measurable : "Finish all 8 modules and the final project"   (metric_target = 8)
Achievable : "One module per week fits my current schedule"
Relevant   : "Directly supports my backend work on this app"
Time-bound : 2026-02-15
```

### Example 3 — Work / Habit

**Good**
```
Specific   : "Ship the weekly accountability digest email"
Measurable : "Send 1 digest every Monday for 12 weeks"   (metric_target = 12)
Achievable : "The Edge Function and template already exist; only scheduling left"
Relevant   : "Keeps users engaged and reduces goal drop-off"
Time-bound : 2026-04-01
```

---

## Tips for passing validation quickly

- Replace vague words (`more`, `better`, `stuff`) with a concrete noun or verb.
- Always give Measurable **either** a count/quantity sentence **or** a
  `metric_target` number greater than zero.
- Write Achievable and Relevant as short full sentences (they only need 5+
  characters, but one real sentence always clears the bar and reads better).
- Pick a `time_bound` date that is today or later; use a realistic deadline
  that matches the goal's `horizon` (DAILY → LONG_TERM).
