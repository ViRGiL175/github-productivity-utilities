import type { Octokit } from '@octokit/rest';
import { FieldController } from '../../github/FieldController.ts';
import type { FieldConfig, FieldTarget } from '../../github/FieldController.ts';
import type { RepositoryCoordinates } from '../../github/IssueRepository.ts';

export type FieldUpdates = (itemId: string, repository: RepositoryCoordinates, number: number) => Promise<void>;

// Only use the fast path when JSON round-trips exactly. Other YAML, including
// mappings with duplicate keys, must go through the original strict parser.
export function parseCompactFieldUpdates(input: string): unknown {
  const text = input.trim();
  if (!text.startsWith('{')) return undefined;
  try {
    const config: unknown = JSON.parse(text);
    if (JSON.stringify(config) === text) return config;
  } catch {
    // Flow-style YAML can also start with a brace.
  }
  return undefined;
}

export async function parseFieldUpdates(input: string): Promise<FieldConfig> {
  const config = parseCompactFieldUpdates(input) ??
    (await import('yaml')).parse(input, { uniqueKeys: true, maxAliasCount: 0 });
  validateConfig(config);
  return config;
}

export async function applyFieldUpdates(github: Octokit, config: FieldConfig, target: FieldTarget): Promise<void> {
  const report = await new FieldController(github).apply(config, target);
  github.log.info(`Field updates: applied ${report.applied.join(', ') || 'none'}; skipped ${report.skipped.join(', ') || 'none'}`);
}

export async function createFieldUpdates(
  github: Octokit, input: string, projectOwner: string, projectNumber: number,
): Promise<FieldUpdates | undefined> {
  if (!input.trim()) return undefined;
  const config = await parseFieldUpdates(input);
  return async (itemId, repository, issueNumber) => {
    try {
      await applyFieldUpdates(github, config, {
        repository, issueNumber, project: { owner: projectOwner, number: projectNumber, itemId },
      });
    } catch (cause) {
      throw new Error(`Field updates failed; project item ${itemId} remains added: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    }
  };
}

function validateConfig(config: unknown): asserts config is FieldConfig {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Field updates must be a mapping');
  for (const [scope, fields] of Object.entries(config)) {
    if (scope === 'force') {
      if (typeof fields !== 'boolean') throw new Error('Field updates force must be boolean');
      continue;
    }
    if (!['project', 'issue'].includes(scope)) throw new Error(`Unknown field updates section: ${scope}`);
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error(`Field updates ${scope} must be a name/value mapping`);
    for (const [name, value] of Object.entries(fields)) {
      if (!name.trim() || !(typeof value === 'string' && value.length > 0 || typeof value === 'number' && Number.isFinite(value))) {
        throw new Error(`Field updates ${scope}.${name}: expected a nonempty string or finite number`);
      }
    }
  }
}
