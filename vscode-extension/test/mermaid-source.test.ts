import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isConvertibleMermaid, isEditableMermaid, mermaidIdFromSvg, mermaidNode, updateMermaidNode } from "../src/editor/mermaid-source.js";

const FLOW = ["flowchart LR", "    A[Début] --> B(Suite)", "    B --> C{Choix ?}", "    C -->|oui| D", "    style B fill:#f9f,stroke-width:2px"].join("\n");

describe("édition de nœuds mermaid", () => {
  it("types éditables et convertibles", () => {
    assert.equal(isEditableMermaid(FLOW), true);
    assert.equal(isEditableMermaid("%% note\ngraph TD\n  A-->B"), true);
    assert.equal(isEditableMermaid("---\ntitle: x\n---\nflowchart TD\n  A-->B"), true);
    assert.equal(isEditableMermaid("sequenceDiagram\n  A->>B: hi"), false);
    assert.equal(isConvertibleMermaid("classDiagram\n  A <|-- B"), true);
    assert.equal(isConvertibleMermaid("sequenceDiagram\n  A->>B: hi"), false);
  });

  it("lit libellé, forme et style", () => {
    assert.deepEqual(mermaidNode(FLOW, "B"), { id: "B", label: "Suite", shape: "round", style: { fill: "#f9f", "stroke-width": "2px" } });
    assert.deepEqual(mermaidNode(FLOW, "C"), { id: "C", label: "Choix ?", shape: "rhombus", style: {} });
    assert.deepEqual(mermaidNode(FLOW, "D"), { id: "D", label: "D", shape: "rect", style: {} });
    assert.equal(mermaidNode(FLOW, "Z"), undefined);
    assert.equal(mermaidNode('flowchart LR\n  A["Dit #quot;oui#quot;<br>ok"]', "A")?.label, 'Dit "oui"\nok');
  });

  it("change le libellé (guillemets si nécessaire) sans toucher au reste", () => {
    assert.equal(updateMermaidNode(FLOW, "A", { label: "Go" }).split("\n")[1], "    A[Go] --> B(Suite)");
    assert.equal(updateMermaidNode(FLOW, "A", { label: "f(x) [1]" }).split("\n")[1], '    A["f(x) [1]"] --> B(Suite)');
    assert.equal(updateMermaidNode(FLOW, "A", { label: "a\nb" }).split("\n")[1], "    A[a<br>b] --> B(Suite)");
    assert.equal(updateMermaidNode(FLOW, "D", { label: "Fin" }).includes("A[Début]"), true);
  });

  it("change la forme en gardant le libellé", () => {
    assert.equal(updateMermaidNode(FLOW, "C", { shape: "hexagon" }).split("\n")[2], "    B --> C{{Choix ?}}");
    assert.equal(updateMermaidNode(FLOW, "A", { shape: "stadium" }).split("\n")[1], "    A([Début]) --> B(Suite)");
  });

  it("nœud jamais défini : la première référence reçoit la définition", () => {
    assert.equal(updateMermaidNode(FLOW, "D", { label: "Fin" }).split("\n")[3], "    C -->|oui| D[Fin]");
  });

  it("libellés d'arête et d'autres nœuds ignorés", () => {
    const src = 'flowchart LR\n  X -->|A| Y["A[pas un nœud]"]\n  A[Vrai]';
    assert.equal(mermaidNode(src, "A")?.label, "Vrai");
    assert.equal(updateMermaidNode(src, "A", { label: "Neuf" }), 'flowchart LR\n  X -->|A| Y["A[pas un nœud]"]\n  A[Neuf]');
  });

  it("couleurs : style fusionné, ajouté ou retiré", () => {
    assert.equal(updateMermaidNode(FLOW, "B", { fill: "#ffcc00" }).split("\n")[4], "    style B fill:#ffcc00,stroke-width:2px");
    assert.equal(updateMermaidNode(FLOW, "A", { fill: "#ffffff", stroke: "#000000" }).split("\n").at(-1), "    style A fill:#ffffff,stroke:#000000");
    const cleared = updateMermaidNode("flowchart LR\n  A --> B\n  style A fill:#fff\n", "A", { fill: "" });
    assert.equal(cleared, "flowchart LR\n  A --> B\n");
  });

  it("identifiant depuis le SVG", () => {
    assert.equal(mermaidIdFromSvg("Etape_1", "x"), "Etape_1");
    assert.equal(mermaidIdFromSvg(null, "codoc-mermaid-3-flowchart-Etape_1-12"), "Etape_1");
    assert.equal(mermaidIdFromSvg(null, "flowchart-A-0"), "A");
    assert.equal(mermaidIdFromSvg(null, "autre"), undefined);
  });
});
