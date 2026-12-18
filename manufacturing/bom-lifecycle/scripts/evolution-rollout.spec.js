// Executed by verify-evolution-rollout.mjs in its disposable PostgreSQL instance.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const platform = process.env.BOM_PLATFORM_DIR;
const dependency = (name) => require(path.join(platform, "node_modules", name));
const { Test } = dependency("@nestjs/testing");
const { TypeOrmModule } = dependency("@nestjs/typeorm");
const { DataSource, Entity, PrimaryColumn, Column } = dependency("typeorm");
const host = (file) =>
  require(path.join(platform, "packages/server-ai/src/agent-evolution", file));
const { AGENT_EVOLUTION_ENTITIES } = host("entities");
const { AgentEvolutionStore } = host("application/agent-evolution.store");
const { AgentEvolutionGovernanceService } = host(
  "application/agent-evolution-governance.service",
);
const { AgentEvolutionReleaseGatePolicyService } = host(
  "application/agent-evolution-release-gate-policy.service",
);
const { AgentEvolutionRuntimeService } = host(
  "application/agent-evolution-runtime.service",
);
const { hashEvolutionValue } = host("domain/evolution-hash");
const {
  BomEvolutionArtifactEntity,
} = require("../dist/lib/evolution/evolution.entities");
const {
  BomEvolutionArtifactService,
  executeBomEvolutionArtifact,
} = require("../dist/lib/evolution/bom-evolution-artifact.service");
const {
  BomFeatureBindingEvolutionProvider,
} = require("../dist/lib/evolution/bom-evolution.providers");
const { applyRuleChange } = require("../dist/lib/evolution/rule-changes");

const targetId = "bom.feature_binding";
function neutralFixture() {
  const ref = {
    familyId: "motor",
    versionId: "motor-v1",
    contentHash: "frozen-motor",
  };
  const binding = {
    sourceKind: "document_attribute",
    sourceAttributeCode: "rated power",
    featureKey: "rated_power",
    productFamilyId: ref.familyId,
    superBomVersionId: ref.versionId,
    priority: 10,
    confirmationPolicy: "manual",
    conflictPolicy: "require_review",
    active: true,
  };
  return {
    baseline: {
      kind: targetId,
      schemaVersion: "1.0.0",
      bindings: [binding],
      generatedFrom: [ref],
    },
    change: {
      operation: "add_alias",
      productFamilyId: ref.familyId,
      superBomVersionId: ref.versionId,
      featureKey: binding.featureKey,
      priority: 20,
      sourceAttributeCodes: ["输出功率"],
    },
    sample: {
      input: { sourceAttribute: "输出功率", productFamilyId: ref.familyId },
      expected: { featureKey: "rated_power" },
    },
  };
}

