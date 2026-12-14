import {beforeEach, describe, expect, jest, test} from '@jest/globals'
import type {Result} from '../src/main.js'

const create = jest.fn<(params: Record<string, unknown>) => Promise<unknown>>()
const core = {
  getInput: jest.fn(() => ''),
  info: jest.fn(),
  warning: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}

jest.unstable_mockModule('@actions/core', () => core)
jest.unstable_mockModule('@actions/github', () => ({
  getOctokit: () => ({
    rest: {
      issues: {
        create,
        listForRepo: jest.fn(() => Promise.resolve({data: []}))
      },
      repos: {
        getCommit: jest.fn(() =>
          Promise.resolve({
            data: {
              author: {login: 'claude', type: 'User'},
              commit: {author: {name: 'Claude', email: 'noreply@anthropic.com'}}
            }
          })
        )
      }
    }
  }),
  context: {
    repo: {owner: 'owner', repo: 'repo'},
    serverUrl: 'https://github.com',
    sha: 'abc123'
  }
}))

const {createIssueCreator} = await import('../src/create-issues.js')

const result = {
  file: 'src/a.ts',
  line: 1,
  type: 'TODO',
  comment: 'fix this',
  date: '2020-01-01',
  isExpired: true,
  blame: {
    commit: 'deadbeef',
    author: 'Claude',
    date: '2020-01-01'
  }
} as unknown as Result

const run = async (): Promise<void> => {
  await createIssueCreator('token').createIssuesForExpiredTodos([result])
}

describe('createIssueCreator', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('retries without assignees when the assignee is invalid', async () => {
    create
      .mockRejectedValueOnce({
        status: 422,
        response: {data: {errors: [{field: 'assignees', code: 'invalid'}]}}
      })
      .mockResolvedValueOnce({data: {number: 1}})

    await run()

    expect(create).toHaveBeenCalledTimes(2)
    const retry = create.mock.calls[1][0]
    expect(retry).not.toHaveProperty('assignees')
    expect(retry.body).not.toContain('@claude')
    expect(retry.body).toContain('claude')
    expect(core.warning).toHaveBeenCalled()
    expect(core.error).not.toHaveBeenCalled()
  })

  test('does not retry on other validation errors', async () => {
    create.mockRejectedValueOnce({
      status: 422,
      response: {data: {errors: [{field: 'labels', code: 'invalid'}]}}
    })

    await run()

    expect(create).toHaveBeenCalledTimes(1)
    expect(core.error).toHaveBeenCalled()
  })

  test('creates the issue with assignees on success', async () => {
    create.mockResolvedValueOnce({data: {number: 1}})

    await run()

    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0].assignees).toEqual(['claude'])
  })
})
