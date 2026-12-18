import { BomEvolutionArtifactService } from "./bom-evolution-artifact.service";
import {
  BomFeatureBindingEvolutionProvider,
  BomNormalizationEvolutionProvider,
  BomOcrRoutingEvolutionProvider,
  BomPbomMatchingEvolutionProvider,
} from "./bom-evolution.providers";

jest.mock("@xpert-ai/plugin-sdk", () => ({
  EvolutionTargetProviderStrategy: () => () => undefined,
  EvolutionRuntimeCapability: { id: 'platform.agent-evolution' },
  STRATEGY_META_KEY: "XPERT_STRATEGY_META_KEY",
  XPERT_RUNTIME_CAPABILITIES_TOKEN: "XPERT_RUNTIME_CAPABILITIES",
  pluginArtifactTableName: (_namespace: string, key: string) => `test_${key}`,
}));

describe("BOM Evolution Provider capabilities", () => {
  const artifacts = {} as BomEvolutionArtifactService;

  it.each([
    BomFeatureBindingEvolutionProvider,
    BomNormalizationEvolutionProvider,
    BomPbomMatchingEvolutionProvider,
    BomOcrRoutingEvolutionProvider,
  ])(
    "publishes its artifact service dependency for Nest injection: %p",
    (providerType) => {
      expect(Reflect.getMetadata("design:paramtypes", providerType)).toEqual([
        BomEvolutionArtifactService,
      ]);
    },
  );

  it("allows the first production loop only for Feature Binding and Normalization", () => {
    const featureBinding = new BomFeatureBindingEvolutionProvider(artifacts);
    const normalization = new BomNormalizationEvolutionProvider(artifacts);

    expect(featureBinding.descriptor.capabilities).toEqual({
      candidateBuild: true,
      replay: true,
      shadow: true,
      canary: true,
      install: true,
      rollback: true,
    });
    expect(normalization.descriptor.riskLevel).toBe("R3");
    expect(normalization.descriptor.capabilities.install).toBe(true);
  });

  it("publishes localized Candidate form metadata for the platform renderer", () => {
    const featureBinding = new BomFeatureBindingEvolutionProvider(artifacts);
    const form = featureBinding.descriptor.candidateForm;

    expect(form?.description).toMatchObject({
      en_US: expect.any(String),
      zh_Hans: expect.any(String),
    });
    expect(form?.fields[0]?.label).toEqual({
      en_US: "Operation",
      zh_Hans: "操作",
    });
    expect(form?.fields[0]?.options?.[0]?.label).toEqual({
      en_US: "Add alias",
      zh_Hans: "添加别名",
    });
    expect(form?.fields[1]?.placeholder).toEqual({
      en_US: "One alias per line",
      zh_Hans: "每行填写一个别名",
    });
  });

  it("keeps PBOM replay-only and OCR observation-only", () => {
    const pbom = new BomPbomMatchingEvolutionProvider(artifacts);
    const ocr = new BomOcrRoutingEvolutionProvider(artifacts);

    expect(pbom.descriptor.capabilities).toEqual({
      candidateBuild: true,
      replay: true,
      shadow: false,
      canary: false,
      install: false,
      rollback: false,
    });
    expect(pbom.releaseProvider).toBeUndefined();
    expect(ocr.descriptor.capabilities).toEqual({
      candidateBuild: false,
      replay: false,
      shadow: false,
      canary: false,
      install: false,
      rollback: false,
    });
    expect(ocr.candidateBuilder).toBeUndefined();
  });
});
