export const AUTO_COMPACTION_TOKENS = 500_000;
export const DEFAULT_CONTEXT_LIMIT = 1_000_000;

const KNOWN_LIMIT_PREFIXES = [
  ['gemini-4-', 1_000_000],
  ['gemini-3-', 1_000_000],
  ['gemini-2.5-', 1_000_000],
  ['gemini-2.0-', 1_000_000],
  ['gemini-1.5-', 1_000_000],
];

const EFFORT_LABELS = {
  xhigh: 'XHigh',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  minimal: 'Minimal',
};

function formatSegment(seg) {
  if (/^\d+(?:\.\d+)?$/.test(seg)) return seg;
  return seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase();
}

export function formatModelName(modelId) {
  if (!modelId || typeof modelId !== 'string') return 'Unknown model';
  const trimmed = modelId.trim();
  if (!trimmed || trimmed.toLowerCase() === 'unknown') return 'Unknown model';

  const parts = trimmed.split('-').filter(Boolean);
  if (parts.length === 0) return 'Unknown model';

  let effortSuffix = '';
  const lastLower = parts[parts.length - 1].toLowerCase();
  if (parts.length > 1 && EFFORT_LABELS[lastLower]) {
    effortSuffix = ` (${EFFORT_LABELS[lastLower]})`;
    parts.pop();
  }

  return `${parts.map(formatSegment).join(' ')}${effortSuffix}`;
}

export function getModelInfo(modelId) {
  const normalized =
    typeof modelId === 'string' && modelId.trim() ? modelId.trim() : 'unknown';
  const lower = normalized.toLowerCase();

  let contextLimit = DEFAULT_CONTEXT_LIMIT;
  let inferredLimit = true;

  for (const [prefix, limit] of KNOWN_LIMIT_PREFIXES) {
    if (lower.startsWith(prefix)) {
      contextLimit = limit;
      inferredLimit = false;
      break;
    }
  }

  return {
    id: normalized,
    displayName: formatModelName(normalized),
    contextLimit,
    compactionThreshold: AUTO_COMPACTION_TOKENS,
    inferredLimit,
  };
}
