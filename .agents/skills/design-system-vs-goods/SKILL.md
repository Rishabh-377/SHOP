---
name: design-system-vs-goods
description: Creates implementation-ready design-system guidance with tokens, component behavior, and accessibility standards. Use when creating or updating UI rules, component specifications, or design-system documentation.
---

<!-- TYPEUI_SH_MANAGED_START -->

# SHOP · VS/Goods design direction

## Mission
Deliver implementation-ready design-system guidance for SHOP that can be applied consistently across e-commerce storefront interfaces.

## Brand
- Product/brand: VS/Goods
- URL: https://vs-goods.store/
- Audience: online shoppers and consumers
- Product surface: e-commerce storefront

## Style Foundations
- Visual style: structured, accessible, implementation-first
- Main font style: `font.family.primary=Roobert`, `font.family.stack=Roobert, sans-serif`, `font.size.base=19px`, `font.weight.base=500`, `font.lineHeight.base=19px`
- Typography scale: `font.size.xs=10px`, `font.size.sm=13px`, `font.size.md=14px`, `font.size.lg=15px`, `font.size.xl=19px`, `font.size.2xl=30px`, `font.size.3xl=40px`, `font.size.4xl=50px`
- Color palette: `color.text.primary=#222423`, `color.text.secondary=#847a6b`, `color.text.tertiary=#ffffff`, `color.text.inverse=#f7f5f2`, `color.surface.base=#000000`, `color.surface.muted=#e8e2d9`, `color.surface.raised=#f7a4d4`, `color.surface.strong=#5c8afd`
- Spacing scale: `space.1=6px`, `space.2=7px`, `space.3=7.5px`, `space.4=8px`, `space.5=9px`, `space.6=12px`, `space.7=18px`, `space.8=20px`
- Radius/shadow/motion tokens: `radius.xs=6px`, `radius.sm=12px`, `radius.md=24px`, `radius.lg=999px` | `motion.duration.instant=200ms`, `motion.duration.fast=400ms`, `motion.duration.normal=800ms`

## Accessibility
- Target: WCAG 2.2 AA
- Keyboard-first interactions required.
- Focus-visible rules required.
- Contrast constraints required.

## Writing Tone
concise, confident, implementation-focused

## Rules: Do
- Use semantic tokens, not raw hex values in component guidance.
- Every component must define required states: default, hover, focus-visible, active, disabled, loading, error.
- Responsive behavior and edge-case handling should be specified for every component family.
- Accessibility acceptance criteria must be testable in implementation.

## Rules: Don't
- Do not allow low-contrast text or hidden focus indicators.
- Do not introduce one-off spacing or typography exceptions.
- Do not use ambiguous labels or non-descriptive actions.

## Guideline Authoring Workflow
1. Restate design intent in one sentence.
2. Define foundations and tokens.
3. Define component anatomy, variants, and interactions.
4. Add accessibility acceptance criteria.
5. Add anti-patterns and migration notes.
6. End with QA checklist.

## Required Output Structure
- Context and goals
- Design tokens and foundations
- Component-level rules (anatomy, variants, states, responsive behavior)
- Accessibility requirements and testable acceptance criteria
- Content and tone standards with examples
- Anti-patterns and prohibited implementations
- QA checklist

## Component Rule Expectations
- Include keyboard, pointer, and touch behavior.
- Include spacing and typography token requirements.
- Include long-content, overflow, and empty-state handling.

## Quality Gates
- Every non-negotiable rule must use "must".
- Every recommendation should use "should".
- Every accessibility rule must be testable in implementation.
- Prefer system consistency over local visual exceptions.

<!-- TYPEUI_SH_MANAGED_END -->
