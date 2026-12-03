import { describe, expect, it, vi } from 'vitest';
import { reconcileOpenPrSprints } from '../src/automations/link-pr-to-project/ReconcileOpenPrSprints.js';
import type { IssueManagedCommentGateway, IssueReader } from '../src/github/IssueRepository.js';
import type { ProjectIterationGateway, ProjectV2Gateway } from '../src/github/ProjectV2Repository.js';
import type { PullRequestClosingIssuesGateway, PullRequestListGateway, PullRequestMutationGateway } from '../src/github/PullRequestRepository.js';
import type { Logger } from '../src/runtime/Logger.js';

describe('ReconcileOpenPrSprints', () => {
  it('scans configured repositories without adding unrelated PRs or changing their statuses', async () => {
    const issues = {} as IssueReader & IssueManagedCommentGateway;
    const pullRequests = {
      listPullRequests: vi.fn(async function* () {
        yield { nodeId: 'PR', number: 7, updatedAt: '2026-09-23T00:00:00Z', authorLogin: 'author', body: '', headRef: '' };
      }),
      listClosingIssues: vi.fn(),
      getPullRequestBody: vi.fn(),
    } as PullRequestListGateway & PullRequestClosingIssuesGateway & Pick<PullRequestMutationGateway, 'getPullRequestBody'>;
    const projects = {
      getProjectMetadata: vi.fn().mockResolvedValue({ projectId: 'PROJECT', iterationFieldId: 'SPRINT_FIELD' }),
      getIssueProjectItem: vi.fn().mockResolvedValue(null),
      addIssueToProject: vi.fn(),
      setIteration: vi.fn(),
      getIterationMetadata: vi.fn(),
    } as ProjectV2Gateway & Pick<ProjectIterationGateway, 'getIterationMetadata'>;
    const logger: Logger = { info: vi.fn(), warning: vi.fn() };

    await reconcileOpenPrSprints({
      projectOwner: 'owner', projectNumber: 4, backlogRepository: { owner: 'owner', repo: 'backlog' },
      iterationFieldName: 'Sprint', repositories: 'owner/client\nowner/server',
    }, issues, pullRequests, projects, logger);

    expect(pullRequests.listPullRequests).toHaveBeenCalledTimes(2);
    expect(projects.addIssueToProject).not.toHaveBeenCalled();
    expect(projects.setIteration).not.toHaveBeenCalled();
    expect(pullRequests.listClosingIssues).not.toHaveBeenCalled();
  });

  it('limits an on-demand reconciliation to the selected PR number', async () => {
    const issues = {} as IssueReader & IssueManagedCommentGateway;
    const pullRequests = {
      listPullRequests: vi.fn(async function* () {
        yield { nodeId: 'PR_7', number: 7, updatedAt: '2026-09-23T00:00:00Z', authorLogin: 'author' };
        yield { nodeId: 'PR_8', number: 8, updatedAt: '2026-09-23T00:00:00Z', authorLogin: 'author' };
      }),
      listClosingIssues: vi.fn().mockResolvedValue([]),
      getPullRequestBody: vi.fn().mockResolvedValue(''),
    } as PullRequestListGateway & PullRequestClosingIssuesGateway & Pick<PullRequestMutationGateway, 'getPullRequestBody'>;
    const projects = {
      getProjectMetadata: vi.fn().mockResolvedValue({ projectId: 'PROJECT', iterationFieldId: 'SPRINT_FIELD' }),
      getIssueProjectItem: vi.fn().mockResolvedValue(null),
      addIssueToProject: vi.fn(),
      setIteration: vi.fn(),
      getIterationMetadata: vi.fn(),
    } as ProjectV2Gateway & Pick<ProjectIterationGateway, 'getIterationMetadata'>;
    const logger: Logger = { info: vi.fn(), warning: vi.fn() };

    await reconcileOpenPrSprints({
      projectOwner: 'owner', projectNumber: 4, backlogRepository: { owner: 'owner', repo: 'backlog' },
      iterationFieldName: 'Sprint', repositories: 'owner/client', pullRequestNumber: 8,
    }, issues, pullRequests, projects, logger);

    expect(projects.getIssueProjectItem).toHaveBeenCalledOnce();
    expect(projects.getIssueProjectItem).toHaveBeenCalledWith('PR_8', 'PROJECT', 'Sprint');
  });

  it('reconciles Sprint from explicit backlog links when the GitHub index is unavailable', async () => {
    const getIssue = vi.fn().mockResolvedValue({ nodeId: 'ISSUE', number: 42, isOpen: true });
    const issues = { getIssue } as unknown as IssueReader & IssueManagedCommentGateway;
    const pullRequests = {
      listPullRequests: vi.fn(async function* () {
        yield {
          nodeId: 'PR', number: 7, updatedAt: '2026-09-23T00:00:00Z', authorLogin: 'author',
          body: 'Closes owner/backlog#42\nFixes other/backlog#99', headRef: '41-unrelated',
        };
      }),
      listClosingIssues: vi.fn().mockRejectedValue(new Error('Closing issues references are temporarily unavailable')),
      getPullRequestBody: vi.fn(),
    } as PullRequestListGateway & PullRequestClosingIssuesGateway & Pick<PullRequestMutationGateway, 'getPullRequestBody'>;
    const projects = {
      getProjectMetadata: vi.fn().mockResolvedValue({ projectId: 'PROJECT', iterationFieldId: 'SPRINT_FIELD' }),
      getIssueProjectItem: vi.fn()
        .mockResolvedValueOnce({ id: 'PR_ITEM', iterationId: null, iterationTitle: '' })
        .mockResolvedValueOnce({ id: 'ISSUE_ITEM', iterationId: 'SPRINT', iterationTitle: 'Sprint 5' }),
      setIteration: vi.fn(),
    } as unknown as ProjectV2Gateway & Pick<ProjectIterationGateway, 'getIterationMetadata'>;
    const backlogRepository = { owner: 'owner', repo: 'backlog' };

    await reconcileOpenPrSprints({
      projectOwner: 'owner', projectNumber: 4, backlogRepository,
      iterationFieldName: 'Sprint', repositories: 'owner/client',
    }, issues, pullRequests, projects, { info: vi.fn(), warning: vi.fn() });

    expect(getIssue).toHaveBeenCalledExactlyOnceWith(backlogRepository, 42);
    expect(projects.setIteration).toHaveBeenCalledExactlyOnceWith('PROJECT', 'PR_ITEM', 'SPRINT_FIELD', 'SPRINT');
  });
});
