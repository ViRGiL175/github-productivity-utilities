import type { Octokit } from '@octokit/rest';
import { afterEach, expect, it, vi } from 'vitest';
import { run } from '../src/scripts/fill-empty-horizons.ts';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('re-reads Horizon after a 502 and only writes fields still empty', async () => {
  vi.stubEnv('PROJECT_OWNER', 'owner');
  vi.stubEnv('PROJECT_NUMBER', '1');
  vi.stubEnv('HORIZON_DEFAULT', 'Inbox');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const empty = (id: string) => ({ id, isArchived: false, fieldValueByName: null });
  const graphql = vi.fn()
    .mockResolvedValueOnce({ organization: { projectV2: {
      id: 'PROJECT', title: 'Sandbox', fields: { nodes: [{
        __typename: 'ProjectV2SingleSelectField', id: 'HORIZON', name: 'Horizon',
        options: [{ id: 'INBOX', name: 'Inbox' }],
      }] },
    } } })
    .mockResolvedValueOnce({ node: { items: {
      nodes: [{ id: 'A', type: 'ISSUE' }, { id: 'B', type: 'PULL_REQUEST' }, { id: 'C', type: 'ISSUE' }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } })
    .mockResolvedValueOnce({ nodes: [empty('A'), empty('B'), empty('C')] })
    .mockRejectedValueOnce(Object.assign(new Error('Bad Gateway'), { status: 502 }))
    .mockResolvedValueOnce({ nodes: [
      { ...empty('A'), fieldValueByName: { __typename: 'ProjectV2ItemFieldSingleSelectValue' } },
      empty('B'),
      { ...empty('C'), fieldValueByName: { __typename: 'ProjectV2ItemFieldSingleSelectValue' } },
    ] })
    .mockResolvedValueOnce({ set0: { projectV2Item: { id: 'B' } } });

  await run({
    graphql,
    request: vi.fn().mockResolvedValue({ data: { type: 'Organization' } }),
  } as unknown as Octokit);

  expect(graphql).toHaveBeenCalledTimes(6);
  expect(graphql).toHaveBeenNthCalledWith(4, expect.stringContaining('updateProjectV2ItemFieldValue'), {
    projectId: 'PROJECT', fieldId: 'HORIZON', optionId: 'INBOX', item0: 'A', item1: 'B', item2: 'C',
  });
  expect(graphql).toHaveBeenNthCalledWith(5, expect.stringContaining('fieldValueByName'), { ids: ['A', 'B', 'C'] });
  expect(graphql).toHaveBeenNthCalledWith(6, expect.stringContaining('updateProjectV2ItemFieldValue'), {
    projectId: 'PROJECT', fieldId: 'HORIZON', optionId: 'INBOX', item0: 'B',
  });
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('1 project item(s) with confirmed write responses'));
});
