// Native Finance monthly close graph, RFC v7.1. Keep business decisions in the adapters.
export const monthCloseDefinition = {
  executionAuthority: 'platform',
  hostRequirements: {
    protocol: 1,
    features: {
      'pipeline.approval_assignments': 1
    }
  },
  key: 'finance.month_close',
  version: '1.0.0',
  title: '月度财务结账',
  projectTypes: [
    {
      applicationKey: '@xpert-ai/plugin-finance:finance',
      projectTypeKey: 'general-ledger'
    }
  ],
  subjectResolverRef: 'finance.book_period@1',
  topology: {
    source: 'definition'
  },
  roles: [
    {
      key: 'director',
      allowedKinds: ['assistant']
    },
    {
      key: 'accountant',
      allowedKinds: ['assistant']
    },
    {
      key: 'reviewer',
      allowedKinds: ['assistant']
    },
    {
      key: 'analyst',
      allowedKinds: ['assistant']
    },
    {
      key: 'maker',
      allowedKinds: ['human']
    },
    {
      key: 'checker',
      allowedKinds: ['human']
    },
    {
      key: 'poster',
      allowedKinds: ['human']
    },
    {
      key: 'signer',
      allowedKinds: ['human']
    },
    {
      key: 'ledger',
      allowedKinds: ['service']
    }
  ],
  lanes: [
    {
      key: 'director_lane',
      roleKey: 'director',
      label: '财务负责人',
      order: 0
    },
    {
      key: 'accounts_lane',
      roleKey: 'accountant',
      label: '总账会计',
      order: 1
    },
    {
      key: 'check_lane',
      roleKey: 'reviewer',
      label: '复核会计',
      order: 2
    },
    {
      key: 'analysis_lane',
      roleKey: 'analyst',
      label: '财务分析师',
      order: 3
    },
    {
      key: 'maker_lane',
      roleKey: 'maker',
      label: '真人制单',
      order: 4
    },
    {
      key: 'checker_lane',
      roleKey: 'checker',
      label: '真人复核',
      order: 5
    },
    {
      key: 'poster_lane',
      roleKey: 'poster',
      label: '真人记账',
      order: 6
    },
    {
      key: 'signer_lane',
      roleKey: 'signer',
      label: '真人结账及签发',
      order: 7
    },
    {
      key: 'ledger_lane',
      roleKey: 'ledger',
      label: 'Finance 总账',
      order: 8
    }
  ],
  stages: [
    {
      key: 'intake',
      label: '月末准备',
      order: 0
    },
    {
      key: 'audit',
      label: '独立复核',
      order: 1
    },
    {
      key: 'carry',
      label: '损益结转',
      order: 2
    },
    {
      key: 'seal',
      label: '关账签发',
      order: 3
    },
    {
      key: 'report',
      label: '经营汇报',
      order: 4
    }
  ],
  nodes: [
    {
      key: 'period_state',
      label: '核对账期并定位未完成事项',
      stageKey: 'intake',
      kind: 'router',
      policyRef: 'finance.period_state@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outcomes: ['open', 'pending', 'approved', 'posted', 'closed', 'published'],
      unmatched: 'block'
    },
    {
      key: 'prepare_accounts',
      label: '归集核对与期末调整建议',
      kind: 'work',
      stageKey: 'intake',
      laneKey: 'accounts_lane',
      executorSlot: 'accounting_slot',
      operationRef: 'finance.prepare_accounts@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outputPorts: {
        result: 'finance.prepare_accounts_result@1'
      }
    },
    {
      key: 'check_journals',
      label: '独立复核凭证与账务',
      kind: 'work',
      stageKey: 'audit',
      laneKey: 'check_lane',
      executorSlot: 'check_slot',
      operationRef: 'finance.check_journals@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        list: {
          from: 'node_output',
          nodeKey: 'prepare_accounts',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.check_journals_result@1'
      }
    },
    {
      key: 'ready',
      label: '检查是否具备结转条件',
      stageKey: 'audit',
      kind: 'router',
      policyRef: 'finance.ready@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        list: {
          from: 'node_output',
          nodeKey: 'prepare_accounts',
          port: 'result'
        },
        review: {
          from: 'node_output',
          nodeKey: 'check_journals',
          port: 'result'
        }
      },
      outcomes: ['fix', 'transfer', 'clear'],
      unmatched: 'block'
    },
    {
      key: 'propose_transfer',
      label: '准备损益结转建议',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'accounts_lane',
      executorSlot: 'accounting_slot',
      operationRef: 'finance.propose_transfer@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        review: {
          from: 'node_output',
          nodeKey: 'check_journals',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.propose_transfer_result@1'
      }
    },
    {
      key: 'confirm_closing',
      label: '确认生成结转凭证',
      kind: 'human_gate',
      stageKey: 'carry',
      laneKey: 'maker_lane',
      candidateRoleKey: 'maker',
      policyRef: 'finance.confirm_closing@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'propose_transfer',
          port: 'result'
        }
      },
      outputPorts: {
        decision: 'platform.human-decision@1'
      },
      outcomes: ['confirm', 'decline'],
      outcomeLabels: {
        confirm: '确认生成结转凭证',
        decline: '暂不办理'
      }
    },
    {
      key: 'apply_closing',
      label: '执行并核实 · 确认生成结转凭证',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.apply_closing@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        decision: {
          from: 'node_output',
          nodeKey: 'confirm_closing',
          port: 'decision'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'propose_transfer',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.apply_closing_result@1'
      },
      presentation: {
        foldIntoApproval: 'confirm_closing'
      }
    },
    {
      key: 'check_transfer',
      label: '核对实际结转凭证',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'check_lane',
      executorSlot: 'check_slot',
      operationRef: 'finance.check_transfer@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outputPorts: {
        result: 'finance.check_transfer_result@1'
      }
    },
    {
      key: 'confirm_approve',
      label: '审核结转凭证',
      kind: 'human_gate',
      stageKey: 'carry',
      laneKey: 'checker_lane',
      candidateRoleKey: 'checker',
      policyRef: 'finance.confirm_approve@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'check_transfer',
          port: 'result'
        }
      },
      outputPorts: {
        decision: 'platform.human-decision@1'
      },
      outcomes: ['confirm', 'decline'],
      outcomeLabels: {
        confirm: '审核结转凭证',
        decline: '退回凭证'
      }
    },
    {
      key: 'apply_approve',
      label: '执行并核实 · 审核结转凭证',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.apply_approve@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        decision: {
          from: 'node_output',
          nodeKey: 'confirm_approve',
          port: 'decision'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'check_transfer',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.apply_approve_result@1'
      },
      presentation: {
        foldIntoApproval: 'confirm_approve'
      }
    },
    {
      key: 'apply_reject',
      label: '记录退回与整改依据',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.apply_reject@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        decision: {
          from: 'node_output',
          nodeKey: 'confirm_approve',
          port: 'decision'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'check_transfer',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.apply_reject_result@1'
      },
      presentation: {
        foldIntoApproval: 'confirm_approve'
      }
    },
    {
      key: 'load_approved',
      label: '核实审核签署与待记账版本',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.load_approved@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outputPorts: {
        result: 'finance.load_approved_result@1'
      }
    },
    {
      key: 'confirm_post',
      label: '确认记账',
      kind: 'human_gate',
      stageKey: 'carry',
      laneKey: 'poster_lane',
      candidateRoleKey: 'poster',
      policyRef: 'finance.confirm_post@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'load_approved',
          port: 'result'
        }
      },
      outputPorts: {
        decision: 'platform.human-decision@1'
      },
      outcomes: ['confirm', 'decline'],
      outcomeLabels: {
        confirm: '确认记账',
        decline: '暂不办理'
      }
    },
    {
      key: 'apply_post',
      label: '执行并核实 · 确认记账',
      kind: 'work',
      stageKey: 'carry',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.apply_post@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        decision: {
          from: 'node_output',
          nodeKey: 'confirm_post',
          port: 'decision'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'load_approved',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.apply_post_result@1'
      },
      presentation: {
        foldIntoApproval: 'confirm_post'
      }
    },
    {
      key: 'final_check',
      label: '复查期末余额与未决风险',
      kind: 'work',
      stageKey: 'seal',
      laneKey: 'director_lane',
      executorSlot: 'director_slot',
      operationRef: 'finance.final_check@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outputPorts: {
        result: 'finance.final_check_result@1'
      }
    },
    {
      key: 'confirm_close',
      label: '确认结账',
      kind: 'human_gate',
      stageKey: 'seal',
      laneKey: 'signer_lane',
      candidateRoleKey: 'signer',
      policyRef: 'finance.confirm_close@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'final_check',
          port: 'result'
        }
      },
      outputPorts: {
        decision: 'platform.human-decision@1'
      },
      outcomes: ['confirm', 'decline'],
      outcomeLabels: {
        confirm: '确认结账',
        decline: '暂不办理'
      }
    },
    {
      key: 'apply_close',
      label: '执行并核实 · 确认结账',
      kind: 'work',
      stageKey: 'seal',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.apply_close@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        decision: {
          from: 'node_output',
          nodeKey: 'confirm_close',
          port: 'decision'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'final_check',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.apply_close_result@1'
      },
      presentation: {
        foldIntoApproval: 'confirm_close'
      }
    },
    {
      key: 'load_reports',
      label: '读取已关账期间三表并核对',
      kind: 'work',
      stageKey: 'seal',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.load_reports@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outputPorts: {
        result: 'finance.load_reports_result@1'
      }
    },
    {
      key: 'confirm_publish',
      label: '确认签发三表',
      kind: 'human_gate',
      stageKey: 'seal',
      laneKey: 'signer_lane',
      candidateRoleKey: 'signer',
      policyRef: 'finance.confirm_publish@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'load_reports',
          port: 'result'
        }
      },
      outputPorts: {
        decision: 'platform.human-decision@1'
      },
      outcomes: ['confirm', 'decline'],
      outcomeLabels: {
        confirm: '确认签发三表',
        decline: '暂不办理'
      }
    },
    {
      key: 'apply_publish',
      label: '执行并核实 · 确认签发三表',
      kind: 'work',
      stageKey: 'seal',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.apply_publish@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        decision: {
          from: 'node_output',
          nodeKey: 'confirm_publish',
          port: 'decision'
        },
        proposal: {
          from: 'node_output',
          nodeKey: 'load_reports',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.apply_publish_result@1'
      },
      presentation: {
        foldIntoApproval: 'confirm_publish'
      }
    },
    {
      key: 'load_signed',
      label: '核实已签发报表版本',
      kind: 'work',
      stageKey: 'report',
      laneKey: 'ledger_lane',
      executorSlot: 'ledger_slot',
      operationRef: 'finance.load_signed@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        }
      },
      outputPorts: {
        result: 'finance.load_signed_result@1'
      }
    },
    {
      key: 'analyze',
      label: '解释利润与现金变动',
      kind: 'work',
      stageKey: 'report',
      laneKey: 'analysis_lane',
      executorSlot: 'analysis_slot',
      operationRef: 'finance.analyze@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        report: {
          from: 'node_output',
          nodeKey: 'load_signed',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.analyze_result@1'
      }
    },
    {
      key: 'brief',
      label: '提交经营简报与跟进建议',
      kind: 'work',
      stageKey: 'report',
      laneKey: 'director_lane',
      executorSlot: 'director_slot',
      operationRef: 'finance.brief@1',
      completionRef: 'platform.output-validated@1',
      inputBindings: {
        subject: {
          from: 'subject'
        },
        report: {
          from: 'node_output',
          nodeKey: 'load_signed',
          port: 'result'
        },
        analysis: {
          from: 'node_output',
          nodeKey: 'analyze',
          port: 'result'
        }
      },
      outputPorts: {
        result: 'finance.brief_result@1'
      }
    },
    {
      key: 'delivered',
      kind: 'terminal',
      label: '已提交经营简报',
      stageKey: 'report',
      outcome: 'delivered',
      disposition: 'complete'
    },
    {
      key: 'deferred',
      kind: 'terminal',
      label: '已暂停本次办理',
      stageKey: 'seal',
      outcome: 'deferred',
      disposition: 'complete'
    },
    {
      key: 'rework',
      kind: 'terminal',
      label: '待更正后重新核验',
      stageKey: 'audit',
      outcome: 'rework',
      disposition: 'await_new_subject'
    }
  ],
  edges: [
    {
      from: 'period_state',
      to: 'prepare_accounts',
      outcome: 'open'
    },
    {
      from: 'period_state',
      to: 'check_transfer',
      outcome: 'pending'
    },
    {
      from: 'period_state',
      to: 'load_approved',
      outcome: 'approved'
    },
    {
      from: 'period_state',
      to: 'final_check',
      outcome: 'posted'
    },
    {
      from: 'period_state',
      to: 'load_reports',
      outcome: 'closed'
    },
    {
      from: 'period_state',
      to: 'load_signed',
      outcome: 'published'
    },
    {
      from: 'prepare_accounts',
      to: 'check_journals'
    },
    {
      from: 'check_journals',
      to: 'ready'
    },
    {
      from: 'ready',
      to: 'rework',
      outcome: 'fix'
    },
    {
      from: 'ready',
      to: 'propose_transfer',
      outcome: 'transfer'
    },
    {
      from: 'ready',
      to: 'final_check',
      outcome: 'clear'
    },
    {
      from: 'propose_transfer',
      to: 'confirm_closing'
    },
    {
      from: 'confirm_closing',
      to: 'apply_closing',
      outcome: 'confirm'
    },
    {
      from: 'confirm_closing',
      to: 'deferred',
      outcome: 'decline'
    },
    {
      from: 'apply_closing',
      to: 'check_transfer'
    },
    {
      from: 'check_transfer',
      to: 'confirm_approve'
    },
    {
      from: 'confirm_approve',
      to: 'apply_approve',
      outcome: 'confirm'
    },
    {
      from: 'confirm_approve',
      to: 'apply_reject',
      outcome: 'decline'
    },
    {
      from: 'apply_approve',
      to: 'load_approved'
    },
    {
      from: 'apply_reject',
      to: 'rework'
    },
    {
      from: 'load_approved',
      to: 'confirm_post'
    },
    {
      from: 'confirm_post',
      to: 'apply_post',
      outcome: 'confirm'
    },
    {
      from: 'confirm_post',
      to: 'deferred',
      outcome: 'decline'
    },
    {
      from: 'apply_post',
      to: 'final_check'
    },
    {
      from: 'final_check',
      to: 'confirm_close'
    },
    {
      from: 'confirm_close',
      to: 'apply_close',
      outcome: 'confirm'
    },
    {
      from: 'confirm_close',
      to: 'deferred',
      outcome: 'decline'
    },
    {
      from: 'apply_close',
      to: 'load_reports'
    },
    {
      from: 'load_reports',
      to: 'confirm_publish'
    },
    {
      from: 'confirm_publish',
      to: 'apply_publish',
      outcome: 'confirm'
    },
    {
      from: 'confirm_publish',
      to: 'deferred',
      outcome: 'decline'
    },
    {
      from: 'apply_publish',
      to: 'load_signed'
    },
    {
      from: 'load_signed',
      to: 'analyze'
    },
    {
      from: 'analyze',
      to: 'brief'
    },
    {
      from: 'brief',
      to: 'delivered'
    }
  ],
  roundPolicy: {
    entryNodeKey: 'period_state',
    onRework: 'await_new_subject_then_next_round',
    onLimit: 'attention',
    newVersionWhileActive: 'supersede_round',
    terminalOutcomes: ['delivered', 'deferred']
  },
  failurePolicy: {
    requiredNodeFailure: 'block_and_attention',
    unknownExecution: 'inspect_without_replay'
  }
}

