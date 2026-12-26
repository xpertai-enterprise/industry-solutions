import { describe, expect, it } from "vitest";
import { app } from "./app-config.js";

describe("margin improvement application declaration", () => {
  it("uses call-shaped grants for tools without an op parameter", () => {
    expect(app.appRoles).toHaveLength(4);
    for (const role of app.appRoles) {
      expect(role.access.tools.length).toBeGreaterThan(0);
      expect(role.access.tools.every((tool) => tool.operations.length === 1 && tool.operations[0] === "call")).toBe(true);
    }
  });

  it("connects the coordinator entrypoint to the immutable closed-loop template", () => {
    expect(app.appConfig.workspace.sharing).toBe("private");
    expect(app.projectPipelines).toEqual({
      scenarios: [{
        sopKey: "margin_improvement.closed_loop@1",
        title: { en_US: "Margin improvement closed loop", zh_Hans: "经营偏差闭环" },
        launchAssistant: { primary: true },
        targets: [{
          contributionKey: "margin_improvement",
          templateRef: "margin_improvement.closed_loop@1.0.1",
        }],
      }],
      entrypoints: [{
        assistant: { primary: true },
        projectTypeKey: "improvement",
        sopKeys: ["margin_improvement.closed_loop@1"],
      }],
    });
  });
});
