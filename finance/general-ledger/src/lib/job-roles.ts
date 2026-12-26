import { prepareVoucherName, selectLedgerName } from './ledger-interaction.js'
import { quoteKinds } from '../domain/reference.js'
import type { XpertAppRoleDefinition } from '@xpert-ai/contracts'
import { bindings } from './capabilities.js'

const baseRoles: readonly XpertAppRoleDefinition[] = [
  {
    key: 'director',
    title: {
      zh_Hans: '财务负责人',
      en_US: 'Finance director'
    },
    requiredFeatures: ['finance-ledger', 'finance-treasury'],
    access: {
      tools: [
        {
          provider: 'FinanceTreasuryMiddleware',
          toolName: 'finance_cash_headroom',
          operations: ['call'],
          projection: 'calculation.v1'
        },
        {
          provider: 'FinanceTreasuryMiddleware',
          toolName: 'finance_director_ledger',
          operations: ['books', 'version', 'overview', 'receivables', 'scenario', 'report', 'close_status'],
          projection: 'management.v1'
        },
        {
          provider: 'FinanceTreasuryMiddleware',
          toolName: 'finance_director_month_close',
          operations: ['start', 'read', 'submit'],
          projection: 'monthClose.v1'
        }
      ],
      views: [
        {
          viewKey: 'finance__finance-workbench',
          pages: [
            {
              pageKey: 'overview',
              projection: 'executive.v1',
              actions: [
                {
                  actionKey: 'listSubscriptions',
                  operations: ['call']
                },
                {
                  actionKey: 'prepareSubscription',
                  operations: ['call']
                }
              ]
            },
            {
              pageKey: 'reports',
              projection: 'financial.v1',
              actions: []
            },
            {
              pageKey: 'close',
              projection: 'closing.v1',
              actions: [
                { actionKey: 'reconcileFollowUps', operations: ['call'] },
                { actionKey: 'briefRecovery', operations: ['call'] },
                { actionKey: 'supplementBrief', operations: ['call'] },
                {
                  actionKey: 'runCommand',
                  operations: ['close', 'publish']
                },
                {
                  actionKey: 'bindCloseProject',
                  operations: ['bind']
                },
                {
                  actionKey: 'startMonthClose',
                  operations: ['start']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'team',
              projection: 'membership.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['access.change']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'setup',
              projection: 'setup.v1',
              actions: [
                {
                  actionKey: 'createBook',
                  operations: ['call']
                },
                {
                  actionKey: 'runCommand',
                  operations: ['operations.enableDemoBackfill', 'operations.backfillDemo', 'operations.refreshReports']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'controls',
              projection: 'configuration.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['controls.formula']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'migration',
              projection: 'migrationCheck.v1',
              actions: []
            },
            {
              pageKey: 'handover',
              projection: 'handoverCheck.v1',
              actions: []
            }
          ]
        }
      ],
      landing: {
        viewKey: 'finance__finance-workbench',
        pageKey: 'overview'
      }
    }
  },
  {
    key: 'accountant',
    title: {
      zh_Hans: '总账会计',
      en_US: 'Accountant'
    },
    requiredFeatures: ['finance-ledger', 'finance-account-movement'],
    access: {
      tools: [
        {
          provider: 'FinanceLedgerMiddleware',
          toolName: prepareVoucherName,
          operations: ['call'],
          projection: 'voucherDraft.v1'
        },
        {
          provider: 'FinanceLedgerMiddleware',
          toolName: 'finance_account_movement',
          operations: ['call'],
          projection: 'calculation.v1'
        },
        {
          provider: 'FinanceLedgerMiddleware',
          toolName: 'finance_accountant_ledger',
          operations: [
            'books',
            'version',
            'account',
            'cashbook',
            'banking',
            'receivables',
            'settlements',
            'voucher',
            'resources'
          ],
          projection: 'accounting.v1'
        },
        {
          provider: 'FinanceLedgerMiddleware',
          toolName: 'finance_accountant_month_close',
          operations: ['read', 'submit'],
          projection: 'monthClose.v1'
        }
      ],
      views: [
        {
          viewKey: 'finance__finance-workbench',
          pages: [
            {
              pageKey: 'journal',
              projection: 'draft.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['save', 'submit', 'generate', 'discard', 'correct', 'closing', 'withdrawReturnedClosing']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'cashbook',
              projection: 'cash.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['cashAdd', 'cashEdit', 'cashDelete', 'cashGenerate']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'banking',
              projection: 'bank.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['banking.match']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'documents',
              projection: 'documentIndex.v1',
              actions: []
            },
            {
              pageKey: 'accounts',
              projection: 'accounts.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['account']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'opening',
              projection: 'openingDraft.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['opening.prepare']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'ledger',
              projection: 'postedLedger.v1',
              actions: []
            },
            {
              pageKey: 'balance',
              projection: 'trialBalance.v1',
              actions: []
            },
            {
              pageKey: 'subledger',
              projection: 'subledger.v1',
              actions: []
            },
            {
              pageKey: 'settlement',
              projection: 'settlement.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['operations.allocate']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'fx',
              projection: 'fx.v1',
              actions: []
            },
            {
              pageKey: 'payroll',
              projection: 'payroll.v1',
              actions: []
            },
            {
              pageKey: 'controls',
              projection: 'allocation.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['controls.project']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            }
          ]
        }
      ],
      landing: {
        viewKey: 'finance__finance-workbench',
        pageKey: 'journal'
      }
    }
  },
  {
    key: 'reviewer',
    title: {
      zh_Hans: '复核会计',
      en_US: 'Reviewer'
    },
    requiredFeatures: ['finance-ledger', 'finance-journal-review'],
    access: {
      tools: [
        {
          provider: 'FinanceReviewMiddleware',
          toolName: 'finance_review_journal',
          operations: ['call'],
          projection: 'calculation.v1'
        },
        {
          provider: 'FinanceReviewMiddleware',
          toolName: 'finance_reviewer_ledger',
          operations: ['books', 'version', 'review', 'voucher', 'account', 'resources'],
          projection: 'verification.v1'
        },
        {
          provider: 'FinanceReviewMiddleware',
          toolName: 'finance_reviewer_month_close',
          operations: ['read', 'submit'],
          projection: 'monthClose.v1'
        }
      ],
      views: [
        {
          viewKey: 'finance__finance-workbench',
          pages: [
            {
              pageKey: 'review',
              projection: 'reviewQueue.v1',
              actions: [
                { actionKey: 'claimFollowUp', operations: ['call'] },
                {
                  actionKey: 'runCommand',
                  operations: ['approve', 'reject', 'post']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'opening',
              projection: 'openingCheck.v1',
              actions: [
                {
                  actionKey: 'runCommand',
                  operations: ['opening.activate']
                },
                {
                  actionKey: 'inspectBook',
                  operations: ['receipt', 'version']
                }
              ]
            },
            {
              pageKey: 'ledger',
              projection: 'postedLedger.v1',
              actions: []
            },
            {
              pageKey: 'balance',
              projection: 'trialBalance.v1',
              actions: []
            },
            {
              pageKey: 'audit',
              projection: 'audit.v1',
              actions: []
            },
            {
              pageKey: 'documents',
              projection: 'documentIndex.v1',
              actions: []
            }
          ]
        }
      ],
      landing: {
        viewKey: 'finance__finance-workbench',
        pageKey: 'review'
      }
    }
  },
  {
    key: 'analyst',
    title: {
      zh_Hans: '财务分析师',
      en_US: 'Analyst'
    },
    requiredFeatures: ['finance-ledger', 'finance-margin-bridge'],
    access: {
      tools: [
        {
          provider: 'FinanceMarginMiddleware',
          toolName: 'finance_margin_bridge',
          operations: ['call'],
          projection: 'calculation.v1'
        },
        {
          provider: 'FinanceMarginMiddleware',
          toolName: 'finance_analyst_ledger',
          operations: ['books', 'version', 'overview', 'projects', 'report'],
          projection: 'aggregate.v1'
        },
        {
          provider: 'FinanceMarginMiddleware',
          toolName: 'finance_analyst_month_close',
          operations: ['read', 'submit'],
          projection: 'monthClose.v1'
        }
      ],
      views: [
        {
          viewKey: 'finance__finance-workbench',
          pages: [
            {
              pageKey: 'analysis',
              projection: 'projectSummary.v1',
              actions: []
            },
            {
              pageKey: 'overview',
              projection: 'summary.v1',
              actions: []
            },
            {
              pageKey: 'reports',
              projection: 'statementSummary.v1',
              actions: []
            }
          ]
        }
      ],
      landing: {
        viewKey: 'finance__finance-workbench',
        pageKey: 'analysis'
      }
    }
  }
]

const commonActions = ['listSubscriptions', 'prepareSubscription', 'readInsights', 'insightDecision'].map(
  (actionKey) => ({ actionKey, operations: ['call'] })
)
type PageGrant = XpertAppRoleDefinition['access']['views'][number]['pages'][number]
type ToolGrant = XpertAppRoleDefinition['access']['tools'][number]

function mergePageGrants(pages: readonly PageGrant[], extra: readonly PageGrant[] = []): PageGrant[] {
  const result = new Map<string, PageGrant>()
  for (const page of [...pages, ...extra]) {
    const previous = result.get(page.pageKey)
    if (!previous) {
      result.set(page.pageKey, { ...page, actions: [...page.actions] })
      continue
    }
    const actions = new Map(previous.actions.map((action) => [action.actionKey, action]))
    for (const action of page.actions) {
      const current = actions.get(action.actionKey)
      actions.set(
        action.actionKey,
        current
          ? { ...current, operations: [...new Set([...current.operations, ...action.operations])] }
          : { ...action, operations: [...action.operations] }
      )
    }
    result.set(page.pageKey, { ...previous, actions: [...actions.values()] })
  }
  return [...result.values()]
}

function enhanceRole(role: XpertAppRoleDefinition): XpertAppRoleDefinition {
  const extra =
    role.key === 'director'
      ? [{ pageKey: 'analysis', projection: 'projectSummary.v1', actions: [] }]
      : role.key === 'analyst'
        ? [{ pageKey: 'close', projection: 'closing.v1', actions: [] }]
        : [
            { pageKey: 'close', projection: 'closing.v1', actions: [] },
            { pageKey: 'reports', projection: 'financial.v1', actions: [] }
          ]
  return {
    ...role,
    access: {
      ...role.access,
      tools: [
        ...role.access.tools,
        {
          provider: role.access.tools[0].provider,
          toolName: selectLedgerName,
          operations: ['call'],
          projection: 'ledgerSelection.v1'
        },
        {
          provider: role.access.tools[0].provider,
          toolName: 'finance_' + role.key + '_submit_insight',
          operations: ['call'],
          projection: 'insight.v1'
        }
      ],
      views: role.access.views.map((view) => ({
        ...view,
        pages: addPages(view.pages, extra).map((page) => ({
          ...page,
          actions: [
            ...page.actions,
            ...(quoteKinds(page.pageKey, role.key).length ? [{ actionKey: 'quote', operations: ['call'] }] : []),
            ...commonActions.filter((a) => !page.actions.some((x) => x.actionKey === a.actionKey))
          ]
        }))
      }))
    }
  }
}

const enhancedBaseRoles = baseRoles.map(enhanceRole)
const soloTools = enhancedBaseRoles
  .flatMap((role) => role.access.tools)
  .reduce((result, tool) => {
    const current = result.find((item) => item.toolName === tool.toolName)
    if (current) {
      const index = result.indexOf(current)
      result[index] = { ...current, operations: [...new Set([...current.operations, ...tool.operations])] }
    } else result.push({ ...tool, provider: bindings.solo.provider, operations: [...tool.operations] })
    return result
  }, [] as ToolGrant[])
soloTools.push({
  provider: bindings.solo.provider,
  toolName: 'finance_solo_month_close',
  operations: ['start', 'read', 'submit'],
  projection: 'monthClose.v1'
})
const soloPages = mergePageGrants(enhancedBaseRoles.flatMap((role) => role.access.views.flatMap((view) => view.pages)))
const soloRole: XpertAppRoleDefinition = {
  key: 'solo',
  title: {
    zh_Hans: '全能财务助手',
    en_US: 'All-in-one finance assistant'
  },
  // The solo template exposes the four concrete finance capabilities through one
  // Assistant-owned middleware provider, so all grants use that provider identity.
  requiredFeatures: [...new Set(baseRoles.flatMap((role) => role.requiredFeatures))],
  access: {
    tools: soloTools,
    views: [
      {
        viewKey: 'finance__finance-workbench',
        pages: soloPages.filter((page) => page.pageKey !== 'team')
      }
    ],
    landing: {
      viewKey: 'finance__finance-workbench',
      pageKey: 'overview'
    }
  }
}

function addPages(base: readonly PageGrant[], extra: readonly PageGrant[]) {
  return mergePageGrants(base, extra)
}

export const jobRoles: readonly XpertAppRoleDefinition[] = [...enhancedBaseRoles, soloRole]
