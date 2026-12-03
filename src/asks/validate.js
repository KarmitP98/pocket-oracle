'use strict';
// Validation for AI asks (Claude, Codex, Antigravity) mirrored to the phone. The phone can only ever pick from what the AI offered.

const PROVIDERS = ['claude', 'codex', 'antigravity'];
// Which AI raised the ask. Display only (header wording); unknown values fall back to Claude.
const normalizeProvider = (v) => (PROVIDERS.includes(v) ? v : 'claude');

// Accept only the AskUserQuestion shape; keep just what the phone needs. Question text and labels are
// returned verbatim as answer keys/values, so they are rejected (never truncated) when oversized.
function normalizeQuestions(raw) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 4) return null;
  const out = [];
  for (const q of raw) {
    if (!q || typeof q.question !== 'string' || !q.question || q.question.length > 1000) return null;
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) return null;
    const options = [];
    for (const o of q.options) {
      if (!o || typeof o.label !== 'string' || !o.label || o.label.length > 300) return null;
      options.push({ label: o.label, description: typeof o.description === 'string' ? o.description.slice(0, 400) : '' });
    }
    out.push({ question: q.question, header: typeof q.header === 'string' ? q.header.slice(0, 40) : '', multiSelect: q.multiSelect === true, options });
  }
  return out;
}

// Every question answered, every value one of the labels Claude itself offered. Phone can't inject free text.
function validateAnswers(questions, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const out = {};
  for (const q of questions) {
    if (!Object.prototype.hasOwnProperty.call(answers, q.question)) return null;
    const v = answers[q.question], labels = q.options.map((o) => o.label);
    if (q.multiSelect) {
      if (!Array.isArray(v) || v.length < 1 || v.length > labels.length || new Set(v).size !== v.length) return null;
      if (!v.every((x) => typeof x === 'string' && labels.includes(x))) return null;
      out[q.question] = v;
    } else {
      if (typeof v !== 'string' || !labels.includes(v)) return null;
      out[q.question] = v;
    }
  }
  return out;
}

// Display-only fields. Nothing here is ever executed or echoed back as an instruction to Claude.
// Options mirror the laptop dialog's wording; the phone answers by INDEX into this list, never with free text.
function normalizePermission(b) {
  if (!b || typeof b.id !== 'string' || !b.id || b.id.length > 200) return null;
  if (typeof b.tool !== 'string' || !b.tool || b.tool.length > 100) return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  if (!Array.isArray(b.options) || b.options.length < 2 || b.options.length > 8) return null;
  const options = [];
  for (const o of b.options) {
    if (!o || typeof o.label !== 'string' || !o.label || (o.tone !== 'allow' && o.tone !== 'deny')) return null;
    options.push({ label: o.label.slice(0, 400), tone: o.tone });
  }
  return { tool: b.tool, detail: str(b.detail, 4000), where: str(b.where, 80), options };
}

module.exports = { normalizeQuestions, validateAnswers, normalizePermission, normalizeProvider };
