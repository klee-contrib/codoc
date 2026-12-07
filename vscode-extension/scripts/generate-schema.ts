// Écrit le schéma JSON de codoc.yaml (dist/jetbrains/codoc.schema.json), embarqué par le plugin IntelliJ.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { codocJsonSchema } from "../src/config/json-schema.js";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist", "jetbrains", "codoc.schema.json");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(codocJsonSchema(), null, 2) + "\n");