/**
 * Solo has its own graph.  The assistant still performs the preparation,
 * self-check and report work, but the owner confirms two governed batches:
 * transfer + posting, then close + publish.  The collaborative graph above is
 * intentionally left unchanged.
 */
type MonthCloseNode = (typeof monthCloseDefinition.nodes)[number]
const soloNode = (key: string, override: Partial<MonthCloseNode> = {}): MonthCloseNode => {
  const node = monthCloseDefinition.nodes.find((item) => item.key === key)
  if (!node) throw new Error('Missing month-close node ' + key)
  const defaults =
    node.kind === 'work'
      ? {
          laneKey: node.executorSlot === 'ledger_slot' ? 'ledger_lane' : 'solo_assistant_lane',
          ...(node.executorSlot === 'ledger_slot' ? {} : { executorSlot: 'solo_assistant_slot' })
        }
      : node.kind === 'human_gate'
        ? { laneKey: 'solo_human_lane', candidateRoleKey: 'owner' }
        : {}
  return { ...node, ...defaults, ...override } as MonthCloseNode
}

export const monthCloseSoloDefinition = {
  executionAuthority: monthCloseDefinition.executionAuthority,
  hostRequirements: monthCloseDefinition.hostRequirements,
  key: 'finance.month_close_solo',
  version: '1.0.0',
  title: '月度财务结账 · 小微企业单人模式',
  projectTypes: monthCloseDefinition.projectTypes,
  subjectResolverRef: monthCloseDefinition.subjectResolverRef,
  topology: monthCloseDefinition.topology,
  roles: [
    { key: 'solo', allowedKinds: ['assistant'] },
    { key: 'owner', allowedKinds: ['human'] },
    { key: 'ledger', allowedKinds: ['service'] }
  ],
  lanes: [
    { key: 'solo_assistant_lane', roleKey: 'solo', label: '全能财务助手', order: 0 },
    { key: 'solo_human_lane', roleKey: 'owner', label: '本人确认', order: 1 },
    { key: 'ledger_lane', roleKey: 'ledger', label: 'Finance 总账', order: 2 }
  ],
  stages: monthCloseDefinition.stages.map((stage) =>
    stage.key === 'audit'
      ? { ...stage, label: '自查' }
      : stage.key === 'carry'
      ? { ...stage, label: '结转并记账' }
      : stage.key === 'seal'
        ? { ...stage, label: '关账并签发' }
        : stage
  ),
  nodes: [
    soloNode('period_state'),
    soloNode('prepare_accounts'),
    soloNode('check_journals', { label: '自查账务与凭证' }),
    soloNode('ready', { label: '检查是否具备结转条件' }),
    soloNode('propose_transfer'),
    soloNode('confirm_closing', {
      label: '确认结转并记账',
      outcomeLabels: { confirm: '确认结转并记账', decline: '暂不办理' }
    }),
    soloNode('apply_closing', { label: '执行并核实 · 确认结转并记账' }),
    soloNode('final_check', { label: '关账前自查与风险核验' }),
    soloNode('confirm_close', {
      label: '确认关账并签发',
      outcomeLabels: { confirm: '确认关账并签发', decline: '暂不办理' }
    }),
    soloNode('apply_close', { label: '执行并核实 · 确认关账并签发' }),
    soloNode('load_reports'),
    soloNode('load_signed'),
    soloNode('analyze'),
    soloNode('brief'),
    soloNode('delivered'),
    soloNode('deferred'),
    soloNode('rework')
  ],
  edges: [
    { from: 'period_state', to: 'prepare_accounts', outcome: 'open' },
    { from: 'period_state', to: 'rework', outcome: 'pending' },
    { from: 'period_state', to: 'rework', outcome: 'approved' },
    { from: 'period_state', to: 'final_check', outcome: 'posted' },
    { from: 'period_state', to: 'load_reports', outcome: 'closed' },
    { from: 'period_state', to: 'load_signed', outcome: 'published' },
    { from: 'prepare_accounts', to: 'check_journals' },
    { from: 'check_journals', to: 'ready' },
    { from: 'ready', to: 'rework', outcome: 'fix' },
    { from: 'ready', to: 'propose_transfer', outcome: 'transfer' },
    { from: 'ready', to: 'final_check', outcome: 'clear' },
    { from: 'propose_transfer', to: 'confirm_closing' },
    { from: 'confirm_closing', to: 'apply_closing', outcome: 'confirm' },
    { from: 'confirm_closing', to: 'deferred', outcome: 'decline' },
    { from: 'apply_closing', to: 'final_check' },
    { from: 'final_check', to: 'confirm_close' },
    { from: 'confirm_close', to: 'apply_close', outcome: 'confirm' },
    { from: 'confirm_close', to: 'deferred', outcome: 'decline' },
    { from: 'apply_close', to: 'load_reports' },
    { from: 'load_reports', to: 'load_signed' },
    { from: 'load_signed', to: 'analyze' },
    { from: 'analyze', to: 'brief' },
    { from: 'brief', to: 'delivered' }
  ],
  roundPolicy: monthCloseDefinition.roundPolicy,
  failurePolicy: monthCloseDefinition.failurePolicy
} satisfies typeof monthCloseDefinition
