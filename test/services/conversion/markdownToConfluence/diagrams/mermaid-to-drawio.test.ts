import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {mermaidToDrawio} from '../../../../../src/services/conversion/markdownToConfluence/diagrams/mermaid-to-drawio.js'

describe('mermaidToDrawio', () => {
  it('relie deux nœuds déclarés par une arête nue, sans avertissement', () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A --> B\n')
    assert.deepEqual(warnings, [])
    assert.match(xml, /source="A" target="B"/)
  })

  it('préserve le label sur une arête `-->|label|` (forme pipe)', () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A -->|Oui| B\n')
    assert.deepEqual(warnings, [])
    assert.match(xml, /value="Oui"[^>]*source="A" target="B"/)
  })

  it('préserve le label sur une arête `-- label -->` (forme médiane)', () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A -- Oui --> B\n')
    assert.deepEqual(warnings, [])
    assert.match(xml, /value="Oui"[^>]*source="A" target="B"/)
  })

  it("avertit (au lieu de l'ignorer en silence) sur une arête référençant un nœud jamais déclaré", () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  A --> B\n')
    assert.strictEqual(warnings.length, 1)
    assert.match(warnings[0], /"A --> B"/)
    assert.match(warnings[0], /B/)
    assert.doesNotMatch(xml, /source="A" target="B"/)
  })

  it('ne rend que les arêtes valides quand un diagramme mélange arêtes connues et inconnues', () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A --> B\n  B --> C\n')
    assert.strictEqual(warnings.length, 1)
    assert.match(warnings[0], /"B --> C"/)
    assert.match(xml, /source="A" target="B"/)
    assert.doesNotMatch(xml, /target="C"/)
  })

  it("n'ajoute pas d'attribut value sur une arête sans label", () => {
    const {xml} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A --> B\n')
    const edgeLine = xml.split('\n').find((l) => l.includes('edge="1"'))
    assert.ok(edgeLine)
    assert.doesNotMatch(edgeLine!, /value=/)
  })

  it('relie chaque maillon d\'arêtes chaînées sur une seule ligne ("A --> B --> C")', () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  C["c"]\n  A --> B --> C\n')
    assert.deepEqual(warnings, [])
    assert.match(xml, /source="A" target="B"/)
    assert.match(xml, /source="B" target="C"/)
    assert.doesNotMatch(xml, /source="A" target="C"/)
  })

  it("avertit sur un label contenant un \"|\" littéral au lieu de fabriquer une arête erronée", () => {
    const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A -->|yes|no| B\n')
    assert.strictEqual(warnings.length, 1)
    assert.doesNotMatch(xml, /source="A" target="B"/)
  })

  describe('classDiagram', () => {
    it('rend une classe (nom en gras + champs) et une association avec cardinalités des deux côtés', () => {
      const {xml, warnings} = mermaidToDrawio(
        'classDiagram\nclass A{\n ID Id\n LIBELLE_100 Nom\n}\nclass B{\n ID Id\n}\nA "1" --> "0..*" B\n',
      )
      assert.deepEqual(warnings, [])
      assert.match(xml, /&lt;b&gt;A&lt;\/b&gt;&lt;br\/&gt;ID Id&lt;br\/&gt;LIBELLE_100 Nom/)
      assert.match(xml, /value="1 → 0\.\.\*"[^>]*source="A" target="B"/)
    })

    it('reproduit le cas réel signalé (depositaires/model/doc/vente-mdd.md) : reconnu, plus de warning', () => {
      const {warnings} = mermaidToDrawio(
        'classDiagram\n' +
          'class HistoriqueGenerationFichierOptile{\n ID Id\n}\n' +
          'class StatutGeneration{\n ID Id\n}\n' +
          'HistoriqueGenerationFichierOptile "0..1" --> "0..*" StatutGeneration\n',
      )
      assert.deepEqual(warnings, [])
    })

    it('reconnaît le stéréotype <<Enum>> et sa forme HTML-échappée &lt;&lt;Enum&gt;&gt; (telle que pull la stocke)', () => {
      const {xml} = mermaidToDrawio('classDiagram\nclass A{\n<<Enum>>\n DEP Déposé\n}\nclass B{\n&lt;&lt;Enum&gt;&gt;\n ERR Erreur\n}\n')
      assert.match(xml, /«Enum»&lt;br\/&gt;DEP Déposé/)
      assert.match(xml, /«Enum»&lt;br\/&gt;ERR Erreur/)
    })

    it("reconnaît l'héritage (`A <|-- B`), sans label", () => {
      const {xml, warnings} = mermaidToDrawio('classDiagram\nclass A{\n ID Id\n}\nclass B{\n ID Id\n}\nA <|--  B\n')
      assert.deepEqual(warnings, [])
      const edgeLine = xml.split('\n').find((l) => l.includes('edge="1"'))
      assert.ok(edgeLine)
      assert.doesNotMatch(edgeLine!, /value=/)
      assert.match(edgeLine!, /source="A" target="B"/)
    })

    it("reconnaît `class Nom:::style` (référence sans corps vers une classe d'un autre diagramme) comme déclaration du nœud", () => {
      const {xml, warnings} = mermaidToDrawio(
        'classDiagram\nclass A{\n ID Id\n}\nA "1" --> "0..*" B\nclass B:::fileReference\n',
      )
      assert.deepEqual(warnings, [])
      assert.match(xml, /source="A" target="B"/)
    })

    it('avertit (au lieu de l’ignorer en silence) sur une relation référençant une classe jamais déclarée', () => {
      const {warnings} = mermaidToDrawio('classDiagram\nclass A{\n ID Id\n}\nA "1" --> "0..*" B\n')
      assert.strictEqual(warnings.length, 1)
      assert.match(warnings[0], /"A --> B"/)
      assert.match(warnings[0], /B/)
    })

    it('avertit sur un type de relation non supporté (composition `*--`) au lieu de le faire disparaître', () => {
      const {xml, warnings} = mermaidToDrawio('classDiagram\nclass A{\n ID Id\n}\nclass B{\n ID Id\n}\nA "1" *-- "0..*" B\n')
      assert.strictEqual(warnings.length, 1)
      assert.doesNotMatch(xml, /source="A" target="B"/)
    })
  })

  describe('classDef / style : dashed (stroke-dasharray)', () => {
    const nodeLineFor = (xml: string, id: string) => xml.split('\n').find((l) => l.includes(`id="${id}"`))

    it('classDef avec fill+stroke+stroke-dasharray → dashed=1 sur le nœud, fill/stroke toujours corrects', () => {
      const {xml} = mermaidToDrawio(
        'flowchart LR\n  A["a"]\n  class A domainRef\n  classDef domainRef fill:#eee,stroke:#999,stroke-dasharray:5,5;\n',
      )
      const line = nodeLineFor(xml, 'A')
      assert.ok(line)
      assert.match(line!, /fillColor=#eee/)
      assert.match(line!, /strokeColor=#999/)
      assert.match(line!, /dashed=1/)
    })

    it('fill/stroke sans stroke-dasharray → pas de dashed (pas de faux positif)', () => {
      const {xml} = mermaidToDrawio('flowchart LR\n  A["a"]\n  style A fill:#fff,stroke:#333;\n')
      const line = nodeLineFor(xml, 'A')
      assert.ok(line)
      assert.doesNotMatch(line!, /dashed=1/)
    })

    it('stroke-dasharray seul (sans fill) → dashed=1 malgré l’absence de couleur', () => {
      const {xml} = mermaidToDrawio('flowchart LR\n  A["a"]\n  style A stroke-dasharray:4,2;\n')
      const line = nodeLineFor(xml, 'A')
      assert.ok(line)
      assert.match(line!, /dashed=1/)
      assert.doesNotMatch(line!, /fillColor=/)
    })

    it("un style inline sans mention de dasharray n'annule pas le dashed hérité de la classDef (précédence)", () => {
      const {xml} = mermaidToDrawio(
        'flowchart LR\n  A["a"]\n  class A domainRef\n  classDef domainRef stroke-dasharray:5,5;\n  style A fill:#fff;\n',
      )
      const line = nodeLineFor(xml, 'A')
      assert.ok(line)
      assert.match(line!, /dashed=1/)
      assert.match(line!, /fillColor=#fff/)
    })
  })

  describe('flèche en pointillés (-.->), ex. renvoi inter-domaines comu-tools', () => {
    const edgeLineFor = (xml: string, source: string, target: string) =>
      xml.split('\n').find((l) => l.includes(`source="${source}" target="${target}"`))

    it('reconnaît `A -.-> B` comme une arête valide, sans avertissement', () => {
      const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A -.-> B\n')
      assert.deepEqual(warnings, [])
      assert.match(xml, /source="A" target="B"/)
    })

    it('rend la ligne de la flèche en pointillés (dashed=1 sur la cellule edge)', () => {
      const {xml} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A -.-> B\n')
      const line = edgeLineFor(xml, 'A', 'B')
      assert.ok(line)
      assert.match(line!, /dashed=1/)
    })

    it("une arête pleine ordinaire n'a pas dashed=1 (pas de faux positif)", () => {
      const {xml} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A --> B\n')
      const line = edgeLineFor(xml, 'A', 'B')
      assert.ok(line)
      assert.doesNotMatch(line!, /dashed=1/)
    })

    it('un diagramme mêlant flèche pleine et pointillée style chacune indépendamment (pas de contamination croisée)', () => {
      const {xml} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  C["c"]\n  A --> B\n  B -.-> C\n')
      assert.doesNotMatch(edgeLineFor(xml, 'A', 'B') ?? '', /dashed=1/)
      assert.match(edgeLineFor(xml, 'B', 'C') ?? '', /dashed=1/)
    })

    it('avertit (au lieu de l’ignorer en silence) sur une flèche pointillée référençant un nœud jamais déclaré', () => {
      const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  A -.-> B\n')
      assert.strictEqual(warnings.length, 1)
      assert.doesNotMatch(xml, /source="A" target="B"/)
    })

    it('reconnaît la variante pointillée avec libellé ("-. texte .->")', () => {
      const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A["a"]\n  B["b"]\n  A -. Oui .-> B\n')
      assert.deepEqual(warnings, [])
      assert.match(edgeLineFor(xml, 'A', 'B') ?? '', /value="Oui".*dashed=1/)
    })
  })

  describe('syntaxe flowchart courante (nœuds inline, formes, chaînes)', () => {
    const cell = (xml: string, id: string) => xml.split('\n').find((l) => l.includes(`id="${id}"`)) ?? ''

    it('déclare les nœuds définis dans une arête, libellés nus ou entre guillemets', () => {
      const {xml, warnings} = mermaidToDrawio('flowchart LR\n  A[Début] --> B["Étape (2)"]\n')
      assert.deepEqual(warnings, [])
      assert.match(cell(xml, 'A'), /value="Début"/)
      assert.match(cell(xml, 'B'), /value="Étape \(2\)"/)
      assert.match(xml, /source="A" target="B"/)
    })

    it('traduit chaque forme Mermaid en forme draw.io', () => {
      const cases: Array<[string, RegExp]> = [
        ['N(x)', /rounded=1;/],
        ['N([x])', /arcSize=50/],
        ['N[[x]]', /shape=process/],
        ['N[(x)]', /shape=cylinder3/],
        ['N((x))', /ellipse;/],
        ['N(((x)))', /doubleEllipse/],
        ['N>x]', /shape=step/],
        ['N{x}', /rhombus;/],
        ['N{{x}}', /shape=hexagon/],
        ['N[/x/]', /shape=parallelogram/],
        ['N[/x\\]', /shape=trapezoid/],
      ]
      for (const [src, style] of cases) {
        const {xml, warnings} = mermaidToDrawio(`flowchart LR\n  ${src} --> M[y]\n`)
        assert.deepEqual(warnings, [], src)
        assert.match(cell(xml, 'N'), /value="x"/, src)
        assert.match(cell(xml, 'N'), style, src)
      }
    })

    it('gère `&`, `;`, `:::classe` et les variantes de flèches', () => {
      const src = [
        'flowchart TD',
        '  A[a] & B[b] --> C[c]:::chaud; C ==> D[d]',
        '  D --- E[e]',
        '  E <--> A',
        '  classDef chaud fill:#f96,color:#fff',
      ].join('\n')
      const {xml, warnings} = mermaidToDrawio(src)
      assert.deepEqual(warnings, [])
      assert.match(xml, /source="A" target="C"/)
      assert.match(xml, /source="B" target="C"/)
      assert.match(cell(xml, 'C'), /fillColor=#f96;.*fontColor=#fff;/)
      assert.match(xml, /strokeWidth=2;[^>]*source="C" target="D"/)
      assert.match(xml, /endArrow=none;[^>]*source="D" target="E"/)
      assert.match(xml, /startArrow=block;[^>]*source="E" target="A"/)
    })

    it('implicitNodes : un nœud seulement référencé prend son identifiant pour libellé', () => {
      const strict = mermaidToDrawio('flowchart LR\n  A[a] --> B\n')
      assert.strictEqual(strict.warnings.length, 1)
      const lenient = mermaidToDrawio('flowchart LR\n  A[a] --> B\n', 'd', {implicitNodes: true})
      assert.deepEqual(lenient.warnings, [])
      assert.match(cell(lenient.xml, 'B'), /value="B"/)
      assert.match(lenient.xml, /source="A" target="B"/)
    })
  })
})