it("routes a reviewed BOM input through shadow, each canary, activation and rollback with persisted versions", async () => {
  const fixture = process.env.BOM_EVOLUTION_ROLLOUT_FIXTURE
    ? JSON.parse(
        fs.readFileSync(process.env.BOM_EVOLUTION_ROLLOUT_FIXTURE, "utf8"),
      )
    : neutralFixture();
  class Tenant {}
  class Organization {}
  class User {}
  const identities = [Tenant, Organization, User];
  for (const entity of identities) {
    PrimaryColumn("uuid")(entity.prototype, "id");
    Entity(entity.name.toLowerCase() + "_fixture")(entity);
  }
  Column({ type: "uuid", nullable: true })(User.prototype, "tenantId");
  const module = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: "postgres",
        host: "127.0.0.1",
        port: Number(process.env.BOM_ROLLOUT_PORT),
        username: "postgres",
        database: "postgres",
        retryAttempts: 1,
        entities: [
          ...AGENT_EVOLUTION_ENTITIES,
          BomEvolutionArtifactEntity,
          ...identities,
        ],
        synchronize: true,
      }),
      TypeOrmModule.forFeature(AGENT_EVOLUTION_ENTITIES),
    ],
    providers: [AgentEvolutionStore],
  }).compile();
  try {
    const db = module.get(DataSource),
      store = module.get(AgentEvolutionStore);
    const runtime = new AgentEvolutionRuntimeService(store);
    const artifacts = new BomEvolutionArtifactService(db, {
      require: () => runtime,
    });
    const provider = new BomFeatureBindingEvolutionProvider(artifacts);
    const policy = new AgentEvolutionReleaseGatePolicyService();
    const governance = new AgentEvolutionGovernanceService(
      store,
      { get: () => provider },
      null,
      policy,
      null,
    );
    const tenant = { tenantId: randomUUID(), organizationId: randomUUID() };
    await db.getRepository("Tenant").save({ id: tenant.tenantId });
    await db.getRepository("Organization").save({ id: tenant.organizationId });
    const actor = {
      ...tenant,
      actorId: randomUUID(),
      actorRole: "test_reviewer",
      actorType: "human",
      approvalAuthority: "administrator",
    };
    const scope = { type: "organization", key: tenant.organizationId };
    const repo = db.getRepository(BomEvolutionArtifactEntity);
    const candidate = applyRuleChange(fixture.baseline, fixture.change);
    const now = new Date().toISOString();
    for (const [sequence, content] of [fixture.baseline, candidate].entries()) {
      const hash = hashEvolutionValue(content).slice(7);
      if (fixture.candidateHash)
        expect(hash).toBe(
          sequence ? fixture.candidateHash : fixture.baselineHash,
        );
      const row = await repo.save(
        repo.create({
          ...tenant,
          scopeKey: tenant.tenantId + ":" + tenant.organizationId,
          targetId,
          state: sequence ? "installed" : "baseline",
          installedVersionId: sequence ? "prior-release" : null,
          schemaVersion: "1.0.0",
          content,
          artifactHash: hash,
          manifest: {},
          providerTraceId: "test",
        }),
      );
      const artifact = {
        schemaVersion: row.schemaVersion,
        mediaType: "application/json",
        uri: "bom-evolution://artifacts/" + row.id,
        hash,
      };
      await store.saveVersion(tenant, {
        versionId: sequence ? "candidate" : "baseline",
        targetId,
        sequence: sequence + 1,
        semanticVersion: "1." + sequence,
        artifact,
        providerKey: provider.descriptor.providerKey,
        providerVersion: provider.descriptor.providerVersion,
        dependencyVersionIds: [],
        createdAt: now,
        createdBy: actor.actorId,
      });
    }
    await store.savePointer(tenant, {
      pointerId: "pointer",
      targetId,
      scope,
      channel: "production",
      activeVersionId: "baseline",
      revision: 1,
      updatedAt: now,
      updatedBy: actor.actorId,
    });
    const releaseId = "approved-release",
      candidateHash = hashEvolutionValue(candidate).slice(7);
    await store.saveRelease(tenant, {
      publicationKind: "staged_rollout",
      releasePackageId: releaseId,
      candidateId: "candidate",
      candidateHash,
      targetId,
      scope,
      targetVersionId: "candidate",
      rollbackVersionId: "baseline",
      evaluationRunId: "reviewed",
      status: "approved",
      approvalIds: ["test-approval"],
      artifactHash: candidateHash,
      providerKey: provider.descriptor.providerKey,
      providerVersion: provider.descriptor.providerVersion,
      gatePolicy: {
        profile: "manual_test",
        shadowMinimumSamples: 1,
        shadowMinimumDurationHours: 0,
        canaryMinimumSamples: 1,
        canaryMinimumDurationHours: 0,
        productionCanaryMinimumSamples: 1,
        productionCanaryMinimumDurationHours: 0,
        experienceMinimumSamples: 1,
        experienceMinimumDurationHours: 0,
      },
      shadowMinimumSamples: 1,
      canaryPercent: 0,
      createdAt: now,
      createdBy: actor.actorId,
    });
    const resolvePlan = (subjectKey) =>
      runtime.resolveExecutionPlan({
        ...tenant,
        scope,
        subjectKey,
        executionId: randomUUID(),
        targetIds: [targetId],
      });
    const run = async (bundle) => {
      const content = await artifacts.findContent(
        tenant,
        targetId,
        bundle.items[0].artifactHash,
      );
      return executeBomEvolutionArtifact(content, fixture.sample.input);
    };
    const old = await resolvePlan("motor");
    expect((await run(old.bundle)).featureKey).not.toBe(
      fixture.sample.expected.featureKey,
    );
    await governance.installRelease(actor, releaseId);
    await governance.startShadow(actor, releaseId);
    const shadow = await resolvePlan("motor");
    expect(shadow.bundle.items[0].versionId).toBe("baseline");
    expect(await run(shadow.shadowBundle)).toMatchObject(
      fixture.sample.expected,
    );
    const observe = (plan, bundle, assignment, subject, channel, paired) =>
      runtime.recordRuntimeObservation({
        ...tenant,
        observation: {
          scope,
          targetId,
          executionId: plan.executionId,
          subjectKey: subject,
          channel,
          deploymentId: assignment.deploymentId,
          bundleId: bundle.bundleId,
          success: true,
          baselineSuccess: paired,
          severeError: false,
          observedAt: now,
          latencyMs: 1,
        },
      });
    await observe(
      shadow,
      shadow.shadowBundle,
      shadow.shadowAssignments[0],
      "motor",
      "shadow",
      false,
    );
    for (const percent of [5, 25, 50]) {
      const deployment = await governance.startCanary(actor, releaseId, {
        canaryPercent: percent,
      });
      let subject = 0;
      while (
        (createHash("sha256")
          .update(deployment.deploymentId + ":" + subject)
          .digest()
          .readUInt32BE(0) /
          2 ** 32) *
          100 >=
        percent
      )
        subject++;
      const selected = await resolvePlan(String(subject));
      expect(selected.assignments[0].versionId).toBe("candidate");
      expect(await run(selected.bundle)).toMatchObject(fixture.sample.expected);
      await observe(
        selected,
        selected.bundle,
        selected.assignments[0],
        String(subject),
        "canary",
      );
    }
    await governance.activateProduction(actor, releaseId);
    const active = await resolvePlan("motor");
    expect(active.assignments[0]).toMatchObject({
      versionId: "candidate",
      channel: "production",
    });
    expect(await run(active.bundle)).toMatchObject(fixture.sample.expected);
    await governance.rollbackProduction(actor, releaseId);
    const restored = await resolvePlan("motor");
    expect(restored.bundle.items[0].versionId).toBe("baseline");
    expect(await run(restored.bundle)).toEqual(await run(old.bundle));
    expect((await store.findPointer(tenant, targetId, scope)).revision).toBe(3);
  } finally {
    await module.close();
  }
}, 60000);
