import type { Octokit } from '@octokit/rest';
import { applyFieldUpdates, parseFieldUpdates } from '../automations/field-updates/FieldUpdates.ts';
import { reconcileSubIssueSprints, syncSubIssueSprint } from '../automations/sync-sub-issue-sprint/SyncSubIssueSprint.ts';
import { IssueRepository } from '../github/IssueRepository.ts';
import { ProjectV2Repository } from '../github/ProjectV2Repository.ts';
import { logger, repositoryName, required } from './environment.ts';

export async function run(github: Octokit): Promise<void> {
  if (process.env.ACTION === 'reconcile') {
    const rawIssueNumber = process.env.ISSUE_NUMBER?.trim();
    const parentIssueNumber = rawIssueNumber ? Number(rawIssueNumber) : undefined;
    if (parentIssueNumber !== undefined && (!Number.isSafeInteger(parentIssueNumber) || parentIssueNumber <= 0)) {
      throw new Error('ISSUE_NUMBER must be a positive integer when supplied.');
    }
    await reconcileSubIssueSprints({
      projectOwner: required('PROJECT_OWNER'),
      projectNumber: Number(required('PROJECT_NUMBER')),
      iterationFieldName: required('ITERATION_FIELD_NAME'),
      dryRun: process.env.DRY_RUN === 'true',
      ...(parentIssueNumber === undefined ? {} : {
        parentIssueNumber,
        parentRepository: { owner: required('REPO_OWNER'), repo: repositoryName('REPO_NAME') },
      }),
    }, new IssueRepository(github), new ProjectV2Repository(github), logger);
    return;
  }
  await syncSubIssueSprint({
    action: process.env.ACTION || 'opened',
    projectOwner: required('PROJECT_OWNER'),
    projectNumber: Number(required('PROJECT_NUMBER')),
    iterationFieldName: required('ITERATION_FIELD_NAME'),
    issueNumber: Number(process.env.ISSUE_NUMBER || ''),
    repository: { owner: required('REPO_OWNER'), repo: repositoryName('REPO_NAME') },
  }, new IssueRepository(github), new ProjectV2Repository(github), logger);
}

export async function updateIssueFields(github: Octokit): Promise<void> {
  const issueNumber = Number(required('ISSUE_NUMBER'));
  if (!Number.isSafeInteger(issueNumber) || issueNumber <= 0) {
    throw new Error('A positive issue number is required to update native fields.');
  }
  const config = await parseFieldUpdates(required('FIELD_UPDATES'));
  if (config.project || !Object.keys(config.issue ?? {}).length) {
    throw new Error('For opened issues, field_updates requires native fields under issue and does not support project fields.');
  }
  await applyFieldUpdates(github, config, {
    repository: { owner: required('REPO_OWNER'), repo: repositoryName('REPO_NAME') },
    issueNumber,
  });
}
