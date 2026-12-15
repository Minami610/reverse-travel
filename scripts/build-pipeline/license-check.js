/**
 * license-check.js - フィードのライセンスが許可リストに含まれるかを判定する
 *
 * config/license-allowlist.json に列挙された文字列のいずれかを
 * operator.license_label が部分一致で含んでいれば許可する。
 * license_label が未設定（「要確認」等）のフィードは、許可リストの
 * どの文字列とも一致しないため自動的に除外される（安全側に倒す）。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const allowlistPath = path.join(__dirname, '../../config/license-allowlist.json');

let cachedAllowlist = null;
function loadAllowlist() {
  if (!cachedAllowlist) {
    if (!fs.existsSync(allowlistPath)) {
      throw new Error(`ライセンス許可リストが見つかりません: ${allowlistPath}`);
    }
    cachedAllowlist = JSON.parse(fs.readFileSync(allowlistPath, 'utf-8')).allowed_license_substrings;
  }
  return cachedAllowlist;
}

/**
 * @param {{license_label?: string}} operator
 * @returns {{ allowed: boolean, matchedSubstring: string|null }}
 */
export function checkLicenseAllowed(operator) {
  const label = operator.license_label || '';
  const allowlist = loadAllowlist();
  const matched = allowlist.find((substring) => label.includes(substring));
  return { allowed: Boolean(matched), matchedSubstring: matched || null };
}

let cachedUsageConfig = null;
function loadUsageConfig() {
  if (!cachedUsageConfig) {
    const json = JSON.parse(fs.readFileSync(allowlistPath, 'utf-8'));
    const patterns = json.usage_condition_patterns;
    const accepted = json.usage_condition_accepted_operators;
    if (!Array.isArray(patterns) || patterns.length === 0 || !Array.isArray(accepted)) {
      throw new Error(`${allowlistPath} に usage_condition_patterns / usage_condition_accepted_operators がありません`);
    }
    cachedUsageConfig = { patterns, accepted: new Set(accepted) };
  }
  return cachedUsageConfig;
}

/**
 * 【2026-12-13（【81】）】feed_info.txtの行に利用条件の文（「その筋屋」の注意書きなど）が
 * あるかを見る。あれば、Minamiが認めたフィード（usage_condition_accepted_operators）以外は
 * 取り込まない（config/license-allowlist.jsonのusage_condition_note参照）。
 * @param {string} operatorId
 * @param {string|null} feedInfoText feed_info.txtのデータ行（全列をつないだもの）
 * @returns {{ excluded: boolean, matchedPattern: string|null, accepted: boolean }}
 */
export function checkUsageConditionText(operatorId, feedInfoText) {
  const { patterns, accepted } = loadUsageConfig();
  const text = feedInfoText || '';
  const matched = patterns.find((p) => text.includes(p)) || null;
  if (!matched) return { excluded: false, matchedPattern: null, accepted: false };
  const isAccepted = accepted.has(operatorId);
  return { excluded: !isAccepted, matchedPattern: matched, accepted: isAccepted };
}
